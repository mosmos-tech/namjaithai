-- ============================================================================
-- TF-101A: แจ้งแทนคนอื่น (ฐานข้อมูล) — สวิตช์ feature_flags, create_sos_case รับ onBehalf / ADMIN_AREA,
-- ผู้ประสบภัยเป็นแถวแยกใน case_contacts, สิทธิ์เห็น/ไม่เห็น, เคสซ้ำด้วยเบอร์ผู้ประสบภัย + 300 ม.,
-- ติดตาม/ยืนยันตัวด้วยเบอร์ผู้แจ้งเท่านั้น, ลบข้อมูลตาม TF-44 ล้างความสัมพันธ์ด้วย
-- รัน: npx supabase test db
-- ============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(51);

-- ผู้ใช้: 1 ผู้แจ้ง (ญาติ ล็อกอิน LINE) / 2 กู้ภัยหน่วย A (ลำพูน) / 3 กู้ภัยหน่วย B (ตาก)
--        4 แอดมิน / 5 ผู้ใช้ทั่วไปคนอื่น / 6 กู้ภัยหน่วย A อีกคน (ไม่ได้รับเคส)
insert into auth.users(id)
  select ('a1010000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid from generate_series(1, 6) g;
insert into public.users(id, auth_user_id, display_name, role, status, line_user_id)
  select ('b1010000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid,
         ('a1010000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid,
         'tf101a-' || g,
         (case g when 1 then 'USER' when 4 then 'ADMIN' when 5 then 'USER' else 'RESCUER' end)::public.user_role,
         'ACTIVE',
         'U' || lpad(to_hex(10100 + g), 32, '0')
  from generate_series(1, 6) g;
insert into public.units(id, name, province) values
  ('c1010000-0000-0000-0000-000000000001', 'TF101A หน่วย A', 'ลำพูน'),
  ('c1010000-0000-0000-0000-000000000002', 'TF101A หน่วย B', 'ตาก');
insert into public.unit_members(unit_id, user_id, role_in_unit, status) values
  ('c1010000-0000-0000-0000-000000000001', 'b1010000-0000-0000-0000-000000000002', 'MEMBER', 'APPROVED'),
  ('c1010000-0000-0000-0000-000000000002', 'b1010000-0000-0000-0000-000000000003', 'MEMBER', 'APPROVED'),
  ('c1010000-0000-0000-0000-000000000001', 'b1010000-0000-0000-0000-000000000006', 'MEMBER', 'APPROVED');

-- ฟอร์มเว็บ (ลำพูน ตำบลในเมือง 510101) · extra ทับค่าได้
create function pg_temp.payload(lat double precision, lng double precision, phone text, extra jsonb)
returns jsonb language sql as $$
  select jsonb_build_object(
    'consent', true, 'healthConsent', true, 'consentVersion', '2026-11-06',
    'urgency', 'YELLOW', 'triageReasons', '["WATER_LEVEL_UNKNOWN"]'::jsonb,
    'canSelfEvacuate', false, 'lat', lat, 'lng', lng, 'landmark', 'จุดทดสอบ TF-101A',
    'phone', phone, 'name', 'ผู้แจ้ง TF-101A', 'adults', 0, 'elderly', 1, 'needs', '[]'::jsonb
  ) || extra
$$;
create function pg_temp.behalf(victim_phone text) returns jsonb language sql as $$
  -- TF-101E: ความยินยอมบุคคลที่สามบังคับที่เซิร์ฟเวอร์ (ยินยอมบุคคลที่สาม + ฉบับยินยอมแจ้งแทน)
  select jsonb_build_object('consentVersion', '2026-12-14-ON-BEHALF', 'thirdPartyConsent', true,
    'locationSource', 'MANUAL_PIN', 'onBehalf', jsonb_strip_nulls(
    jsonb_build_object('victimName', 'ยายทองดี', 'relationship', 'หลาน', 'victimPhone', victim_phone)))
$$;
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
create function pg_temp.case_id(p_key text) returns uuid language sql as
  $$ select id from public.cases where idempotency_key = p_key $$;
create function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', 'a1010000-0000-0000-0000-' || lpad(n::text, 12, '0'), 'role', 'authenticated')::text,
    true);
$$;
grant execute on function pg_temp.case_id(text), pg_temp.as_user(int) to authenticated;

-- ---------- 1. สวิตช์ ----------
select is((select is_enabled from public.feature_flags where key = 'REPORT_ON_BEHALF'), false,
  'สวิตช์แจ้งแทนเริ่มที่ปิด');
set local role anon;
select is((select count(*)::int from public.feature_flags where key = 'REPORT_ON_BEHALF'), 1,
  'ผู้ไม่ล็อกอินอ่านสวิตช์ได้ (หน้าเว็บใช้ตัดสินว่าจะแสดงตัวเลือกไหม)');
select throws_ok($$update public.feature_flags set is_enabled = true$$, '42501', null,
  'ผู้ไม่ล็อกอินแก้สวิตช์ไม่ได้');
reset role;
set local role authenticated;
select pg_temp.as_user(5);
update public.feature_flags set is_enabled = true where key = 'REPORT_ON_BEHALF';
reset role;
select is((select is_enabled from public.feature_flags where key = 'REPORT_ON_BEHALF'), false,
  'ผู้ใช้ทั่วไปแก้สวิตช์ไม่ได้ (RLS ไม่ให้แถวไหนเปลี่ยน)');

select throws_ok(
  $$select * from public.create_sos_case('tf101a-off',
      pg_temp.payload(18.5745, 99.0087, '0810100001', pg_temp.behalf('0810100091')), 100)$$,
  'SOS50', null, 'สวิตช์ปิด: แจ้งแทนไม่ได้');

set local role authenticated;
select pg_temp.as_user(4);
update public.feature_flags set is_enabled = true,
  updated_by = 'b1010000-0000-0000-0000-000000000004', updated_at = now()
where key = 'REPORT_ON_BEHALF';
reset role;
select is((select is_enabled from public.feature_flags where key = 'REPORT_ON_BEHALF'), true,
  'แอดมินเปิดสวิตช์ได้');

-- ---------- 2. ตรวจข้อมูลแจ้งแทน ----------
select throws_ok(
  $$select * from public.create_sos_case('tf101a-gps', pg_temp.payload(18.5745, 99.0087, '0810100001',
      pg_temp.behalf(null) || '{"locationSource":"GPS","accuracyM":10}'), 100)$$,
  '22023', null, 'แจ้งแทนด้วย GPS ของคนแจ้งไม่ได้');
select throws_ok(
  $$select * from public.create_sos_case('tf101a-nosrc', pg_temp.payload(18.5745, 99.0087, '0810100001',
      pg_temp.behalf(null) - 'locationSource'), 100)$$,
  '22023', null, 'แจ้งแทนต้องบอกว่าปักหมุดเองหรือเลือกตำบล');
select throws_ok(
  $$select * from public.create_sos_case('tf101a-noname', pg_temp.payload(18.5745, 99.0087, '0810100001',
      -- TF-101E: ความยินยอมบุคคลที่สามบังคับที่เซิร์ฟเวอร์
      '{"consentVersion":"2026-12-14-ON-BEHALF","thirdPartyConsent":true,"locationSource":"MANUAL_PIN","onBehalf":{"relationship":"หลาน"}}'), 100)$$,
  '22023', null, 'ต้องมีชื่อผู้ประสบภัย');
select throws_ok(
  $$select * from public.create_sos_case('tf101a-norel', pg_temp.payload(18.5745, 99.0087, '0810100001',
      -- TF-101E: ความยินยอมบุคคลที่สามบังคับที่เซิร์ฟเวอร์
      '{"consentVersion":"2026-12-14-ON-BEHALF","thirdPartyConsent":true,"locationSource":"MANUAL_PIN","onBehalf":{"victimName":"ยาย"}}'), 100)$$,
  '22023', null, 'ต้องมีความสัมพันธ์');
select throws_ok(
  $$select * from public.create_sos_case('tf101a-badphone', pg_temp.payload(18.5745, 99.0087, '0810100001',
      pg_temp.behalf('12-34')), 100)$$,
  '22023', null, 'เบอร์ผู้ประสบภัยผิดรูปแบบไม่ได้');
select throws_ok(
  $$select * from public.create_sos_case('tf101a-area-self', pg_temp.payload(18.5745, 99.0087, '0810100001',
      '{"locationSource":"ADMIN_AREA","subdistrictCode":510101}'), 100)$$,
  '22023', null, 'ADMIN_AREA ใช้ได้เฉพาะแจ้งแทน');
select throws_ok(
  $$select * from public.create_sos_case('tf101a-sms', pg_temp.payload(18.5745, 99.0087, '0810100001',
      pg_temp.behalf(null) || '{"channel":"SMS","consentVersion":"SMS-2026-11-08"}'), 100)$$,
  '22023', null, 'ช่องทาง SMS แจ้งแทนไม่ได้');

-- ---------- 3. สร้างเคสแจ้งแทน (ปักหมุดเอง) ----------
select lives_ok(
  $$select * from public.create_sos_case('tf101a-pin', pg_temp.payload(18.5745, 99.0087, '0810100001',
      pg_temp.behalf('0810100091') || '{"accuracyM":5}'), 100, null,
      'b1010000-0000-0000-0000-000000000001')$$,
  'แจ้งแทนแบบปักหมุดเองสำเร็จ');
select ok((select reported_on_behalf and location_source = 'MANUAL_PIN' and accuracy_m is null
    and province = 'ลำพูน' from public.cases where idempotency_key = 'tf101a-pin'),
  'เคสเป็นเคสแจ้งแทน ปักเอง ไม่มีค่าความคลาดเคลื่อน และเติมจังหวัดจากหมุด');
select results_eq(
  $$select contact_role, is_primary, name, phone, phone_last4::text, relationship
    from public.case_contacts where case_id = pg_temp.case_id('tf101a-pin') order by is_primary desc$$,
  $$values ('REPORTER', true, 'ผู้แจ้ง TF-101A', '0810100001', '0001', null::text),
           ('VICTIM', false, 'ยายทองดี', '0810100091', '0091', 'หลาน')$$,
  'ผู้แจ้งเป็นแถวหลัก ผู้ประสบภัยเป็นแถวแยกพร้อมความสัมพันธ์');
select throws_ok(
  $$update public.case_contacts set is_primary = true
    where case_id = pg_temp.case_id('tf101a-pin') and contact_role = 'VICTIM'$$,
  '23514', null, 'ผู้ประสบภัยเป็นแถวหลักไม่ได้');

-- ไม่มีเบอร์ผู้ประสบภัย (ไม่บังคับ) · จุดห่างเคสแรก ~2 กม. และเบอร์ต่างกัน
select lives_ok(
  $$select * from public.create_sos_case('tf101a-nophone', pg_temp.payload(18.5925, 99.0087, '0810100002',
      pg_temp.behalf(null)), 100)$$,
  'แจ้งแทนโดยไม่มีเบอร์ผู้ประสบภัยได้');
select ok((select phone is null and phone_last4 is null from public.case_contacts
    where case_id = pg_temp.case_id('tf101a-nophone') and contact_role = 'VICTIM'),
  'แถวผู้ประสบภัยไม่มีเบอร์');

-- ---------- 4. ออฟไลน์: ส่งแค่ตำบล ----------
select lives_ok(
  $$select * from public.create_sos_case('tf101a-area', pg_temp.payload(13.75, 100.5, '0810100003',
      pg_temp.behalf(null) || '{"locationSource":"ADMIN_AREA","subdistrictCode":510101}'), 100)$$,
  'แจ้งแทนด้วยตำบลอย่างเดียวได้');
select ok((select location_source = 'ADMIN_AREA' and accuracy_m is null
    and ST_Contains(s.geom, ST_SetSRID(ST_MakePoint(c.lng, c.lat), 4326))
    from public.cases c, public.subdistricts s
    where c.idempotency_key = 'tf101a-area' and s.code = 510101),
  'พิกัดเป็นจุดในตำบลที่เลือก ไม่ใช่พิกัดที่เครื่องส่งมา');
select throws_ok(
  $$select * from public.create_sos_case('tf101a-area-bad', pg_temp.payload(18.5745, 99.0087, '0810100004',
      pg_temp.behalf(null) || '{"locationSource":"ADMIN_AREA","subdistrictCode":999999}'), 100)$$,
  '22023', null, 'รหัสตำบลที่ไม่มีจริงไม่ได้');

-- ---------- 5. เคสปกติไม่เปลี่ยน ----------
select lives_ok(
  $$select * from public.create_sos_case('tf101a-self', pg_temp.payload(18.6500, 99.0500, '0810100005',
      '{"locationSource":"GPS","accuracyM":15}'), 100)$$,
  'แจ้งเอง (ตัวฉันเอง) เหมือนเดิม');
select ok((select not reported_on_behalf and location_source = 'GPS' and accuracy_m = 15
    from public.cases where idempotency_key = 'tf101a-self'), 'เคสปกติไม่ใช่เคสแจ้งแทน');
select results_eq(
  $$select contact_role, is_primary from public.case_contacts where case_id = pg_temp.case_id('tf101a-self')$$,
  $$values ('REPORTER', true)$$, 'เคสปกติมีผู้ติดต่อแถวเดียว (ผู้แจ้ง)');

-- ---------- 6. เคสซ้ำ ----------
select is(pg_temp.dup_reason('tf101a-dup-victim', pg_temp.payload(18.7000, 99.1000, '0810100091', '{}')),
  'SAME_PHONE', 'ยายแจ้งเองด้วยเบอร์ตัวเอง (ไกลกัน) → ถามว่าเป็นเคสเดิมไหม');
select is(pg_temp.dup_reason('tf101a-dup-victim2', pg_temp.payload(18.7100, 99.1100, '0810100009',
    pg_temp.behalf('0810100091'))),
  'SAME_PHONE', 'ญาติอีกคนแจ้งแทนยายด้วยเบอร์ยายเดิม → ถามว่าเป็นเคสเดิมไหม');
-- ~200 ม. จากเคสแจ้งแทน คนละเบอร์
select is(pg_temp.dup_reason('tf101a-dup-near', pg_temp.payload(18.5763, 99.0087, '0810100006',
    pg_temp.behalf(null))),
  'NEARBY', 'เคสแจ้งแทนใกล้กัน ~200 ม. → ถาม (ระยะ 300 ม. เฉพาะแจ้งแทน)');
select is((select count(*)::int from public.cases where idempotency_key like 'tf101a-dup-%'), 0,
  'ระบบแค่ถาม ไม่รวม/ไม่สร้างเคสเอง');
-- ~200 ม. จากเคสปกติ คนละเบอร์ ทั้งคู่แจ้งเอง → ใช้ 50 ม. เดิม ไม่ถาม
select is(pg_temp.dup_reason('tf101a-self-near', pg_temp.payload(18.6518, 99.0500, '0810100007',
    '{"locationSource":"GPS","accuracyM":15}')),
  null, 'เคสปกติสองเคสห่าง ~200 ม. ไม่นับว่าซ้ำ (เกณฑ์เดิม 50 ม.)');
-- เคสตัวอย่างไม่นับ (TF-70)
insert into public.units(id, name, province, source)
values ('c1010000-0000-0000-0000-000000000009', 'TF101A หน่วยโชว์', 'ลำพูน', 'DEMO');
insert into public.cases(case_code, status, urgency, lat, lng, landmark, province, incident_type, is_demo,
  assigned_unit_id)
values ('TF101A-DEMO', 'NEW', 'YELLOW', 18.6100, 99.0300, 'เคสตัวอย่าง', 'ลำพูน', 'FLOOD', true,
  'c1010000-0000-0000-0000-000000000009');
select is(pg_temp.dup_reason('tf101a-near-demo', pg_temp.payload(18.6101, 99.0300, '0810100008',
    pg_temp.behalf(null))),
  null, 'แจ้งแทนใกล้เคสตัวอย่างไม่นับเป็นเคสซ้ำ');

-- ---------- 7. เห็น / ไม่เห็น ----------
set local role authenticated;
select pg_temp.as_user(1);
select is((select count(*)::int from public.case_contacts where case_id = pg_temp.case_id('tf101a-pin')), 2,
  'ผู้แจ้งที่ล็อกอินเห็นทั้งแถวตัวเองและแถวผู้ประสบภัยของเคสตัวเอง');
select pg_temp.as_user(5);
select is((select count(*)::int from public.case_contacts where case_id = pg_temp.case_id('tf101a-pin')), 0,
  'ผู้ใช้คนอื่นไม่เห็นผู้ติดต่อของเคสนี้');
select pg_temp.as_user(6);
select is((select count(*)::int from public.case_contacts where case_id = pg_temp.case_id('tf101a-pin')), 0,
  'กู้ภัยในจังหวัดอ่านตารางผู้ติดต่อตรงไม่ได้');
select throws_ok($$select public.reveal_case_contact(pg_temp.case_id('tf101a-pin'))$$, '42501', null,
  'กู้ภัยที่ยังไม่ได้รับเคสเปิดเบอร์ไม่ได้');
select pg_temp.as_user(3);
select throws_ok($$select public.reveal_case_contact(pg_temp.case_id('tf101a-pin'))$$, '42501', null,
  'กู้ภัยต่างจังหวัดเปิดเบอร์ไม่ได้');
select throws_ok($$select public.admin_reveal_case_contacts(pg_temp.case_id('tf101a-pin'))$$, '42501', null,
  'ไม่ใช่แอดมินเรียกตัวเปิดเบอร์ของแอดมินไม่ได้');
reset role;
set local role anon;
select throws_ok($$select count(*) from public.case_contacts$$, '42501', null,
  'ผู้ไม่ล็อกอินอ่านตารางผู้ติดต่อไม่ได้');
reset role;

-- กู้ภัยหน่วย A รับเคส แล้วเปิดเบอร์: ผู้ประสบภัยขึ้นก่อน
create temp table pin_ver as select version as v from public.cases where idempotency_key = 'tf101a-pin';
grant select on pin_ver to authenticated;
set local role authenticated;
select pg_temp.as_user(2);
select is(public.accept_case(pg_temp.case_id('tf101a-pin'), (select v from pin_ver)) ->> 'status', 'ACCEPTED',
  'กู้ภัยหน่วย A รับเคสแจ้งแทนได้');
create temp table revealed as select public.reveal_case_contact(pg_temp.case_id('tf101a-pin')) as r;
select is((select r ->> 'phone' || '|' || (r ->> 'role') || '|' || (r ->> 'relationship') from revealed),
  '0810100091|VICTIM|หลาน', 'คนรับเคสเปิดเบอร์: เบอร์ผู้ประสบภัยขึ้นก่อนพร้อมความสัมพันธ์');
select is((select jsonb_path_query_array(r -> 'contacts', '$[*].role') from revealed),
  '["VICTIM", "REPORTER"]'::jsonb, 'เห็นเบอร์ทั้งสองคน ผู้ประสบภัยก่อน ผู้แจ้งตามมา');
reset role;

-- เคสที่ไม่มีเบอร์ผู้ประสบภัย: ผู้แจ้งขึ้นก่อน (โทรหาคนที่รับสาย)
update public.cases set status = 'ACCEPTED', assigned_unit_id = 'c1010000-0000-0000-0000-000000000001',
  assigned_rescuer_id = 'b1010000-0000-0000-0000-000000000006', accepted_at = now()
where idempotency_key = 'tf101a-nophone';
set local role authenticated;
select pg_temp.as_user(6);
select is(public.reveal_case_contact(pg_temp.case_id('tf101a-nophone')) ->> 'role', 'REPORTER',
  'ไม่มีเบอร์ผู้ประสบภัย: แถวแรกเป็นผู้แจ้ง');
select pg_temp.as_user(4);
select is((select jsonb_path_query_array(public.admin_reveal_case_contacts(pg_temp.case_id('tf101a-pin')),
    '$[*].relationship')), '["หลาน", null]'::jsonb,
  'แอดมินเห็นผู้ติดต่อทั้งสองแถวพร้อมความสัมพันธ์');

-- รายการเคสของกู้ภัยมี reported_on_behalf
select pg_temp.as_user(6);
select results_eq(
  $$select case_code, reported_on_behalf from public.list_rescue_cases()
    where id in (pg_temp.case_id('tf101a-area'), pg_temp.case_id('tf101a-self')) order by reported_on_behalf$$,
  $$select case_code, reported_on_behalf from public.cases
    where idempotency_key in ('tf101a-area', 'tf101a-self') order by reported_on_behalf$$,
  'list_rescue_cases ส่ง reported_on_behalf (แจ้งแทน = true, ปกติ = false)');
select ok((select bool_and(reported_on_behalf) from public.list_rescue_cases()
    where id = pg_temp.case_id('tf101a-area')), 'เคสแจ้งแทนในรายการเป็น true');
reset role;

-- ---------- 8. ติดตาม/ยืนยันตัว ใช้เบอร์ผู้แจ้งเท่านั้น ----------
create temp table pin_case as select case_code, tracking_token from public.cases where idempotency_key = 'tf101a-pin';
select ok(public.get_case_tracking((select case_code from pin_case), '0001') is not null,
  'ติดตามด้วยรหัสเคส + 4 ตัวท้ายของผู้แจ้งได้');
select ok(public.get_case_tracking((select case_code from pin_case), '0091') is null,
  'ติดตามด้วย 4 ตัวท้ายของผู้ประสบภัยไม่ได้');
select ok(public.reporter_case_verified((select case_code from pin_case), (select tracking_token from pin_case),
    '0810100091', 'score_context', '{}'::jsonb, null) is null,
  'ยืนยันตัวเป็นผู้แจ้งด้วยเบอร์ผู้ประสบภัยไม่ได้');
select ok(public.reporter_case_verified((select case_code from pin_case), (select tracking_token from pin_case),
    '0810100001', 'score_context', '{}'::jsonb, null) is not null,
  'ยืนยันตัวด้วยเบอร์ผู้แจ้งได้ตามเดิม');

-- ---------- 9. ลบข้อมูลหลังปิดเคส 90 วัน (TF-44) ล้างแถวผู้ประสบภัยและความสัมพันธ์ ----------
insert into public.cases(id, case_code, status, urgency, lat, lng, landmark, province, incident_type,
  closed_at, reported_on_behalf)
values ('d1010000-0000-0000-0000-000000000001', 'TF101A-OLD', 'RESOLVED', 'YELLOW', 18.4, 99.0, 'เก่า',
  'ลำพูน', 'FLOOD', now() - interval '91 days', true);
insert into public.case_contacts(case_id, name, phone, phone_last4, is_primary, contact_role, relationship)
values ('d1010000-0000-0000-0000-000000000001', 'ญาติ', '0810100011', '0011', true, 'REPORTER', null),
       ('d1010000-0000-0000-0000-000000000001', 'ยาย', '0810100012', '0012', false, 'VICTIM', 'หลาน');
select lives_ok($$select public.purge_closed_case_pii()$$, 'ลบข้อมูลเคสเก่า');
select is((select count(*)::int from public.case_contacts
    where case_id = 'd1010000-0000-0000-0000-000000000001'
      and (name is not null or phone is not null or relationship is not null or redacted_at is null)), 0,
  'แถวผู้แจ้งและผู้ประสบภัยถูกล้างทั้งหมด รวมความสัมพันธ์');

select * from finish();
rollback;
