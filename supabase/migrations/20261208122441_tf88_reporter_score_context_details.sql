-- ============================================================================
-- TF-88: score_context ส่งคำตอบเฉพาะประเภทเหตุให้ computeTriage ด้วย
-- ผู้แจ้งแก้จำนวนคน/ระดับน้ำ → server คำนวณระดับใหม่จาก score_context
-- เดิมไม่มี details จึงเสียกติกาตามประเภทเหตุ (เช่น งูกัด รถชนติดค้าง) แดงตกเป็นเหลือง
-- เพิ่มแค่ 'details' (cases.details) และ 'sensitiveDetails' (case_sensitive_details.details)
-- ส่วนอื่นเหมือน TF-26 ทุกบรรทัด · พารามิเตอร์ไม่เปลี่ยน สิทธิ์เดิม (service_role เท่านั้น) คงอยู่
-- server ใช้ค่านี้คำนวณอย่างเดียว ไม่ส่งต่อถึงเบราว์เซอร์ (reporter-case.ts ตอบ 500 ถ้าได้ score_context กลับไป)
-- ============================================================================
-- TF-14 (แก้ใน TF-88: score_context เพิ่ม details + sensitiveDetails)
create or replace function public.reporter_case(
  p_case_code text, p_token text, p_action text default 'read', p_payload jsonb default '{}'
) returns jsonb language plpgsql set search_path = public, extensions as $$
declare
  c public.cases%rowtype;
  p public.case_people%rowtype;
  v_before jsonb;
  v_result jsonb;
  v_score integer;
  v_water public.water_level;
  v_from_status public.case_status;
begin
  select * into c from public.cases
    where case_code = upper(btrim(p_case_code)) and tracking_token = p_token
    for update;
  if not found then return null; end if;
  if p_action = 'score_context' then
    return jsonb_build_object(
      'urgency', c.urgency, 'createdAt', c.created_at, 'incidentType', c.incident_type,
      'canSelfEvacuate', coalesce((c.details ->> 'canSelfEvacuate')::boolean, false),
      'dangerSigns', coalesce((select details -> 'dangerSigns' from public.case_sensitive_details where case_id = c.id), '[]'::jsonb),
      'hasDisabled', coalesce((select (details ->> 'hasDisabled')::boolean from public.case_sensitive_details where case_id = c.id), false),
      'hasInjured', coalesce((select (details ->> 'hasInjured')::boolean from public.case_sensitive_details where case_id = c.id), false),
      'needs', coalesce((select jsonb_agg(need) from public.case_needs where case_id = c.id), '[]'::jsonb),
      'overridden', c.urgency_overridden_by is not null,
      'details', c.details,
      'sensitiveDetails', coalesce((select details from public.case_sensitive_details where case_id = c.id), '{}'::jsonb));
  end if;
  v_from_status := c.status;
  select * into p from public.case_people where case_id = c.id for update;
  v_before := jsonb_build_object('waterLevel', c.details ->> 'waterLevel', 'notes', coalesce(c.notes, ''),
    'adults', p.adults, 'elderly', p.elderly, 'bedridden', p.bedridden,
    'children', p.children, 'pets', p.pets, 'priorityScore', c.priority_score);
  if p_action <> 'read' then
    if c.status in ('RESOLVED', 'CANCELLED', 'DUPLICATE', 'UNREACHABLE') then
      raise exception 'case closed' using errcode = 'SOS40';
    end if;
    if (p_payload ->> 'version')::integer is distinct from c.version then
      raise exception 'version conflict' using errcode = 'SOS41';
    end if;
    if p_action = 'update' then
      v_water := (p_payload ->> 'waterLevel')::public.water_level;
      if p_payload ->> 'previousUrgency' is distinct from c.urgency::text then
        raise exception 'priority context changed' using errcode = 'SOS41';
      end if;
      v_score := (p_payload ->> 'priorityScore')::integer;
      if v_score is null then
        raise exception 'priority score is required';
      end if;
      update public.case_people set
        adults = (p_payload ->> 'adults')::integer,
        elderly = (p_payload ->> 'elderly')::integer,
        bedridden = (p_payload ->> 'bedridden')::integer,
        children = (p_payload ->> 'children')::integer,
        pets = (p_payload ->> 'pets')::integer
      where case_id = c.id returning * into p;
      update public.cases set details = case
        when v_water is null then c.details - 'waterLevel'
        else jsonb_set(c.details, '{waterLevel}', to_jsonb(v_water), true)
      end,
        notes = nullif(btrim(p_payload ->> 'notes'), ''), priority_score = v_score,
        urgency = case when c.urgency_overridden_by is not null then c.urgency else (p_payload ->> 'urgency')::public.urgency_level end,
        system_urgency = case when c.urgency_overridden_by is not null then (p_payload ->> 'systemUrgency')::public.urgency_level else c.system_urgency end,
        triage_reasons = array(select jsonb_array_elements_text(p_payload -> 'triageReasons')),
        version = version + 1 where id = c.id returning * into c;
    elsif p_action = 'cancel' then
      -- TF-26: ผู้แจ้งกดปลอดภัยแล้ว ปิดเคสได้ทุกสถานะที่ยังเปิด (ค่าอยู่แค่ใน transaction นี้)
      perform set_config('app.case_cancel_by_reporter', 'on', true);
      update public.cases set status = 'CANCELLED', closed_at = now(),
        last_status_updated_at = now(), version = version + 1
        where id = c.id returning * into c;
    else
      raise exception 'invalid action';
    end if;
  end if;
  v_result := jsonb_build_object('version', c.version, 'waterLevel', c.details ->> 'waterLevel',
    'notes', coalesce(c.notes, ''), 'adults', p.adults, 'elderly', p.elderly,
    'bedridden', p.bedridden, 'children', p.children, 'pets', p.pets);
  if p_action <> 'read' then
    insert into public.case_events(case_id, event_type, from_status, to_status, actor_role, metadata)
      values(c.id, (case when p_action = 'cancel' then 'CANCELLED' else 'REPORTER_UPDATED' end)::public.case_event_type,
        v_from_status, c.status, 'GUEST',
        jsonb_build_object('source', 'REPORTER_TRACKING', 'before', v_before,
          'after', v_result || jsonb_build_object('priorityScore', c.priority_score),
          'reason', case when p_action = 'cancel' then 'SAFE' end));
  end if;
  return v_result;
end;
$$;

-- create or replace คงสิทธิ์เดิม แต่ย้ำไว้ให้ชัด: เรียกได้เฉพาะ service_role (ผ่าน reporter_case_verified)
revoke all on function public.reporter_case(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.reporter_case(text, text, text, jsonb) to service_role;
