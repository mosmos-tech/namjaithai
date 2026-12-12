import { describe, expect, it } from "vitest";
import {
  ADMIN_AREA_LOCATION_LABEL,
  caseExportCsv,
  daysOfMonth,
  formatCanSelfEvacuate,
  formatDangerSigns,
  formatQuestionAnswer,
  formatRevealedContacts,
  INCIDENT_REGISTRY,
  LocationSource,
  locationAccuracyWarning,
  NO_VICTIM_PHONE_LABEL,
  ON_BEHALF_ADMIN_AREA_LABEL,
  ON_BEHALF_MANUAL_PIN_LABEL,
  onBehalfLocationBadge,
  unitProxyTotals,
  unitStatsCsv,
  unitTotals,
  UNKNOWN_PROXY_ANSWER_LABEL,
  type CaseExportRow,
  type UnitMonthlyRow,
} from "..";
import { incidentChartData } from "@/features/unit-stats/chart-data";

describe("TF-101D ป้ายแจ้งแทนและพิกัดจุดกลางตำบล", () => {
  it("เคสปกติไม่ขึ้นป้ายแจ้งแทน · เคสแจ้งแทนแสดงปักหมุดเองหรือจุดกลางตำบลตาม location_source", () => {
    expect(onBehalfLocationBadge(false, LocationSource.MANUAL_PIN)).toBeNull();
    expect(onBehalfLocationBadge(null, LocationSource.ADMIN_AREA)).toBeNull();
    expect(onBehalfLocationBadge(true, LocationSource.MANUAL_PIN)).toBe(ON_BEHALF_MANUAL_PIN_LABEL);
    expect(onBehalfLocationBadge(true, LocationSource.ADMIN_AREA)).toBe(ON_BEHALF_ADMIN_AREA_LABEL);
    expect(locationAccuracyWarning(LocationSource.ADMIN_AREA, null)).toEqual({
      level: "warn",
      text: ADMIN_AREA_LOCATION_LABEL,
    });
  });
});

describe("TF-101D เบอร์ติดต่อสองคน (ผู้ประสบภัยก่อน แล้วผู้แจ้งแทน)", () => {
  it("เรียงผู้ประสบภัยขึ้นก่อนเสมอ แม้ข้อมูลที่ส่งมาจะสลับลำดับ", () => {
    const items = formatRevealedContacts(
      [
        { name: "ลูกชาย", phone: "0811111111", lineId: "@son", address: null, role: "REPORTER" },
        {
          name: "คุณแม่",
          phone: "0822222222",
          lineId: null,
          address: "บ้านเลขที่ 1",
          role: "VICTIM",
          relationship: "แม่",
        },
      ],
      true,
    );
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      role: "VICTIM",
      heading: "ผู้ประสบภัย (แม่)",
      name: "คุณแม่",
      phone: "0822222222",
      noPhoneNotice: null,
    });
    expect(items[1]).toMatchObject({
      role: "REPORTER",
      heading: "ผู้แจ้งแทน",
      name: "ลูกชาย",
      phone: "0811111111",
      noPhoneNotice: null,
    });
  });

  it("เมื่อผู้ประสบภัยไม่มีเบอร์ แสดงข้อความ ไม่มีเบอร์ ติดต่อผ่านผู้แจ้ง", () => {
    const items = formatRevealedContacts(
      [
        { name: "คุณตา", phone: null, lineId: null, address: null, role: "VICTIM", relationship: "ตา" },
        { name: "หลาน", phone: "0833333333", lineId: null, address: null, role: "REPORTER" },
      ],
      true,
    );
    expect(items[0]).toMatchObject({
      role: "VICTIM",
      heading: "ผู้ประสบภัย (ตา)",
      phone: null,
      noPhoneNotice: NO_VICTIM_PHONE_LABEL,
    });
    expect(items[1]).toMatchObject({
      role: "REPORTER",
      phone: "0833333333",
      noPhoneNotice: null,
    });
  });

  it("เคสปกติที่ถูกรวมเคสซ้ำ (มีผู้แจ้งหลายคนแต่ไม่ใช่แจ้งแทน) ไม่ใส่ป้ายผู้แจ้งแทน", () => {
    const items = formatRevealedContacts(
      [
        { name: "สมชาย", phone: "0812345678", lineId: null, address: null, role: "REPORTER" },
        { name: "สมหญิง", phone: "0898765432", lineId: null, address: null, role: "REPORTER" },
      ],
      false,
    );
    expect(items).toHaveLength(2);
    expect(items[0].heading).toBeNull();
    expect(items[1].heading).toBeNull();
  });

  it("เคสปกติ (ผู้แจ้งคนเดียว) ไม่ใส่หัวข้อแจ้งแทนซ้ำซ้อน", () => {
    const items = formatRevealedContacts(
      [{ name: "สมชาย", phone: "0812345678", lineId: null, address: null, role: "REPORTER" }],
      false,
    );
    expect(items).toHaveLength(1);
    expect(items[0].heading).toBeNull();
    expect(items[0].noPhoneNotice).toBeNull();
  });
});

describe("TF-101D แสดงผล UNKNOWN จาก TF-101B (ไม่แสดงเป็น ไม่ได้/ใช่/ว่าง/error)", () => {
  it("formatCanSelfEvacuate แปลง UNKNOWN, true, false ได้ถูกต้อง", () => {
    expect(formatCanSelfEvacuate("UNKNOWN")).toBe(UNKNOWN_PROXY_ANSWER_LABEL);
    expect(formatCanSelfEvacuate(true)).toBe("ได้");
    expect(formatCanSelfEvacuate(false)).toBe("ไม่ได้");
    expect(formatCanSelfEvacuate(undefined)).toBeNull();
  });

  it("formatQuestionAnswer ไม่ตีความ UNKNOWN เป็น ใช่ ในคำถาม boolean", () => {
    const boolQuestion = {
      key: "isTrapped",
      label: { th: "ติดค้างไหม", en: "Trapped?" },
      kind: "boolean" as const,
      required: false,
    };
    expect(formatQuestionAnswer(boolQuestion, "UNKNOWN")).toBe(UNKNOWN_PROXY_ANSWER_LABEL);
    expect(formatQuestionAnswer(boolQuestion, true)).toBe("ใช่");
    expect(formatQuestionAnswer(boolQuestion, false)).toBe("ไม่ใช่");
  });

  it("formatQuestionAnswer ไม่ทับตัวเลือก UNKNOWN ที่มีอยู่ในคำถาม choice (เช่น WATER_RESCUE submersionDuration)", () => {
    const submersion = INCIDENT_REGISTRY.WATER_RESCUE.questions.find(
      (q) => q.key === "submersionDuration",
    )!;
    expect(formatQuestionAnswer(submersion, "UNKNOWN")).toBe("ไม่ทราบเวลาแน่ชัด");
  });

  it("formatDangerSigns คืนข้อความ ไม่ทราบ (ผู้แจ้งแทนตอบ) เมื่อ dangerSignsUnknown = true", () => {
    const flood = INCIDENT_REGISTRY.FLOOD;
    expect(formatDangerSigns({ dangerSignsUnknown: true }, flood)).toEqual({
      signs: [],
      unknown: true,
      unknownLabel: UNKNOWN_PROXY_ANSWER_LABEL,
    });
    expect(formatDangerSigns({ dangerSigns: ["UNCONSCIOUS"] }, flood)).toEqual({
      signs: ["มีคนหมดสติ"],
      unknown: false,
      unknownLabel: null,
    });
  });
});

describe("TF-101D PROXY_CONFIRMED ในผลงานหน่วยและไฟล์ส่งออก", () => {
  it("caseExportCsv แปลง PROXY_CONFIRMED เป็น ผู้แจ้งแทนยืนยัน", () => {
    const row: CaseExportRow = {
      case_code: "FL-2612-0001",
      created_at: "2026-12-12T03:00:00Z",
      incident_type: "FLOOD",
      urgency: "YELLOW",
      status: "RESOLVED",
      province: "กรุงเทพมหานคร",
      district: "พระนคร",
      subdistrict: "พระบรมมหาราชวัง",
      unit_name: "หน่วย ก",
      closed_at: "2026-12-12T04:00:00Z",
      close_confirmation: "PROXY_CONFIRMED",
      reporter_locale: "th",
    };
    const csv = caseExportCsv([row]);
    expect(csv).toContain(",ผู้แจ้งแทนยืนยัน,ไทย");
  });

  it("unitProxyTotals, incidentChartData และ unitStatsCsv นับแยกผู้แจ้งแทนยืนยันออกจาก helped", () => {
    const now = new Date("2026-12-12T05:00:00Z");
    const monthlyRows: UnitMonthlyRow[] = [
      {
        month: "2026-12-01",
        incident_type: "FLOOD",
        helped: 1,
        proxy_confirmed: 2,
        lead_closed: 1,
        referred: 0,
        released: 0,
        people_helped: 7,
      },
      {
        month: "2026-11-01",
        incident_type: "FLOOD",
        helped: 3,
        proxy_confirmed: 1,
        lead_closed: 0,
        referred: 0,
        released: 0,
        people_helped: 5,
      },
    ];
    // unitTotals เดิมยังคงคืน 3 คีย์และนับ helped เฉพาะ REPORTER_CONFIRMED
    expect(unitTotals(monthlyRows, now)).toEqual({
      helpedThisMonth: 1,
      helpedAll: 4,
      peopleHelped: 12,
    });
    expect(unitProxyTotals(monthlyRows, now)).toEqual({
      proxyConfirmedThisMonth: 2,
      proxyConfirmedAll: 3,
    });

    const bars = daysOfMonth(
      [
        {
          day: "2026-12-12",
          incident_type: "FLOOD",
          helped: 1,
          proxy_confirmed: 2,
          lead_closed: 0,
          referred: 0,
          released: 0,
          people_helped: 5,
        },
      ],
      "2026-12",
    );
    const chart = incidentChartData(bars, "day");
    expect(chart.series.map((s) => s.label)).toEqual(["น้ำท่วม", "ผู้แจ้งแทนยืนยัน"]);
    expect(chart.bars[11].values).toEqual([1, 2]);
    expect(chart.table.columns).toContain("ผู้แจ้งแทนยืนยัน");
    expect(chart.table.rows[11]).toEqual([1, 1, 2, 0, 0, 0, 5]);

    // เคสที่มีเฉพาะ PROXY_CONFIRMED (helped = 0) กราฟต้องยังมีแท่งและ legend ของผู้แจ้งแทนยืนยัน
    const proxyOnlyBars = daysOfMonth(
      [
        {
          day: "2026-12-12",
          incident_type: "FLOOD",
          helped: 0,
          proxy_confirmed: 3,
          lead_closed: 0,
          referred: 0,
          released: 0,
          people_helped: 4,
        },
      ],
      "2026-12",
    );
    const proxyOnlyChart = incidentChartData(proxyOnlyBars, "day");
    expect(proxyOnlyChart.series.map((s) => s.label)).toEqual(["ผู้แจ้งแทนยืนยัน"]);
    expect(proxyOnlyChart.bars[11].values).toEqual([3]);

    const csv = unitStatsCsv("หน่วย ก", bars, "day");
    const lines = csv.slice(1).trimEnd().split("\r\n");
    expect(lines[0]).toContain("ช่วยสำเร็จ (ผู้แจ้งแทนยืนยัน)");
    expect(lines[12]).toBe("หน่วย ก,2026-12-12,1,2,0,0,0,5,1");
  });
});
