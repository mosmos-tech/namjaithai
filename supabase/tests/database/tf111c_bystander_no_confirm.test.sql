-- TF-111C: ผู้พบเห็นเหตุยืนยันปิดเคสไม่ได้ (บังคับที่ reporter_confirm_case ไม่ใช่แค่ซ่อนปุ่ม)
-- เคสผู้พบเห็นรอ 24 ชม. แล้วเข้าคิวหัวหน้าหน่วยตาม TF-58 · เคสแจ้งเอง/แจ้งแทนทำงานเหมือนเดิม

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(16);

insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('e1110000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'tf111c-lead@example.test', '{}', '{}', now(), now()),
  ('e1110000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'tf111c-rep@example.test', '{}', '{}', now(), now());

insert into public.users (id, auth_user_id, display_name, role, status, line_user_id) values
  ('e1110000-0000-4000-8000-000000000001', 'e1110000-0000-4000-8000-000000000001', 'TF111C Lead', 'UNIT_LEAD', 'ACTIVE', null),
  ('e1110000-0000-4000-8000-000000000002', 'e1110000-0000-4000-8000-000000000002', 'TF111C Bystander', 'USER', 'ACTIVE', 'U' || repeat('b', 32));

insert into public.units (id, name, province, lead_user_id, is_active) values
  ('e1110000-0000-4000-8000-000000000010', 'หน่วย TF-111C', 'ลำพูน', 'e1110000-0000-4000-8000-000000000001', true);

insert into public.unit_members (unit_id, user_id, role_in_unit, status) values
  ('e1110000-0000-4000-8000-000000000010', 'e1110000-0000-4000-8000-000000000001', 'LEAD', 'APPROVED');

insert into public.cases (
  id, case_code, tracking_token, status, urgency, incident_type,
  lat, lng, location, location_source, province, landmark,
  assigned_unit_id, assigned_rescuer_id, rescued_count, reported_on_behalf, reported_by_bystander,
  last_status_updated_at
) values
  -- 1. ผู้พบเห็น ลิงก์ลับ
  ('e1110000-0000-4000-8000-000000000101', 'TF111C-BYS', repeat('a', 32), 'AWAITING_CONFIRMATION', 'RED', 'FIRE',
   18.57, 99.00, extensions.st_setsrid(extensions.st_makepoint(99.00, 18.57), 4326)::extensions.geography,
   'MANUAL_PIN', 'ลำพูน', null,
   'e1110000-0000-4000-8000-000000000010', 'e1110000-0000-4000-8000-000000000001', 0, false, true, now()),
  -- 2. ผู้พบเห็น LINE session
  ('e1110000-0000-4000-8000-000000000102', 'TF111C-BYSLINE', repeat('c', 32), 'AWAITING_CONFIRMATION', 'RED', 'FIRE',
   18.58, 99.01, extensions.st_setsrid(extensions.st_makepoint(99.01, 18.58), 4326)::extensions.geography,
   'GPS', 'ลำพูน', null,
   'e1110000-0000-4000-8000-000000000010', 'e1110000-0000-4000-8000-000000000001', 0, false, true, now()),
  -- 3. ผู้พบเห็น เกิน 24 ชม. → คิวหัวหน้า
  ('e1110000-0000-4000-8000-000000000103', 'TF111C-BYSOLD', repeat('d', 32), 'AWAITING_CONFIRMATION', 'YELLOW', 'FIRE',
   18.59, 99.02, extensions.st_setsrid(extensions.st_makepoint(99.02, 18.59), 4326)::extensions.geography,
   'GPS', 'ลำพูน', null,
   'e1110000-0000-4000-8000-000000000010', 'e1110000-0000-4000-8000-000000000001', 1, false, true, now() - interval '25 hours'),
  -- 4. แจ้งเอง (ต้องยังยืนยันได้)
  ('e1110000-0000-4000-8000-000000000104', 'TF111C-SELF', repeat('e', 32), 'AWAITING_CONFIRMATION', 'YELLOW', 'FLOOD',
   18.60, 99.03, extensions.st_setsrid(extensions.st_makepoint(99.03, 18.60), 4326)::extensions.geography,
   'GPS', 'ลำพูน', 'หน้าวัด',
   'e1110000-0000-4000-8000-000000000010', 'e1110000-0000-4000-8000-000000000001', 2, false, false, now()),
  -- 5. แจ้งแทน (ต้องยังได้ PROXY_CONFIRMED)
  ('e1110000-0000-4000-8000-000000000105', 'TF111C-PROXY', repeat('f', 32), 'AWAITING_CONFIRMATION', 'YELLOW', 'FLOOD',
   18.61, 99.04, extensions.st_setsrid(extensions.st_makepoint(99.04, 18.61), 4326)::extensions.geography,
   'MANUAL_PIN', 'ลำพูน', 'บ้านแม่',
   'e1110000-0000-4000-8000-000000000010', 'e1110000-0000-4000-8000-000000000001', 1, true, false, now());

update public.cases set reporter_user_id = 'e1110000-0000-4000-8000-000000000002'
where id = 'e1110000-0000-4000-8000-000000000102';

-- ── 1. ลิงก์ลับ: ผู้พบเห็นยืนยัน/ปฏิเสธไม่ได้ ──
select throws_ok(
  $$select public.reporter_confirm_case('TF111C-BYS', public.confirmation_secret_for_case('TF111C-BYS'), 'CONFIRM')$$,
  'SOS52', 'bystander cannot confirm case',
  'ผู้พบเห็นกด CONFIRM ผ่านลิงก์ลับ → ปฏิเสธ (SOS52)'
);
select throws_ok(
  $$select public.reporter_confirm_case('TF111C-BYS', public.confirmation_secret_for_case('TF111C-BYS'), 'NOT_RECEIVED')$$,
  'SOS52', 'bystander cannot confirm case',
  'ผู้พบเห็นกด NOT_RECEIVED ผ่านลิงก์ลับ → ปฏิเสธ (SOS52)'
);
select is(
  (select status::text from public.cases where id = 'e1110000-0000-4000-8000-000000000101'),
  'AWAITING_CONFIRMATION',
  'เคสผู้พบเห็นยังรอยืนยัน (ไม่ถูกปิด/เปิดใหม่)'
);
select is(
  (select close_confirmation from public.cases where id = 'e1110000-0000-4000-8000-000000000101'),
  null,
  'เคสผู้พบเห็นไม่มี close_confirmation'
);
select is(
  (select count(*)::int from public.case_events where case_id = 'e1110000-0000-4000-8000-000000000101' and actor_role = 'REPORTER'),
  0,
  'ไม่มี case_event จากผู้แจ้ง'
);
select is(
  (select count(*)::int from public.audit_logs where case_id = 'e1110000-0000-4000-8000-000000000101' and action = 'REPORTER_CONFIRMATION'),
  0,
  'ไม่มี audit REPORTER_CONFIRMATION'
);
select is(
  (select count(*)::int from public.case_lead_alerts where case_id = 'e1110000-0000-4000-8000-000000000101'),
  0,
  'ไม่มีแจ้งเตือน NOT_RECEIVED เข้าคิวหัวหน้า'
);
select throws_ok(
  $$select public.reporter_confirm_case('TF111C-BYS', 'wrong-token', 'CONFIRM')$$,
  '42501', null,
  'โทเคนผิดยังได้ 42501 เหมือนเดิม (ไม่บอกว่าเป็นเคสผู้พบเห็น)'
);

-- ── 2. LINE session (confirm_case_as_reporter เรียก reporter_confirm_case ต่อ) ──
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1110000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok(
  $$select public.confirm_case_as_reporter('TF111C-BYSLINE', 'CONFIRM')$$,
  'SOS52', 'bystander cannot confirm case',
  'ผู้พบเห็นยืนยันผ่าน LINE session → ปฏิเสธ (SOS52)'
);
reset role;
select is(
  (select status::text from public.cases where id = 'e1110000-0000-4000-8000-000000000102'),
  'AWAITING_CONFIRMATION',
  'เคสผู้พบเห็น (LINE) ยังรอยืนยัน'
);

-- ── 3. เกิน 24 ชม. → คิวหัวหน้า (TF-58) ปิดแบบ LEAD_UNCONFIRMED ได้ ──
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1110000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select ok(
  public.lead_confirmation_queue() @> '[{"case_code":"TF111C-BYSOLD","kind":"OVERDUE"}]'::jsonb,
  'เคสผู้พบเห็นเกิน 24 ชม. อยู่ในคิวหัวหน้าหน่วย'
);
select is(
  public.lead_confirm_unverified('e1110000-0000-4000-8000-000000000103') ->> 'status',
  'RESOLVED',
  'หัวหน้าหน่วยปิดเคสผู้พบเห็นได้'
);
reset role;
select is(
  (select close_confirmation from public.cases where id = 'e1110000-0000-4000-8000-000000000103'),
  'LEAD_UNCONFIRMED',
  'เคสผู้พบเห็นปิดเป็น LEAD_UNCONFIRMED'
);

-- ── 4. ของเดิมไม่เปลี่ยน ──
select is(
  public.reporter_confirm_case('TF111C-SELF', public.confirmation_secret_for_case('TF111C-SELF'), 'CONFIRM') ->> 'status',
  'RESOLVED',
  'เคสแจ้งเองยังยืนยันปิดได้'
);
select is(
  public.reporter_confirm_case('TF111C-PROXY', public.confirmation_secret_for_case('TF111C-PROXY'), 'CONFIRM') ->> 'status',
  'RESOLVED',
  'เคสแจ้งแทนยังยืนยันปิดได้'
);
select is(
  (select close_confirmation from public.cases where id = 'e1110000-0000-4000-8000-000000000105'),
  'PROXY_CONFIRMED',
  'เคสแจ้งแทนยังบันทึก PROXY_CONFIRMED'
);

select * from finish();
rollback;
