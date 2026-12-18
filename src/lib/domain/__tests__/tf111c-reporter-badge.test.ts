import { describe, expect, it } from "vitest";
import {
  BYSTANDER_LABEL,
  BYSTANDER_MANUAL_PIN_LABEL,
  LocationSource,
  ON_BEHALF_ADMIN_AREA_LABEL,
  ON_BEHALF_MANUAL_PIN_LABEL,
  onBehalfLocationBadge,
  reporterBadge,
} from "@/lib/domain";

// TF-111C: ป้ายผู้แจ้งสำหรับกู้ภัย/แอดมิน — ฟังก์ชันใหม่ ไม่แก้ onBehalfLocationBadge เดิม
describe("TF-111C reporterBadge", () => {
  it("ผู้พบเห็นเหตุ + GPS → ผู้พบเห็นเหตุแจ้ง (GPS = จุดเกิดเหตุ ไม่ต้องเตือนเพิ่ม)", () => {
    expect(reporterBadge({ reportedByBystander: true, locationSource: LocationSource.GPS })).toBe(
      "ผู้พบเห็นเหตุแจ้ง",
    );
    expect(BYSTANDER_LABEL).toBe("ผู้พบเห็นเหตุแจ้ง");
  });

  it("ผู้พบเห็นเหตุ + ปักหมุดเอง → ต่อท้าย · ปักหมุดเอง", () => {
    expect(
      reporterBadge({ reportedByBystander: true, locationSource: LocationSource.MANUAL_PIN }),
    ).toBe(BYSTANDER_MANUAL_PIN_LABEL);
    expect(BYSTANDER_MANUAL_PIN_LABEL).toBe("ผู้พบเห็นเหตุแจ้ง · ปักหมุดเอง");
  });

  it("แจ้งแทนใช้ป้ายเดิมของ TF-101D", () => {
    expect(
      reporterBadge({ reportedOnBehalf: true, locationSource: LocationSource.ADMIN_AREA }),
    ).toBe(ON_BEHALF_ADMIN_AREA_LABEL);
    expect(
      reporterBadge({ reportedOnBehalf: true, locationSource: LocationSource.MANUAL_PIN }),
    ).toBe(ON_BEHALF_MANUAL_PIN_LABEL);
  });

  it("แจ้งเอง / ไม่มีข้อมูล → ไม่มีป้าย", () => {
    expect(reporterBadge({ locationSource: LocationSource.GPS })).toBeNull();
    expect(
      reporterBadge({ reportedOnBehalf: false, reportedByBystander: false, locationSource: null }),
    ).toBeNull();
  });

  it("onBehalfLocationBadge เดิมไม่เปลี่ยน (2 อาร์กิวเมนต์)", () => {
    expect(onBehalfLocationBadge.length).toBe(2);
    expect(onBehalfLocationBadge(false, LocationSource.MANUAL_PIN)).toBeNull();
  });
});
