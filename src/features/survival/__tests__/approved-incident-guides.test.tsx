import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { INCIDENT_REGISTRY, IncidentType } from "@/lib/domain/incidents";
import { REPORTER_TEXT_TH } from "@/lib/i18n/reporter-text";
import { REPORTER_TEXT_EN } from "@/lib/i18n/reporter-text.en";
import { ApprovedIncidentGuidesList } from "../ApprovedIncidentGuides";
import { loadApprovedOtherIncidents } from "../approved-incidents";

describe("ApprovedIncidentGuidesList (TF-94)", () => {
  it("ไม่แสดงหัวข้อหรือกล่องใดๆ เมื่อไม่มีประเภทอื่นที่ผ่านการตรวจ", () => {
    const html = renderToStaticMarkup(
      <ApprovedIncidentGuidesList incidents={[]} locale="th" t={REPORTER_TEXT_TH.survival} />,
    );
    expect(html).toBe("");
  });

  it("แสดงหัวข้อพับได้ (<details> + <ul>) ใช้ข้อความ waitingAdvice จากทะเบียนเหตุ พร้อมแหล่งที่มาภาษาไทย", () => {
    const html = renderToStaticMarkup(
      <ApprovedIncidentGuidesList
        incidents={[IncidentType.FIRE, IncidentType.COLLAPSE]}
        locale="th"
        t={REPORTER_TEXT_TH.survival}
      />,
    );
    expect(html).toContain('data-testid="survival-other-incidents"');
    expect(html).toContain('data-testid="survival-incident-FIRE"');
    expect(html).toContain('data-testid="survival-incident-COLLAPSE"');
    expect(html).toContain(INCIDENT_REGISTRY.FIRE.label.th);
    expect(html).toContain(INCIDENT_REGISTRY.FIRE.waitingAdvice[0].text.th);
    expect(html).toContain(INCIDENT_REGISTRY.COLLAPSE.waitingAdvice[0].text.th);
    expect(html).toContain("แหล่งที่มา");
    expect(html).toContain('href="https://www.disaster.go.th/apiv1/clickdownload/download/1606"');
    // ใช้ <ul> ไม่ใช่ <ol> เพื่อไม่ให้กระทบตัวนับ 3 ช่วงน้ำท่วม (details ol > li = 15)
    expect(html).toContain("<ul");
    expect(html).not.toContain("<ol");
  });

  it("โหมด EN ใช้ข้อความอังกฤษทั้งหมด ไม่มีอักษรไทย และมีลิงก์แหล่งที่มา", () => {
    const html = renderToStaticMarkup(
      <ApprovedIncidentGuidesList
        incidents={[IncidentType.FIRE, IncidentType.MEDICAL, IncidentType.COLLAPSE]}
        locale="en"
        t={REPORTER_TEXT_EN.survival}
      />,
    );
    expect(html).toContain("Other emergency guides");
    expect(html).toContain(INCIDENT_REGISTRY.MEDICAL.label.en);
    expect(html).toContain(INCIDENT_REGISTRY.MEDICAL.waitingAdvice[0].text.en);
    expect(html).toContain("Source");
    expect(html).not.toMatch(/[\u0E00-\u0E7F]/);
  });
});

// แทน e2e ที่เคยแก้ incident_types จริง (ข้อมูลร่วม test อื่นเห็นค่าผิด): ตารางปลอมที่กรอง content_approved
// เหมือนฐานข้อมูล แล้วโหลด + วาดจริง — ตัดสินว่าประเภทไหนแสดง/ไม่แสดงครบทั้งไทยและอังกฤษ
describe("TF-94 ประเภทไหนแสดงบน /survival (ตารางปลอม ไม่แตะฐานข้อมูลจริง)", () => {
  function fakeTable(rows: { code: string; content_approved: boolean }[]) {
    return {
      from: () => ({
        select: () => ({
          eq: (column: "content_approved", value: true) => ({
            abortSignal: async () => ({
              data: rows.filter((row) => row[column] === value).map(({ code }) => ({ code })),
              error: null,
            }),
          }),
        }),
      }),
    };
  }
  async function render(rows: { code: string; content_approved: boolean }[], locale: "th" | "en") {
    const incidents = await loadApprovedOtherIncidents(fakeTable(rows));
    return renderToStaticMarkup(
      <ApprovedIncidentGuidesList
        incidents={incidents}
        locale={locale}
        t={locale === "th" ? REPORTER_TEXT_TH.survival : REPORTER_TEXT_EN.survival}
      />,
    );
  }

  it("ยังไม่มีประเภทอื่นผ่านการตรวจ (ผ่านแค่น้ำท่วม) → ไม่แสดงส่วนนี้เลย ทั้งไทยและอังกฤษ", async () => {
    const rows = [
      { code: "FLOOD", content_approved: true },
      { code: "ANIMAL", content_approved: false },
      { code: "FIRE", content_approved: false },
    ];
    expect(await render(rows, "th")).toBe("");
    expect(await render(rows, "en")).toBe("");
  });

  it("แสดงเฉพาะประเภทที่ผ่าน ไม่แสดงที่ยังไม่ผ่าน และไม่ซ้ำน้ำท่วม", async () => {
    const rows = [
      { code: "FLOOD", content_approved: true },
      { code: "ANIMAL", content_approved: true },
      { code: "FIRE", content_approved: false },
      { code: "ROAD_ACCIDENT", content_approved: true },
    ];
    for (const locale of ["th", "en"] as const) {
      const html = await render(rows, locale);
      expect(html).toContain('data-testid="survival-incident-ANIMAL"');
      expect(html).toContain('data-testid="survival-incident-ROAD_ACCIDENT"');
      expect(html).not.toContain('data-testid="survival-incident-FIRE"');
      expect(html).not.toContain('data-testid="survival-incident-FLOOD"');
      expect(html).toContain(INCIDENT_REGISTRY.ANIMAL.waitingAdvice[0].text[locale]);
    }
    expect(await render(rows, "en")).not.toMatch(/[\u0E00-\u0E7F]/);
  });
});
