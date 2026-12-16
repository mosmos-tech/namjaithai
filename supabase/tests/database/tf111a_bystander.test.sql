-- ============================================================================
-- TF-111A: แจ้งแบบผู้พบเห็นเหตุ (อยู่ที่เกิดเหตุแต่ไม่ใช่ผู้ประสบภัย) — ส่วนฐานข้อมูล
-- สวิตช์ REPORT_BYSTANDER แยกจากแจ้งแทน (ปิดหลัง migration) · GPS/ปักหมุดได้ ไม่มีจุดกลางตำบล
-- ชื่อ/เบอร์ผู้ประสบภัยไม่บังคับ · ยินยอมบุคคลที่สาม ฉบับ 2026-12-16-BYSTANDER · เคสซ้ำ 300 ม. ถามก่อนสร้าง
-- รัน: npx supabase test db
-- ============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(37);

-- ผู้ใช้: 1 กู้ภัยหน่วยลำพูน (ดูรายการเคส)
insert into auth.users(id) values ('a1110000-0000-0000-0000-000000000001');
insert into public.users(id, auth_user_id, display_name, role, status, line_user_id) values
  ('b1110000-0000-0000-0000-000000000001', 'a1110000-0000-0000-0000-000000000001', 'tf111a-1',
   'RESCUER', 'ACTIVE', 'U' || lpad(to_hex(11101), 32, '0'));
insert into public.units(id, name, province) values
  ('c1110000-0000-0000-0000-000000000001', 'TF111A หน่วย', 'ลำพูน');
insert into public.unit_members(unit_id, user_id, role_in_unit, status) values
  ('c1110000-0000-0000-0000-000000000001', 'b1110000-0000-0000-0000-000000000001', 'MEMBER', 'APPROVED');

-- ฟอร์มเว็บ (ลำพูน) · extra ทับค่าได้
create function pg_temp.payload(lat double precision, lng double precision, phone text, extra jsonb)
returns jsonb language sql as $$
  select jsonb_build_object(
    'consent', true, 'healthConsent', true, 'consentVersion', '2026-11-06',
    'urgency', 'YELLOW', 'triageReasons', '["CANNOT_SELF_EVACUATE"]'::jsonb,
    'canSelfEvacuate', false, 'lat', lat, 'lng', lng,
    'phone', phone, 'name', 'ผู้แจ้ง TF-111A', 'adults', 1, 'needs', '[]'::jsonb
  ) || extra
$$;
-- ผู้พบเห็นครบ (GPS + ยินยอมบุคคลที่สาม + ฉบับผู้พบเห็น) · victim = ข้อมูลผู้ประสบภัยที่กรอก (ว่างได้)
create function pg_temp.bystander(victim jsonb) returns jsonb language sql as $$
  select jsonb_build_object('consentVersion', '2026-12-16-BYSTANDER', 'thirdPartyConsent', true,
    'locationSource', 'GPS', 'accuracyM', 12, 'bystander', victim)
$$;
create function pg_temp.case_id(p_key text) returns uuid language sql as
  $$ select id from public.cases where idempotency_key = p_key $$;
create function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', 'a1110000-0000-0000-0000-' || lpad(n::text, 12, '0'), 'role', 'authenticated')::text,
    true);
$$;
grant execute on function pg_temp.case_id(text), pg_temp.as_user(int) to authenticated;
-- matchReason ของ SOS49 (ไม่พบเคสซ้ำ = null และสร้างเคสไปแล้ว)
create function pg_temp.dup_reason(p_key text, p_payload jsonb) returns text
language plpgsql as $$
declare v_detail text;
begin
  perform public.create_sos_case(p_key, p_payload, 100);
  return null;
exception when sqlstate 'SOS49' then
  get stacked diagnostics v_detail = pg_exception_detail;
  return v_detail::jsonb ->> 'matchReason';
end;
$$;

-- ---------- 1. คอลัมน์ + สวิตช์ ----------
select has_column('public', 'cases', 'reported_by_bystander', 'cases มีคอลัมน์ reported_by_bystander');
select col_default_is('public', 'cases', 'reported_by_bystander', 'false', 'ค่าเริ่มต้น = false (เคสเดิมไม่ใช่ผู้พบเห็น)');
select is((select is_enabled from public.feature_flags where key = 'REPORT_BYSTANDER'), false,
  'หลัง migration ทั้งหมด สวิตช์ผู้พบเห็นยังปิด (production ปิด)');
select is((select is_enabled from public.feature_flags where key = 'REPORT_ON_BEHALF'), false,
  'สวิตช์แจ้งแทนไม่ถูกแตะ (ยังปิด)');
select throws_ok(
  $$select * from public.create_sos_case('tf111a-off', pg_temp.payload(18.5745, 99.0087, '0811110001',
      pg_temp.bystander('{}')), 100)$$,
  'SOS51', null, 'สวิตช์ปิด → ปฏิเสธด้วย SOS51');

update public.feature_flags set is_enabled = true where key = 'REPORT_BYSTANDER';

-- ---------- 2. สร้างเคสผู้พบเห็น ----------
select lives_ok(
  $$select * from public.create_sos_case('tf111a-gps', pg_temp.payload(18.5745, 99.0087, '0811110002',
      pg_temp.bystander('{}')), 100)$$,
  'ผู้พบเห็นใช้ GPS ไม่กรอกข้อมูลผู้ประสบภัย → สร้างได้');
select results_eq(
  $$select reported_by_bystander, reported_on_behalf, location_source, accuracy_m, consent_version
    from public.cases where idempotency_key = 'tf111a-gps'$$,
  $$values (true, false, 'GPS'::text, 12::double precision, '2026-12-16-BYSTANDER'::text)$$,
  'เคสผู้พบเห็น: ธงผู้พบเห็น · ไม่ใช่แจ้งแทน · เก็บ GPS + ความคลาดเคลื่อน · ฉบับยินยอมผู้พบเห็น');
select is((select count(*)::int from public.case_contacts
    where case_id = pg_temp.case_id('tf111a-gps') and contact_role = 'VICTIM'), 0,
  'ไม่กรอกชื่อ/เบอร์ผู้ประสบภัย → ไม่สร้างแถวผู้ประสบภัย');
select is((select count(*)::int from public.case_contacts
    where case_id = pg_temp.case_id('tf111a-gps') and contact_role = 'REPORTER' and is_primary), 1,
  'แถวหลักเป็นผู้แจ้ง (ติดตามเคสด้วยเบอร์ผู้แจ้ง)');

select lives_ok(
  $$select * from public.create_sos_case('tf111a-pin', pg_temp.payload(18.5845, 99.0187, '0811110003',
      pg_temp.bystander('{"victimName":"  ลุงบ้านหัวมุม  ","victimPhone":"0891110003"}')
      || '{"locationSource":"MANUAL_PIN"}'), 100)$$,
  'ผู้พบเห็นปักหมุดเอง + กรอกชื่อและเบอร์ผู้ประสบภัย → สร้างได้');
select results_eq(
  $$select name, phone, phone_last4::text, relationship, is_primary from public.case_contacts
    where case_id = pg_temp.case_id('tf111a-pin') and contact_role = 'VICTIM'$$,
  $$values ('ลุงบ้านหัวมุม'::text, '0891110003'::text, '0003'::text, null::text, false)$$,
  'แถวผู้ประสบภัย: ตัดช่องว่าง · ไม่มีความสัมพันธ์ · ไม่ใช่แถวหลัก');
select is((select accuracy_m from public.cases where idempotency_key = 'tf111a-pin'), null,
  'ปักหมุดเอง → ไม่มีค่าความคลาดเคลื่อน (เหมือนเดิม)');

select lives_ok(
  $$select * from public.create_sos_case('tf111a-phone-only', pg_temp.payload(18.5945, 99.0287, '0811110004',
      pg_temp.bystander('{"victimPhone":"0891110004"}')), 100)$$,
  'กรอกแค่เบอร์ผู้ประสบภัย → สร้างได้');
select results_eq(
  $$select name, phone from public.case_contacts
    where case_id = pg_temp.case_id('tf111a-phone-only') and contact_role = 'VICTIM'$$,
  $$values (null::text, '0891110004'::text)$$,
  'แถวผู้ประสบภัยมีแค่เบอร์ (ชื่อ null)');

select lives_ok(
  $$select * from public.create_sos_case('tf111a-unknown', pg_temp.payload(18.6045, 99.0387, '0811110005',
      pg_temp.bystander('{}') || '{"canSelfEvacuate":"UNKNOWN"}'), 100)$$,
  'ผู้พบเห็นตอบ ออกเองได้ไหม = ไม่ทราบ → สร้างได้ (กติกา TF-101B)');
select is((select details ->> 'canSelfEvacuate' from public.cases where idempotency_key = 'tf111a-unknown'),
  'UNKNOWN', 'เก็บคำตอบ ไม่ทราบ ตามจริง');

-- ---------- 3. ปฏิเสธ ----------
select throws_ok(
  $$select * from public.create_sos_case('tf111a-area', pg_temp.payload(18.6145, 99.0487, '0811110006',
      pg_temp.bystander('{}') || '{"locationSource":"ADMIN_AREA","subdistrictCode":"510101"}'), 100)$$,
  '22023', null, 'ผู้พบเห็นส่งจุดกลางตำบล → ไม่ผ่าน');
select throws_ok(
  $$select * from public.create_sos_case('tf111a-nosrc', pg_temp.payload(18.6145, 99.0487, '0811110006',
      pg_temp.bystander('{}') - 'locationSource'), 100)$$,
  '22023', null, 'ผู้พบเห็นไม่ส่งวิธีได้พิกัด → ไม่ผ่าน');
select throws_ok(
  $$select * from public.create_sos_case('tf111a-both', pg_temp.payload(18.6145, 99.0487, '0811110006',
      pg_temp.bystander('{}') || '{"onBehalf":{"victimName":"ยาย","relationship":"หลาน"}}'), 100)$$,
  '22023', null, 'ส่งทั้ง bystander และ onBehalf → ไม่ผ่าน');
select throws_ok(
  $$select * from public.create_sos_case('tf111a-array', pg_temp.payload(18.6145, 99.0487, '0811110006',
      pg_temp.bystander('{}') || '{"bystander":[]}'), 100)$$,
  '22023', null, 'bystander ไม่ใช่ object → ไม่ผ่าน');
select throws_ok(
  $$select * from public.create_sos_case('tf111a-badphone', pg_temp.payload(18.6145, 99.0487, '0811110006',
      pg_temp.bystander('{"victimPhone":"12ab"}')), 100)$$,
  '22023', null, 'เบอร์ผู้ประสบภัยผิดรูปแบบ → ไม่ผ่าน');
select throws_ok(
  $$select * from public.create_sos_case('tf111a-longname', pg_temp.payload(18.6145, 99.0487, '0811110006',
      pg_temp.bystander(jsonb_build_object('victimName', repeat('ก', 101)))), 100)$$,
  '22023', null, 'ชื่อผู้ประสบภัยเกิน 100 ตัว → ไม่ผ่าน');
select throws_ok(
  $$select * from public.create_sos_case('tf111a-nothird', pg_temp.payload(18.6145, 99.0487, '0811110006',
      pg_temp.bystander('{}') - 'thirdPartyConsent'), 100)$$,
  '22023', null, 'ผู้พบเห็นไม่ยินยอมข้อมูลบุคคลที่สาม → ไม่ผ่าน');
select throws_ok(
  $$select * from public.create_sos_case('tf111a-oldver', pg_temp.payload(18.6145, 99.0487, '0811110006',
      pg_temp.bystander('{}') || '{"consentVersion":"2026-12-14-ON-BEHALF"}'), 100)$$,
  '22023', null, 'ผู้พบเห็นใช้ฉบับยินยอมแจ้งแทน → ไม่ผ่าน');
select throws_ok(
  $$select * from public.create_sos_case('tf111a-self-ver', pg_temp.payload(18.6145, 99.0487, '0811110006',
      '{"consentVersion":"2026-12-16-BYSTANDER"}'), 100)$$,
  '22023', null, 'แจ้งเองใช้ฉบับผู้พบเห็น → ไม่ผ่าน');
select throws_ok(
  $$select * from public.create_sos_case('tf111a-sms', pg_temp.payload(18.6145, 99.0487, '0811110006',
      pg_temp.bystander('{}') || '{"channel":"SMS","consentVersion":"SMS-2026-11-08"}'), 100)$$,
  '22023', null, 'ผู้พบเห็นผ่านช่องทาง SMS → ไม่ผ่าน');
select throws_ok(
  $$update public.cases set reported_on_behalf = true where idempotency_key = 'tf111a-gps'$$,
  '23514', null, 'เคสเป็นทั้งแจ้งแทนและผู้พบเห็นไม่ได้ (cases_reporter_mode_check)');

-- ---------- 4. เคสซ้ำ: ระยะ 300 ม. ถามก่อนสร้าง ไม่รวมเอง ----------
-- เคสแจ้งเองใน 24 ชม. ห่าง ~200 ม. (เกิน 50 ม. ของแจ้งเอง แต่ไม่เกิน 300 ม.)
select lives_ok(
  $$select * from public.create_sos_case('tf111a-victim-self', pg_temp.payload(18.7000, 99.1000, '0811110007',
      '{"locationSource":"GPS","accuracyM":10}'), 100)$$,
  'ผู้ประสบภัยแจ้งเองไว้ก่อน');
select is(pg_temp.dup_reason('tf111a-dup-200', pg_temp.payload(18.7018, 99.1000, '0811110008',
    pg_temp.bystander('{}'))), 'NEARBY',
  'ผู้พบเห็นแจ้งห่าง ~200 ม. จากเคสแจ้งเอง → ถามเคสซ้ำ (NEARBY) ไม่สร้างเอง');
select is((select count(*)::int from public.cases where idempotency_key = 'tf111a-dup-200'), 0,
  'ยังไม่สร้างเคส (รอผู้แจ้งเลือก)');
select is(pg_temp.dup_reason('tf111a-dup-self-200', pg_temp.payload(18.6040, 99.0405, '0811110009',
    '{"locationSource":"GPS","accuracyM":10}')), 'NEARBY',
  'แจ้งเองห่าง ~200 ม. จากเคสผู้พบเห็น → ถามเคสซ้ำ (ฝั่งใดฝั่งหนึ่งเป็นผู้พบเห็น = 300 ม.)');
select is(pg_temp.dup_reason('tf111a-dup-400', pg_temp.payload(18.7036, 99.1000, '0811110010',
    pg_temp.bystander('{}'))), null,
  'ห่าง ~400 ม. → ไม่นับเป็นเคสซ้ำ สร้างได้เลย');
select is(pg_temp.dup_reason('tf111a-dup-phone', pg_temp.payload(19.2000, 99.5000, '0811110011',
    pg_temp.bystander('{"victimPhone":"0811110007"}'))), 'SAME_PHONE',
  'เบอร์ผู้ประสบภัยที่ผู้พบเห็นกรอกตรงกับเคสเดิม → ถามเคสซ้ำ (SAME_PHONE)');

-- ---------- 5. หน้าติดตาม + รายการเคสกู้ภัย ----------
select is((public.get_case_tracking((select case_code from public.cases where idempotency_key = 'tf111a-pin'),
    null, (select tracking_token from public.cases where idempotency_key = 'tf111a-pin')) ->> 'reportedByBystander')::boolean,
  true, 'get_case_tracking คืน reportedByBystander = true');
select ok(position('ลุงบ้านหัวมุม' in public.get_case_tracking(
    (select case_code from public.cases where idempotency_key = 'tf111a-pin'), null,
    (select tracking_token from public.cases where idempotency_key = 'tf111a-pin'))::text) = 0,
  'get_case_tracking ไม่รั่วชื่อผู้ประสบภัย (PDPA)');

set local role authenticated;
reset role;
-- เคสแจ้งเองในลำพูน (จังหวัดเดียวกับหน่วย) ไว้เทียบในรายการ
select lives_ok(
  $$select * from public.create_sos_case('tf111a-self-lamphun', pg_temp.payload(18.5300, 99.0500, '0811110012',
      '{"locationSource":"GPS","accuracyM":10}'), 100)$$,
  'แจ้งเองในลำพูน (ไว้เทียบในรายการกู้ภัย)');
set local role authenticated;
select pg_temp.as_user(1);
select results_eq(
  $$select reported_by_bystander, reported_on_behalf from public.list_rescue_cases()
    where id in (pg_temp.case_id('tf111a-gps'), pg_temp.case_id('tf111a-self-lamphun')) order by reported_by_bystander$$,
  $$values (false, false), (true, false)$$,
  'list_rescue_cases ส่ง reported_by_bystander (ผู้พบเห็น = true, แจ้งเอง = false)');
reset role;

select * from finish();
rollback;
