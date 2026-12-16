import { describe, expect, it, vi } from "vitest";
import {
  BYSTANDER_CONSENT_VERSION,
  CaseStatus,
  ON_BEHALF_CONSENT_VERSION,
  WEB_CONSENT_VERSION,
  sosSchema,
} from "..";
import {
  handleCreateSosCase,
  type CreateSosCaseRpcRow,
  type SosCaseRpcClient,
} from "../../../features/sos/server/create-case";

/**
 * TF-111A: ผู้พบเห็นเหตุ (อยู่ที่เกิดเหตุแต่ไม่ใช่ผู้ประสบภัย) — schema + API
 * GPS/ปักหมุดได้ · ชื่อ/เบอร์ผู้ประสบภัยไม่บังคับ · ตอบ "ไม่ทราบ" ได้ · ยินยอมบุคคลที่สาม · ฉบับยินยอมแยก
 * ฐานข้อมูลตรวจซ้ำ (pgTAP tf111a_bystander)
 */
const base = {
  consent: true,
  healthConsent: true,
  incidentType: "FLOOD",
  dangerSigns: [],
  canSelfEvacuate: false,
  lat: 13.75,
  lng: 100.5,
  accuracyM: 12,
  locationSource: "GPS",
  adults: 1,
  elderly: 0,
  bedridden: 0,
  children: 0,
  pets: 0,
  needs: [],
  name: "ผู้ขับรถผ่าน",
  phone: "0812345678",
};
const bystander = { ...base, bystander: {}, thirdPartyConsent: true };

const created: CreateSosCaseRpcRow = {
  case_id: "00000000-0000-4000-8000-000000000111",
  case_code: "FI-2612-0111",
  tracking_token: "t".repeat(32),
  status: CaseStatus.NEW,
  created_at: "2026-12-16T00:00:00.000Z",
  replayed: false,
};
async function send(body: Record<string, unknown>, rpcError?: { code: string; message: string }) {
  const rpc = vi.fn<SosCaseRpcClient["rpc"]>(async () =>
    rpcError ? { data: null, error: rpcError } : { data: [created], error: null },
  );
  const result = await handleCreateSosCase({
    rawBody: body,
    headers: new Headers({ "Idempotency-Key": `tf111a-${Math.random()}` }),
    supabase: { rpc },
  });
  return { result, payload: rpc.mock.calls[0]?.[1].p_payload };
}
const issuePaths = (body: unknown) => {
  const r = sosSchema.safeParse(body);
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
};

describe("TF-111A sosSchema: ผู้พบเห็นเหตุ", () => {
  it("GPS + bystander ว่าง + ยินยอมบุคคลที่สาม → ผ่าน", () => {
    expect(sosSchema.safeParse(bystander).success).toBe(true);
  });

  it("ปักหมุดเอง / วางลิงก์แผนที่ → ผ่าน · จุดกลางตำบล → ไม่ผ่าน", () => {
    expect(sosSchema.safeParse({ ...bystander, locationSource: "MANUAL_PIN" }).success).toBe(true);
    expect(sosSchema.safeParse({ ...bystander, locationSource: "GMAPS_LINK" }).success).toBe(true);
    expect(
      issuePaths({ ...bystander, locationSource: "ADMIN_AREA", subdistrictCode: 100101 }),
    ).toContain("locationSource");
  });

  it("ชื่อ/เบอร์ผู้ประสบภัยไม่บังคับ · ช่องว่าง = ไม่มี · ตัดช่องว่าง · เบอร์ผิด/ชื่อยาวเกิน → ไม่ผ่าน", () => {
    const parsed = sosSchema.parse({
      ...bystander,
      bystander: { victimName: "  ลุงบ้านหัวมุม  ", victimPhone: "089-111-0003" },
    });
    expect(parsed.bystander).toEqual({ victimName: "ลุงบ้านหัวมุม", victimPhone: "0891110003" });
    expect(
      sosSchema.parse({ ...bystander, bystander: { victimName: "   ", victimPhone: "" } })
        .bystander,
    ).toEqual({ victimName: undefined, victimPhone: undefined });
    expect(issuePaths({ ...bystander, bystander: { victimPhone: "12ab" } })).toContain(
      "bystander.victimPhone",
    );
    expect(issuePaths({ ...bystander, bystander: { victimName: "ก".repeat(101) } })).toContain(
      "bystander.victimName",
    );
  });

  it("ตอบ ไม่ทราบ ได้ (กติกา TF-101B) · แจ้งเองยังตอบไม่ได้เหมือนเดิม", () => {
    expect(
      sosSchema.safeParse({ ...bystander, canSelfEvacuate: "UNKNOWN", dangerSignsUnknown: true })
        .success,
    ).toBe(true);
    expect(issuePaths({ ...base, canSelfEvacuate: "UNKNOWN" })).toContain("canSelfEvacuate");
  });

  it("ต้องยินยอมข้อมูลบุคคลที่สาม · ส่งพร้อม onBehalf ไม่ได้", () => {
    expect(issuePaths({ ...bystander, thirdPartyConsent: undefined })).toContain(
      "thirdPartyConsent",
    );
    expect(
      issuePaths({
        ...bystander,
        locationSource: "MANUAL_PIN",
        onBehalf: { victimName: "ยาย", relationship: "หลาน" },
      }),
    ).toContain("bystander");
  });
});

describe("TF-111A handleCreateSosCase: ผู้พบเห็นเหตุ", () => {
  it("ส่ง bystander และฉบับยินยอมผู้พบเห็นไปฐานข้อมูล · GPS คงค่าความคลาดเคลื่อน", async () => {
    const { result, payload } = await send({
      ...bystander,
      bystander: { victimPhone: "0891110003" },
    });
    expect(result.status).toBe(201);
    expect(payload).toMatchObject({
      bystander: { victimPhone: "0891110003" },
      consentVersion: BYSTANDER_CONSENT_VERSION,
      thirdPartyConsent: true,
      locationSource: "GPS",
      accuracyM: 12,
    });
    expect(payload?.onBehalf).toBeUndefined();
  });

  it("ฉบับยินยอมของโหมดอื่นไม่เปลี่ยน (แจ้งเอง / แจ้งแทน)", async () => {
    expect((await send(base)).payload?.consentVersion).toBe(WEB_CONSENT_VERSION);
    expect(
      (
        await send({
          ...base,
          locationSource: "MANUAL_PIN",
          onBehalf: { victimName: "ยาย", relationship: "หลาน" },
          thirdPartyConsent: true,
        })
      ).payload?.consentVersion,
    ).toBe(ON_BEHALF_CONSENT_VERSION);
  });

  it("สวิตช์ REPORT_BYSTANDER ปิด (SOS51) → 403 REPORT_BYSTANDER_DISABLED", async () => {
    const { result } = await send(bystander, {
      code: "SOS51",
      message: "bystander report is disabled",
    });
    expect(result.status).toBe(403);
    expect(result.body).toMatchObject({ code: "REPORT_BYSTANDER_DISABLED" });
  });
});
