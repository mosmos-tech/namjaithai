import type { UserRole } from "@/lib/domain";

/**
 * TF-102: บอกว่าทำไมเห็นแค่บางเคส — กู้ภัย/หัวหน้าเห็นเคสในจังหวัดของหน่วยและเคสที่หน่วยรับอยู่ (RLS ของ cases)
 * ใช้ทั้งตอนให้และไม่ให้ตำแหน่ง เพราะรัศมี "ทั้งหมด" ก็ยังไม่เกินจังหวัดของหน่วย · แอดมินเห็นทุกจังหวัด จึงไม่แสดง
 */
export function UnitScopeNote({
  provinces,
  userRole,
}: {
  provinces: readonly string[];
  userRole: UserRole;
}) {
  if (userRole === "ADMIN" || provinces.length === 0) return null;
  return (
    <p data-testid="unit-scope" className="text-text-secondary text-base">
      เห็นเคสในจังหวัดของหน่วย: {provinces.join(", ")} และเคสที่หน่วยรับอยู่
    </p>
  );
}
