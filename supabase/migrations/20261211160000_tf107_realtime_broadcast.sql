-- ============================================================================
-- TF-107: Realtime Private Broadcast แยกช่องรายจังหวัด / รายหน่วย / แอดมิน
--   - เปลี่ยนจากการตรวจ RLS ต่อ subscription ใน postgres_changes (เธรดเดียว)
--     เป็นการตรวจ RLS ครั้งเดียวตอนเชื่อมต่อ private broadcast channel บน realtime.messages
--   - DB triggers ส่งเฉพาะสัญญาณเบา ({ "op": "INSERT"|"UPDATE"|"DELETE" }) ไม่มี PII
--     ไปยังช่อง:
--       rescue:admin
--       rescue:province:<province>
--       rescue:unit:<unit_id>
--   - คง public.cases และ public.rescuer_locations ใน supabase_realtime ตาม TF-27/TF-28
-- ============================================================================

-- 1. ฟังก์ชันตรวจสิทธิ์การฟังช่อง Broadcast ของฝั่งกู้ภัยและแอดมิน
create or replace function rls.can_subscribe_rescue_topic(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_topic is null then false
    when p_topic = 'rescue:admin' then rls.is_admin()
    when p_topic like 'rescue:province:%' then
      length(substr(p_topic, 17)) > 0
      and (
        rls.is_admin()
        or substr(p_topic, 17) in (select rls.my_provinces())
      )
    when p_topic like 'rescue:unit:%' then
      length(substr(p_topic, 13)) > 0
      and (
        rls.is_admin()
        or substr(p_topic, 13) in (select u::text from rls.my_unit_ids() as u)
      )
    else false
  end;
$$;

revoke all on function rls.can_subscribe_rescue_topic(text) from public, anon;
grant execute on function rls.can_subscribe_rescue_topic(text) to authenticated;

-- 2. RLS policy บน realtime.messages (RLS เปิดอยู่แล้วโดย Supabase — เพิ่มเฉพาะ SELECT สำหรับ authenticated, ไม่อนุญาต INSERT ปลอม)
drop policy if exists "rescue staff read authorized broadcast topics" on realtime.messages;
create policy "rescue staff read authorized broadcast topics"
  on realtime.messages
  for select
  to authenticated
  using (
    extension = 'broadcast'
    and ((select realtime.topic()) is null or topic = (select realtime.topic()))
    and rls.can_subscribe_rescue_topic(topic)
  );

-- 3. ฟังก์ชันช่วยส่งสัญญาณ Broadcast แบบ dedupe topic (SECURITY DEFINER เพื่อเรียก realtime.send ได้เสมอ)
create or replace function rls.emit_rescue_broadcast(
  p_topics text[],
  p_event text,
  p_op text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_topic text;
begin
  for v_topic in
    select distinct t
    from unnest(p_topics) as t
    where t is not null and btrim(t) <> ''
  loop
    perform realtime.send(jsonb_build_object('op', p_op), p_event, v_topic, true);
  end loop;
end;
$$;

revoke all on function rls.emit_rescue_broadcast(text[], text, text) from public, anon, authenticated;

-- 4. Trigger บน public.cases → ส่ง 'case_changed' (เคสตัวอย่าง is_demo ส่งเฉพาะแอดมิน)
create or replace function rls.broadcast_case_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_topics text[] := array['rescue:admin'];
  v_is_demo boolean;
  v_new_province text;
  v_old_province text;
  v_new_unit uuid;
  v_old_unit uuid;
begin
  if tg_op = 'DELETE' then
    v_is_demo := old.is_demo;
    v_old_province := old.province;
    v_old_unit := old.assigned_unit_id;
  elsif tg_op = 'INSERT' then
    v_is_demo := new.is_demo;
    v_new_province := new.province;
    v_new_unit := new.assigned_unit_id;
  else
    -- ข้ามการ broadcast เมื่ออัปเดตเคสที่ปิดไปแล้วโดยสถานะไม่เปลี่ยน (เช่น TF-44 purge PII ทีละ 100 เคส)
    if old.status in ('RESOLVED', 'CANCELLED', 'DUPLICATE', 'UNREACHABLE')
      and new.status = old.status
    then
      return null;
    end if;
    v_is_demo := new.is_demo and old.is_demo;
    v_new_province := new.province;
    v_old_province := old.province;
    v_new_unit := new.assigned_unit_id;
    v_old_unit := old.assigned_unit_id;
  end if;

  if not coalesce(v_is_demo, false) then
    if v_new_province is not null and btrim(v_new_province) <> '' then
      v_topics := array_append(v_topics, 'rescue:province:' || v_new_province);
    end if;
    if v_old_province is not null and btrim(v_old_province) <> '' then
      v_topics := array_append(v_topics, 'rescue:province:' || v_old_province);
    end if;
    if v_new_unit is not null then
      v_topics := array_append(v_topics, 'rescue:unit:' || v_new_unit::text);
    end if;
    if v_old_unit is not null then
      v_topics := array_append(v_topics, 'rescue:unit:' || v_old_unit::text);
    end if;
  end if;

  perform rls.emit_rescue_broadcast(v_topics, 'case_changed', tg_op);
  return null;
end;
$$;

revoke all on function rls.broadcast_case_change() from public, anon, authenticated;

drop trigger if exists trg_cases_realtime_broadcast on public.cases;
create trigger trg_cases_realtime_broadcast
  after insert or update or delete on public.cases
  for each row
  execute function rls.broadcast_case_change();

-- 5. Trigger บน public.case_transfers (TF-59 ส่งต่อเคสข้ามจังหวัด) → ส่ง 'case_changed' ให้หน่วยต้นทาง/ปลายทาง
create or replace function rls.broadcast_case_transfer_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_topics text[] := array['rescue:admin'];
begin
  if tg_op <> 'DELETE' then
    if new.from_unit_id is not null then
      v_topics := array_append(v_topics, 'rescue:unit:' || new.from_unit_id::text);
    end if;
    if new.to_unit_id is not null then
      v_topics := array_append(v_topics, 'rescue:unit:' || new.to_unit_id::text);
    end if;
  end if;
  if tg_op <> 'INSERT' then
    if old.from_unit_id is not null then
      v_topics := array_append(v_topics, 'rescue:unit:' || old.from_unit_id::text);
    end if;
    if old.to_unit_id is not null then
      v_topics := array_append(v_topics, 'rescue:unit:' || old.to_unit_id::text);
    end if;
  end if;

  perform rls.emit_rescue_broadcast(v_topics, 'case_changed', tg_op);
  return null;
end;
$$;

revoke all on function rls.broadcast_case_transfer_change() from public, anon, authenticated;

drop trigger if exists trg_case_transfers_realtime_broadcast on public.case_transfers;
create trigger trg_case_transfers_realtime_broadcast
  after insert or update or delete on public.case_transfers
  for each row
  execute function rls.broadcast_case_transfer_change();

-- 6. Trigger บน public.rescuer_locations (TF-28 ตำแหน่งทีมกู้ภัย) → ส่ง 'team_location_changed'
create or replace function rls.broadcast_rescuer_location_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_topics text[] := array['rescue:admin'];
  v_new_province text;
  v_old_province text;
begin
  if tg_op = 'DELETE' then
    v_old_province := old.province;
  elsif tg_op = 'INSERT' then
    v_new_province := new.province;
  else
    v_new_province := new.province;
    v_old_province := old.province;
  end if;

  if v_new_province is not null and btrim(v_new_province) <> '' then
    v_topics := array_append(v_topics, 'rescue:province:' || v_new_province);
  end if;
  if v_old_province is not null and btrim(v_old_province) <> '' then
    v_topics := array_append(v_topics, 'rescue:province:' || v_old_province);
  end if;

  perform rls.emit_rescue_broadcast(v_topics, 'team_location_changed', tg_op);
  return null;
end;
$$;

revoke all on function rls.broadcast_rescuer_location_change() from public, anon, authenticated;

drop trigger if exists trg_rescuer_locations_realtime_broadcast on public.rescuer_locations;
create trigger trg_rescuer_locations_realtime_broadcast
  after insert or update or delete on public.rescuer_locations
  for each row
  execute function rls.broadcast_rescuer_location_change();
