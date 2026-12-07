-- ============================================================================
-- TF-83: pg_cron เรียก worker บน Vercel เฉพาะตอนมีงานพร้อมทำ
-- นับคำขอที่ pg_net เข้าคิวไว้ (net.http_request_queue) ก่อน/หลังเรียกตัวปลุก worker
-- รัน: npx supabase test db
-- ============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

-- เริ่มจากคิวว่าง (seed อาจมีเคสแดงค้างในคิวกระจาย) — rollback ตอนจบคืนค่าเดิม
delete from public.line_red_case_queue;
delete from public.case_line_notifications;
delete from public.member_line_notifications;
delete from rls.case_media_deletion_queue;
update public.line_delivery_state set paused_until = null where id;

select vault.create_secret('http://127.0.0.1:3000/api/notifications/line', 'line_worker_url');
select vault.create_secret('tf83-test-only-secret', 'line_worker_secret');
select vault.create_secret('http://127.0.0.1:3000/api/retention/media', 'retention_worker_url');
select vault.create_secret('tf83-test-only-secret', 'retention_worker_secret');

insert into auth.users(id) values ('a8300000-0000-0000-0000-000000000001');
insert into public.users(id, auth_user_id, display_name, role, status, line_user_id) values
  ('b8300000-0000-0000-0000-000000000001', 'a8300000-0000-0000-0000-000000000001', 'tf83', 'USER', 'ACTIVE',
   'U' || lpad('83', 32, '0'));
insert into public.cases(id, case_code, urgency, status, lat, lng, landmark, province, district, incident_type, reporter_user_id)
  values ('c8300000-0000-0000-0000-000000000001', 'TF83-G', 'GREEN', 'NEW', 13.41, 100.0, 'หน้าวัด',
    'สมุทรสงคราม', 'เมืองสมุทรสงคราม', 'FLOOD', 'b8300000-0000-0000-0000-000000000001');

-- เรียกตัวปลุกแล้วคืนจำนวนคำขอ HTTP ที่เพิ่มขึ้น
create function pg_temp.requests_after(p_call text) returns int language plpgsql as $$
declare v_before int;
begin
  select count(*) into v_before from net.http_request_queue;
  execute 'select ' || p_call;
  return (select count(*)::int from net.http_request_queue) - v_before;
end;
$$;

-- ---------- LINE worker ----------
select is(pg_temp.requests_after('public.run_line_worker()'), 0, 'คิวว่าง: ไม่เรียก Vercel');

insert into public.case_line_notifications(kind, case_id, user_id, next_attempt_at)
  values ('CLOSE_CONFIRM', 'c8300000-0000-0000-0000-000000000001', 'b8300000-0000-0000-0000-000000000001',
    now() + interval '4 minutes');
select is(public.line_worker_has_ready_work(), false, 'งานที่ยังติด backoff ยังไม่นับว่าพร้อมส่ง');
select is(pg_temp.requests_after('public.run_line_worker()'), 0, 'งานที่ยังติด backoff: ไม่เรียก Vercel');

update public.case_line_notifications set next_attempt_at = now() - interval '1 second',
  state = 'SENDING', lease_id = gen_random_uuid(), locked_until = now() + interval '2 minutes';
select is(pg_temp.requests_after('public.run_line_worker()'), 0, 'worker รอบก่อนยังถือ lease อยู่: ไม่เรียกซ้ำ');

update public.case_line_notifications set state = 'PENDING', lease_id = null, locked_until = null;
update public.line_delivery_state set paused_until = now() + interval '1 day' where id;
select is(pg_temp.requests_after('public.run_line_worker()'), 0, 'โควตา LINE หมด: ไม่เรียก Vercel');

update public.line_delivery_state set paused_until = null where id;
select is(public.line_worker_has_ready_work(), true, 'ถึงเวลาส่งแล้วนับว่าพร้อมส่ง');
select is(pg_temp.requests_after('public.run_line_worker()'), 1, 'มีงานพร้อมส่ง: เรียก Vercel 1 ครั้ง');
select is((select url from net.http_request_queue order by id desc limit 1),
  'http://127.0.0.1:3000/api/notifications/line', 'เรียกไปที่ URL ใน Vault');

update public.case_line_notifications set state = 'SENT', accepted_at = now();
select is(pg_temp.requests_after('public.run_line_worker()'), 0, 'ส่งครบแล้ว: ไม่เรียก Vercel');

insert into public.line_red_case_queue(case_id) values ('c8300000-0000-0000-0000-000000000001');
select is(pg_temp.requests_after('public.run_line_worker()'), 1, 'เคสแดงรอกระจาย: เรียก Vercel');
delete from public.line_red_case_queue;

-- ---------- TF-44 worker ลบรูป ----------
insert into rls.case_media_deletion_queue(case_id, storage_path, lease_id, locked_until)
  values ('c8300000-0000-0000-0000-000000000001', 'tf83/leased.jpg', gen_random_uuid(), now() + interval '2 minutes');
select is(pg_temp.requests_after('public.run_case_media_retention_worker()'), 0,
  'ไฟล์ที่ worker รอบก่อนถือ lease อยู่: ไม่เรียก Vercel ซ้ำ');
update rls.case_media_deletion_queue set lease_id = null, locked_until = null;
select is(pg_temp.requests_after('public.run_case_media_retention_worker()'), 1, 'มีไฟล์รอลบ: เรียก Vercel');

select * from finish();
rollback;
