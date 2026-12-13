-- ============================================================================
-- TF-101E: แจ้งแทนต้องยินยอมให้ข้อมูลบุคคลที่สาม และบันทึกฉบับยินยอมแยก ('2026-12-14-ON-BEHALF')
-- แจ้งเองยังใช้ '2026-11-06' · สวิตช์ REPORT_ON_BEHALF หลัง migration ทั้งหมดยังปิด (production ปิด)
-- รัน: npx supabase test db
-- ============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(9);

-- ---------- สวิตช์: migration ไม่เปิดเอง (dev เปิดผ่าน Deploy DB เท่านั้น) ----------
select is((select is_enabled from public.feature_flags where key = 'REPORT_ON_BEHALF'), false,
  'หลัง migration ทั้งหมด สวิตช์แจ้งแทนยังปิด (production ปิด)');

update public.feature_flags set is_enabled = true where key = 'REPORT_ON_BEHALF';

create function pg_temp.payload(lat double precision, phone text, extra jsonb) returns jsonb
language sql as $$
  select jsonb_build_object(
    'consent', true, 'healthConsent', true,
    'urgency', 'YELLOW', 'triageReasons', '["CANNOT_SELF_EVACUATE"]'::jsonb,
    'canSelfEvacuate', false, 'lat', lat, 'lng', 102.55, 'landmark', 'จุดทดสอบ TF-101E',
    'phone', phone, 'name', 'ผู้แจ้ง TF-101E', 'adults', 1, 'needs', '[]'::jsonb
  ) || extra
$$;
create function pg_temp.behalf(extra jsonb) returns jsonb language sql as $$
  select jsonb_build_object('locationSource', 'MANUAL_PIN',
    'onBehalf', '{"victimName":"ยาย","relationship":"หลาน"}'::jsonb) || extra
$$;

-- ---------- แจ้งแทน ----------
select throws_ok(
  $$select * from public.create_sos_case('tf101e-no-third', pg_temp.payload(12.61, '0810110001',
      pg_temp.behalf('{"consentVersion":"2026-12-14-ON-BEHALF"}')), 100)$$,
  '22023', null, 'แจ้งแทนไม่มี thirdPartyConsent → ไม่ผ่าน');
select throws_ok(
  $$select * from public.create_sos_case('tf101e-third-false', pg_temp.payload(12.62, '0810110002',
      pg_temp.behalf('{"consentVersion":"2026-12-14-ON-BEHALF","thirdPartyConsent":false}')), 100)$$,
  '22023', null, 'แจ้งแทน thirdPartyConsent = false → ไม่ผ่าน');
select throws_ok(
  $$select * from public.create_sos_case('tf101e-old-version', pg_temp.payload(12.63, '0810110003',
      pg_temp.behalf('{"consentVersion":"2026-11-06","thirdPartyConsent":true}')), 100)$$,
  '22023', null, 'แจ้งแทนด้วยฉบับยินยอมเดิม (2026-11-06) → ไม่ผ่าน');
select lives_ok(
  $$select * from public.create_sos_case('tf101e-ok', pg_temp.payload(12.64, '0810110004',
      pg_temp.behalf('{"consentVersion":"2026-12-14-ON-BEHALF","thirdPartyConsent":true}')), 100)$$,
  'แจ้งแทนครบ (ยินยอมบุคคลที่สาม + ฉบับแจ้งแทน) → สร้างได้');
select is((select consent_version from public.cases where idempotency_key = 'tf101e-ok'),
  '2026-12-14-ON-BEHALF', 'เคสแจ้งแทนบันทึกฉบับยินยอมแจ้งแทน');

-- ---------- แจ้งเอง ----------
select throws_ok(
  $$select * from public.create_sos_case('tf101e-self-new', pg_temp.payload(12.65, '0810110005',
      '{"consentVersion":"2026-12-14-ON-BEHALF"}'), 100)$$,
  '22023', null, 'แจ้งเองใช้ฉบับแจ้งแทน → ไม่ผ่าน');
select lives_ok(
  $$select * from public.create_sos_case('tf101e-self-old', pg_temp.payload(12.66, '0810110006',
      '{"consentVersion":"2026-11-06"}'), 100)$$,
  'แจ้งเองด้วยฉบับเดิม → สร้างได้เหมือนเดิม');
select is((select consent_version from public.cases where idempotency_key = 'tf101e-self-old'),
  '2026-11-06', 'เคสแจ้งเองยังบันทึกฉบับเดิม');

select * from finish();
rollback;
