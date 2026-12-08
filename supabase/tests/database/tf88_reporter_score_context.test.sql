-- ============================================================================
-- TF-88: score_context ส่งคำตอบเฉพาะประเภทเหตุ (details + sensitiveDetails) ให้ server คำนวณระดับ
-- - ผู้ใช้ทั่วไป (anon / authenticated) เรียก reporter_case / reporter_case_verified ตรงๆ ไม่ได้
-- - ผลของ read / update (ที่ส่งถึงเบราว์เซอร์ผ่าน /api/track/[code]/reporter) ไม่มี details ของเหตุ
-- ฝั่ง API: src/features/sos/__tests__/reporter-case.test.ts (ขอ score_context ไม่ได้ และไม่ส่งต่อ)
-- รัน: npx supabase test db
-- ============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(14);

-- ---------- สิทธิ์: เฉพาะ service_role ----------
select ok(not has_function_privilege('anon', 'public.reporter_case(text, text, text, jsonb)', 'execute'),
  'anon เรียก reporter_case ไม่ได้');
select ok(not has_function_privilege('authenticated', 'public.reporter_case(text, text, text, jsonb)', 'execute'),
  'authenticated เรียก reporter_case ไม่ได้');
select ok(has_function_privilege('service_role', 'public.reporter_case(text, text, text, jsonb)', 'execute'),
  'service_role เรียก reporter_case ได้');
select ok(not has_function_privilege('anon', 'public.reporter_case_verified(text, text, text, text, jsonb, text)', 'execute'),
  'anon เรียก reporter_case_verified ไม่ได้');
select ok(not has_function_privilege('authenticated', 'public.reporter_case_verified(text, text, text, text, jsonb, text)', 'execute'),
  'authenticated เรียก reporter_case_verified ไม่ได้');

-- ---------- เคสงูกัด: คำตอบทั่วไปอยู่ใน cases.details ข้อมูลสุขภาพอยู่ใน case_sensitive_details ----------
insert into public.cases(case_code, urgency, status, lat, lng, landmark, province, incident_type,
                         tracking_token, details, triage_reasons)
values ('TF88-A1', 'RED', 'NEW', 12.24, 102.51, 'หน้าวัด', 'ตราด', 'ANIMAL', md5('TF88-A1'),
        '{"animalType": "SNAKE", "isInsideHome": true, "canSelfEvacuate": true}', array['INCIDENT_CRITICAL']);
insert into public.case_sensitive_details(case_id, details)
select id, '{"hasBittenOrStung": true}' from public.cases where case_code = 'TF88-A1';
insert into public.case_people(case_id, adults, elderly, bedridden, children, pets)
select id, 1, 0, 0, 0, 0 from public.cases where case_code = 'TF88-A1';

-- เรียกตรงในฐานะผู้ใช้ทั่วไปแล้วโดนปฏิเสธ (ไม่ใช่แค่ไม่มีสิทธิ์บนกระดาษ)
set local role anon;
select throws_ok($$select public.reporter_case('TF88-A1', md5('TF88-A1'), 'score_context')$$,
  '42501', null, 'anon: เรียก score_context ตรงๆ ไม่ได้');
reset role;
set local role authenticated;
select throws_ok($$select public.reporter_case('TF88-A1', md5('TF88-A1'), 'score_context')$$,
  '42501', null, 'authenticated: เรียก score_context ตรงๆ ไม่ได้');
reset role;

-- ---------- score_context (service_role ฝั่ง server) ได้ details ครบ ----------
select is(public.reporter_case('TF88-A1', md5('TF88-A1'), 'score_context') -> 'details',
  '{"animalType": "SNAKE", "isInsideHome": true, "canSelfEvacuate": true}'::jsonb,
  'score_context คืน details ของเหตุ');
select is(public.reporter_case('TF88-A1', md5('TF88-A1'), 'score_context') -> 'sensitiveDetails',
  '{"hasBittenOrStung": true}'::jsonb,
  'score_context คืน sensitiveDetails');
select is(public.reporter_case('TF88-A1', md5('TF88-A1'), 'score_context') ->> 'hasInjured', 'false',
  'ช่องเดิมของ score_context ยังอยู่');

-- เคสไม่มีแถวข้อมูลสุขภาพ: sensitiveDetails เป็น {} ไม่ใช่ null
insert into public.cases(case_code, urgency, status, lat, lng, landmark, province, incident_type, tracking_token)
values ('TF88-B1', 'GREEN', 'NEW', 12.24, 102.51, 'หน้าวัด', 'ตราด', 'ROAD_ACCIDENT', md5('TF88-B1'));
select is(public.reporter_case('TF88-B1', md5('TF88-B1'), 'score_context') -> 'sensitiveDetails', '{}'::jsonb,
  'ไม่มีข้อมูลสุขภาพ: sensitiveDetails = {}');

-- ---------- ผลที่ส่งถึงเบราว์เซอร์ (read / update) ไม่มี details ของเหตุ ----------
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.reporter_case('TF88-A1', md5('TF88-A1'), 'read')) k),
  array['adults', 'bedridden', 'children', 'elderly', 'notes', 'pets', 'version', 'waterLevel'],
  'read คืนแค่ช่องที่ผู้แจ้งแก้ได้');
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.reporter_case('TF88-A1', md5('TF88-A1'), 'update',
    jsonb_build_object('version', (select version from public.cases where case_code = 'TF88-A1'),
      'previousUrgency', 'RED', 'urgency', 'RED', 'systemUrgency', 'RED', 'priorityScore', 100,
      'triageReasons', jsonb_build_array('INCIDENT_CRITICAL'),
      'adults', 2, 'elderly', 0, 'bedridden', 0, 'children', 0, 'pets', 0, 'notes', ''))) k),
  array['adults', 'bedridden', 'children', 'elderly', 'notes', 'pets', 'version', 'waterLevel'],
  'update คืนแค่ช่องที่ผู้แจ้งแก้ได้');
select is((select details from public.cases where case_code = 'TF88-A1'),
  '{"animalType": "SNAKE", "isInsideHome": true, "canSelfEvacuate": true}'::jsonb,
  'update ไม่แตะคำตอบเฉพาะประเภทเหตุ');

select * from finish();
rollback;
