// TF-102: จำว่ากู้ภัยเปิดตัวกรอง "แสดงเฉพาะเหตุที่หน่วยช่วยได้" ไว้ไหม — ใช้ร่วมกันทั้งหน้ารายการเคสและแผนที่
// เก็บในเครื่องเท่านั้น (ค่าความชอบของคนดู ไม่ใช่สิทธิ์) · ยังไม่เคยเลือก/อ่านไม่ได้ = ปิด ไม่ซ่อนเคสใด
export const CAPABILITY_FILTER_STORAGE_KEY = "namjaithai:capability-filter-v1";

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "setItem">;

export function readCapabilityFilterPreference(
  storage: ReadableStorage | null | undefined,
): boolean {
  try {
    return storage?.getItem(CAPABILITY_FILTER_STORAGE_KEY) === "on";
  } catch {
    // โหมดส่วนตัว/บล็อกข้อมูลเว็บ: ใช้ค่าเริ่มต้น
    return false;
  }
}

export function writeCapabilityFilterPreference(
  storage: WritableStorage | null | undefined,
  enabled: boolean,
): void {
  try {
    storage?.setItem(CAPABILITY_FILTER_STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // เขียนไม่ได้ก็ยังใช้ค่าในหน้าที่เปิดอยู่ได้ แค่ไม่จำข้ามการโหลดหน้า
  }
}
