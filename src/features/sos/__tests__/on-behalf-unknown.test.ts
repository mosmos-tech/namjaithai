import { describe, expect, it, vi } from "vitest";
import {
  handleCreateSosCase,
  type CreateSosCaseRpcRow,
  type SosCaseRpcClient,
} from "../server/create-case";
import { handleReporterCase, type ReporterRpcClient } from "../server/reporter-case";
import { CaseStatus, Urgency, WaterLevel } from "../../../lib/domain";

/**
 * TF-101B: API แจ้งแทน + คำตอบ "ไม่ทราบ"
 * - create-case: ส่ง onBehalf / "UNKNOWN" / dangerSignsUnknown ต่อให้ฐานข้อมูลตามจริง ระดับคำนวณแบบไม่ทราบ
 * - สวิตช์ปิด (SOS50) → 403 · แจ้งเองส่ง "ไม่ทราบ" → 400 ไม่เรียกฐานข้อมูล
 * - reporter-case: ผู้แจ้งแก้ข้อมูลเคสที่มี "UNKNOWN" ไม่ error และระดับไม่ลดลง
 */
const behalfBody = {
  consent: true,
  healthConsent: true,
  incidentType: "FLOOD",
  dangerSigns: [],
  dangerSignsUnknown: true,
  canSelfEvacuate: "UNKNOWN",
  lat: 18.5745,
  lng: 99.0087,
  locationSource: "MANUAL_PIN",
  landmark: "บ้านยาย หน้าวัด",
  adults: 0,
  elderly: 1,
  bedridden: 0,
  children: 0,
  pets: 0,
  needs: [],
  name: "หลานแจ้งแทน",
  phone: "0812345678",
  onBehalf: { victimName: "ยายทองดี", relationship: "หลาน", victimPhone: "0812345679" },
  // TF-101E: ความยินยอมบุคคลที่สามบังคับที่เซิร์ฟเวอร์
  thirdPartyConsent: true,
};

const created: CreateSosCaseRpcRow = {
  case_id: "00000000-0000-4000-8000-000000000101",
  case_code: "FL-2612-0101",
  tracking_token: "t".repeat(32),
  status: CaseStatus.NEW,
  created_at: "2026-12-11T00:00:00.000Z",
  replayed: false,
};

async function send(body: Record<string, unknown>, error?: { code: string; message: string }) {
  const rpc = vi.fn<SosCaseRpcClient["rpc"]>(async () =>
    error ? { data: null, error } : { data: [created], error: null },
  );
  const result = await handleCreateSosCase({
    rawBody: body,
    headers: new Headers({ "Idempotency-Key": `tf101b-${Math.random()}` }),
    supabase: { rpc },
  });
  return { result, rpc, payload: rpc.mock.calls[0]?.[1].p_payload };
}

describe("TF-101B create-case แจ้งแทน + ไม่ทราบ", () => {
  it("ส่ง onBehalf และค่าไม่ทราบตามจริงให้ฐานข้อมูล ระดับไม่ต่ำกว่าเหลือง พร้อม ANSWER_UNKNOWN", async () => {
    const { result, payload } = await send(behalfBody);
    expect(result.status).toBe(201);
    expect(payload?.onBehalf).toEqual(behalfBody.onBehalf);
    expect(payload?.canSelfEvacuate).toBe("UNKNOWN");
    expect(payload?.sensitive).toEqual({ dangerSignsUnknown: true });
    expect(payload?.urgency).toBe(Urgency.YELLOW);
    expect(payload?.triageReasons).toEqual([
      "CANNOT_SELF_EVACUATE",
      "VULNERABLE_PEOPLE",
      "ANSWER_UNKNOWN",
      "WATER_LEVEL_UNKNOWN",
    ]);
  });

  it("ไม่ทราบว่าออกเองได้ + น้ำถึงเอว–อก = แดง (ไม่ทราบนับเป็นออกเองไม่ได้)", async () => {
    const { payload } = await send({ ...behalfBody, waterLevel: WaterLevel.WAIST_CHEST });
    expect(payload?.urgency).toBe(Urgency.RED);
  });

  it("สวิตช์ปิด (SOS50) → 403 และบอกให้โทรสายด่วน", async () => {
    const { result } = await send(behalfBody, { code: "SOS50", message: "disabled" });
    expect(result.status).toBe(403);
    expect(result.body).toMatchObject({ error: expect.stringContaining("1669") });
  });

  it("แจ้งเองส่ง ไม่ทราบ มา → 400 และไม่เรียกฐานข้อมูล", async () => {
    const { onBehalf: _o, locationSource: _l, ...self } = behalfBody;
    void _o;
    void _l;
    const { result, rpc } = await send(self);
    expect(result.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("แจ้งเองแบบเดิมไม่มีค่าไม่ทราบใน payload", async () => {
    const { onBehalf: _o, dangerSignsUnknown: _d, ...self } = behalfBody;
    void _o;
    void _d;
    const { payload } = await send({
      ...self,
      canSelfEvacuate: true,
      locationSource: "GPS",
      accuracyM: 10,
    });
    expect(payload?.onBehalf).toBeUndefined();
    expect(payload?.canSelfEvacuate).toBe(true);
    expect(payload?.triageReasons).not.toContain("ANSWER_UNKNOWN");
  });
});

describe("TF-101B reporter-case: แก้ข้อมูลเคสแจ้งแทนที่ตอบ ไม่ทราบ", () => {
  function client(context: Record<string, unknown>) {
    const rpc = vi.fn(async (_fn: string, { p_action }: { p_action: string }) => ({
      data:
        p_action === "score_context"
          ? {
              urgency: "YELLOW",
              createdAt: new Date().toISOString(),
              incidentType: "FLOOD",
              dangerSigns: [],
              hasDisabled: false,
              hasInjured: false,
              needs: [],
              overridden: false,
              details: {},
              sensitiveDetails: {},
              ...context,
            }
          : { version: 2 },
      error: null,
    }));
    return { rpc } as unknown as ReporterRpcClient & { rpc: typeof rpc };
  }
  const update = (waterLevel: string, over: Record<string, number> = {}) => ({
    action: "update",
    version: 1,
    waterLevel,
    notes: "",
    adults: 1,
    elderly: 0,
    bedridden: 0,
    children: 0,
    pets: 0,
    ...over,
  });
  async function edit(db: ReturnType<typeof client>, mutation: unknown) {
    const result = await handleReporterCase({
      caseCode: "fl-2612-0101",
      token: "a".repeat(32),
      phone: "0812345678",
      headers: new Headers(),
      mutation,
      supabase: db,
    });
    const sent = db.rpc.mock.calls.find(([, args]) => args.p_action === "update")?.[1] as
      { p_payload: { urgency: string; triageReasons: string[] } } | undefined;
    return { result, sent: sent?.p_payload };
  }

  it("ออกเองได้ = UNKNOWN: ไม่ error และคิดเป็นออกเองไม่ได้ (น้ำถึงเอว–อก = แดง)", async () => {
    const { result, sent } = await edit(
      client({ canSelfEvacuate: "UNKNOWN" }),
      update(WaterLevel.WAIST_CHEST),
    );
    expect(result.status).toBe(200);
    expect(sent?.urgency).toBe("RED");
    expect(sent?.triageReasons).toContain("ANSWER_UNKNOWN");
  });

  it("ถ้า UNKNOWN กลายเป็น ออกเองได้ จะได้ระดับต่ำกว่า — ยืนยันว่าไม่ลด", async () => {
    const asKnownYes = await edit(
      client({ canSelfEvacuate: true }),
      update(WaterLevel.WAIST_CHEST),
    );
    const asUnknown = await edit(
      client({ canSelfEvacuate: "UNKNOWN" }),
      update(WaterLevel.WAIST_CHEST),
    );
    expect(asKnownYes.sent?.urgency).toBe("GREEN");
    expect(asUnknown.sent?.urgency).toBe("RED");
  });

  it("สัญญาณอันตรายไม่ทราบ (dangerSignsUnknown ใน sensitiveDetails) ยังไม่ทราบหลังแก้ — ไม่เขียว", async () => {
    const known = await edit(client({ canSelfEvacuate: true }), update(WaterLevel.ANKLE_KNEE));
    const unknown = await edit(
      client({ canSelfEvacuate: true, sensitiveDetails: { dangerSignsUnknown: true } }),
      update(WaterLevel.ANKLE_KNEE),
    );
    expect(known.sent?.urgency).toBe("GREEN");
    expect(unknown.sent?.urgency).toBe("YELLOW");
    expect(unknown.sent?.triageReasons).toContain("ANSWER_UNKNOWN");
  });
});
