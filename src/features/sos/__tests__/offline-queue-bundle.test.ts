import { describe, expect, it } from "vitest";
import { reachable } from "./import-graph";

/**
 * TF-89 กันลืม: หน้าคิว SOS ออฟไลน์โหลดบนหน้าแรกตอนเครื่องมีคำขอค้าง — คนที่เน็ตแย่ที่สุด
 * เดิม chunk นี้ราว 380 KB raw (89 KB gzip) เพราะ useI18n ดึงข้อความทั้งฟอร์มและ zod ทั้งชุดมาด้วย
 * คิวไม่ต้องตรวจด้วย sosSchema ในเครื่อง: ฟอร์มตรวจก่อนเข้าคิว และเซิร์ฟเวอร์ตรวจซ้ำทุกครั้ง (4xx = หน้าส่งไม่สำเร็จ TF-66)
 * test นี้ไล่ import ทุกชั้นจาก OfflineSosHomeSupport (รวม import() ของ OfflineSosSupport) แล้วห้ามเจอ zod และ reporter-text
 * (ขนาดจริงวัดใน e2e/pwa.spec.ts › วัดขนาดหน้าแรกเมื่อมีคิว SOS ในเครื่อง)
 */
describe("TF-89 คิว SOS ออฟไลน์โหลดเฉพาะที่จำเป็น", () => {
  const { files, packages } = reachable("features/sos/components/OfflineSosHomeSupport.tsx");

  it("ไม่โหลด zod", () => {
    expect(packages.filter((name) => name === "zod" || name.startsWith("zod/"))).toEqual([]);
    expect(files).not.toContain("lib/domain/zod-locale.ts");
    expect(files).not.toContain("lib/domain/sos-schema.ts");
  });

  it("ไม่โหลดข้อความหน้าจอผู้แจ้งทั้งชุด (ใช้ offline-text.ts)", () => {
    expect(files).toContain("lib/i18n/offline-text.ts");
    expect(files).not.toContain("lib/i18n/reporter-text.ts");
    expect(files).not.toContain("lib/i18n/reporter-text.en.ts");
    expect(files).not.toContain("lib/i18n/I18nProvider.tsx");
    expect(files).not.toContain("features/sos/sos-text.ts");
  });

  it("ไล่ import ได้จริง (เจอไฟล์ที่คิวใช้ส่ง)", () => {
    expect(files).toEqual(
      expect.arrayContaining([
        "features/sos/components/OfflineSosSupport.tsx",
        "features/sos/offline-queue-core.js",
        "features/sos/sent-case.ts",
        "lib/domain/sms-format.ts",
      ]),
    );
  });
});
