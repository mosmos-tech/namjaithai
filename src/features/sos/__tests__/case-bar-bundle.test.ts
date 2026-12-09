import { describe, expect, it } from "vitest";
import { reachable } from "./import-graph";

/**
 * TF-86 กันลืม: แถบเคสของฉัน (TF-81) โหลดบนหน้าแรกตอนเครื่องมีเคส — คนที่เพิ่งส่ง SOS อยู่ในเหตุการณ์และเน็ตช้า
 * เดิม chunk นี้ราว 750 KB เพราะติด zod ทั้งชุด และข้อความหน้าจอผู้แจ้งทั้งฟอร์มมาด้วย
 * test นี้ไล่ import ทุกชั้นจาก DeviceConfirmationBanner แล้วห้ามเจอ zod และ reporter-text
 * (ขนาดจริงวัดใน e2e/pwa.spec.ts › วัดขนาดหน้าแรกเมื่อมีเคสในเครื่อง)
 */
describe("TF-86 แถบเคสของฉันโหลดเฉพาะที่จำเป็น", () => {
  const { files, packages } = reachable("features/sos/components/DeviceConfirmationBanner.tsx");

  it("ไม่โหลด zod", () => {
    expect(packages.filter((name) => name === "zod" || name.startsWith("zod/"))).toEqual([]);
    expect(files).not.toContain("lib/domain/zod-locale.ts");
  });

  it("ไม่โหลดข้อความหน้าจอผู้แจ้งทั้งชุด (ใช้ case-bar-text.ts)", () => {
    expect(files).toContain("lib/i18n/case-bar-text.ts");
    expect(files).not.toContain("lib/i18n/reporter-text.ts");
    expect(files).not.toContain("lib/i18n/reporter-text.en.ts");
    expect(files).not.toContain("lib/i18n/I18nProvider.tsx");
  });

  it("ไล่ import ได้จริง (เจอไฟล์ที่แถบเคสใช้)", () => {
    expect(files).toEqual(
      expect.arrayContaining([
        "features/sos/case-bar.ts",
        "features/sos/device-cases.ts",
        "features/sos/components/ConfirmationActions.tsx",
        "lib/domain/case-status.ts",
        "lib/domain/tracking-path.ts",
      ]),
    );
  });
});
