import { isMembershipActive, UnitCapability } from "@/lib/domain";
import { createClient } from "@/lib/supabase/server";

const known = new Set<string>(Object.values(UnitCapability));

type Db = Awaited<ReturnType<typeof createClient>>;

export type MyUnitScope = {
  capabilities: UnitCapability[];
  provinces: string[];
  unitIds: string[];
};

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
 * TF-107: อ่านขอบเขตหน่วยที่ผู้ใช้สังกัดในรอบ query เดียว
 * คืน capabilities + provinces + unitIds เพื่อส่งให้หน้ากู้ภัยและ Private Broadcast channels
 */
export async function getMyUnitScope(userId: string): Promise<MyUnitScope> {
  const db = await createClient();
  const units = await myActiveUnits(db, userId);
  const unitIds = [...new Set(units.map((unit) => unit.id))].sort();
  const provinces = [
    ...new Set(units.map((unit) => unit.province).filter((p): p is string => Boolean(p))),
  ].sort((a, b) => a.localeCompare(b, "th"));

  if (unitIds.length === 0) {
    return { capabilities: [], provinces, unitIds };
  }

  const { data, error: capError } = await db
    .from("unit_capabilities")
    .select("capability")
    .in("unit_id", unitIds);
  if (capError) throw capError;

  const capabilities = [...new Set((data ?? []).map((row) => row.capability as string))].filter(
    (c): c is UnitCapability => known.has(c),
  );
  return { capabilities, provinces, unitIds };
}

/**
 * ความสามารถรวมของหน่วยที่ผู้ใช้สังกัดอยู่
 * ใช้กับตัวกรองบนรายการเคส (TF-23 + TF-52) — แอดมินที่ไม่ได้อยู่หน่วยไหนได้ค่าว่าง
 */
export async function getMyUnitCapabilities(userId: string): Promise<UnitCapability[]> {
  return (await getMyUnitScope(userId)).capabilities;
}

/**
 * TF-102: จังหวัดของหน่วยที่ผู้ใช้สังกัดอยู่ — บอกบนหน้ารายการเคส/แผนที่ว่าทำไมเห็นแค่เคสในจังหวัดนี้
 * (สิทธิ์จริงอยู่ที่ RLS ของ cases ตรงนี้แค่อ่านชื่อจังหวัดมาแสดง)
 */
export async function getMyUnitProvinces(userId: string): Promise<string[]> {
  return (await getMyUnitScope(userId)).provinces;
}
