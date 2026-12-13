import { describe, expect, it } from "vitest";
import { sosSchema } from "../sos-schema";

// TF-101B: ฟอร์ม/API รับ onBehalf และคำตอบ "ไม่ทราบ" ได้เฉพาะตอนแจ้งแทน
const base = {
  consent: true,
  healthConsent: true,
  incidentType: "FLOOD",
  dangerSigns: [],
  canSelfEvacuate: false,
  lat: 18.57,
  lng: 99.0,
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
const onBehalf = {
  locationSource: "MANUAL_PIN",
  onBehalf: { victimName: " ยายทองดี ", relationship: " หลาน ", victimPhone: "+66 81 234 5679" },
  // TF-101E: ความยินยอมบุคคลที่สามบังคับที่เซิร์ฟเวอร์
  thirdPartyConsent: true,
};
const issuePaths = (input: unknown) => {
  const parsed = sosSchema.safeParse(input);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.join("."));
};

describe("TF-101B sosSchema แจ้งแทน + ไม่ทราบ", () => {
  it("แจ้งเองแบบเดิมผ่านเหมือนเดิม", () => {
    expect(issuePaths(base)).toEqual([]);
  });

  it("แจ้งเองตอบ ไม่ทราบ ไม่ได้", () => {
    expect(issuePaths({ ...base, canSelfEvacuate: "UNKNOWN" })).toEqual(["canSelfEvacuate"]);
    expect(issuePaths({ ...base, dangerSignsUnknown: true })).toEqual(["dangerSignsUnknown"]);
  });

  it("แจ้งแทนตอบ ไม่ทราบ ได้ และตัดช่องว่าง/แปลงเบอร์ +66", () => {
    const parsed = sosSchema.parse({
      ...base,
      ...onBehalf,
      canSelfEvacuate: "UNKNOWN",
      dangerSignsUnknown: true,
    });
    expect(parsed.canSelfEvacuate).toBe("UNKNOWN");
    expect(parsed.onBehalf).toEqual({
      victimName: "ยายทองดี",
      relationship: "หลาน",
      victimPhone: "0812345679",
    });
  });

  it("เบอร์ผู้ประสบภัยไม่บังคับ ช่องว่าง = ไม่มี", () => {
    const parsed = sosSchema.parse({
      ...base,
      ...onBehalf,
      onBehalf: { victimName: "ยาย", relationship: "หลาน", victimPhone: "  " },
    });
    expect(parsed.onBehalf?.victimPhone).toBeUndefined();
  });

  it("ติ๊กสัญญาณอันตรายแล้วตอบ ไม่ทราบ พร้อมกันไม่ได้", () => {
    expect(
      issuePaths({
        ...base,
        ...onBehalf,
        dangerSigns: ["PERSON_IN_WATER"],
        dangerSignsUnknown: true,
      }),
    ).toContain("dangerSignsUnknown");
  });

  it("แจ้งแทนต้องปักหมุดเอง (ห้าม GPS ของคนแจ้ง) และต้องมีชื่อ/ความสัมพันธ์ เบอร์ต้องถูกรูปแบบ", () => {
    expect(issuePaths({ ...base, ...onBehalf, locationSource: "GPS", accuracyM: 10 })).toEqual([
      "locationSource",
    ]);
    expect(
      issuePaths({ ...base, ...onBehalf, onBehalf: { victimName: " ", relationship: "หลาน" } }),
    ).toEqual(["onBehalf.victimName"]);
    expect(issuePaths({ ...base, ...onBehalf, onBehalf: { victimName: "ยาย" } })).toEqual([
      "onBehalf.relationship",
    ]);
    expect(
      issuePaths({
        ...base,
        ...onBehalf,
        onBehalf: { victimName: "ยาย", relationship: "หลาน", victimPhone: "12-34" },
      }),
    ).toEqual(["onBehalf.victimPhone"]);
  });
});
