import { describe, expect, it, vi } from "vitest";
import { RescueCaseSort } from "../../../lib/domain";
import { fetchRescueCasePage } from "../rescue-cases";

// TF-101A: list_rescue_cases ส่ง reported_on_behalf มาด้วย (หน้าจอแสดงป้ายใน TF-101D)
function row(id: string, reportedOnBehalf?: boolean | null) {
  return {
    id,
    case_code: `TF101A-${id}`,
    status: "NEW" as const,
    incident_type: "FLOOD" as const,
    urgency: "YELLOW" as const,
    triage_reasons: ["WATER_LEVEL_UNKNOWN"],
    system_urgency: "YELLOW" as const,
    urgency_override_reason: null,
    priority_score: 50,
    created_at: "2026-12-11T00:00:00.000Z",
    lat: 18.57,
    lng: 99.0,
    accuracy_m: null,
    location_source: "MANUAL_PIN",
    province: "ลำพูน",
    district: "เมืองลำพูน",
    subdistrict: "ในเมือง",
    landmark: "บ้านยาย",
    adults: 0,
    elderly: 1,
    bedridden: 0,
    children: 0,
    pets: 0,
    ...(reportedOnBehalf === undefined ? {} : { reported_on_behalf: reportedOnBehalf }),
    distance_m: null,
    sort_k1: "k1",
    sort_k2: "k2",
    sort_k3: "k3",
    total_count: 3,
  };
}

describe("TF-101A รายการเคสบอกว่าเป็นเคสแจ้งแทน", () => {
  it("แปลง reported_on_behalf เป็น reportedOnBehalf · ไม่มีค่า/null ถือว่าไม่ใช่", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [row("a", true), row("b", false), row("c", null), row("d")],
      error: null,
    });
    const page = await fetchRescueCasePage(
      { rpc: rpc as never },
      {
        sort: RescueCaseSort.PRIORITY,
        radiusM: null,
        location: null,
      },
    );
    expect(page.cases.map((item) => item.reportedOnBehalf)).toEqual([true, false, false, false]);
  });
});
