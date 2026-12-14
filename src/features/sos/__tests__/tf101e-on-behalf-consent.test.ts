import { describe, expect, it, vi } from "vitest";
import {
  handleCreateSosCase,
  type CreateSosCaseRpcRow,
  type SosCaseRpcClient,
} from "../server/create-case";
import { CaseStatus, ON_BEHALF_CONSENT_VERSION, WEB_CONSENT_VERSION } from "../../../lib/domain";

/**
 * TF-101E: แจ้งแทนต้องยินยอมให้ข้อมูลบุคคลที่สาม — API ตอบ 400 ไม่เรียกฐานข้อมูลถ้าไม่มี
 * และบันทึกฉบับยินยอมแจ้งแทน · แจ้งเองยังเป็นฉบับเดิม (create_sos_case ตรวจซ้ำ — pgTAP tf101e)
 */
const selfBody = {
  consent: true,
  healthConsent: true,
  incidentType: "FLOOD",
  dangerSigns: [],
  canSelfEvacuate: false,
  lat: 12.6,
  lng: 102.5,
  locationSource: "MANUAL_PIN",
  landmark: "บ้านยาย",
  adults: 0,
  elderly: 1,
  bedridden: 0,
  children: 0,
  pets: 0,
  needs: [],
  name: "หลาน",
  phone: "0812345678",
};
const onBehalf = { victimName: "ยาย", relationship: "หลาน" };

const created: CreateSosCaseRpcRow = {
  case_id: "00000000-0000-4000-8000-000000000e01",
  case_code: "FL-2612-0E01",
  tracking_token: "t".repeat(32),
  status: CaseStatus.NEW,
  created_at: "2026-12-14T00:00:00.000Z",
  replayed: false,
};

async function send(body: Record<string, unknown>) {
  const rpc = vi.fn<SosCaseRpcClient["rpc"]>(async () => ({ data: [created], error: null }));
  const result = await handleCreateSosCase({
    rawBody: body,
    headers: new Headers({ "Idempotency-Key": `tf101e-${Math.random()}` }),
    supabase: { rpc },
  });
  return { result, rpc, payload: rpc.mock.calls[0]?.[1].p_payload };
}

describe("TF-101E ความยินยอมบุคคลที่สาม (API)", () => {
  it("แจ้งแทนไม่มี thirdPartyConsent → 400 บอกช่อง thirdPartyConsent และไม่เรียกฐานข้อมูล", async () => {
    const { result, rpc } = await send({ ...selfBody, onBehalf });
    expect(result.status).toBe(400);
    expect(result.status === 400 && result.body.fields).toContain("thirdPartyConsent");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("แจ้งแทน thirdPartyConsent = false → 400", async () => {
    const { result, rpc } = await send({ ...selfBody, onBehalf, thirdPartyConsent: false });
    expect(result.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("แจ้งแทนครบ → ส่งฉบับยินยอมแจ้งแทนให้ฐานข้อมูล", async () => {
    const { result, payload } = await send({ ...selfBody, onBehalf, thirdPartyConsent: true });
    expect(result.status).toBe(201);
    expect(payload?.consentVersion).toBe(ON_BEHALF_CONSENT_VERSION);
    expect(payload?.thirdPartyConsent).toBe(true);
  });

  it("เบราว์เซอร์ส่งฉบับยินยอมเก่ามาเองก็ไม่มีผล — เซิร์ฟเวอร์เป็นคนเลือกฉบับ", async () => {
    const { payload } = await send({
      ...selfBody,
      onBehalf,
      thirdPartyConsent: true,
      consentVersion: WEB_CONSENT_VERSION,
    });
    expect(payload?.consentVersion).toBe(ON_BEHALF_CONSENT_VERSION);
  });

  it("แจ้งเองยังใช้ฉบับเดิม (ส่ง thirdPartyConsent มาก็ไม่ใช้)", async () => {
    const plain = await send({ ...selfBody, locationSource: "GPS", accuracyM: 10 });
    expect(plain.payload?.consentVersion).toBe(WEB_CONSENT_VERSION);
    const extra = await send({
      ...selfBody,
      locationSource: "GPS",
      accuracyM: 10,
      thirdPartyConsent: true,
    });
    expect(extra.result.status).toBe(201);
    expect(extra.payload?.consentVersion).toBe(WEB_CONSENT_VERSION);
  });
});
