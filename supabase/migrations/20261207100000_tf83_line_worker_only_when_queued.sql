-- ============================================================================
-- TF-83: ลด CPU บน Vercel — pg_cron เรียก worker บน Vercel เฉพาะตอนมีงานพร้อมทำ
--
-- เดิม tf34-line-worker ยิง net.http_post ไป /api/notifications/line ทุกนาทีแม้คิวว่าง
-- (1,440 ครั้ง/วัน) จน Vercel Hobby พัก deployment เพราะ Fluid Active CPU เกิน
-- ตอนนี้เช็กในฐานข้อมูลก่อน (ถูกมาก ไม่ออกนอกเครื่อง) ไม่มีงานก็จบเลย
--
-- เงื่อนไข "มีงานพร้อมส่ง" ลอกจากฟังก์ชัน claim ของแต่ละคิว ถ้าแก้ claim ต้องแก้ที่นี่ด้วย:
--   - ไม่อยู่ในช่วงโควตา LINE หมด (worker หยุดก่อน claim อะไรอยู่แล้ว)
--   - เคสแดงรอกระจาย (line_red_case_queue.processed_at ว่าง)
--   - case_line_notifications / member_line_notifications ที่ยังไม่ส่ง, ถึงเวลา backoff แล้ว,
--     lease ว่างหรือหมดอายุ และไม่ได้รอแถวก่อนหน้าของผู้รับคนเดิม
--   - RED_ALERT ที่ PENDING ถึงเวลาแล้ว และผู้รับไม่ได้เพิ่งได้ข้อความเคสแดงใน 5 นาที
-- after() หลังสร้างเคส (src/app/api/cases/route.ts) เรียก worker ตรง ไม่ผ่านฟังก์ชันนี้ จึงไม่ช้าลง
-- ============================================================================

create function public.line_worker_has_ready_work() returns boolean
language sql stable security definer set search_path = '' as $$
  select not public.is_line_delivery_paused() and (
    exists (select 1 from public.line_red_case_queue q where q.processed_at is null)
    or exists (
      select 1 from public.case_line_notifications n
      where n.kind <> 'RED_ALERT' and n.state in ('PENDING', 'SENDING') and n.next_attempt_at <= now()
        and (n.locked_until is null or n.locked_until < now())
        and not exists (select 1 from public.case_line_notifications prior
          where prior.case_id = n.case_id and prior.user_id = n.user_id and prior.kind <> 'RED_ALERT'
            and prior.seq < n.seq and prior.state in ('PENDING', 'SENDING'))
    )
    or exists (
      select 1 from public.case_line_notifications n
      where n.kind = 'RED_ALERT' and n.state = 'PENDING' and n.next_attempt_at <= now()
        and not exists (select 1 from public.case_line_notifications recent
          where recent.user_id = n.user_id and recent.kind = 'RED_ALERT'
            and recent.state in ('SENT', 'SKIPPED') and recent.accepted_at > now() - interval '5 minutes')
    )
    or exists (
      select 1 from public.member_line_notifications n
      where n.state in ('PENDING', 'SENDING') and n.next_attempt_at <= now()
        and (n.locked_until is null or n.locked_until < now())
        and not exists (select 1 from public.member_line_notifications prior
          where prior.unit_member_id = n.unit_member_id and prior.seq < n.seq
            and prior.state in ('PENDING', 'SENDING'))
    )
  )
$$;
revoke all on function public.line_worker_has_ready_work() from public, anon, authenticated;

create or replace function public.run_line_worker() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  if not public.line_worker_has_ready_work() then
    return;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'line_worker_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'line_worker_secret';
  if v_url is null or v_secret is null then
    return;
  end if;
  perform net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
    timeout_milliseconds := 30000
  );
end;
$$;
revoke all on function public.run_line_worker() from public, anon, authenticated;

-- TF-44 เช็กคิวอยู่แล้ว แต่ยังเรียกซ้ำระหว่างที่ worker รอบก่อนถือ lease (2 นาที) อยู่
-- ให้ข้ามแถวที่ lease ยังไม่หมดอายุ เหมือนเงื่อนไขใน claim_case_media_deletions
create or replace function public.run_case_media_retention_worker()
returns void language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  if not exists (select 1 from rls.case_media_deletion_queue
      where failed_at is null and (locked_until is null or locked_until < pg_catalog.now())) then
    return;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'retention_worker_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'retention_worker_secret';
  if v_url is null or v_secret is null then
    raise exception 'retention media worker is not configured';
  end if;
  perform net.http_post(url := v_url, body := '{}'::jsonb,
    headers := pg_catalog.jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
    timeout_milliseconds := 30000);
end;
$$;
revoke all on function public.run_case_media_retention_worker() from public, anon, authenticated;
