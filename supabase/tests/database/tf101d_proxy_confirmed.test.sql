-- TF-101D: PROXY_CONFIRMED, unit stats separation, and PDPA-safe proxy tracking

begin;
select plan(18);

-- ── Setup users, unit, and cases ──
insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('e1010000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'tf101d-lead@example.test', '{}', '{}', now(), now()),
  ('e1010000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'tf101d-rep@example.test', '{}', '{}', now(), now());

insert into public.users (id, auth_user_id, display_name, role, status, line_user_id) values
  ('e1010000-0000-4000-8000-000000000001', 'e1010000-0000-4000-8000-000000000001', 'TF101D Lead', 'UNIT_LEAD', 'ACTIVE', null),
  ('e1010000-0000-4000-8000-000000000002', 'e1010000-0000-4000-8000-000000000002', 'TF101D Reporter', 'USER', 'ACTIVE', 'U' || repeat('a', 32));

insert into public.units (id, name, province, lead_user_id, is_active) values
  ('e1010000-0000-4000-8000-000000000010', 'หน่วย TF-101D', 'กรุงเทพมหานคร', 'e1010000-0000-4000-8000-000000000001', true);

insert into public.unit_members (unit_id, user_id, role_in_unit, status) values
  ('e1010000-0000-4000-8000-000000000010', 'e1010000-0000-4000-8000-000000000001', 'LEAD', 'APPROVED');

-- 1. Self-reported case awaiting confirmation
insert into public.cases (
  id, case_code, tracking_token, status, urgency, incident_type,
  lat, lng, location, location_source, province, landmark,
  assigned_unit_id, assigned_rescuer_id, rescued_count, reported_on_behalf
) values
  (
    'e1010000-0000-4000-8000-000000000101', 'TF101D-SELF', repeat('a', 32),
    'AWAITING_CONFIRMATION', 'YELLOW', 'FLOOD',
    13.75, 100.50, extensions.st_setsrid(extensions.st_makepoint(100.50, 13.75), 4326)::extensions.geography,
    'GPS', 'กรุงเทพมหานคร', 'หน้าวัด',
    'e1010000-0000-4000-8000-000000000010', 'e1010000-0000-4000-8000-000000000001', 2, false
  ),
  -- 2. On-behalf case confirmed via secret token
  (
    'e1010000-0000-4000-8000-000000000102', 'TF101D-PROXY', repeat('b', 32),
    'AWAITING_CONFIRMATION', 'YELLOW', 'FLOOD',
    13.76, 100.51, extensions.st_setsrid(extensions.st_makepoint(100.51, 13.76), 4326)::extensions.geography,
    'ADMIN_AREA', 'กรุงเทพมหานคร', 'บ้านแม่',
    'e1010000-0000-4000-8000-000000000010', 'e1010000-0000-4000-8000-000000000001', 3, true
  ),
  -- 3. On-behalf case confirmed via LINE session (confirm_case_as_reporter)
  (
    'e1010000-0000-4000-8000-000000000103', 'TF101D-LINE', repeat('c', 32),
    'AWAITING_CONFIRMATION', 'RED', 'FLOOD',
    13.77, 100.52, extensions.st_setsrid(extensions.st_makepoint(100.52, 13.77), 4326)::extensions.geography,
    'MANUAL_PIN', 'กรุงเทพมหานคร', 'ปากซอย 5',
    'e1010000-0000-4000-8000-000000000010', 'e1010000-0000-4000-8000-000000000001', 1, true
  ),
  -- 4. On-behalf case rejected (NOT_RECEIVED -> lead alert queue)
  (
    'e1010000-0000-4000-8000-000000000104', 'TF101D-REJECT', repeat('d', 32),
    'AWAITING_CONFIRMATION', 'YELLOW', 'FLOOD',
    13.78, 100.53, extensions.st_setsrid(extensions.st_makepoint(100.53, 13.78), 4326)::extensions.geography,
    'MANUAL_PIN', 'กรุงเทพมหานคร', 'หลังตลาด',
    'e1010000-0000-4000-8000-000000000010', 'e1010000-0000-4000-8000-000000000001', 2, true
  );

update public.cases set reporter_user_id = 'e1010000-0000-4000-8000-000000000002'
where id = 'e1010000-0000-4000-8000-000000000103';

insert into public.case_contacts (case_id, name, phone, phone_last4, is_primary, contact_role, relationship) values
  ('e1010000-0000-4000-8000-000000000101', 'ผู้แจ้งเอง', '0810001111', '1111', true, 'REPORTER', null),
  ('e1010000-0000-4000-8000-000000000102', 'ญาติผู้แจ้ง', '0810002222', '2222', true, 'REPORTER', null),
  ('e1010000-0000-4000-8000-000000000102', 'ชื่อลับผู้ประสบภัย', '0899998888', '8888', false, 'VICTIM', 'แม่'),
  ('e1010000-0000-4000-8000-000000000103', 'ญาติไลน์', '0810003333', '3333', true, 'REPORTER', null),
  ('e1010000-0000-4000-8000-000000000103', 'ปู่ลับ', null, null, false, 'VICTIM', 'ปู่');

-- ── 1. get_case_tracking: คืน reportedOnBehalf + victimRelationship โดยไม่รั่วชื่อ/เบอร์ผู้ประสบภัย ──
select is(
  (public.get_case_tracking('TF101D-SELF', null, repeat('a', 32)) ->> 'reportedOnBehalf')::boolean,
  false,
  'get_case_tracking คืน reportedOnBehalf = false สำหรับเคสแจ้งเอง'
);
select is(
  public.get_case_tracking('TF101D-SELF', null, repeat('a', 32)) ->> 'victimRelationship',
  null,
  'get_case_tracking คืน victimRelationship = null สำหรับเคสแจ้งเอง'
);
select is(
  (public.get_case_tracking('TF101D-PROXY', null, repeat('b', 32)) ->> 'reportedOnBehalf')::boolean,
  true,
  'get_case_tracking คืน reportedOnBehalf = true สำหรับเคสแจ้งแทน'
);
select is(
  public.get_case_tracking('TF101D-PROXY', null, repeat('b', 32)) ->> 'victimRelationship',
  'แม่',
  'get_case_tracking คืน victimRelationship สำหรับเคสแจ้งแทน'
);
select ok(
  position('ชื่อลับผู้ประสบภัย' in public.get_case_tracking('TF101D-PROXY', null, repeat('b', 32))::text) = 0
  and position('0899998888' in public.get_case_tracking('TF101D-PROXY', null, repeat('b', 32))::text) = 0,
  'get_case_tracking ไม่รั่วชื่อหรือเบอร์ผู้ประสบภัย (PDPA)'
);

-- ── 2. CHECK constraint ยอมรับ PROXY_CONFIRMED และปฏิเสธค่ามั่ว ──
select throws_ok(
  $$update public.cases set close_confirmation = 'INVALID_VALUE' where id = 'e1010000-0000-4000-8000-000000000101'$$,
  '23514',
  null,
  'close_confirmation ปฏิเสธค่าที่ไม่รู้จัก'
);

-- ── 3. reporter_confirm_case: แจ้งเอง -> REPORTER_CONFIRMED · แจ้งแทน -> PROXY_CONFIRMED ──
select is(
  public.reporter_confirm_case('TF101D-SELF', public.confirmation_secret_for_case('TF101D-SELF'), 'CONFIRM') ->> 'status',
  'RESOLVED',
  'เคสแจ้งเองยืนยันปิดสำเร็จ'
);
select is(
  (select close_confirmation from public.cases where id = 'e1010000-0000-4000-8000-000000000101'),
  'REPORTER_CONFIRMED',
  'เคสแจ้งเองบันทึก REPORTER_CONFIRMED เหมือนเดิม'
);

select is(
  public.reporter_confirm_case('TF101D-PROXY', public.confirmation_secret_for_case('TF101D-PROXY'), 'CONFIRM') ->> 'status',
  'RESOLVED',
  'เคสแจ้งแทนยืนยันปิดผ่าน secret link สำเร็จ'
);
select is(
  (select close_confirmation from public.cases where id = 'e1010000-0000-4000-8000-000000000102'),
  'PROXY_CONFIRMED',
  'เคสแจ้งแทนบันทึก PROXY_CONFIRMED แยกจาก REPORTER_CONFIRMED'
);

-- ── 4. confirm_case_as_reporter (LINE session) สำหรับเคสแจ้งแทน -> PROXY_CONFIRMED ──
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1010000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is(
  public.confirm_case_as_reporter('TF101D-LINE', 'CONFIRM') ->> 'status',
  'RESOLVED',
  'เคสแจ้งแทนยืนยันผ่าน LINE session สำเร็จ'
);
reset role;
select is(
  (select close_confirmation from public.cases where id = 'e1010000-0000-4000-8000-000000000103'),
  'PROXY_CONFIRMED',
  'เคสแจ้งแทนยืนยันผ่าน LINE session บันทึก PROXY_CONFIRMED'
);

-- ── 5. เคสแจ้งแทนไม่ยืนยัน (NOT_RECEIVED) -> กลับ NEW + เข้าคิวหัวหน้า (case_lead_alerts) ──
select is(
  public.reporter_confirm_case('TF101D-REJECT', public.confirmation_secret_for_case('TF101D-REJECT'), 'NOT_RECEIVED') ->> 'status',
  'NEW',
  'เคสแจ้งแทนที่ญาติระบุยังไม่ได้รับความช่วยเหลือ กลับเป็น NEW'
);
select is(
  (select count(*)::int from public.case_lead_alerts where case_id = 'e1010000-0000-4000-8000-000000000104' and acknowledged_at is null),
  1,
  'เคสแจ้งแทนที่ไม่ยืนยันสร้างแจ้งเตือนเข้าคิวหัวหน้า (TF-58)'
);

-- ── 6. ผลงานหน่วย (unit_daily_stats & unit_monthly_stats): แยก proxy_confirmed ออกจาก helped ──
-- ผ่านด่าน performance review (ถ้าถูกสร้างจาก trigger ให้ approve หรือตรวจว่าผ่าน)
update public.case_performance_reviews set status = 'APPROVED'
where case_id in (
  'e1010000-0000-4000-8000-000000000101',
  'e1010000-0000-4000-8000-000000000102',
  'e1010000-0000-4000-8000-000000000103'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1010000-0000-4000-8000-000000000001","role":"authenticated"}', true);

select is(
  (select sum(helped)::int from public.unit_daily_stats where unit_id = 'e1010000-0000-4000-8000-000000000010'),
  1,
  'unit_daily_stats: helped นับเฉพาะ REPORTER_CONFIRMED (1 เคส)'
);
select is(
  (select sum(proxy_confirmed)::int from public.unit_daily_stats where unit_id = 'e1010000-0000-4000-8000-000000000010'),
  2,
  'unit_daily_stats: proxy_confirmed นับ PROXY_CONFIRMED แยก (2 เคส)'
);
select is(
  (select sum(proxy_confirmed)::int from public.unit_monthly_stats where unit_id = 'e1010000-0000-4000-8000-000000000010'),
  2,
  'unit_monthly_stats: proxy_confirmed รวมจาก unit_daily_stats ตรงกัน (2 เคส)'
);
select is(
  (select sum(people_helped)::int from public.unit_monthly_stats where unit_id = 'e1010000-0000-4000-8000-000000000010'),
  6,
  'unit_monthly_stats: people_helped รวมทั้ง REPORTER_CONFIRMED (2) และ PROXY_CONFIRMED (3+1)'
);

reset role;
select * from finish();
rollback;
