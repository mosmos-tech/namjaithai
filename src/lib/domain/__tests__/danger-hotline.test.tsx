import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { dangerHotlineFor, INCIDENT_REGISTRY, IncidentType } from "../incidents";
import { DangerCallBar } from "../../../features/sos/components/DangerCallBar";
import { I18nProvider } from "../../i18n/I18nProvider";
import { REPORTER_TEXT_TH } from "../../i18n/reporter-text";
import { REPORTER_TEXT_EN } from "../../i18n/reporter-text.en";

/**
 * TF-112: แถบ "มีสัญญาณอันตราย" ให้โทรเบอร์ตามประเภทเหตุ — เบอร์และข้อความมาจากทะเบียนเหตุที่เดียว
 * ไฟไหม้ 199 · ที่เหลือ 1669 · ยังไม่เลือกประเภท = 1669 (เหมือนก่อน TF-112)
 */
const EXPECTED: Record<IncidentType, string> = {
  FLOOD: "1669",
  FIRE: "199",
  ROAD_ACCIDENT: "1669",
  MEDICAL: "1669",
  WATER_RESCUE: "1669",
  COLLAPSE: "1669",
  ANIMAL: "1669",
  OTHER: "1669",
};
// เอกสารที่ใช้ไม่ระบุเบอร์ตรงๆ — รอผู้ตรวจ TF-73 ยืนยัน (docs/incident-content-review.md)
const PENDING_REVIEW: IncidentType[] = ["FLOOD", "COLLAPSE", "OTHER"];
const SITE_HOTLINES = REPORTER_TEXT_TH.step1.hotlines.map((item) => item.number);

describe("TF-112 เบอร์แถบสัญญาณอันตรายในทะเบียนเหตุ", () => {
  it.each(Object.values(IncidentType))(
    "%s: เบอร์ตามตาราง และเป็นเบอร์ที่อยู่ในรายการสายด่วนของเว็บ",
    (type) => {
      const hotline = INCIDENT_REGISTRY[type].dangerHotline;
      expect(hotline.number).toBe(EXPECTED[type]);
      expect(SITE_HOTLINES).toContain(hotline.number);
      expect(dangerHotlineFor(type)).toBe(hotline);
    },
  );

  it.each(Object.values(IncidentType))(
    "%s: ข้อความ ไทย/อังกฤษ ครบ และอังกฤษไม่มีอักษรไทย",
    (type) => {
      const { callFirst, number } = INCIDENT_REGISTRY[type].dangerHotline;
      expect(callFirst.th.trim()).not.toBe("");
      expect(callFirst.en).toContain(number);
      expect(callFirst.en).not.toMatch(/[฀-๿]/);
    },
  );

  it("ไฟไหม้บอกให้โทรดับเพลิง ส่วน 1669 บอกให้โทรกู้ชีพ", () => {
    expect(INCIDENT_REGISTRY.FIRE.dangerHotline.callFirst.th).toBe("โทรดับเพลิงก่อน");
    for (const type of Object.values(IncidentType).filter((t) => EXPECTED[t] === "1669")) {
      expect(INCIDENT_REGISTRY[type].dangerHotline.callFirst.th).toBe("โทรกู้ชีพก่อน");
    }
  });

  it("แหล่งอ้างอิง: ข้อที่ยืนยันแล้วเป็นเว็บรัฐ (https + .go.th) · ข้อที่ยังไม่มีคือรายการรอผู้ตรวจ TF-73", () => {
    for (const type of Object.values(IncidentType)) {
      const { source } = INCIDENT_REGISTRY[type].dangerHotline;
      if (PENDING_REVIEW.includes(type)) {
        expect(source).toBeUndefined();
      } else {
        expect(source).toMatch(/^https:\/\/[^/]*\.go\.th\//);
      }
    }
  });

  it("ยังไม่เลือกประเภท = 1669 เหมือนเดิม", () => {
    expect(dangerHotlineFor(undefined).number).toBe("1669");
    expect(dangerHotlineFor(null).number).toBe("1669");
  });
});

describe("TF-112 DangerCallBar วาดตามประเภทเหตุ", () => {
  const render = (type: IncidentType | undefined, locale: "th" | "en") =>
    renderToStaticMarkup(
      <I18nProvider locale={locale} text={locale === "th" ? REPORTER_TEXT_TH : REPORTER_TEXT_EN}>
        <DangerCallBar incidentType={type} />
      </I18nProvider>,
    );

  it("ไฟไหม้: ปุ่ม tel:199 และข้อความโทรดับเพลิง (ไทย/อังกฤษ)", () => {
    const th = render(IncidentType.FIRE, "th");
    expect(th).toContain('href="tel:199"');
    expect(th).toContain("มีสัญญาณอันตราย โทรดับเพลิงก่อน แล้วค่อยกรอกต่อ");
    expect(th).toContain("โทร 199");
    expect(th).not.toContain("tel:1669");
    const en = render(IncidentType.FIRE, "en");
    expect(en).toContain('href="tel:199"');
    expect(en).toContain("call 199 (fire service) first");
    expect(en).not.toMatch(/[฀-๿]/);
  });

  it.each(Object.values(IncidentType))("%s: ปุ่มโทรเบอร์ตามทะเบียน", (type) => {
    expect(render(type, "th")).toContain(`href="tel:${EXPECTED[type]}"`);
  });

  it("ยังไม่เลือกประเภท: tel:1669 และข้อความโทรกู้ชีพ", () => {
    const html = render(undefined, "th");
    expect(html).toContain('href="tel:1669"');
    expect(html).toContain("โทรกู้ชีพก่อน");
  });
});
