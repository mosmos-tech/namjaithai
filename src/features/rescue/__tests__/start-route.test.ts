import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  caseNavigationUrl,
  didRequestSharing,
  getStartRouteState,
  sendStartRoute,
  setStartRouteState,
  startRoute,
} from "../start-route";

const CASE_ID = "11111111-1111-4111-8111-111111111111";

function okFetch() {
  return vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
}

describe("TF-76 เริ่มเดินทางและนำทาง", () => {
  beforeEach(() => setStartRouteState(CASE_ID, null));

  it("ลิงก์แผนที่พาไปพิกัดจุดเกิดเหตุ", () => {
    expect(caseNavigationUrl(13.75, 100.5)).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=13.75,100.5",
    );
  });

  it("ยิงคำขอแบบ keepalive พร้อม version (มือถือสลับไปแอปแผนที่แล้วคำขอยังไปถึง)", async () => {
    const fetchImpl = okFetch();
    await expect(sendStartRoute(fetchImpl, CASE_ID, 7)).resolves.toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith(`/api/rescue/cases/${CASE_ID}/start-route`, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version: 7 }),
    });
  });

  it("เน็ตหลุดหรือเซิร์ฟเวอร์ปฏิเสธ = ไม่สำเร็จ ไม่โยน error", async () => {
    await expect(
      sendStartRoute(vi.fn().mockRejectedValue(new TypeError("offline")), CASE_ID, 1),
    ).resolves.toBe(false);
    await expect(
      sendStartRoute(vi.fn().mockResolvedValue(new Response(null, { status: 409 })), CASE_ID, 1),
    ).resolves.toBe(false);
  });

  it("กดรัว: ยิงคำขอครั้งเดียว และเปิดโหมดปฏิบัติงานครั้งเดียว", async () => {
    const fetchImpl = okFetch();
    const startSharing = vi.fn();
    const onDone = vi.fn();
    const deps = { caseId: CASE_ID, version: 3, fetchImpl, startSharing, onDone };
    expect(startRoute(deps)).toBe(true);
    expect(startRoute(deps)).toBe(false);
    expect(getStartRouteState(CASE_ID)).toBe("SENDING");
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith(true));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(startSharing).toHaveBeenCalledTimes(1);
    expect(didRequestSharing(CASE_ID)).toBe(true);
    expect(getStartRouteState(CASE_ID)).toBeNull();
  });

  it("ไม่สำเร็จ: จำว่าล้มไว้ให้การ์ดขึ้นข้อความ และกดใหม่ได้", async () => {
    const onDone = vi.fn();
    startRoute({
      caseId: CASE_ID,
      version: 3,
      fetchImpl: vi.fn().mockResolvedValue(new Response(null, { status: 409 })),
      startSharing: null,
      onDone,
    });
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith(false));
    expect(getStartRouteState(CASE_ID)).toBe("FAILED");
    expect(
      startRoute({ caseId: CASE_ID, version: 3, fetchImpl: okFetch(), startSharing: null, onDone }),
    ).toBe(true);
  });
});
