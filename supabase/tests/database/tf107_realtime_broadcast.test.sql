-- ============================================================================
-- TF-107: ตรวจสอบสิทธิ์ RLS บน realtime.messages และ DB trigger Broadcast
-- ทดสอบทั้งกรณีเห็นและไม่เห็น (ADMIN, RESCUER, UNIT_LEAD, ต่างจังหวัด, หมดอายุ/ระงับ,
-- หน่วยปิดใช้งาน, USER, anon, GUC shadowing) รวมถึงกัน INSERT ปลอม, กันเคสตัวอย่าง
-- (is_demo) รั่ว, ข้ามเคสปิดแล้ว (TF-44), และตรวจ payload ไม่มี PII
-- รัน: npx supabase test db supabase/tests/database/tf107_realtime_broadcast.test.sql
-- ============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(26);

-- ---------- ข้อมูลตั้งต้น ----------
insert into auth.users (id) values
  ('a1070000-0000-0000-0000-000000000001'), -- admin
  ('a1070000-0000-0000-0000-000000000002'), -- rescuer (สตูล)
  ('a1070000-0000-0000-0000-000000000003'), -- unit_lead (สตูล)
  ('a1070000-0000-0000-0000-000000000004'), -- rescuer (ตรัง)
  ('a1070000-0000-0000-0000-000000000005'), -- expired rescuer (สตูล)
  ('a1070000-0000-0000-0000-000000000006'), -- suspended rescuer (สตูล)
  ('a1070000-0000-0000-0000-000000000007'), -- reporter USER
  ('a1070000-0000-0000-0000-000000000008'); -- rescuer in inactive unit (สตูล)

insert into public.users (id, auth_user_id, line_user_id, display_name, role, status) values
  ('b1070000-0000-0000-0000-000000000001', 'a1070000-0000-0000-0000-000000000001', 'U107admin', 'admin', 'ADMIN', 'ACTIVE'),
  ('b1070000-0000-0000-0000-000000000002', 'a1070000-0000-0000-0000-000000000002', 'U107rescs', 'rescuer satun', 'RESCUER', 'ACTIVE'),
  ('b1070000-0000-0000-0000-000000000003', 'a1070000-0000-0000-0000-000000000003', 'U107leads', 'lead satun', 'UNIT_LEAD', 'ACTIVE'),
  ('b1070000-0000-0000-0000-000000000004', 'a1070000-0000-0000-0000-000000000004', 'U107resct', 'rescuer trang', 'RESCUER', 'ACTIVE'),
  ('b1070000-0000-0000-0000-000000000005', 'a1070000-0000-0000-0000-000000000005', 'U107exp',   'expired satun', 'RESCUER', 'ACTIVE'),
  ('b1070000-0000-0000-0000-000000000006', 'a1070000-0000-0000-0000-000000000006', 'U107susp',  'suspended satun', 'RESCUER', 'SUSPENDED'),
  ('b1070000-0000-0000-0000-000000000007', 'a1070000-0000-0000-0000-000000000007', 'U107user',  'reporter', 'USER', 'ACTIVE'),
  ('b1070000-0000-0000-0000-000000000008', 'a1070000-0000-0000-0000-000000000008', 'U107inact', 'inactive unit rescuer', 'RESCUER', 'ACTIVE');

insert into public.units (id, name, province, source, is_active) values
  ('c1070000-0000-0000-0000-000000000001', 'หน่วย สตูล TF107', 'สตูล', 'ADMIN', true),
  ('c1070000-0000-0000-0000-000000000002', 'หน่วย ตรัง TF107', 'ตรัง', 'ADMIN', true),
  ('c1070000-0000-0000-0000-000000000003', 'หน่วยตัวอย่าง สตูล TF107', 'สตูล', 'DEMO', true),
  ('c1070000-0000-0000-0000-000000000004', 'หน่วยปิดใช้งาน สตูล TF107', 'สตูล', 'ADMIN', false);

insert into public.unit_members (user_id, unit_id, role_in_unit, status, expires_at) values
  ('b1070000-0000-0000-0000-000000000002', 'c1070000-0000-0000-0000-000000000001', 'MEMBER', 'APPROVED', now() + interval '30 days'),
  ('b1070000-0000-0000-0000-000000000003', 'c1070000-0000-0000-0000-000000000001', 'LEAD',   'APPROVED', now() + interval '30 days'),
  ('b1070000-0000-0000-0000-000000000004', 'c1070000-0000-0000-0000-000000000002', 'MEMBER', 'APPROVED', now() + interval '30 days'),
  ('b1070000-0000-0000-0000-000000000005', 'c1070000-0000-0000-0000-000000000001', 'MEMBER', 'APPROVED', now() - interval '1 day'),
  ('b1070000-0000-0000-0000-000000000006', 'c1070000-0000-0000-0000-000000000001', 'MEMBER', 'APPROVED', now() + interval '30 days'),
  ('b1070000-0000-0000-0000-000000000008', 'c1070000-0000-0000-0000-000000000004', 'MEMBER', 'APPROVED', now() + interval '30 days');

-- ล้างข้อความทดสอบก่อนเริ่ม (อยู่ใน transaction เดียวที่จะ rollback)
delete from realtime.messages where topic like 'rescue:%';

-- ---------- 1. Trigger บน public.cases: INSERT เคสจริงในสตูล ----------
insert into public.cases (id, case_code, urgency, lat, lng, landmark, province, is_demo) values
  ('d1070000-0000-0000-0000-000000000001', 'TF107-SAT-01', 'RED', 6.62, 100.06, 'ข้อมูลลับจุดสังเกต', 'สตูล', false);

select is(
  (
    select string_agg(topic, ',' order by topic)
    from realtime.messages
    where event = 'case_changed' and private is true
  ),
  'rescue:admin,rescue:province:สตูล',
  '1. INSERT เคสจริงในสตูล ส่งสัญญาณ broadcast ไป rescue:admin และ rescue:province:สตูล'
);

select ok(
  not exists (
    select 1 from realtime.messages
    where event = 'case_changed'
      and (payload::text like '%ข้อมูลลับจุดสังเกต%' or payload::text like '%TF107-SAT-01%' or payload - 'id' - 'op' <> '{}'::jsonb)
  ),
  '2. Broadcast payload มีเฉพาะ id และ op (ไม่มีข้อมูลส่วนตัวหรือรายละเอียดเคส)'
);

-- ---------- 2. Trigger บน public.cases: is_demo = true ห้ามรั่วไปช่องกู้ภัย ----------
delete from realtime.messages where topic like 'rescue:%';
insert into public.cases (id, case_code, urgency, lat, lng, landmark, province, is_demo, assigned_unit_id) values
  ('d1070000-0000-0000-0000-000000000002', 'TF107-DEMO-01', 'YELLOW', 6.63, 100.07, 'demo', 'สตูล', true, 'c1070000-0000-0000-0000-000000000003');

select is(
  (select string_agg(topic, ',' order by topic) from realtime.messages where event = 'case_changed'),
  'rescue:admin',
  '3. เคสตัวอย่าง (is_demo = true) ส่งเฉพาะ rescue:admin ไม่รั่วเข้าช่องจังหวัดกู้ภัย'
);

-- ---------- 2b. Trigger บน public.cases: province เป็น NULL ไม่สร้างช่องจังหวัดว่าง ----------
delete from realtime.messages where topic like 'rescue:%';
insert into public.cases (id, case_code, urgency, lat, lng, landmark, province, is_demo) values
  ('d1070000-0000-0000-0000-000000000003', 'TF107-NULL-01', 'GREEN', 5.1, 97.1, 'no prov', null, false);

select is(
  (select string_agg(topic, ',' order by topic) from realtime.messages where event = 'case_changed'),
  'rescue:admin',
  '4. INSERT เคสที่ province เป็น NULL ส่งเฉพาะ rescue:admin (ไม่สร้างช่อง rescue:province: ว่าง)'
);

-- ---------- 2c. Trigger บน public.cases: UPDATE เคสที่ปิดแล้ว (เช่น TF-44 purge PII) ไม่ยิง broadcast ซ้ำ ----------
insert into public.cases (id, case_code, status, urgency, lat, lng, landmark, province, is_demo) values
  ('d1070000-0000-0000-0000-000000000004', 'TF107-CLOSED-01', 'RESOLVED', 'GREEN', 6.65, 100.09, 'closed', 'สตูล', false);
delete from realtime.messages where topic like 'rescue:%';
update public.cases set landmark = '[ลบตามนโยบายความเป็นส่วนตัว]' where id = 'd1070000-0000-0000-0000-000000000004';

select is(
  (select count(*)::int from realtime.messages where event = 'case_changed'),
  0,
  '5. UPDATE เคสที่ปิดแล้ว (RESOLVED คงเดิม เช่น TF-44 retention) ไม่ส่ง broadcast ให้จอกู้ภัย'
);

-- ---------- 3. Trigger บน public.cases: UPDATE เปลี่ยนจังหวัด + assigned_unit_id ----------
delete from realtime.messages where topic like 'rescue:%';
update public.cases
  set province = 'ตรัง',
      assigned_unit_id = 'c1070000-0000-0000-0000-000000000001'
  where id = 'd1070000-0000-0000-0000-000000000001';

select is(
  (select string_agg(topic, ',' order by topic) from realtime.messages where event = 'case_changed'),
  'rescue:admin,rescue:province:ตรัง,rescue:province:สตูล,rescue:unit:c1070000-0000-0000-0000-000000000001',
  '6. UPDATE เปลี่ยนจังหวัดและหน่วยรับผิดชอบ ส่งสัญญาณทั้งจังหวัดเก่า-ใหม่ และช่องหน่วย'
);

-- ---------- 4. Trigger บน public.case_transfers (TF-59 ส่งต่อข้ามจังหวัด) ----------
delete from realtime.messages where topic like 'rescue:%';
insert into public.case_transfers (
  case_id, from_unit_id, to_unit_id, requested_by, reason, missing_capabilities, expires_at
) values (
  'd1070000-0000-0000-0000-000000000001',
  'c1070000-0000-0000-0000-000000000001',
  'c1070000-0000-0000-0000-000000000002',
  'b1070000-0000-0000-0000-000000000003',
  'ขาดเรือ',
  array['BOAT']::text[],
  now() + interval '15 minutes'
);

select is(
  (select string_agg(topic, ',' order by topic) from realtime.messages where event = 'case_changed'),
  'rescue:admin,rescue:unit:c1070000-0000-0000-0000-000000000001,rescue:unit:c1070000-0000-0000-0000-000000000002',
  '7. INSERT case_transfers ส่งสัญญาณทั้งหน่วยต้นทาง หน่วยปลายทาง และแอดมิน'
);

-- ---------- 5. Trigger บน public.rescuer_locations (TF-28 INSERT และ DELETE) ----------
delete from realtime.messages where topic like 'rescue:%';
insert into public.rescuer_locations (user_id, unit_id, province, lat, lng, is_sharing, recorded_at) values
  ('b1070000-0000-0000-0000-000000000002', 'c1070000-0000-0000-0000-000000000001', 'สตูล', 6.62, 100.06, true, now());

select is(
  (select string_agg(topic, ',' order by topic) from realtime.messages where event = 'team_location_changed'),
  'rescue:admin,rescue:province:สตูล',
  '8. INSERT rescuer_locations ในสตูล ส่ง team_location_changed ไป rescue:admin และ rescue:province:สตูล เท่านั้น'
);

delete from realtime.messages where topic like 'rescue:%';
delete from public.rescuer_locations where user_id = 'b1070000-0000-0000-0000-000000000002';

select is(
  (select string_agg(topic, ',' order by topic) from realtime.messages where event = 'team_location_changed'),
  'rescue:admin,rescue:province:สตูล',
  '9. DELETE rescuer_locations ในสตูล ส่ง team_location_changed เพื่อให้หมุดหายทันที'
);

-- ---------- 6. เตรียมแถวทดสอบทุก topic สำหรับตรวจ RLS บน realtime.messages ----------
delete from realtime.messages where topic like 'rescue:%';
select realtime.send('{"op":"TEST"}'::jsonb, 'case_changed', 'rescue:admin', true);
select realtime.send('{"op":"TEST"}'::jsonb, 'case_changed', 'rescue:province:สตูล', true);
select realtime.send('{"op":"TEST"}'::jsonb, 'case_changed', 'rescue:province:ตรัง', true);
select realtime.send('{"op":"TEST"}'::jsonb, 'case_changed', 'rescue:unit:c1070000-0000-0000-0000-000000000001', true);
select realtime.send('{"op":"TEST"}'::jsonb, 'case_changed', 'rescue:unit:c1070000-0000-0000-0000-000000000002', true);

-- anon อ่านและ INSERT ไม่ได้
set local role anon;
select set_config('realtime.topic', '', true);
select is(
  (select count(*)::int from realtime.messages where topic like 'rescue:%'),
  0,
  '10. anon อ่านข้อความ broadcast ใน realtime.messages ไม่ได้เลย'
);
select throws_ok(
  $$
    insert into realtime.messages (topic, extension, event, payload, private)
    values ('rescue:province:สตูล', 'broadcast', 'case_changed', '{"op":"FAKE"}'::jsonb, true)
  $$,
  '42501',
  null,
  '11. anon ไม่สามารถ INSERT ปลอมข้อความลง realtime.messages ได้'
);

reset role;
set local role authenticated;

-- ADMIN เห็นทุกช่อง
select set_config('request.jwt.claims', '{"sub":"a1070000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select set_config('realtime.topic', '', true);
select is(
  (select count(*)::int from realtime.messages where topic like 'rescue:%'),
  5,
  '12. ADMIN เห็นข้อความ broadcast ทุกช่อง (admin + จังหวัด + หน่วย)'
);

-- RESCUER (สตูล) เห็นเฉพาะสตูล + หน่วยสตูล (ไม่เห็นตรัง/หน่วยตรัง/admin)
select set_config('request.jwt.claims', '{"sub":"a1070000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select set_config('realtime.topic', '', true);
select is(
  (select string_agg(topic, ',' order by topic) from realtime.messages where topic like 'rescue:%'),
  'rescue:province:สตูล,rescue:unit:c1070000-0000-0000-0000-000000000001',
  '13. RESCUER สตูล เห็นเฉพาะจังหวัดสตูลและหน่วยสตูล (ไม่เห็นตรังและแอดมิน)'
);

-- กัน GUC shadowing: เมื่อ realtime.topic ตั้งเป็นช่องที่อนุญาต ต้องยังเห็นเฉพาะแถวของ topic นั้น (ห้ามรั่วแถว admin/จังหวัดอื่น)
select set_config('realtime.topic', 'rescue:province:สตูล', true);
select is(
  (select string_agg(topic, ',' order by topic) from realtime.messages where topic like 'rescue:%'),
  'rescue:province:สตูล',
  '14. เมื่อ realtime.topic ถูกตั้งเป็น rescue:province:สตูล ต้องไม่รั่วแถวของ rescue:admin หรือจังหวัดอื่น'
);

select ok(
  rls.can_subscribe_rescue_topic(realtime.topic()),
  '15. RESCUER สตูล ผ่านสิทธิ์ join ช่อง rescue:province:สตูล'
);

select set_config('realtime.topic', 'rescue:province:ตรัง', true);
select ok(
  not rls.can_subscribe_rescue_topic(realtime.topic()),
  '16. RESCUER สตูล ถูกปฏิเสธ join ช่อง rescue:province:ตรัง'
);

select set_config('realtime.topic', 'rescue:province:สตูล%', true);
select ok(
  not rls.can_subscribe_rescue_topic(realtime.topic()),
  '17. กัน topic injection (rescue:province:สตูล%) ไม่ผ่านสิทธิ์'
);

select ok(
  not rls.can_subscribe_rescue_topic('rescue:province:')
  and not rls.can_subscribe_rescue_topic('rescue:unit:'),
  '18. topic ที่ suffix ว่าง (rescue:province: / rescue:unit:) ไม่ผ่านสิทธิ์'
);

-- UNIT_LEAD (สตูล) เห็นเฉพาะสตูล + หน่วยสตูล
select set_config('request.jwt.claims', '{"sub":"a1070000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select set_config('realtime.topic', '', true);
select is(
  (select string_agg(topic, ',' order by topic) from realtime.messages where topic like 'rescue:%'),
  'rescue:province:สตูล,rescue:unit:c1070000-0000-0000-0000-000000000001',
  '19. UNIT_LEAD สตูล เห็นเฉพาะจังหวัดสตูลและหน่วยสตูล'
);

-- สมาชิกหมดอายุ ไม่เห็นเลย
select set_config('request.jwt.claims', '{"sub":"a1070000-0000-0000-0000-000000000005","role":"authenticated"}', true);
select set_config('realtime.topic', '', true);
select is(
  (select count(*)::int from realtime.messages where topic like 'rescue:%'),
  0,
  '20. สมาชิกที่หมดอายุสิทธิ์แล้ว ไม่เห็นข้อความ broadcast ใดๆ'
);

-- บัญชีถูกระงับ (SUSPENDED) ไม่เห็นเลย
select set_config('request.jwt.claims', '{"sub":"a1070000-0000-0000-0000-000000000006","role":"authenticated"}', true);
select set_config('realtime.topic', '', true);
select is(
  (select count(*)::int from realtime.messages where topic like 'rescue:%'),
  0,
  '21. กู้ภัยที่ถูกระงับบัญชี ไม่เห็นข้อความ broadcast ใดๆ'
);

-- หน่วยปิดใช้งาน (is_active = false) ไม่เห็นเลย
select set_config('request.jwt.claims', '{"sub":"a1070000-0000-0000-0000-000000000008","role":"authenticated"}', true);
select set_config('realtime.topic', '', true);
select is(
  (select count(*)::int from realtime.messages where topic like 'rescue:%'),
  0,
  '22. กู้ภัยในหน่วยที่ปิดใช้งาน (is_active = false) ไม่เห็นข้อความ broadcast ใดๆ'
);

-- ผู้แจ้งทั่วไป (USER) ไม่เห็นเลย และ INSERT ปลอมไม่ได้
select set_config('request.jwt.claims', '{"sub":"a1070000-0000-0000-0000-000000000007","role":"authenticated"}', true);
select set_config('realtime.topic', '', true);
select is(
  (select count(*)::int from realtime.messages where topic like 'rescue:%'),
  0,
  '23. ผู้แจ้งทั่วไป (USER) ไม่เห็นข้อความ broadcast ใดๆ'
);
select throws_ok(
  $$
    insert into realtime.messages (topic, extension, event, payload, private)
    values ('rescue:province:สตูล', 'broadcast', 'case_changed', '{"op":"FAKE"}'::jsonb, true)
  $$,
  '42501',
  null,
  '24. USER ไม่สามารถ INSERT ปลอมข้อความ broadcast ลง realtime.messages ได้'
);

-- RESCUER ก็ INSERT ปลอมไม่ได้
select set_config('request.jwt.claims', '{"sub":"a1070000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok(
  $$
    insert into realtime.messages (topic, extension, event, payload, private)
    values ('rescue:province:สตูล', 'broadcast', 'case_changed', '{"op":"FAKE"}'::jsonb, true)
  $$,
  '42501',
  null,
  '25. RESCUER ไม่สามารถ INSERT ปลอมข้อความ broadcast ลง realtime.messages ได้'
);

-- ADMIN ก็ INSERT ปลอมผ่าน client ไม่ได้ (ส่งได้เฉพาะผ่าน DB trigger SECURITY DEFINER)
select set_config('request.jwt.claims', '{"sub":"a1070000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok(
  $$
    insert into realtime.messages (topic, extension, event, payload, private)
    values ('rescue:admin', 'broadcast', 'case_changed', '{"op":"FAKE"}'::jsonb, true)
  $$,
  '42501',
  null,
  '26. ADMIN ไม่สามารถ INSERT ปลอมผ่าน client ลง realtime.messages ได้'
);

select * from finish();
rollback;
