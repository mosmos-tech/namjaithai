import { describe, expect, it, vi } from "vitest";
import { IncidentType, LocationSource, sosSchema } from "../../../lib/domain";
import {
  SOS_DRAFT_STORAGE_KEY,
  applyReportModeToDraft,
  createInitialSosDraft,
  loadSosDraft,
  submitSosDraft,
  validateStep1Draft,
  validateStep2Draft,
  validateStep3Draft,
  validateStep5Draft,
  type SosDraft,
} from "../draft-storage";
import {
  REPORT_BYSTANDER_FLAG_STORAGE_KEY,
  REPORT_ON_BEHALF_FLAG_STORAGE_KEY,
  readCachedReportOnBehalfFlag,
} from "../report-on-behalf-flag";
import { SOS_TEXT_TH } from "../sos-text";
import { SOS_TEXT_EN } from "../sos-text.en";

/**
 * TF-111B: ฟอร์มโหมดผู้พบเห็นเหตุ (อยู่ที่เกิดเหตุแต่ไม่ใช่ผู้ประสบภัย)
 * GPS/ปักหมุดได้ (ไม่มีจุดกลางตำบล) · ตอบ "ไม่ทราบ" ได้ · ชื่อ/เบอร์ผู้ประสบภัยไม่บังคับ ไม่มีความสัมพันธ์
 * ต้องยินยอมบุคคลที่สาม · payload ส่ง bystander (เซิร์ฟเวอร์ใส่ฉบับยินยอม BYSTANDER เอง — TF-111A)
 */
function makeMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
}

function makeBystanderDraft(overrides: Partial<SosDraft> = {}): SosDraft {
  return {
    ...createInitialSosDraft(),
    currentStep: 5,
    incidentType: IncidentType.FLOOD,
    reportMode: "BYSTANDER",
    atScene: true,
    dangerSigns: [],
    dangerSignsUnknown: true,
    canSelfEvacuate: "UNKNOWN",
    adults: 1,
    lat: 13.7513,
    lng: 100.4926,
    accuracyM: 15,
    locationSource: LocationSource.GPS,
    needs: [],
    name: "ผู้ขับรถผ่าน",
    phone: "0812345678",
    consent: true,
    healthConsent: true,
    thirdPartyConsent: true,
    ...overrides,
  };
}

async function submit(draft: SosDraft, response?: Response) {
  let body = "";
  const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
    body = String(init?.body ?? "");
    return (
      response ??
      new Response(JSON.stringify({ caseCode: "FL-2612-0111", trackingToken: "tok" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      })
    );
  });
  const result = await submitSosDraft({
    draft,
    storage: makeMemoryStorage(),
    fetchImpl: fetchMock,
    inFlightRef: { current: false },
    text: SOS_TEXT_TH,
  });
  return { result, body: body ? (JSON.parse(body) as Record<string, unknown>) : {} };
}

describe("TF-111B สลับโหมด", () => {
  it("เป็นผู้พบเห็น: คง GPS · ล้างจุดกลางตำบล · คงคำตอบ ไม่ทราบ และความยินยอมบุคคลที่สาม", () => {
    const gps = applyReportModeToDraft(makeBystanderDraft({ reportMode: "SELF" }), "BYSTANDER");
    expect(gps).toMatchObject({
      reportMode: "BYSTANDER",
      atScene: true,
      lat: 13.7513,
      locationSource: LocationSource.GPS,
      accuracyM: 15,
      dangerSignsUnknown: true,
      canSelfEvacuate: "UNKNOWN",
      thirdPartyConsent: true,
    });
    const fromArea = applyReportModeToDraft(
      makeBystanderDraft({ reportMode: "ON_BEHALF", locationSource: LocationSource.ADMIN_AREA }),
      "BYSTANDER",
    );
    expect(fromArea).toMatchObject({ lat: undefined, lng: undefined, locationSource: undefined });
  });

  it("ผู้พบเห็น → ตัวฉันเอง: ล้างคำตอบ ไม่ทราบ และความยินยอมบุคคลที่สาม (แบบ TF-101C)", () => {
    const self = applyReportModeToDraft(makeBystanderDraft(), "SELF");
    expect(self).toMatchObject({
      reportMode: "SELF",
      dangerSignsUnknown: undefined,
      canSelfEvacuate: undefined,
      thirdPartyConsent: false,
      locationSource: LocationSource.GPS,
    });
  });

  it("ผู้พบเห็น → แจ้งแทน: ล้างพิกัด GPS ของเครื่องผู้แจ้ง (กติกาเดิม)", () => {
    expect(applyReportModeToDraft(makeBystanderDraft(), "ON_BEHALF")).toMatchObject({
      reportMode: "ON_BEHALF",
      lat: undefined,
      locationSource: undefined,
    });
  });
});

describe("TF-111B ตรวจแต่ละขั้น", () => {
  it("ขั้น 1 ผ่านทั้งตอนมีการ์ดเลือกโหมดและไม่มี (อยู่ที่เกิดเหตุ)", () => {
    const draft = makeBystanderDraft();
    expect(validateStep1Draft(draft, undefined, SOS_TEXT_TH, { onBehalfEnabled: true }).valid).toBe(
      true,
    );
    expect(validateStep1Draft(draft, undefined, SOS_TEXT_TH).valid).toBe(true);
  });

  it("ขั้น 2 ตอบ ไม่ทราบ ได้ · แจ้งเองยังไม่ได้เหมือนเดิม", () => {
    expect(validateStep2Draft(makeBystanderDraft(), SOS_TEXT_TH).valid).toBe(true);
    const self = validateStep2Draft(makeBystanderDraft({ reportMode: "SELF" }), SOS_TEXT_TH);
    expect(self.valid).toBe(false);
    expect(self.errors.canSelfEvacuate).toBeDefined();
  });

  it("ขั้น 3 ใช้ GPS / ปักหมุดได้ · ไม่มีพิกัด = ไปต่อไม่ได้", () => {
    expect(validateStep3Draft(makeBystanderDraft(), SOS_TEXT_TH).valid).toBe(true);
    expect(
      validateStep3Draft(
        makeBystanderDraft({ locationSource: LocationSource.MANUAL_PIN, accuracyM: undefined }),
        SOS_TEXT_TH,
      ).valid,
    ).toBe(true);
    const noLocation = validateStep3Draft(
      makeBystanderDraft({ lat: undefined, lng: undefined, locationSource: undefined }),
      SOS_TEXT_EN,
    );
    expect(noLocation.valid).toBe(false);
    expect(noLocation.errors.location).toBeDefined();
  });

  it("ขั้น 5: ไม่กรอกข้อมูลผู้ประสบภัยก็ผ่าน · ไม่ต้องมีความสัมพันธ์", () => {
    const check = validateStep5Draft(
      makeBystanderDraft({ victimName: "", victimRelationship: "", victimPhone: "" }),
      SOS_TEXT_TH,
    );
    expect(check.valid).toBe(true);
    expect(check.errors.victimName).toBeUndefined();
    expect(check.errors.victimRelationship).toBeUndefined();
  });

  it("ขั้น 5: ต้องติ๊กความยินยอมบุคคลที่สาม · เบอร์ผิด/ชื่อยาวเกิน = ไม่ผ่าน · เบอร์ผู้แจ้งยังบังคับ", () => {
    expect(
      validateStep5Draft(makeBystanderDraft({ thirdPartyConsent: false }), SOS_TEXT_TH).errors
        .thirdPartyConsent,
    ).toBe(SOS_TEXT_TH.v.thirdPartyConsentRequired);
    expect(
      validateStep5Draft(makeBystanderDraft({ victimPhone: "12ab" }), SOS_TEXT_TH).errors
        .victimPhone,
    ).toBe(SOS_TEXT_TH.v.victimPhoneInvalid);
    expect(
      validateStep5Draft(makeBystanderDraft({ victimName: "ก".repeat(101) }), SOS_TEXT_TH).errors
        .victimName,
    ).toBe(SOS_TEXT_TH.v.victimNameTooLong);
    expect(validateStep5Draft(makeBystanderDraft({ phone: "" }), SOS_TEXT_TH).errors.phone).toBe(
      SOS_TEXT_TH.v.phoneRequired,
    );
  });
});

describe("TF-111B ส่งฟอร์ม", () => {
  it("payload: bystander ว่าง + ยินยอมบุคคลที่สาม + GPS + ไม่ทราบ · ไม่มี onBehalf · ผ่าน sosSchema", async () => {
    const { result, body } = await submit(makeBystanderDraft());
    expect(result.status).toBe("submitted");
    expect(body).toMatchObject({
      bystander: {},
      thirdPartyConsent: true,
      locationSource: "GPS",
      accuracyM: 15,
      lat: 13.7513,
      lng: 100.4926,
      canSelfEvacuate: "UNKNOWN",
      dangerSignsUnknown: true,
      atScene: true,
    });
    expect(body.onBehalf).toBeUndefined();
    expect(body.subdistrictCode).toBeUndefined();
    expect(sosSchema.safeParse(body).success).toBe(true);
  });

  it("กรอกชื่อ/เบอร์ผู้ประสบภัย → ส่งแบบตัดช่องว่างและแปลงเบอร์ · ไม่ส่งความสัมพันธ์", async () => {
    const { body } = await submit(
      makeBystanderDraft({
        victimName: "  ลุงบ้านหัวมุม  ",
        victimPhone: "089-111-0003",
        victimRelationship: "ค้างจากโหมดแจ้งแทน",
      }),
    );
    expect(body.bystander).toEqual({ victimName: "ลุงบ้านหัวมุม", victimPhone: "0891110003" });
    expect(sosSchema.safeParse(body).success).toBe(true);
  });

  it("เซิร์ฟเวอร์ตอบ REPORT_BYSTANDER_DISABLED → ข้อความว่ายังไม่เปิดรับแจ้งแบบผู้พบเห็น", async () => {
    const { result } = await submit(
      makeBystanderDraft(),
      new Response(JSON.stringify({ code: "REPORT_BYSTANDER_DISABLED", error: "x" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      }),
    );
    expect(result).toMatchObject({
      status: "api_error",
      error: SOS_TEXT_TH.submit.bystanderDisabled,
    });
  });
});

describe("TF-111B ออฟไลน์", () => {
  it("ไม่มีเน็ต: บันทึกไว้ในเครื่องพร้อมพิกัด GPS และ bystander (ไม่ต้องใช้จุดกลางตำบล)", async () => {
    const storage = makeMemoryStorage();
    const result = await submitSosDraft({
      draft: makeBystanderDraft({ victimName: "ลุงบ้านหัวมุม" }),
      storage,
      fetchImpl: vi.fn<typeof fetch>(async () => {
        throw new TypeError("Failed to fetch");
      }),
      inFlightRef: { current: false },
      text: SOS_TEXT_EN,
    });
    expect(result.status).toBe("network_error");
    if (result.status !== "network_error") return;
    const body = JSON.parse(result.requestBody!) as Record<string, unknown>;
    expect(body).toMatchObject({
      bystander: { victimName: "ลุงบ้านหัวมุม" },
      thirdPartyConsent: true,
      locationSource: "GPS",
      lat: 13.7513,
      lng: 100.4926,
      reporterLocale: "en",
    });
    expect(body.subdistrictCode).toBeUndefined();
    expect(sosSchema.safeParse(body).success).toBe(true);
  });
});

describe("TF-111B ร่างในเครื่อง + สวิตช์", () => {
  it("โหลดร่างผู้พบเห็นกลับมา: คงโหมดและคำตอบ ไม่ทราบ", () => {
    const draft = loadSosDraft(
      makeMemoryStorage({
        [SOS_DRAFT_STORAGE_KEY]: JSON.stringify(makeBystanderDraft({ currentStep: 4 })),
      }),
    );
    expect(draft).toMatchObject({
      reportMode: "BYSTANDER",
      currentStep: 4,
      dangerSignsUnknown: true,
      canSelfEvacuate: "UNKNOWN",
      locationSource: LocationSource.GPS,
    });
  });

  it("จำค่าสวิตช์ผู้พบเห็นแยกจากแจ้งแทน", () => {
    const storage = makeMemoryStorage({
      [REPORT_ON_BEHALF_FLAG_STORAGE_KEY]: "false",
      [REPORT_BYSTANDER_FLAG_STORAGE_KEY]: "true",
    });
    expect(readCachedReportOnBehalfFlag(storage)).toBe(false);
    expect(readCachedReportOnBehalfFlag(storage, REPORT_BYSTANDER_FLAG_STORAGE_KEY)).toBe(true);
  });
});
