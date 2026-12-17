-- ============================================================================
-- TF-111C: ผู้พบเห็นเหตุยืนยันปิดเคสไม่ได้ — บังคับที่เซิร์ฟเวอร์ (พบตอนทำ TF-111A)
--   reporter_confirm_case(): คัดจาก 20261212100000_tf101d_proxy_confirmed แก้เฉพาะบรรทัดที่มีคอมเมนต์ TF-111C
--   เคส reported_by_bystander = true → ปฏิเสธทั้ง CONFIRM และ NOT_RECEIVED (errcode SOS52)
--   ผู้พบเห็นไม่ใช่ผู้ประสบภัย จึงยืนยันว่า "ได้รับความช่วยเหลือแล้ว" ไม่ได้
--   → เคสรอ timeout แล้วเข้าคิวหัวหน้าหน่วยตาม TF-58 เดิม
--   confirm_case_as_reporter (LINE session) เรียกต่อมาที่นี่ จึงปิดได้ทั้ง 2 ช่องทาง
--   ไม่แตะ: ผลงานหน่วย (rls.unit_case_outcomes / unit_daily_stats / unit_monthly_stats)
-- ============================================================================

create or replace function public.reporter_confirm_case(p_case_code text, p_token text, p_decision text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  item public.cases%rowtype;
  v_confirmation text;
begin
  if p_decision is null or p_decision not in ('CONFIRM','NOT_RECEIVED') or p_token is null then
    raise exception 'invalid request' using errcode = '22023';
  end if;
  select * into item from public.cases
  where case_code = upper(btrim(p_case_code))
    and exists (
      select 1 from rls.case_confirmation_secrets secret
      where secret.case_id = cases.id and secret.secret = p_token
    )
  for update;
  if not found then raise exception 'not found' using errcode = '42501'; end if;
  if item.reported_by_bystander then -- TF-111C
    raise exception 'bystander cannot confirm case' using errcode = 'SOS52'; -- TF-111C
  end if; -- TF-111C
  if item.status <> 'AWAITING_CONFIRMATION' then return jsonb_build_object('status','STALE'); end if;

  if p_decision = 'CONFIRM' then
    v_confirmation := case when item.reported_on_behalf then 'PROXY_CONFIRMED' else 'REPORTER_CONFIRMED' end;
    perform set_config('app.case_close_by_lead', 'on', true);
    update public.cases
    set status = 'RESOLVED',
        close_confirmation = v_confirmation,
        resolved_at = now(),
        closed_at = now(),
        last_status_updated_at = now(),
        version = version + 1
    where id = item.id;
  else
    perform set_config('app.reporter_reopen', 'on', true);
    update public.cases
    set status = 'NEW',
        assigned_rescuer_id = null,
        assigned_unit_id = case when item.is_demo then item.assigned_unit_id else null end,
        accepted_at = null,
        last_status_updated_at = now(),
        version = version + 1
    where id = item.id;
    if item.assigned_unit_id is not null then
      insert into public.case_lead_alerts(case_id, unit_id) values(item.id, item.assigned_unit_id);
    end if;
  end if;

  insert into public.case_events(case_id, event_type, from_status, to_status, actor_user_id, actor_role, actor_unit_id, note)
  values(
    item.id,
    'STATUS_CHANGED',
    item.status,
    case when p_decision = 'CONFIRM' then 'RESOLVED'::public.case_status else 'NEW'::public.case_status end,
    rls.current_user_id(),
    'REPORTER',
    item.assigned_unit_id,
    case
      when p_decision = 'CONFIRM' and item.reported_on_behalf then 'ผู้แจ้งแทนยืนยันว่าได้รับความช่วยเหลือ'
      when p_decision = 'CONFIRM' then 'ผู้แจ้งยืนยันว่าได้รับความช่วยเหลือ'
      when item.reported_on_behalf then 'ผู้แจ้งแทนระบุว่ายังไม่ได้รับความช่วยเหลือ'
      else 'ผู้แจ้งระบุว่ายังไม่ได้รับความช่วยเหลือ'
    end
  );

  insert into public.audit_logs(actor_user_id, action, target_type, target_id, case_id, metadata)
  values(
    rls.current_user_id(),
    'REPORTER_CONFIRMATION',
    'case',
    item.id,
    item.id,
    case
      when p_decision = 'CONFIRM' then jsonb_build_object('decision', p_decision, 'confirmation', v_confirmation)
      else jsonb_build_object('decision', p_decision)
    end
  );

  return jsonb_build_object('status', case when p_decision = 'CONFIRM' then 'RESOLVED' else 'NEW' end);
end $$;

revoke all on function public.reporter_confirm_case(text, text, text) from public, anon, authenticated;
grant execute on function public.reporter_confirm_case(text, text, text) to service_role;
