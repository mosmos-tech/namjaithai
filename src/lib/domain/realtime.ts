import { UserRole } from "./roles";

// ── TF-27 / TF-107: อัปเดตแบบเรียลไทม์สำหรับฝั่งกู้ภัย/แอดมิน ──────────────

/** รอบดึงข้อมูลสำรองเมื่อ Realtime ใช้งานไม่ได้ / โควตาเต็ม / ถูกปิด (15 วินาที) */
export const RESCUE_POLL_INTERVAL_MS = 15_000;

/** คูลดาวน์รวม event ที่มาติดๆ กัน (event แรกยิงทันทีใน 0ms, event ถัดไปใน 250ms ถูกรวมเป็นรอบเดียว) */
export const RESCUE_REALTIME_DEBOUNCE_MS = 250;

/** เวลารอสูงสุดของการเชื่อมต่อ Realtime รอบแรก ก่อนสลับเข้าโหมดดึงข้อมูลสำรอง */
export const RESCUE_REALTIME_CONNECT_TIMEOUT_MS = 15_000;

/**
 * TF-97: รอบดึงตามสำรองตอนอยู่โหมด realtime (60 วินาที) — event หายเงียบได้ขณะ channel ยัง SUBSCRIBED
 * (เช่นผู้ฟังเยอะจนเกิน max_events_per_second ของ Realtime) หน้าจอจะค้างได้ไม่เกินรอบนี้ · ได้ event แล้วนับใหม่
 */
export const RESCUE_REALTIME_SAFETY_REFRESH_MS = 60_000;

/** TF-97: Realtime ส่งข้อความ system status "error" แล้วดึงตามทันทีได้ไม่เกิน 1 ครั้งต่อช่วงนี้ (กัน error ซ้ำยิง RPC ถี่) */
export const RESCUE_REALTIME_SYSTEM_ERROR_REFRESH_GAP_MS = 15_000;

/** TF-107: ช่อง Private Broadcast ของแอดมิน (รับสัญญาณทุกจังหวัดและทุกหน่วยในช่องเดียว) */
export const RESCUE_ADMIN_TOPIC = "rescue:admin";

/** TF-107: ชื่อ event สัญญาณเบา (ไม่มี PII) สำหรับการเปลี่ยนแปลงเคสและตำแหน่งทีม */
export const RESCUE_CASE_CHANGED_EVENT = "case_changed";
export const RESCUE_TEAM_LOCATION_CHANGED_EVENT = "team_location_changed";

export type RescueChannelStatus = "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED";

const DISABLED_FLAG_VALUES = new Set(["false", "0", "off", "no"]);

/**
 * อนุญาตให้เชื่อมต่อ Supabase Realtime เฉพาะฝั่งกู้ภัยและแอดมินเท่านั้น
 * ผู้แจ้ง (USER) และผู้ไม่ล็อกอิน (null/undefined) ต้องไม่เปิด WebSocket Realtime เลย เพื่อไม่แย่งโควตา
 */
export function canUseRealtime(role: UserRole | null | undefined): boolean {
  return role === UserRole.RESCUER || role === UserRole.UNIT_LEAD || role === UserRole.ADMIN;
}

/**
 * ตรวจ kill switch จาก NEXT_PUBLIC_REALTIME_ENABLED (ค่าเริ่มต้น = เปิดใช้งาน)
 * หากตั้งเป็น "false" / "0" / "off" / "no" จะไม่เปิด Realtime WebSocket ทั้งระบบและใช้การดึงทุก 15 วิแทน
 */
export function isRealtimeEnabled(raw = process.env.NEXT_PUBLIC_REALTIME_ENABLED): boolean {
  if (!raw) return true;
  return !DISABLED_FLAG_VALUES.has(raw.trim().toLowerCase());
}

export function rescueProvinceTopic(province: string): string {
  return `rescue:province:${province.trim()}`;
}

export function rescueUnitTopic(unitId: string): string {
  return `rescue:unit:${unitId.trim()}`;
}

/**
 * TF-107: สร้างรายการ Private Broadcast topics ที่ผู้ใช้มีสิทธิ์ฟัง
 * - ADMIN → ช่องเดียว (rescue:admin)
 * - RESCUER / UNIT_LEAD → ช่องจังหวัดของหน่วย + ช่องหน่วย (รองรับส่งต่อข้ามจังหวัด TF-59) แบบไม่ซ้ำ
 * - USER / null / undefined → [] (ไม่เปิด Realtime)
 */
export function buildRescueBroadcastTopics(params: {
  role: UserRole | null | undefined;
  provinces?: readonly string[];
  unitIds?: readonly string[];
}): string[] {
  const { role, provinces = [], unitIds = [] } = params;
  if (!canUseRealtime(role)) return [];
  if (role === UserRole.ADMIN) return [RESCUE_ADMIN_TOPIC];

  const cleanProvinces = [
    ...new Set(provinces.map((p) => p.trim()).filter((p) => p.length > 0)),
  ].sort((a, b) => a.localeCompare(b, "th"));

  const cleanUnits = [
    ...new Set(unitIds.map((id) => id.trim()).filter((id) => id.length > 0)),
  ].sort();

  return [...cleanProvinces.map(rescueProvinceTopic), ...cleanUnits.map(rescueUnitTopic)];
}

/**
 * TF-107: รวมสถานะจากหลาย Broadcast channels เป็นสถานะเดียวให้ live-sync controller
 * - ไม่มีช่องเลย → CHANNEL_ERROR (ให้สลับเข้า polling 15 วิ ไม่ค้าง connecting)
 * - ช่องใดช่องหนึ่งหลุด/timeout/error → ส่งสถานะผิดพลาดทันที
 * - ทุกช่อง SUBSCRIBED → SUBSCRIBED
 * - ยังรอเชื่อมบางช่อง → null
 */
export function aggregateChannelStatuses(
  statuses: readonly (RescueChannelStatus | null)[],
): RescueChannelStatus | null {
  if (statuses.length === 0) return "CHANNEL_ERROR";
  if (statuses.includes("CHANNEL_ERROR")) return "CHANNEL_ERROR";
  if (statuses.includes("TIMED_OUT")) return "TIMED_OUT";
  if (statuses.includes("CLOSED")) return "CLOSED";
  if (statuses.every((s) => s === "SUBSCRIBED")) return "SUBSCRIBED";
  return null;
}
