-- ============================================================================
-- TF-101B: ผู้แจ้งแก้ข้อมูลเคสแจ้งแทนที่ตอบ "ไม่ทราบว่าออกเองได้ไหม" ได้โดยไม่ error
-- reporter_case(score_context) เดิมแปลง details.canSelfEvacuate เป็น boolean → "UNKNOWN" ทำให้ error 22P02
-- เนื้อหาคัดจากเวอร์ชันล่าสุด (TF-88) เปลี่ยนเฉพาะบรรทัดที่มีคอมเมนต์ TF-101B · คืน jsonb เหมือนเดิม สิทธิ์เดิมคงอยู่
-- ============================================================================

CREATE OR REPLACE FUNCTION public.reporter_case(p_case_code text, p_token text, p_action text DEFAULT 'read'::text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions'
AS $function$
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
      -- TF-101B: แจ้งแทนตอบ "ไม่ทราบ" เก็บเป็น "UNKNOWN" — ส่งต่อตามจริง (เดิม ::boolean แล้ว error) เคสอื่นได้ค่าเดิม
      'canSelfEvacuate', case when c.details ->> 'canSelfEvacuate' = 'UNKNOWN' then to_jsonb('UNKNOWN'::text)
        else to_jsonb(coalesce((c.details ->> 'canSelfEvacuate')::boolean, false)) end,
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
$function$;
