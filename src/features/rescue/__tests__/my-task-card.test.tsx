import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CaseStatus } from "../../../lib/domain";
import { MyTaskCard, type MyTask } from "../components/MyTaskCard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("../actions", () => ({ addCaseNote: vi.fn(), advanceCaseStatus: vi.fn() }));
vi.mock("../components/CaseContact", () => ({ CaseContact: () => null }));

const task: MyTask = {
  id: "11111111-1111-4111-8111-111111111111",
  case_code: "FL-2612-0001",
  status: CaseStatus.ACCEPTED,
  version: 2,
  incident_type: "FLOOD",
  urgency: "RED",
  lat: 13.75,
  lng: 100.5,
  landmark: "หน้าวัด",
  district: null,
  province: null,
  notes: [],
};

function render(status: CaseStatus) {
  return renderToStaticMarkup(createElement(MyTaskCard, { task: { ...task, status } }));
}

describe("TF-76 ปุ่มนำทางในการ์ดงานของฉัน", () => {
  it("ACCEPTED: เหลือปุ่มเดียว ไม่มีปุ่ม 'เริ่มเดินทาง' หรือ 'นำทางไปจุดเกิดเหตุ' แยก", () => {
    const html = render(CaseStatus.ACCEPTED);
    expect(html).not.toContain("นำทางไปจุดเกิดเหตุ");
    expect(html).not.toMatch(/>เริ่มเดินทาง</);
    // ก่อน hydrate ปิดไว้ (กดแล้วแผนที่เปิดแต่สถานะไม่เปลี่ยน = การกดหาย)
    expect(html).toContain("กำลังโหลด...");
  });

  it.each([CaseStatus.EN_ROUTE, CaseStatus.ON_SITE])(
    "%s: ลิงก์นำทางเปิดแผนที่อย่างเดียว คู่กับปุ่มสถานะถัดไป",
    (status) => {
      const html = render(status);
      expect(html).toContain(
        'href="https://www.google.com/maps/dir/?api=1&amp;destination=13.75,100.5"',
      );
      expect(html).toContain("นำทางไปจุดเกิดเหตุ");
      expect(html).not.toContain("เริ่มเดินทางและนำทาง");
      expect(html).toContain(status === CaseStatus.EN_ROUTE ? "ถึงที่เกิดเหตุ" : "ช่วยเสร็จแล้ว");
    },
  );
});
