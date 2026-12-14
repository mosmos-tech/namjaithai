import { describe, expect, it, vi } from "vitest";
import {
  createInitialSosDraft,
  submitSosDraft,
  validateStep3Draft,
  type SosDraft,
} from "../draft-storage";
import {
  handleCreateSosCase,
  type CreateSosCaseRpcRow,
  type SosCaseRpcClient,
} from "../server/create-case";
import { SOS_TEXT_EN } from "../sos-text.en";
import {
  CaseStatus,
  IncidentType,
  LANDMARK_NOT_PROVIDED,
  LocationSource,
  landmarkText,
  sosSchema,
} from "../../../lib/domain";
import { buildSosSmsLink } from "../../../lib/domain/sms-format";

/**
 * TF-113: จุดสังเกตไม่บังคับ — แจ้งเองและแจ้งแทนส่งได้โดยไม่กรอก (ฟอร์ม · schema · API)
 * ฐานข้อมูลเก็บ null (pgTAP tf113) · กู้ภัย/แอดมินเห็น "จุดสังเกต: ไม่ได้ระบุ"
 */
const selfBody = {
  consent: true,
  healthConsent: true,
  incidentType: "FLOOD",
  dangerSigns: [],
  canSelfEvacuate: false,
  lat: 13.75,
  lng: 100.5,
  accuracyM: 10,
  locationSource: "GPS",
  adults: 1,
  elderly: 0,
  bedridden: 0,
  children: 0,
  pets: 0,
  needs: [],
  name: "ทดสอบ TF-113",
  phone: "0812345678",
};
const onBehalfBody = {
  ...selfBody,
  locationSource: "MANUAL_PIN",
  accuracyM: undefined,
  onBehalf: { victimName: "ยาย", relationship: "หลาน" },
  thirdPartyConsent: true,
};

const created: CreateSosCaseRpcRow = {
  case_id: "00000000-0000-4000-8000-000000000113",
  case_code: "FL-2612-0113",
  tracking_token: "t".repeat(32),
  status: CaseStatus.NEW,
  created_at: "2026-12-14T00:00:00.000Z",
  replayed: false,
};
async function send(body: Record<string, unknown>) {
  const rpc = vi.fn<SosCaseRpcClient["rpc"]>(async () => ({ data: [created], error: null }));
  const result = await handleCreateSosCase({
    rawBody: body,
    headers: new Headers({ "Idempotency-Key": `tf113-${Math.random()}` }),
    supabase: { rpc },
  });
  return { result, payload: rpc.mock.calls[0]?.[1].p_payload };
}

describe("TF-113 schema + API: ไม่กรอกจุดสังเกตก็ส่งได้", () => {
  it.each([
    ["แจ้งเอง", selfBody],
    ["แจ้งแทน", onBehalfBody],
  ])("%s ไม่มี landmark → ผ่าน schema และ API ตอบ 201 โดยไม่ส่ง landmark", async (_label, body) => {
    expect(sosSchema.safeParse(body).success).toBe(true);
    const { result, payload } = await send(body);
    expect(result.status).toBe(201);
    expect(payload?.landmark).toBeUndefined();
  });

  it("ช่องว่างล้วน = ไม่ระบุ · มีค่าก็ตัดช่องว่างหัวท้ายเหมือนเดิม", async () => {
    expect((await send({ ...selfBody, landmark: "   " })).payload?.landmark).toBeUndefined();
    expect((await send({ ...selfBody, landmark: "  บ้านสีฟ้า  " })).payload?.landmark).toBe(
      "บ้านสีฟ้า",
    );
  });
});

describe("TF-113 ฟอร์ม: ขั้นตำแหน่งไม่บังคับจุดสังเกต", () => {
  it("แจ้งเอง: มีพิกัดแต่ไม่มีจุดสังเกต → ผ่าน", () => {
    const check = validateStep3Draft({
      ...createInitialSosDraft(),
      lat: 13.75,
      lng: 100.5,
      accuracyM: 10,
      locationSource: LocationSource.GPS,
      landmark: "",
    });
    expect(check.valid).toBe(true);
    expect(check.errors.landmark).toBeUndefined();
  });

  it("แจ้งแทน (ไทยและอังกฤษ): เลือกตำบล + ปักหมุด ไม่มีจุดสังเกต → ผ่าน", () => {
    const draft: SosDraft = {
      ...createInitialSosDraft(),
      reportMode: "ON_BEHALF",
      subdistrictCode: "100101",
      lat: 13.7513,
      lng: 100.4926,
      locationSource: LocationSource.MANUAL_PIN,
      landmark: "",
    };
    expect(validateStep3Draft(draft).valid).toBe(true);
    expect(validateStep3Draft(draft, SOS_TEXT_EN).valid).toBe(true);
  });

  it("ส่งฟอร์มโดยไม่กรอกจุดสังเกต: payload ไม่มี landmark และผ่าน sosSchema", async () => {
    let body = "";
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      body = String(init?.body ?? "");
      return new Response(JSON.stringify({ caseCode: "FL-2612-0113", trackingToken: "tok" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    });
    const memory = new Map<string, string>();
    const storage = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, v),
      removeItem: (k: string) => void memory.delete(k),
    } as unknown as Storage;
    const result = await submitSosDraft({
      draft: {
        ...createInitialSosDraft(),
        currentStep: 5,
        incidentType: IncidentType.FLOOD,
        dangerSigns: [],
        canSelfEvacuate: false,
        lat: 13.75,
        lng: 100.5,
        accuracyM: 10,
        locationSource: LocationSource.GPS,
        landmark: "   ",
        adults: 1,
        name: "ทดสอบ",
        phone: "0812345678",
        consent: true,
        healthConsent: true,
      },
      storage,
      fetchImpl: fetchMock,
      inFlightRef: { current: false },
    });
    expect(result.status).toBe("submitted");
    const parsed = JSON.parse(body) as Record<string, unknown>;
    expect(parsed.landmark).toBeUndefined();
    expect(sosSchema.safeParse(parsed).success).toBe(true);
  });
});

describe("TF-113 ข้อความที่อ่าน landmark", () => {
  it("กู้ภัย/แอดมิน: ไม่ได้ระบุก็บอกตรงๆ · มีค่าแสดงเหมือนเดิม", () => {
    expect(landmarkText(null)).toBe(`จุดสังเกต: ${LANDMARK_NOT_PROVIDED}`);
    expect(landmarkText("  ")).toBe("จุดสังเกต: ไม่ได้ระบุ");
    expect(landmarkText("บ้านสีฟ้า")).toBe("จุดสังเกต: บ้านสีฟ้า");
  });

  it("SMS สำรอง (ไม่มี gateway): ไม่กรอกจุดสังเกต ไม่ใส่คำว่า จุดสังเกต ค้างไว้ · กรอกแล้วยังมีเหมือนเดิม", () => {
    const decode = (href: string) => decodeURIComponent(href.split("body=")[1]);
    const without = decode(buildSosSmsLink({ lat: 13.75, lng: 100.5, phone: "0812345678" }).href);
    expect(without).toBe("ขอความช่วยเหลือฉุกเฉิน พิกัด 13.75,100.5 โทรกลับ 0812345678");
    const blank = decode(
      buildSosSmsLink({ lat: 13.75, lng: 100.5, phone: "0812345678", landmark: "  " }).href,
    );
    expect(blank).not.toContain("จุดสังเกต");
    const withLandmark = decode(
      buildSosSmsLink({ lat: 13.75, lng: 100.5, phone: "0812345678", landmark: "บ้านสีฟ้า" }).href,
    );
    expect(withLandmark).toContain("จุดสังเกต บ้านสีฟ้า โทรกลับ");
  });
});
