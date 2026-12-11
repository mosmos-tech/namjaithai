import { isMembershipActive, UnitCapability } from "@/lib/domain";
import { createClient } from "@/lib/supabase/server";

const known = new Set<string>(Object.values(UnitCapability));

type Db = Awaited<ReturnType<typeof createClient>>;

/** หน่วยที่ผู้ใช้สังกัดอยู่ (สมาชิกที่อนุมัติแล้วและยังไม่หมดอายุ) */
async function myActiveUnits(db: Db, userId: string) {
  const { data: memberships, error } = await db
    .from("unit_members")
    .select("unit_id, status, expires_at, unit:units!inner(is_active, province)")
    .eq("user_id", userId);
  if (error) throw error;

  return (memberships ?? []).flatMap((m) => {
    const unitObj = Array.isArray(m.unit) ? m.unit[0] : m.unit;
    const active = isMembershipActive({
      status: m.status,
      expiresAt: m.expires_at,
      unitIsActive: unitObj ? Boolean(unitObj.is_active) : undefined,
    });
    return active
      ? [{ id: m.unit_id as string, province: (unitObj?.province ?? null) as string | null }]
      : [];
  });
}

/**
 * ความสามารถรวมของหน่วยที่ผู้ใช้สังกัดอยู่
 * ใช้กับตัวกรองบนรายการเคส (TF-23 + TF-52) — แอดมินที่ไม่ได้อยู่หน่วยไหนได้ค่าว่าง
 */
export async function getMyUnitCapabilities(userId: string): Promise<UnitCapability[]> {
  const db = await createClient();
  const unitIds = (await myActiveUnits(db, userId)).map((unit) => unit.id);
  if (unitIds.length === 0) return [];

  const { data, error: capError } = await db
    .from("unit_capabilities")
    .select("capability")
    .in("unit_id", unitIds);
  if (capError) throw capError;
  return [...new Set((data ?? []).map((row) => row.capability as string))].filter(
    (c): c is UnitCapability => known.has(c),
  );
}

/**
 * TF-102: จังหวัดของหน่วยที่ผู้ใช้สังกัดอยู่ — บอกบนหน้ารายการเคส/แผนที่ว่าทำไมเห็นแค่เคสในจังหวัดนี้
 * (สิทธิ์จริงอยู่ที่ RLS ของ cases ตรงนี้แค่อ่านชื่อจังหวัดมาแสดง)
 */
export async function getMyUnitProvinces(userId: string): Promise<string[]> {
  const db = await createClient();
  const provinces = (await myActiveUnits(db, userId)).map((unit) => unit.province);
  return [...new Set(provinces.filter((p): p is string => Boolean(p)))].sort((a, b) =>
    a.localeCompare(b, "th"),
  );
}
