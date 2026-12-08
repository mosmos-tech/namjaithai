// ── TF-76 "เริ่มเดินทางและนำทาง": กดครั้งเดียว = เปลี่ยนเป็น EN_ROUTE + เปิดแผนที่ + เปิดโหมดปฏิบัติงาน ──

/** ลิงก์นำทาง Google Maps ไปจุดเกิดเหตุ */
export function caseNavigationUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

export function startRouteUrl(caseId: string): string {
  return `/api/rescue/cases/${caseId}/start-route`;
}

export const START_ROUTE_FAILED_TEXT = "เริ่มเดินทางไม่สำเร็จ — กด “เริ่มเดินทางและนำทาง” อีกครั้ง";
export const SHARING_WARNING_TEXT = "เปิดแชร์ตำแหน่งไม่ได้ ผู้แจ้งจะยังไม่เห็นตำแหน่งทีม";

/**
 * ยิงคำขอเปลี่ยนสถานะแบบ keepalive — มือถือสลับไปแอปแผนที่แล้วคำขอยังไปถึงเซิร์ฟเวอร์
 * ห้าม await ก่อนเปิดแผนที่ (ลิงก์ <a> เปิดเองจากการกด) จึงคืน Promise ให้ผู้เรียกรอผลทีหลัง
 */
export async function sendStartRoute(
  fetchImpl: typeof fetch,
  caseId: string,
  version: number,
): Promise<boolean> {
  try {
    const response = await fetchImpl(startRouteUrl(caseId), {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * สถานะต่อเคสที่ต้องอยู่ข้ามหน้า: กดจากหน้ารายละเอียดเคสแล้วถูกพาไปงานของฉัน
 * การ์ดในหน้าใหม่ต้องรู้ว่ากำลังส่งอยู่ (กันกดซ้ำ) หรือส่งไม่สำเร็จ (ให้กดอีกครั้ง)
 */
export type StartRouteState = "SENDING" | "FAILED" | null;

const states = new Map<string, Exclude<StartRouteState, null>>();
// เคสที่กดแล้วสั่งเปิดโหมดปฏิบัติงาน — ถ้าเบราว์เซอร์ไม่ให้ตำแหน่ง การ์ดของเคสนี้ขึ้นคำเตือนสั้นๆ
const sharingRequested = new Set<string>();
const listeners = new Set<() => void>();

export function getStartRouteState(caseId: string): StartRouteState {
  return states.get(caseId) ?? null;
}

export function didRequestSharing(caseId: string): boolean {
  return sharingRequested.has(caseId);
}

export function setStartRouteState(caseId: string, state: StartRouteState) {
  if (state) states.set(caseId, state);
  else states.delete(caseId);
  listeners.forEach((listener) => listener());
}

export function subscribeStartRoute(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * งานที่ทำตอนกด (เรียกใน onClick โดยตรง ไม่ await) — คืน false ถ้ากำลังส่งอยู่แล้ว (กดรัว)
 * แผนที่ยังเปิดทุกครั้งเพราะเป็นลิงก์ ส่วนคำขอยิงครั้งเดียว และฐานข้อมูลกันซ้ำด้วย version อีกชั้น
 */
export function startRoute(deps: {
  caseId: string;
  version: number;
  fetchImpl: typeof fetch;
  startSharing: (() => void) | null;
  onDone: (ok: boolean) => void;
}): boolean {
  if (getStartRouteState(deps.caseId) === "SENDING") return false;
  if (deps.startSharing) {
    sharingRequested.add(deps.caseId);
    deps.startSharing();
  }
  setStartRouteState(deps.caseId, "SENDING");
  void sendStartRoute(deps.fetchImpl, deps.caseId, deps.version).then((ok) => {
    setStartRouteState(deps.caseId, ok ? null : "FAILED");
    deps.onDone(ok);
  });
  return true;
}
