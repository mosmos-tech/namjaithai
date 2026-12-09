-- TF-73: ผู้เชี่ยวชาญตรวจเนื้อหาประเภทเหตุ 7 ประเภท (ไม่รวมน้ำท่วม) ก่อนเปิดใช้งาน
-- 1) incident_types.content_approved = เนื้อหาประเภทนี้ผ่านการตรวจของผู้เชี่ยวชาญแล้ว (บันทึกผลใน docs/incident-content-review.md)
--    แอดมินเปิดรับแจ้งได้เฉพาะประเภทที่ content_approved = true ส่วนประเภทที่ยังไม่ผ่านปิดอยู่และเปิดไม่ได้
-- 2) admin_manage('incident_type') เปลี่ยนจากล็อกทุกประเภทที่ไม่ใช่ FLOOD (TF-54) มาเช็ก content_approved แทน

alter table public.incident_types
  add column if not exists content_approved boolean not null default false;

comment on column public.incident_types.content_approved is
  'TF-73: เนื้อหาประเภทนี้ผ่านการตรวจของผู้เชี่ยวชาญแล้ว — แอดมินเปิดรับแจ้งได้เฉพาะประเภทที่ผ่าน';

-- น้ำท่วมใช้งานจริงมาตั้งแต่ต้น (เนื้อหาจาก ปภ./FEMA) คงเปิดได้เหมือนเดิม
update public.incident_types set content_approved = true where code = 'FLOOD';

create or replace function public.admin_manage(p_action text, p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := rls.current_user_id();
  v_unit uuid;
  v_user uuid;
  v_previous_leader uuid;
  v_previous text;
  v_status public.user_status;
  v_code text;
  v_enabled boolean;
  v_caps text[];
  v_lat double precision;
  v_lng double precision;
begin
  if not rls.is_admin() then raise exception 'admin required' using errcode = '42501'; end if;
  if p_action = 'create_unit' then
    if nullif(btrim(p_input->>'name'), '') is null or length(p_input->>'name') > 150
      or not exists (select 1 from public.provinces where name_th = p_input->>'province') then
      raise exception 'invalid unit' using errcode = '22023';
    end if;
    insert into public.units(name, province) values(btrim(p_input->>'name'), p_input->>'province') returning id into v_unit;
    insert into public.audit_logs(actor_user_id, action, target_type, target_id, metadata)
      values(v_actor, 'UNIT_CREATED', 'unit', v_unit, jsonb_build_object('name', btrim(p_input->>'name'), 'province', p_input->>'province'));
    if nullif(p_input->>'leaderId','') is not null then
      perform public.admin_manage('assign_leader', jsonb_build_object('unitId', v_unit, 'userId', p_input->>'leaderId'));
    end if;
    return jsonb_build_object('unitId', v_unit);
  elsif p_action = 'assign_leader' then
    v_unit := (p_input->>'unitId')::uuid; v_user := (p_input->>'userId')::uuid;
    if not exists (select 1 from public.units where id=v_unit and is_active)
      or not exists (select 1 from public.users where id=v_user and status='ACTIVE') then
      raise exception 'invalid unit or user' using errcode = '22023';
    end if;
    select lead_user_id into v_previous_leader from public.units where id=v_unit for update;
    update public.unit_members set role_in_unit='MEMBER'
      where unit_id=v_unit and role_in_unit='LEAD' and user_id <> v_user;
    update public.users u set role = case when exists (
      select 1 from public.unit_members m join public.units un on un.id=m.unit_id and un.is_active
      where m.user_id=u.id and m.status='APPROVED' and (m.expires_at is null or m.expires_at > now())
    ) then 'RESCUER'::public.user_role else 'USER'::public.user_role end
    where u.role='UNIT_LEAD' and u.id <> v_user
      and exists (select 1 from public.unit_members m where m.unit_id=v_unit and m.user_id=u.id)
      and not exists (select 1 from public.unit_members m join public.units un on un.id=m.unit_id and un.is_active
        where m.user_id=u.id and m.role_in_unit='LEAD' and m.status='APPROVED'
          and (m.expires_at is null or m.expires_at > now()));
    insert into public.unit_members(unit_id,user_id,role_in_unit,status,approved_by)
      values(v_unit,v_user,'LEAD','APPROVED',v_actor)
      on conflict(unit_id,user_id) do update set role_in_unit='LEAD', status='APPROVED', approved_by=v_actor;
    update public.users set role='UNIT_LEAD' where id=v_user and role <> 'ADMIN';
    update public.units set lead_user_id=v_user where id=v_unit;
    insert into public.audit_logs(actor_user_id,action,target_type,target_id,target_user_id,metadata)
      values(v_actor,'UNIT_LEADER_ASSIGNED','unit',v_unit,v_user,jsonb_build_object('previous_leader_id',v_previous_leader));
    return jsonb_build_object('unitId',v_unit,'userId',v_user);
  elsif p_action = 'user_status' then
    v_user := (p_input->>'userId')::uuid;
    if p_input->>'status' not in ('ACTIVE','SUSPENDED') then raise exception 'invalid status' using errcode='22023'; end if;
    v_status := (p_input->>'status')::public.user_status;
    if v_user = v_actor and v_status = 'SUSPENDED' then
      raise exception 'cannot suspend own account' using errcode = '42501';
    end if;
    select status::text into v_previous from public.users where id=v_user for update;
    if not found then raise exception 'user missing' using errcode='22023'; end if;
    update public.users set status=v_status where id=v_user;
    insert into public.audit_logs(actor_user_id,action,target_type,target_id,target_user_id,metadata)
      values(v_actor,'USER_STATUS_CHANGED','user',v_user,v_user,jsonb_build_object('from',v_previous,'to',v_status));
    return jsonb_build_object('userId',v_user,'status',v_status);
  elsif p_action = 'capabilities' then
    v_unit := (p_input->>'unitId')::uuid;
    if not exists (select 1 from public.units where id=v_unit and is_active) or jsonb_typeof(p_input->'capabilities') is distinct from 'array' then
      raise exception 'invalid unit or capabilities' using errcode='22023';
    end if;
    select coalesce(array_agg(distinct item), '{}') into v_caps from jsonb_array_elements_text(p_input->'capabilities') as item;
    if exists(select 1 from unnest(v_caps) c where c not in ('BOAT','EMS','FIRE_SUPPRESSION','EXTRICATION','WATER_RESCUE','ANIMAL_CAPTURE','EVACUATION')) then
      raise exception 'invalid capability' using errcode='22023';
    end if;
    delete from public.unit_capabilities where unit_id=v_unit;
    insert into public.unit_capabilities(unit_id,capability) select v_unit, unnest(v_caps);
    insert into public.audit_logs(actor_user_id,action,target_type,target_id,metadata)
      values(v_actor,'UNIT_CAPABILITIES_CHANGED','unit',v_unit,jsonb_build_object('capabilities',v_caps));
    return jsonb_build_object('unitId',v_unit,'capabilities',v_caps);
  elsif p_action = 'unit_location' then
    -- TF-59: พิกัดที่ตั้งหน่วย (lat/lng เป็น null = ล้าง กลับไปใช้จุดกลางอำเภอ/จังหวัด)
    v_unit := (p_input->>'unitId')::uuid;
    v_lat := (p_input->>'lat')::double precision;
    v_lng := (p_input->>'lng')::double precision;
    if not exists (select 1 from public.units where id = v_unit)
      or (v_lat is null) <> (v_lng is null)
      or (v_lat is not null and (v_lat not between 5 and 21 or v_lng not between 97 and 106)) then
      raise exception 'invalid unit location' using errcode = '22023';
    end if;
    update public.units
      set location = case when v_lat is null then null
        else extensions.st_setsrid(extensions.st_makepoint(v_lng, v_lat), 4326)::extensions.geography end
      where id = v_unit;
    insert into public.audit_logs(actor_user_id, action, target_type, target_id, metadata)
      values(v_actor, 'UNIT_LOCATION_CHANGED', 'unit', v_unit, jsonb_build_object('lat', v_lat, 'lng', v_lng));
    return jsonb_build_object('unitId', v_unit, 'lat', v_lat, 'lng', v_lng);
  elsif p_action = 'incident_type' then
    v_code := p_input->>'code';
    if jsonb_typeof(p_input->'enabled') is distinct from 'boolean' then raise exception 'invalid enabled flag' using errcode='22023'; end if;
    v_enabled := (p_input->>'enabled')::boolean;
    -- TF-73: เปิดได้เฉพาะประเภทที่เนื้อหาผ่านการตรวจของผู้เชี่ยวชาญแล้ว (ปิดได้ทุกประเภทเสมอ)
    if v_enabled and not exists (
      select 1 from public.incident_types t where t.code = v_code and t.content_approved
    ) then
      raise exception 'incident content not ready' using errcode = '22023';
    end if;
    update public.incident_types set is_enabled=v_enabled where code=v_code;
    if not found then raise exception 'invalid incident type' using errcode='22023'; end if;
    insert into public.audit_logs(actor_user_id,action,target_type,metadata)
      values(v_actor,'INCIDENT_TYPE_CHANGED','incident_type',jsonb_build_object('code',v_code,'enabled',v_enabled));
    return jsonb_build_object('code',v_code,'enabled',v_enabled);
  end if;
  raise exception 'invalid action' using errcode='22023';
end;
$function$;

-- 3) เปิดใช้งานประเภทที่ผ่านการตรวจ: รอผลจากผู้เชี่ยวชาญ (TF-73) — ยังไม่มีประเภทไหนผ่าน จึงยังไม่เปิดเพิ่ม
--    เมื่อได้ผลแล้วให้เพิ่ม: update public.incident_types set content_approved = true, is_enabled = true where code in (...);
