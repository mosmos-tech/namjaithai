import { describe, expect, it } from "vitest";
import { Need, Urgency, WaterLevel } from "../enums";
import { IncidentType } from "../incidents";
import { computeTriage, TriageReason, type TriageInput } from "../triage";

/**
 * TF-101B: แจ้งแทนตอบ "ไม่ทราบ" (สัญญาณอันตราย / ออกเองได้ไหม)
 * หลัก: คำตอบ "ไม่ทราบ" ห้ามได้ระดับต่ำกว่าชุดเดียวกันที่ตอบแบบเบาที่สุด
 * (สัญญาณอันตราย = ไม่มี, ออกเองได้ = ได้) และไม่ทราบสัญญาณอันตรายไม่ใช่แดงทุกเคส
 */
const RANK: Record<Urgency, number> = { GREEN: 0, YELLOW: 1, RED: 2 };
const WATER: (WaterLevel | undefined)[] = [undefined, ...Object.values(WaterLevel)];
const NEEDS: Need[][] = [[], [Need.DRINKING_WATER], [Need.EVACUATION_BOAT], [Need.ANIMAL_RESPONSE]];
const GROUPS = [
  { elderly: 0, bedridden: 0, children: 0, hasDisabled: false, hasInjured: false },
  { elderly: 1, bedridden: 0, children: 0, hasDisabled: false, hasInjured: false },
  { elderly: 0, bedridden: 1, children: 0, hasDisabled: false, hasInjured: false },
  { elderly: 0, bedridden: 0, children: 0, hasDisabled: true, hasInjured: false },
];

/** ทุกชุดคำตอบที่ผู้แจ้งตอบได้ (ไม่รวมสัญญาณอันตรายที่ติ๊ก — ข้อนี้คือสิ่งที่ "ไม่ทราบ") */
function* answers(): Generator<Omit<TriageInput, "dangerSigns" | "canSelfEvacuate">> {
  for (const incidentType of Object.values(IncidentType))
    for (const waterLevel of incidentType === IncidentType.FLOOD ? WATER : [undefined])
      for (const needs of NEEDS)
        for (const group of GROUPS) yield { incidentType, waterLevel, needs, ...group };
}

const benign = (base: Omit<TriageInput, "dangerSigns" | "canSelfEvacuate">) =>
  computeTriage({ ...base, dangerSigns: [], canSelfEvacuate: true });

describe("TF-101B ไม่ทราบ ห้ามทำให้ระดับต่ำลง", () => {
  it("ทุกชุดคำตอบ: ไม่ทราบข้อใด/ทั้งสองข้อ ได้ระดับ ≥ ชุดเดียวกันที่ตอบแบบเบาที่สุด และมี ANSWER_UNKNOWN", () => {
    let checked = 0;
    for (const base of answers()) {
      const floor = RANK[benign(base).level];
      for (const unknownAnswers of [
        { dangerSigns: true },
        { canSelfEvacuate: true },
        { dangerSigns: true, canSelfEvacuate: true },
      ]) {
        // ค่า canSelfEvacuate ที่ส่งมาถูกเมินเมื่อไม่ทราบ — ส่ง true (เบาที่สุด) เพื่อพิสูจน์ว่าไม่ถูกใช้
        const result = computeTriage({
          ...base,
          dangerSigns: [],
          canSelfEvacuate: true,
          unknownAnswers,
        });
        expect(RANK[result.level]).toBeGreaterThanOrEqual(floor);
        expect(result.reasons).toContain(TriageReason.ANSWER_UNKNOWN);
        if (unknownAnswers.dangerSigns) expect(result.level).not.toBe(Urgency.GREEN);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(500);
  });

  it("ไม่ทราบว่าออกเองได้ไหม = เหมือนตอบออกเองไม่ได้ (บวกเหตุผล ANSWER_UNKNOWN)", () => {
    for (const base of answers()) {
      const unknown = computeTriage({
        ...base,
        dangerSigns: [],
        canSelfEvacuate: true,
        unknownAnswers: { canSelfEvacuate: true },
      });
      const cannot = computeTriage({ ...base, dangerSigns: [], canSelfEvacuate: false });
      expect(unknown.level).toBe(cannot.level);
      expect(unknown.reasons.filter((r) => r !== TriageReason.ANSWER_UNKNOWN)).toEqual(
        cannot.reasons,
      );
    }
  });

  it("ไม่ทราบสัญญาณอันตรายไม่ใช่แดงทุกเคส", () => {
    const levels = new Set<Urgency>();
    for (const base of answers())
      levels.add(
        computeTriage({
          ...base,
          dangerSigns: [],
          canSelfEvacuate: true,
          unknownAnswers: { dangerSigns: true },
        }).level,
      );
    expect(levels.has(Urgency.YELLOW)).toBe(true);
  });

  it("ไม่ส่ง unknownAnswers หรือส่ง false = ผลเหมือนเดิมทุกชุด (เคสปกติไม่เปลี่ยน)", () => {
    for (const base of answers())
      for (const canSelfEvacuate of [true, false]) {
        const before = computeTriage({ ...base, dangerSigns: [], canSelfEvacuate });
        expect(
          computeTriage({
            ...base,
            dangerSigns: [],
            canSelfEvacuate,
            unknownAnswers: { dangerSigns: false, canSelfEvacuate: false },
          }),
        ).toEqual(before);
      }
  });
});

// ตัวอย่างใน docs/triage-evidence.md (TF-101B)
const flood = (over: Partial<TriageInput>): TriageInput => ({
  incidentType: IncidentType.FLOOD,
  dangerSigns: [],
  canSelfEvacuate: true,
  elderly: 0,
  bedridden: 0,
  children: 0,
  hasDisabled: false,
  hasInjured: false,
  needs: [],
  ...over,
});

describe("TF-101B ตัวอย่างในเอกสาร", () => {
  it("1. ผู้สูงอายุ · ไม่ทราบทั้งสองข้อ · ไม่ทราบระดับน้ำ → เหลือง", () => {
    expect(
      computeTriage(
        flood({ elderly: 1, unknownAnswers: { dangerSigns: true, canSelfEvacuate: true } }),
      ),
    ).toEqual({
      level: Urgency.YELLOW,
      reasons: [
        TriageReason.CANNOT_SELF_EVACUATE,
        TriageReason.VULNERABLE_PEOPLE,
        TriageReason.ANSWER_UNKNOWN,
        TriageReason.WATER_LEVEL_UNKNOWN,
      ],
    });
  });

  it("2. ไม่ทราบทั้งสองข้อ · น้ำถึงเอว–อก → แดง", () => {
    expect(
      computeTriage(
        flood({
          waterLevel: WaterLevel.WAIST_CHEST,
          unknownAnswers: { dangerSigns: true, canSelfEvacuate: true },
        }),
      ).level,
    ).toBe(Urgency.RED);
  });

  it("3. ผู้ใหญ่ · ไม่ทราบสัญญาณอันตราย · ออกเองได้ · น้ำถึงเข่า · ต้องการแค่น้ำดื่ม → เหลือง (ตอบ ไม่มี = เขียว)", () => {
    const base = { waterLevel: WaterLevel.ANKLE_KNEE, needs: [Need.DRINKING_WATER] };
    expect(computeTriage(flood(base)).level).toBe(Urgency.GREEN);
    expect(computeTriage(flood({ ...base, unknownAnswers: { dangerSigns: true } }))).toEqual({
      level: Urgency.YELLOW,
      reasons: [TriageReason.SUPPLIES_ONLY, TriageReason.ANSWER_UNKNOWN],
    });
  });

  it("4. ผู้ป่วยติดเตียง · ไม่มีสัญญาณอันตราย · ไม่ทราบว่าออกเองได้ · ไม่ทราบระดับน้ำ → แดง (ปรับขึ้น 1 ระดับ)", () => {
    const result = computeTriage(
      flood({ bedridden: 1, unknownAnswers: { canSelfEvacuate: true } }),
    );
    expect(result.level).toBe(Urgency.RED);
    expect(result.reasons).toEqual(
      expect.arrayContaining([TriageReason.ANSWER_UNKNOWN, TriageReason.TRAPPED_ESCALATED]),
    );
  });
});
