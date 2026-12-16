-- TF-101E: สวิตช์ฟีเจอร์ที่เปิดบน dev/uat (project namjaithai-dev — uat ใช้ฐานข้อมูลเดียวกับ dev)
-- รันโดย Deploy DB (scripts/ci/enable-dev-feature-flags.sh) หลังลง migration บน dev เท่านั้น — production ไม่มีขั้นนี้
-- รันซ้ำได้ (idempotent): เปลี่ยนเฉพาะแถวที่ยังไม่เปิด · ห้ามใส่คำสั่งอื่นนอกจาก update feature_flags
-- TF-111: เพิ่มสวิตช์ใหม่ใน key in (...) ของคำสั่งเดียวนี้ (ไม่เพิ่มคำสั่ง)
update public.feature_flags
set is_enabled = true, updated_at = now()
where key in ('REPORT_ON_BEHALF', 'REPORT_BYSTANDER') and is_enabled is distinct from true;
