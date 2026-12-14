import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import {
  IncidentType,
  LocationSource,
  accuracyForLocationSource,
  findDuplicateCandidate,
  sosSchema,
} from "../../../lib/domain";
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
import { SOS_TEXT_TH } from "../sos-text";
import { SOS_TEXT_EN } from "../sos-text.en";
import {
  buildStaticAdminAreasIndex,
  type StaticAdminAreasData,
} from "../admin-areas-static";
import { handleCreateSosCase, type SosCaseRpcClient } from "../server/create-case";

function makeMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

function makeOnBehalfDraft(overrides: Partial<SosDraft> = {}): SosDraft {
  return {
    ...createInitialSosDraft(),
    currentStep: 5,
    incidentType: IncidentType.FLOOD,
    reportMode: "ON_BEHALF",
    atScene: false,
    dangerSigns: [],
    dangerSignsUnknown: true,
    canSelfEvacuate: "UNKNOWN",
    adults: 1,
    provinceCode: "10",
    province: "กรุงเทพมหานคร",
    districtCode: "1001",
    district: "พระนคร",
    subdistrictCode: "100101",
    subdistrict: "พระบรมมหาราชวัง",
    lat: 13.7513,
    lng: 100.4926,
    locationSource: LocationSource.MANUAL_PIN,
    landmark: "บ้านหลังคาสีแดง ใกล้ศาลหลักเมือง",
    needs: [],
    name: "สมชาย ผู้แจ้ง",
    phone: "0812345678",
    victimName: "สมศรี ผู้ประสบภัย",
    victimRelationship: "แม่",
    victimPhone: "0891112222",
    consent: true,
    healthConsent: true,
    thirdPartyConsent: true,
    ...overrides,
  };
}

describe("TF-101C: ADMIN_AREA schema, LocationSource, NEARBY rename", () => {
  it("supports LocationSource.ADMIN_AREA and clears accuracyM", () => {
    expect(LocationSource.ADMIN_AREA).toBe("ADMIN_AREA");
    expect(accuracyForLocationSource(LocationSource.ADMIN_AREA, 250)).toBeUndefined();
  });

  it("sosSchema accepts ADMIN_AREA + subdistrictCode without lat/lng for on-behalf", () => {
    const parsed = sosSchema.safeParse({
      incidentType: IncidentType.FLOOD,
      dangerSigns: [],
      dangerSignsUnknown: true,
      canSelfEvacuate: "UNKNOWN",
      locationSource: LocationSource.ADMIN_AREA,
      subdistrictCode: 100101,
      province: "กรุงเทพมหานคร",
      district: "พระนคร",
      subdistrict: "พระบรมมหาราชวัง",
      landmark: "บ้านไม้ 2 ชั้น ริมคลอง",
      adults: 1,
      elderly: 1,
      bedridden: 0,
      children: 0,
      pets: 0,
      needs: [],
      name: "สมชาย",
      phone: "0812345678",
      onBehalf: {
        victimName: "สมศรี",
        relationship: "แม่",
      },
      // TF-101E: ความยินยอมบุคคลที่สามบังคับที่เซิร์ฟเวอร์
      thirdPartyConsent: true,
      consent: true,
      healthConsent: true,
    });
    expect(parsed.success).toBe(true);
  });

  it("sosSchema rejects ADMIN_AREA for self-report or when subdistrictCode is missing", () => {
    const selfAdminArea = sosSchema.safeParse({
      incidentType: IncidentType.FLOOD,
      dangerSigns: [],
      canSelfEvacuate: false,
      locationSource: LocationSource.ADMIN_AREA,
      subdistrictCode: 100101,
      landmark: "หลังคาแดง",
      adults: 1,
      elderly: 0,
      bedridden: 0,
      children: 0,
      pets: 0,
      needs: [],
      name: "สมชาย",
      phone: "0812345678",
      consent: true,
      healthConsent: true,
    });
    expect(selfAdminArea.success).toBe(false);

    const missingSubdistrict = sosSchema.safeParse({
      incidentType: IncidentType.FLOOD,
      dangerSigns: [],
      canSelfEvacuate: "UNKNOWN",
      locationSource: LocationSource.ADMIN_AREA,
      landmark: "หลังคาแดง",
      adults: 1,
      elderly: 0,
      bedridden: 0,
      children: 0,
      pets: 0,
      needs: [],
      name: "สมชาย",
      phone: "0812345678",
      onBehalf: { victimName: "สมศรี", relationship: "แม่" },
      // TF-101E: ความยินยอมบุคคลที่สามบังคับที่เซิร์ฟเวอร์
      thirdPartyConsent: true,
      consent: true,
      healthConsent: true,
    });
    expect(missingSubdistrict.success).toBe(false);
  });

  it("duplicate check returns NEARBY instead of NEARBY_50M", () => {
    const now = new Date("2026-12-12T10:00:00Z");
    const match = findDuplicateCandidate(
      { phone: "0899999999", lat: 13.7563, lng: 100.5018 },
      [
        {
          caseId: "c1",
          caseCode: "FL-2612-0001",
          phone: "0811111111",
          lat: 13.75635,
          lng: 100.50185,
          status: "NEW",
          urgency: "RED",
          createdAt: "2026-12-12T09:30:00Z",
        },
      ],
      now,
    );
    expect(match?.matchReason).toBe("NEARBY");
  });
});

describe("TF-101C: draft migration and report mode switching", () => {
  it("migrates legacy atScene=true draft to reportMode=SELF", () => {
    const storage = makeMemoryStorage({
      [SOS_DRAFT_STORAGE_KEY]: JSON.stringify({
        currentStep: 3,
        incidentType: IncidentType.FLOOD,
        atScene: true,
      }),
    });
    const draft = loadSosDraft(storage);
    expect(draft.reportMode).toBe("SELF");
    expect(draft.atScene).toBe(true);
    expect(draft.currentStep).toBe(3);
  });

  it("keeps legacy atScene=false draft clamped to step 1 when reportMode is absent", () => {
    const storage = makeMemoryStorage({
      [SOS_DRAFT_STORAGE_KEY]: JSON.stringify({
        currentStep: 3,
        incidentType: IncidentType.FLOOD,
        atScene: false,
      }),
    });
    const draft = loadSosDraft(storage);
    expect(draft.reportMode).toBeUndefined();
    expect(draft.atScene).toBe(false);
    expect(draft.currentStep).toBe(1);
  });

  it("restores ON_BEHALF draft fields and resets thirdPartyConsent to false", () => {
    const storage = makeMemoryStorage({
      [SOS_DRAFT_STORAGE_KEY]: JSON.stringify(makeOnBehalfDraft({ currentStep: 4 })),
    });
    const draft = loadSosDraft(storage);
    expect(draft.reportMode).toBe("ON_BEHALF");
    expect(draft.currentStep).toBe(4);
    expect(draft.dangerSignsUnknown).toBe(true);
    expect(draft.canSelfEvacuate).toBe("UNKNOWN");
    expect(draft.victimName).toBe("สมศรี ผู้ประสบภัย");
    expect(draft.victimRelationship).toBe("แม่");
    expect(draft.thirdPartyConsent).toBe(false);
  });

  it("clears mode-specific fields when switching between SELF and ON_BEHALF", () => {
    const onBehalf = makeOnBehalfDraft({
      locationSource: LocationSource.ADMIN_AREA,
      lat: undefined,
      lng: undefined,
    });
    const switchedToSelf = applyReportModeToDraft(onBehalf, "SELF");
    expect(switchedToSelf.reportMode).toBe("SELF");
    expect(switchedToSelf.atScene).toBe(true);
    expect(switchedToSelf.dangerSignsUnknown).toBeUndefined();
    expect(switchedToSelf.canSelfEvacuate).toBeUndefined();
    expect(switchedToSelf.locationSource).toBeUndefined();
    expect(switchedToSelf.thirdPartyConsent).toBe(false);

    const selfWithGps: SosDraft = {
      ...createInitialSosDraft(),
      reportMode: "SELF",
      atScene: true,
      lat: 13.75,
      lng: 100.5,
      accuracyM: 12,
      locationSource: LocationSource.GPS,
    };
    const switchedToOnBehalf = applyReportModeToDraft(selfWithGps, "ON_BEHALF");
    expect(switchedToOnBehalf.reportMode).toBe("ON_BEHALF");
    expect(switchedToOnBehalf.atScene).toBe(false);
    expect(switchedToOnBehalf.lat).toBeUndefined();
    expect(switchedToOnBehalf.lng).toBeUndefined();
    expect(switchedToOnBehalf.locationSource).toBeUndefined();
  });
});

describe("TF-101C: step validations and submitSosDraft", () => {
  it("validates Step 1, Step 2, Step 3, and Step 5 for ON_BEHALF online and offline", () => {
    const draft = makeOnBehalfDraft();

    expect(
      validateStep1Draft(draft, undefined, SOS_TEXT_TH, { onBehalfEnabled: true }).valid,
    ).toBe(true);
    expect(
      validateStep1Draft(draft, undefined, SOS_TEXT_TH, { onBehalfEnabled: false }).valid,
    ).toBe(false);

    expect(validateStep2Draft(draft, SOS_TEXT_TH).valid).toBe(true);
    expect(
      validateStep2Draft({ ...draft, reportMode: "SELF" }, SOS_TEXT_TH).valid,
    ).toBe(false);

    // Online MANUAL_PIN valid; GPS rejected; missing subdistrict rejected
    expect(validateStep3Draft(draft, SOS_TEXT_TH).valid).toBe(true);
    expect(
      validateStep3Draft({ ...draft, locationSource: LocationSource.GPS }, SOS_TEXT_TH).valid,
    ).toBe(false);
    expect(validateStep3Draft({ ...draft, subdistrictCode: undefined }, SOS_TEXT_TH).valid).toBe(
      false,
    );

    // Offline ADMIN_AREA valid without lat/lng
    expect(
      validateStep3Draft(
        {
          ...draft,
          locationSource: LocationSource.ADMIN_AREA,
          lat: undefined,
          lng: undefined,
        },
        SOS_TEXT_TH,
      ).valid,
    ).toBe(true);

    // Step 5: optional victimPhone, required victimName/relationship/thirdPartyConsent
    expect(validateStep5Draft({ ...draft, victimPhone: "" }, SOS_TEXT_TH).valid).toBe(true);
    expect(validateStep5Draft({ ...draft, victimPhone: "123" }, SOS_TEXT_TH).valid).toBe(false);
    expect(validateStep5Draft({ ...draft, victimName: "  " }, SOS_TEXT_TH).valid).toBe(false);
    expect(validateStep5Draft({ ...draft, victimRelationship: "" }, SOS_TEXT_TH).valid).toBe(false);
    expect(validateStep5Draft({ ...draft, thirdPartyConsent: false }, SOS_TEXT_TH).valid).toBe(
      false,
    );
  });

  it("submits ON_BEHALF online payload matching sosSchema without atScene or details.canSelfEvacuate=UNKNOWN", async () => {
    const storage = makeMemoryStorage();
    let capturedBody = "";
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      capturedBody = String(init?.body ?? "");
      return new Response(
        JSON.stringify({ caseCode: "FL-2612-0101", trackingToken: "tok123" }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    });

    const result = await submitSosDraft({
      draft: makeOnBehalfDraft(),
      storage,
      fetchImpl: fetchMock,
      inFlightRef: { current: false },
      text: SOS_TEXT_TH,
    });

    expect(result.status).toBe("submitted");
    const parsedBody = JSON.parse(capturedBody) as Record<string, unknown>;
    expect(parsedBody.atScene).toBeUndefined();
    expect(parsedBody.dangerSignsUnknown).toBe(true);
    expect(parsedBody.canSelfEvacuate).toBe("UNKNOWN");
    expect((parsedBody.details as Record<string, unknown>).canSelfEvacuate).toBeUndefined();
    expect(parsedBody.onBehalf).toEqual({
      victimName: "สมศรี ผู้ประสบภัย",
      relationship: "แม่",
      victimPhone: "0891112222",
    });
    expect(sosSchema.safeParse(parsedBody).success).toBe(true);
  });

  it("queues valid ADMIN_AREA payload when offline without lat/lng", async () => {
    const storage = makeMemoryStorage();
    const fetchMock = vi.fn<typeof fetch>(async () => {
      throw new TypeError("Failed to fetch");
    });

    const result = await submitSosDraft({
      draft: makeOnBehalfDraft({
        locationSource: LocationSource.ADMIN_AREA,
        lat: undefined,
        lng: undefined,
        victimPhone: "",
      }),
      storage,
      fetchImpl: fetchMock,
      inFlightRef: { current: false },
      text: SOS_TEXT_EN,
    });

    expect(result.status).toBe("network_error");
    if (result.status !== "network_error") return;
    const queued = JSON.parse(result.requestBody!) as Record<string, unknown>;
    expect(queued.lat).toBeUndefined();
    expect(queued.lng).toBeUndefined();
    expect(queued.locationSource).toBe("ADMIN_AREA");
    expect(queued.subdistrictCode).toBe(100101);
    expect(queued.reporterLocale).toBe("en");
    expect(sosSchema.safeParse(queued).success).toBe(true);
  });

  it("returns localized 403 disabled-flag message with 1669 / 1784 in both TH and EN", async () => {
    const make403Fetch = () =>
      vi.fn<typeof fetch>(async () =>
        new Response(
          JSON.stringify({
            code: "REPORT_ON_BEHALF_DISABLED",
            error: "ยังไม่เปิดรับแจ้งแทนคนอื่นในขณะนี้ กรุณาโทร 1669 / 1784",
          }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        ),
      );

    const thRes = await submitSosDraft({
      draft: makeOnBehalfDraft(),
      storage: makeMemoryStorage(),
      fetchImpl: make403Fetch(),
      inFlightRef: { current: false },
      text: SOS_TEXT_TH,
    });
    expect(thRes.status).toBe("api_error");
    if (thRes.status === "api_error") {
      expect(thRes.error).toContain("1669 / 1784");
    }

    const enRes = await submitSosDraft({
      draft: makeOnBehalfDraft(),
      storage: makeMemoryStorage(),
      fetchImpl: make403Fetch(),
      inFlightRef: { current: false },
      text: SOS_TEXT_EN,
    });
    expect(enRes.status).toBe("api_error");
    if (enRes.status === "api_error") {
      expect(enRes.error).toContain("1669 / 1784");
      expect(/[\u0E00-\u0E7F]/.test(enRes.error)).toBe(false);
    }
  });
});

describe("TF-101C: static offline admin-areas.json dataset", () => {
  it("contains all Thai provinces, districts, and subdistricts with Thai + English names and builds index", () => {
    const filePath = resolve(process.cwd(), "public/geo/admin-areas.json");
    const raw = readFileSync(filePath);
    const gzipped = gzipSync(raw);
    expect(gzipped.length).toBeLessThan(150_000);

    const payload = JSON.parse(raw.toString("utf8")) as StaticAdminAreasData;
    expect(payload.p).toHaveLength(77);
    expect(payload.d.length).toBeGreaterThanOrEqual(900);
    expect(payload.s.length).toBeGreaterThanOrEqual(7000);

    const index = buildStaticAdminAreasIndex(payload);
    expect(index.provinces).toHaveLength(77);
    const bkk = index.provinces.find((p) => p.code === 10);
    expect(bkk?.nameTh).toBe("กรุงเทพมหานคร");
    expect(bkk?.nameEn).toBeTruthy();

    const phraNakhon = index.districtsByProvince.get(10)?.find((d) => d.code === 1001);
    expect(phraNakhon?.nameTh).toBeTruthy();
    expect(phraNakhon?.nameEn).toBeTruthy();

    const subdistricts = index.subdistrictsByDistrict.get(1001) ?? [];
    expect(subdistricts.length).toBeGreaterThan(0);
    expect(subdistricts[0]?.nameTh).toBeTruthy();
    expect(subdistricts[0]?.nameEn).toBeTruthy();
  });
});

describe("TF-101C: handleCreateSosCase ADMIN_AREA and 403 flag code", () => {
  const adminAreaBody = {
    incidentType: IncidentType.FLOOD,
    dangerSigns: [],
    dangerSignsUnknown: true,
    canSelfEvacuate: "UNKNOWN",
    locationSource: LocationSource.ADMIN_AREA,
    subdistrictCode: 100101,
    province: "กรุงเทพมหานคร",
    district: "พระนคร",
    subdistrict: "พระบรมมหาราชวัง",
    landmark: "บ้านไม้ 2 ชั้น ริมคลอง",
    adults: 1,
    elderly: 0,
    bedridden: 0,
    children: 0,
    pets: 0,
    needs: [],
    name: "สมชาย",
    phone: "0812345678",
    onBehalf: {
      victimName: "สมศรี",
      relationship: "แม่",
    },
    // TF-101E: ความยินยอมบุคคลที่สามบังคับที่เซิร์ฟเวอร์
    thirdPartyConsent: true,
    consent: true,
    healthConsent: true,
    reporterLocale: "en",
  };

  it("passes ADMIN_AREA + subdistrictCode without lat/lng to create_sos_case RPC", async () => {
    const rpc = vi.fn<SosCaseRpcClient["rpc"]>(async () => ({
      data: [
        {
          case_id: "case-1",
          case_code: "FL-2612-0901",
          tracking_token: "tok-901",
          status: "NEW",
          created_at: "2026-12-12T10:00:00Z",
          replayed: false,
        },
      ],
      error: null,
    }));

    const res = await handleCreateSosCase({
      rawBody: adminAreaBody,
      headers: new Headers({ "idempotency-key": "tf101c-admin-area-1" }),
      supabase: { rpc },
    });

    expect(res.status).toBe(201);
    expect(rpc).toHaveBeenCalledTimes(1);
    const payload = rpc.mock.calls[0]?.[1].p_payload;
    expect(payload?.locationSource).toBe("ADMIN_AREA");
    expect(payload?.subdistrictCode).toBe(100101);
    expect(payload?.lat).toBeUndefined();
    expect(payload?.lng).toBeUndefined();
    expect(payload?.onBehalf).toEqual({ victimName: "สมศรี", relationship: "แม่" });
  });

  it("returns HTTP 403 with REPORT_ON_BEHALF_DISABLED code on SOS50", async () => {
    const rpc = vi.fn<SosCaseRpcClient["rpc"]>(async () => ({
      data: null,
      error: { code: "SOS50", message: "report on behalf is disabled" },
    }));

    const res = await handleCreateSosCase({
      rawBody: adminAreaBody,
      headers: new Headers({ "idempotency-key": "tf101c-disabled-1" }),
      supabase: { rpc },
    });

    expect(res.status).toBe(403);
    if (res.status === 403) {
      expect(res.body.code).toBe("REPORT_ON_BEHALF_DISABLED");
      expect(res.body.error).toContain("1669 / 1784");
    }
  });
});
