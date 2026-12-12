-- ============================================================================
-- TF-101D: แจ้งแทนฝั่งกู้ภัย/แอดมิน/ติดตาม + PROXY_CONFIRMED
--
--   1. cases.close_confirmation: เพิ่มค่า 'PROXY_CONFIRMED' แยกจาก 'REPORTER_CONFIRMED'
--   2. reporter_confirm_case(): เคสแจ้งแทนที่ญาติกดยืนยันปิด → 'PROXY_CONFIRMED'
--      (confirm_case_as_reporter ของ LINE session เรียกต่อมาที่นี่จึงรองรับทั้ง 2 ช่องทาง)
--      เคสแจ้งเองยังคงเป็น 'REPORTER_CONFIRMED' · ไม่ยืนยันเข้าคิวหัวหน้าเดิม (TF-58)
--   3. rls.unit_case_outcomes / unit_daily_stats / unit_monthly_stats:
--      เพิ่มคอลัมน์ proxy_confirmed แยกจาก helped (REPORTER_CONFIRMED) และ lead_closed
--   4. get_case_tracking(): คืน reportedOnBehalf และ victimRelationship
--      (ไม่คืนชื่อ/เบอร์ผู้ประสบภัยตาม PDPA)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. ขยาย CHECK constraint ของ cases.close_confirmation
-- ----------------------------------------------------------------------------
alter table public.cases drop constraint if exists cases_close_confirmation_check;
alter table public.cases
  add constraint cases_close_confirmation_check
  check (close_confirmation in ('REPORTER_CONFIRMED', 'PROXY_CONFIRMED', 'LEAD_UNCONFIRMED'));

-- ----------------------------------------------------------------------------
-- 2. reporter_confirm_case: แยก PROXY_CONFIRMED สำหรับเคสแจ้งแทน
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 3. ผลงานหน่วย: นับ PROXY_CONFIRMED แยกในคอลัมน์ proxy_confirmed (คง helped = REPORTER_CONFIRMED)
-- ----------------------------------------------------------------------------
create or replace view rls.unit_case_outcomes as
 select c.assigned_unit_id as unit_id,
    (c.resolved_at at time zone 'Asia/Bangkok'::text)::date as day,
    c.incident_type,
    (c.close_confirmation = 'REPORTER_CONFIRMED'::text)::integer as helped,
    (c.close_confirmation = 'LEAD_UNCONFIRMED'::text)::integer as lead_closed,
    0 as referred,
    0 as released,
    coalesce(c.rescued_count, (
      select (e.metadata ->> 'peopleHelped'::text)::integer as int4
      from public.case_events e
      where e.case_id = c.id
        and e.event_type = 'STATUS_CHANGED'::public.case_event_type
        and e.to_status = 'AWAITING_CONFIRMATION'::public.case_status
      order by e.created_at desc
      limit 1
    ), 0) as people_helped,
    (c.close_confirmation = 'PROXY_CONFIRMED'::text)::integer as proxy_confirmed
   from public.cases c
  where c.status = 'RESOLVED'::public.case_status
    and c.assigned_unit_id is not null
    and c.resolved_at is not null
    and c.close_confirmation in ('REPORTER_CONFIRMED'::text, 'PROXY_CONFIRMED'::text, 'LEAD_UNCONFIRMED'::text)
    and not exists (
      select 1
      from public.case_performance_reviews r
      where r.case_id = c.id and r.status <> 'APPROVED'::text
    )
union all
 select e.actor_unit_id as unit_id,
    (e.created_at at time zone 'Asia/Bangkok'::text)::date as day,
    c.incident_type,
    0 as helped,
    0 as lead_closed,
    0 as referred,
    1 as released,
    0 as people_helped,
    0 as proxy_confirmed
   from public.case_events e
     join public.cases c on c.id = e.case_id
  where e.event_type = 'RELEASED'::public.case_event_type and e.actor_unit_id is not null
union all
 select t.from_unit_id as unit_id,
    (t.decided_at at time zone 'Asia/Bangkok'::text)::date as day,
    c.incident_type,
    0 as helped,
    0 as lead_closed,
    1 as referred,
    0 as released,
    0 as people_helped,
    0 as proxy_confirmed
   from public.case_transfers t
     join public.cases c on c.id = t.case_id
  where t.status = 'accepted'::text;

revoke all on rls.unit_case_outcomes from public, anon, authenticated;

create or replace view public.unit_daily_stats as
  select o.unit_id, o.day, o.incident_type,
         sum(o.helped)::int as helped,
         sum(o.lead_closed)::int as lead_closed,
         sum(o.referred)::int as referred,
         sum(o.released)::int as released,
         sum(o.people_helped)::int as people_helped,
         sum(o.proxy_confirmed)::int as proxy_confirmed
  from rls.unit_case_outcomes o
  where rls.is_admin() or o.unit_id in (select rls.my_unit_ids())
  group by o.unit_id, o.day, o.incident_type;

create or replace view public.unit_monthly_stats as
  select d.unit_id, date_trunc('month', d.day)::date as month, d.incident_type,
         sum(d.helped)::int as helped,
         sum(d.lead_closed)::int as lead_closed,
         sum(d.referred)::int as referred,
         sum(d.released)::int as released,
         sum(d.people_helped)::int as people_helped,
         sum(d.proxy_confirmed)::int as proxy_confirmed
  from public.unit_daily_stats d
  group by d.unit_id, date_trunc('month', d.day), d.incident_type;

revoke all on public.unit_daily_stats, public.unit_monthly_stats from public, anon, authenticated;
grant select on public.unit_daily_stats, public.unit_monthly_stats to authenticated;

-- ----------------------------------------------------------------------------
-- 4. get_case_tracking: คืน reportedOnBehalf และ victimRelationship (ไม่คืนชื่อ/เบอร์ผู้ประสบภัย)
-- ----------------------------------------------------------------------------
create or replace function public.get_case_tracking(
  p_case_code text,
  p_phone_last4 text default null::text,
  p_tracking_token text default null::text,
  p_client_ip text default null::text
)
returns jsonb
language plpgsql
set search_path to 'public', 'extensions'
as $function$
declare
  c_window constant interval := interval '15 minutes';
  c_fail_limit constant integer := 10;

  v_bucket text;
  v_fails integer;
  v_oldest timestamptz;
  v_case public.cases%rowtype;
  v_unit public.units%rowtype;
  v_live boolean;
  v_team_location jsonb;
  v_victim_relationship text;
begin
  if p_tracking_token is null and p_client_ip is not null and btrim(p_client_ip) <> '' then
    v_bucket := 'track:' || encode(digest(btrim(p_client_ip), 'sha256'), 'hex');

    delete from public.sos_rate_limit_hits h
    where h.bucket = v_bucket and h.created_at < now() - c_window;

    select count(*), min(h.created_at) into v_fails, v_oldest
    from public.sos_rate_limit_hits h
    where h.bucket = v_bucket and h.created_at >= now() - c_window;

    if v_fails >= c_fail_limit then
      raise exception 'too many failed tracking lookups'
        using errcode = 'SOS29',
              hint = greatest(1, ceil(extract(epoch from (v_oldest + c_window - now()))))::text;
    end if;
  end if;

  select c.* into v_case
  from public.cases c
  where c.case_code = upper(btrim(p_case_code))
    and (
      (p_tracking_token is not null and c.tracking_token = p_tracking_token)
      or (
        p_phone_last4 is not null
        and exists (
          select 1 from public.case_contacts cc
          where cc.phone_last4 = p_phone_last4 and cc.contact_role = 'REPORTER' and (cc.case_id = c.id or exists (
            select 1 from rls.case_merged_contacts mc where mc.original_case_id = c.id and mc.contact_id = cc.id
          ))
        )
      )
    );

  if not found then
    if v_bucket is not null then
      insert into public.sos_rate_limit_hits (bucket) values (v_bucket);
    end if;
    return null;
  end if;

  if v_case.assigned_unit_id is not null then
    select * into v_unit from public.units u where u.id = v_case.assigned_unit_id;
  end if;

  if v_case.reported_on_behalf then
    select nullif(btrim(cc.relationship), '') into v_victim_relationship
    from public.case_contacts cc
    where (
        cc.case_id = v_case.id
        or exists (
          select 1 from rls.case_merged_contacts mc
          where mc.original_case_id = v_case.id and mc.contact_id = cc.id
        )
      )
      and cc.contact_role = 'VICTIM'
      and cc.redacted_at is null
    order by cc.created_at asc, cc.id asc
    limit 1;
  end if;

  v_live := v_case.status in ('EN_ROUTE', 'ON_SITE') and not v_case.is_demo;
  if v_live and v_case.assigned_rescuer_id is not null then
    select jsonb_build_object(
        'lat', r.lat,
        'lng', r.lng,
        'updatedAt', r.recorded_at,
        'distanceM', round(extensions.st_distance(r.location, v_case.location))::integer
      )
      into v_team_location
    from public.rescuer_locations r
    where r.user_id = v_case.assigned_rescuer_id
      and r.is_sharing
      and r.recorded_at > now() - interval '2 minutes';
  end if;

  return jsonb_build_object(
    'caseCode', v_case.case_code,
    'incidentType', v_case.incident_type,
    'trackingToken', v_case.tracking_token,
    'status', v_case.status,
    'createdAt', v_case.created_at,
    'lastStatusUpdatedAt', v_case.last_status_updated_at,
    'reportedOnBehalf', v_case.reported_on_behalf,
    'victimRelationship', v_victim_relationship,
    'area', jsonb_build_object(
      'province', v_case.province,
      'district', v_case.district,
      'subdistrict', v_case.subdistrict
    ),
    'team', case
      when v_unit.id is not null then
        jsonb_build_object('unitName', v_unit.name, 'contactPhone', v_unit.contact_phone)
      when v_case.assigned_rescuer_id is not null then
        jsonb_build_object('unitName', null, 'contactPhone', null)
    end,
    'scene', case when v_live then jsonb_build_object('lat', v_case.lat, 'lng', v_case.lng) end,
    'teamLocation', v_team_location,
    'transferPending', exists (
      select 1 from public.case_transfers t where t.case_id = v_case.id and t.status = 'pending'
    ),
    'timeline', coalesce((
      select jsonb_agg(
        jsonb_build_object('type', e.event_type, 'toStatus', e.to_status, 'at', e.created_at)
        order by e.created_at
      )
      from public.case_events e
      where e.case_id = v_case.id
    ), '[]'::jsonb)
  );
end;
$function$;
