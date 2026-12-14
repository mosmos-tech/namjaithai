-- ============================================================================
-- TF-113: จุดสังเกต (cases.landmark) ไม่บังคับ — create_sos_case เก็บ null เมื่อไม่ส่งหรือว่าง
-- อัปเดตเคสเดิมโดยไม่ส่งจุดสังเกต = คงค่าเดิม · ช่องว่างล้วนลงตารางตรงยังไม่ได้ · purge ยังผ่าน constraint
-- รัน: npx supabase test db
-- ============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(13);

select is((select is_nullable from information_schema.columns
    where table_schema = 'public' and table_name = 'cases' and column_name = 'landmark'),
  'YES', 'cases.landmark รับ null ได้');

create function pg_temp.payload(lat double precision, phone text, extra jsonb) returns jsonb
language sql as $$
  select jsonb_build_object(
    'consent', true, 'healthConsent', true, 'consentVersion', '2026-11-06',
    'urgency', 'YELLOW', 'triageReasons', '["CANNOT_SELF_EVACUATE"]'::jsonb,
    'canSelfEvacuate', false, 'lat', lat, 'lng', 104.62,
    'phone', phone, 'name', 'ผู้แจ้ง TF-113', 'adults', 1, 'needs', '[]'::jsonb
  ) || extra
$$;

-- ---------- แจ้งเอง ----------
select lives_ok($$select * from public.create_sos_case('tf113-none',
    pg_temp.payload(17.40, '0811130001', '{}'), 100)$$, 'ไม่ส่งจุดสังเกต → สร้างเคสได้');
select is((select landmark from public.cases where idempotency_key = 'tf113-none'), null,
  'ไม่ส่งจุดสังเกต → เก็บ null');
select lives_ok($$select * from public.create_sos_case('tf113-blank',
    pg_temp.payload(17.41, '0811130002', '{"landmark":"   "}'), 100)$$, 'จุดสังเกตเป็นช่องว่างล้วน → สร้างได้');
select is((select landmark from public.cases where idempotency_key = 'tf113-blank'), null,
  'ช่องว่างล้วน → เก็บ null (ไม่ใช่ช่องว่าง)');
select lives_ok($$select * from public.create_sos_case('tf113-given',
    pg_temp.payload(17.42, '0811130003', '{"landmark":"  บ้านสีฟ้า  "}'), 100)$$, 'มีจุดสังเกต → สร้างได้');
select is((select landmark from public.cases where idempotency_key = 'tf113-given'), 'บ้านสีฟ้า',
  'มีจุดสังเกต → ตัดช่องว่างหัวท้ายแล้วเก็บ');

-- ---------- แจ้งแทนไม่ส่งจุดสังเกต ----------
update public.feature_flags set is_enabled = true where key = 'REPORT_ON_BEHALF';
select lives_ok($$select * from public.create_sos_case('tf113-behalf',
    pg_temp.payload(17.43, '0811130004', '{"consentVersion":"2026-12-14-ON-BEHALF","thirdPartyConsent":true,
      "locationSource":"MANUAL_PIN","onBehalf":{"victimName":"ยาย","relationship":"หลาน"}}'), 100)$$,
  'แจ้งแทนไม่ส่งจุดสังเกต → สร้างได้ (landmark null)');

-- ---------- อัปเดตเคสเดิม (เครื่องเดิม) โดยไม่ส่งจุดสังเกต = คงค่าเดิม ----------
create temp table given_case as
  select c.id, s.secret from public.cases c join rls.case_confirmation_secrets s on s.case_id = c.id
  where c.idempotency_key = 'tf113-given';
select lives_ok($$select * from public.create_sos_case('tf113-update',
    pg_temp.payload(17.42, '0811130003', jsonb_build_object('duplicateAction', 'UPDATE_EXISTING',
      'deviceConfirmationTokens', jsonb_build_array((select secret from given_case)))), 100)$$,
  'อัปเดตเคสเดิมจากเครื่องเดิมโดยไม่ส่งจุดสังเกต');
select is((select landmark from public.cases where id = (select id from given_case)), 'บ้านสีฟ้า',
  'อัปเดตโดยไม่ส่งจุดสังเกต → จุดสังเกตเดิมยังอยู่');

-- ---------- constraint เดิมยังกันช่องว่างล้วนที่ใส่ตรงลงตาราง ----------
select throws_ok(
  $$update public.cases set landmark = '   ' where idempotency_key = 'tf113-none'$$,
  '23514', null, 'ช่องว่างล้วนลงตารางตรงยังไม่ได้ (cases_landmark_check)');

-- ---------- ลบข้อมูลหลังปิดเคส 90 วัน (TF-44) กับเคสที่ไม่มีจุดสังเกต ----------
insert into public.cases(id, case_code, status, urgency, lat, lng, landmark, province, incident_type, closed_at)
values ('d1130000-0000-0000-0000-000000000001', 'TF113-OLD', 'RESOLVED', 'YELLOW', 17.5, 104.6, null,
  'อุดรธานี', 'FLOOD', now() - interval '91 days');
select lives_ok($$select public.purge_closed_case_pii()$$, 'purge เคสเก่าที่ไม่มีจุดสังเกตได้');
select is((select landmark from public.cases where id = 'd1130000-0000-0000-0000-000000000001'),
  '[ลบข้อมูลส่วนบุคคลแล้ว]', 'purge ตั้งค่าเดิม (ไม่ใช่ช่องว่าง) ผ่าน cases_landmark_check');

select * from finish();
rollback;
