-- ============================================================================
-- TF-101B: score_context ส่ง canSelfEvacuate ตามจริง (true / false / "UNKNOWN") — เคสเดิมได้ค่าเดิม
-- เคสแจ้งแทนที่ตอบ "ไม่ทราบ" สร้างผ่าน create_sos_case จริง (เปิดสวิตช์ใน transaction นี้)
-- แล้วผู้แจ้งแก้ข้อมูลผ่าน reporter_case_verified ได้ไม่ error
-- รัน: npx supabase test db
-- ============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(15);

update public.feature_flags set is_enabled = true where key = 'REPORT_ON_BEHALF';

create function pg_temp.payload(lat double precision, phone text, extra jsonb) returns jsonb
language sql as $$
  select jsonb_build_object(
    'consent', true, 'healthConsent', true, 'consentVersion', '2026-11-06',
    'urgency', 'YELLOW', 'triageReasons', '["CANNOT_SELF_EVACUATE"]'::jsonb,
    'lat', lat, 'lng', 104.10, 'landmark', 'จุดทดสอบ TF-101B',
    'phone', phone, 'name', 'ผู้แจ้ง TF-101B', 'adults', 1, 'needs', '[]'::jsonb
  ) || extra
$$;
create function pg_temp.ctx(p_key text) returns jsonb language sql as $$
  select public.reporter_case(c.case_code, c.tracking_token, 'score_context')
  from public.cases c where c.idempotency_key = p_key
$$;

-- เคสเดิมแบบแจ้งเอง: ออกเองได้ / ไม่ได้
select lives_ok($$select * from public.create_sos_case('tf101b-yes',
    pg_temp.payload(15.79, '0810101001', '{"canSelfEvacuate":true}'), 100)$$, 'เคสแจ้งเอง ออกเองได้');
select lives_ok($$select * from public.create_sos_case('tf101b-no',
    pg_temp.payload(15.80, '0810101002', '{"canSelfEvacuate":false}'), 100)$$, 'เคสแจ้งเอง ออกเองไม่ได้');
-- เคสแจ้งแทน ตอบไม่ทราบ (สิ่งที่ create-case.ts ส่งมา)
select lives_ok($$select * from public.create_sos_case('tf101b-unknown',
    pg_temp.payload(15.81, '0810101003', jsonb_build_object(
      'canSelfEvacuate', 'UNKNOWN',
      'triageReasons', '["CANNOT_SELF_EVACUATE","ANSWER_UNKNOWN","WATER_LEVEL_UNKNOWN"]'::jsonb,
      'sensitive', '{"dangerSignsUnknown":true}'::jsonb,
      'locationSource', 'MANUAL_PIN',
      -- TF-101E: ความยินยอมบุคคลที่สามบังคับที่เซิร์ฟเวอร์
      'consentVersion', '2026-12-14-ON-BEHALF', 'thirdPartyConsent', true,
      'onBehalf', '{"victimName":"ยาย","relationship":"หลาน"}'::jsonb)), 100)$$,
  'เคสแจ้งแทนที่ตอบ ไม่ทราบ สร้างได้');
select is((select details ->> 'canSelfEvacuate' from public.cases where idempotency_key = 'tf101b-unknown'),
  'UNKNOWN', 'details เก็บ "UNKNOWN" ตามจริง');
-- เคสเก่าที่ไม่มีคีย์ canSelfEvacuate (ก่อน TF-55)
insert into public.cases(case_code, idempotency_key, urgency, status, lat, lng, landmark, province, incident_type)
values ('TF101B-OLD', 'tf101b-old', 'YELLOW', 'NEW', 15.82, 104.10, 'เคสเก่า', 'ยโสธร', 'FLOOD');

-- ---------- score_context: เคสเดิมได้ค่าเดิม ----------
select is(pg_temp.ctx('tf101b-yes') -> 'canSelfEvacuate', 'true'::jsonb, 'ออกเองได้ → true เหมือนเดิม');
select is(pg_temp.ctx('tf101b-no') -> 'canSelfEvacuate', 'false'::jsonb, 'ออกเองไม่ได้ → false เหมือนเดิม');
select is(pg_temp.ctx('tf101b-old') -> 'canSelfEvacuate', 'false'::jsonb, 'ไม่มีคีย์ → false เหมือนเดิม');
-- ---------- เคสแจ้งแทน ไม่ทราบ ----------
select lives_ok($$select pg_temp.ctx('tf101b-unknown')$$, 'score_context ของเคสที่ตอบ ไม่ทราบ ไม่ error');
select is(pg_temp.ctx('tf101b-unknown') -> 'canSelfEvacuate', '"UNKNOWN"'::jsonb,
  'score_context ส่ง "UNKNOWN" ตามจริง (server คิดเป็นออกเองไม่ได้)');
select is(pg_temp.ctx('tf101b-unknown') -> 'sensitiveDetails' -> 'dangerSignsUnknown', 'true'::jsonb,
  'score_context ส่ง dangerSignsUnknown ให้ server คำนวณซ้ำ');

-- ---------- ผู้แจ้งแก้ข้อมูลผ่าน reporter_case_verified (เส้นทางจริงของ reporter-case.ts) ----------
create temp table unknown_case as
  select case_code, tracking_token, version from public.cases where idempotency_key = 'tf101b-unknown';
select ok(public.reporter_case_verified((select case_code from unknown_case), (select tracking_token from unknown_case),
    '0810101003', 'score_context', '{}'::jsonb, null) ->> 'canSelfEvacuate' = 'UNKNOWN',
  'ผ่าน reporter_case_verified: score_context ไม่ error');
select is((public.reporter_case_verified((select case_code from unknown_case), (select tracking_token from unknown_case),
    '0810101003', 'update', jsonb_build_object(
      'version', (select version from unknown_case), 'previousUrgency', 'YELLOW',
      'waterLevel', 'WAIST_CHEST', 'notes', 'น้ำขึ้น', 'adults', 1, 'elderly', 0, 'bedridden', 0,
      'children', 0, 'pets', 0, 'urgency', 'RED', 'systemUrgency', 'RED',
      'triageReasons', '["WATER_CHEST_TRAPPED","ANSWER_UNKNOWN"]'::jsonb, 'priorityScore', 120),
    null) ->> 'version')::integer, (select version from unknown_case) + 1,
  'ผู้แจ้งแก้ข้อมูลเคสแจ้งแทนที่ตอบ ไม่ทราบ ได้ (ไม่ error)');
select is((select details ->> 'canSelfEvacuate' from public.cases where idempotency_key = 'tf101b-unknown'),
  'UNKNOWN', 'หลังแก้ข้อมูล details ยังเก็บ "UNKNOWN" (ไม่กลายเป็น false)');

-- ---------- สิทธิ์เดิมคงอยู่ (create or replace ไม่เปลี่ยน grant) ----------
select ok(not has_function_privilege('anon', 'public.reporter_case(text,text,text,jsonb)', 'execute'),
  'anon เรียก reporter_case ตรงไม่ได้');
select ok(not has_function_privilege('authenticated', 'public.reporter_case(text,text,text,jsonb)', 'execute'),
  'authenticated เรียก reporter_case ตรงไม่ได้');

select * from finish();
rollback;
