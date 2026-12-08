import { describe, it, expect } from "vitest";
import { Need, Urgency, WaterLevel } from "../enums";
import { IncidentType, INCIDENT_REGISTRY } from "../incidents";
import {
  computeTriage,
  TriageReason,
  triageReasonLabel,
  triageReasonLabelEn,
  triageReasonLabels,
  type TriageInput,
} from "../triage";

// เคสตั้งต้น = เขียว: ออกเองได้ ไม่มีคนเจ็บ ระดับน้ำข้อเท้า–เข่า ต้องการแค่น้ำดื่ม
const base = (overrides: Partial<TriageInput> = {}): TriageInput => ({
  incidentType: IncidentType.FLOOD,
  dangerSigns: [],
  waterLevel: WaterLevel.ANKLE_KNEE,
  canSelfEvacuate: true,
  elderly: 0,
  bedridden: 0,
  children: 0,
  hasDisabled: false,
  hasInjured: false,
  needs: [Need.DRINKING_WATER],
  ...overrides,
});

describe("computeTriage — ตารางกติกา TF-55 (เจอข้อแรกที่ตรง)", () => {
  describe("แถว 1 แดง: สัญญาณอันตรายของประเภทเหตุ", () => {
    for (const sign of INCIDENT_REGISTRY.FLOOD.dangerSigns) {
      it(`FLOOD: ${sign.label.th} → แดง`, () => {
        const r = computeTriage(base({ dangerSigns: [sign.key] }));
        expect(r.level).toBe(Urgency.RED);
        expect(r.reasons[0]).toBe(TriageReason.DANGER_SIGN);
      });
    }

    it("ทดสอบสัญญาณอันตรายเฉพาะของทุกประเภทเหตุใหม่ 7 ประเภท → แดง", () => {
      const typeSigns: [IncidentType, string][] = [
        [IncidentType.FIRE, "TRAPPED_IN_FIRE"],
        [IncidentType.ROAD_ACCIDENT, "TRAPPED_IN_VEHICLE"],
        [IncidentType.WATER_RESCUE, "PERSON_IN_WATER"],
        [IncidentType.COLLAPSE, "TRAPPED_UNDER_DEBRIS"],
        [IncidentType.ANIMAL, "VENOMOUS_BITE"],
        [IncidentType.MEDICAL, "CRITICAL_MEDICAL_EMERGENCY"],
        [IncidentType.OTHER, "SEVERE_HAZARD"],
      ];

      for (const [type, signKey] of typeSigns) {
        const r = computeTriage(
          base({
            incidentType: type,
            dangerSigns: [signKey],
            waterLevel: undefined,
            canSelfEvacuate: true,
          }),
        );
        expect(r.level, `${type} with ${signKey} must be RED`).toBe(Urgency.RED);
        expect(r.reasons[0]).toBe(TriageReason.DANGER_SIGN);
      }
    });

    it("สัญญาณอันตรายมาก่อนแถวอื่นเสมอ แม้ออกเองได้และน้ำตื้น", () => {
      const r = computeTriage(base({ dangerSigns: ["UNCONSCIOUS"], canSelfEvacuate: true }));
      expect(r).toEqual({ level: Urgency.RED, reasons: [TriageReason.DANGER_SIGN] });
    });
  });

  describe("แถว 2 แดง: น้ำถึงหลังคา หรือถึงอกและออกมาเองไม่ได้", () => {
    it("น้ำถึงหลังคา → แดง แม้ตอบว่าออกเองได้", () => {
      const r = computeTriage(base({ waterLevel: WaterLevel.ROOF, canSelfEvacuate: true }));
      expect(r).toEqual({ level: Urgency.RED, reasons: [TriageReason.WATER_ROOF] });
    });

    for (const level of [WaterLevel.WAIST_CHEST, WaterLevel.FIRST_FLOOR]) {
      it(`น้ำ ${level} + ออกเองไม่ได้ → แดง`, () => {
        const r = computeTriage(base({ waterLevel: level, canSelfEvacuate: false }));
        expect(r).toEqual({ level: Urgency.RED, reasons: [TriageReason.WATER_CHEST_TRAPPED] });
      });
    }

    it("น้ำเอว–อก แต่ออกเองได้ → ไม่เข้าแถวนี้", () => {
      const r = computeTriage(base({ waterLevel: WaterLevel.WAIST_CHEST, canSelfEvacuate: true }));
      expect(r.level).not.toBe(Urgency.RED);
    });
  });

  describe("แถว 3 แดง: ผู้ป่วยติดเตียง และน้ำถึงเอวขึ้นไป", () => {
    it("ติดเตียง 1 คน + น้ำเอว–อก (ออกเองได้) → แดง", () => {
      const r = computeTriage(
        base({ bedridden: 1, waterLevel: WaterLevel.WAIST_CHEST, canSelfEvacuate: true }),
      );
      expect(r).toEqual({ level: Urgency.RED, reasons: [TriageReason.BEDRIDDEN_DEEP_WATER] });
    });

    it("ติดเตียง + น้ำข้อเท้า–เข่า (ออกเองได้) → ไม่แดง (เหลืองจากกลุ่มเปราะบาง)", () => {
      const r = computeTriage(base({ bedridden: 1, waterLevel: WaterLevel.ANKLE_KNEE }));
      expect(r.level).toBe(Urgency.YELLOW);
    });
  });

  describe("แถว 4 เหลือง: ออกเองไม่ได้ หรือมีกลุ่มเปราะบาง", () => {
    it("ออกเองไม่ได้ น้ำตื้น → เหลือง", () => {
      const r = computeTriage(base({ canSelfEvacuate: false }));
      expect(r).toEqual({ level: Urgency.YELLOW, reasons: [TriageReason.CANNOT_SELF_EVACUATE] });
    });

    const vulnerable: [string, Partial<TriageInput>][] = [
      ["ผู้สูงอายุ", { elderly: 1 }],
      ["เด็กเล็ก", { children: 2 }],
      ["ผู้พิการ", { hasDisabled: true }],
      ["ผู้บาดเจ็บที่รู้สึกตัว", { hasInjured: true }],
      ["ผู้ป่วยติดเตียง (น้ำตื้น)", { bedridden: 1 }],
    ];
    for (const [name, patch] of vulnerable) {
      it(`มี${name} → เหลือง`, () => {
        const r = computeTriage(base(patch));
        expect(r).toEqual({ level: Urgency.YELLOW, reasons: [TriageReason.VULNERABLE_PEOPLE] });
      });
    }

    it("ขอเรืออพยพ (ไม่ใช่แค่ของ) → เหลือง", () => {
      const r = computeTriage(base({ needs: [Need.EVACUATION_BOAT] }));
      expect(r).toEqual({ level: Urgency.YELLOW, reasons: [TriageReason.NEEDS_RESCUE] });
    });

    it("เข้าหลายเงื่อนไข เก็บเหตุผลครบทุกข้อ", () => {
      const r = computeTriage(base({ canSelfEvacuate: false, elderly: 1 }));
      expect(r.reasons).toEqual([
        TriageReason.CANNOT_SELF_EVACUATE,
        TriageReason.VULNERABLE_PEOPLE,
      ]);
    });
  });

  describe("แถว 5 เขียว: ออกเองได้ ไม่มีคนเจ็บ ต้องการแค่เสบียงหรือของ", () => {
    it("ต้องการแค่น้ำดื่ม อาหาร ยา → เขียว", () => {
      const r = computeTriage(base({ needs: [Need.DRINKING_WATER, Need.FOOD, Need.MEDICINE] }));
      expect(r).toEqual({ level: Urgency.GREEN, reasons: [TriageReason.SUPPLIES_ONLY] });
    });

    it("ยังไม่ได้เลือกสิ่งที่ต้องการ → เขียว", () => {
      expect(computeTriage(base({ needs: [] })).level).toBe(Urgency.GREEN);
    });
  });
});

describe("computeTriage — กติกาเพิ่ม 1: ไม่ทราบระดับน้ำ ห้ามได้เขียว", () => {
  it("ไม่ตอบระดับน้ำ ทั้งที่ทุกอย่างเป็นเขียว → เหลือง + เหตุผล ไม่ทราบระดับน้ำ", () => {
    const r = computeTriage(base({ waterLevel: undefined }));
    expect(r.level).toBe(Urgency.YELLOW);
    expect(r.reasons).toContain(TriageReason.WATER_LEVEL_UNKNOWN);
    expect(triageReasonLabel[TriageReason.WATER_LEVEL_UNKNOWN]).toBe("ไม่ทราบระดับน้ำ");
  });

  it("ไม่ตอบระดับน้ำ แต่มีสัญญาณอันตราย → ยังแดง และบอกว่าไม่ทราบระดับน้ำ", () => {
    const r = computeTriage(base({ waterLevel: undefined, dangerSigns: ["CHEST_PAIN"] }));
    expect(r.level).toBe(Urgency.RED);
    expect(r.reasons).toEqual([TriageReason.DANGER_SIGN, TriageReason.WATER_LEVEL_UNKNOWN]);
  });

  it("ประเภทเหตุอื่นที่ไม่ใช่น้ำท่วม ไม่ใช้กติกานี้", () => {
    const r = computeTriage(base({ incidentType: IncidentType.MEDICAL, waterLevel: undefined }));
    expect(r.level).toBe(Urgency.GREEN);
  });
});

describe("computeTriage — กติกาเพิ่ม 2: ออกเองไม่ได้ + น้ำลึก/ติดเตียง/พิการ ขึ้นอย่างน้อย 1 ระดับ", () => {
  it("ออกเองไม่ได้ + ผู้พิการ + น้ำข้อเท้า–เข่า: ตาราง = เหลือง → ขึ้นเป็นแดง", () => {
    const r = computeTriage(base({ canSelfEvacuate: false, hasDisabled: true }));
    expect(r.level).toBe(Urgency.RED);
    expect(r.reasons).toContain(TriageReason.TRAPPED_ESCALATED);
  });

  it("ออกเองไม่ได้ + ผู้ป่วยติดเตียง + ถูกน้ำล้อม → แดง", () => {
    const r = computeTriage(
      base({ canSelfEvacuate: false, bedridden: 1, waterLevel: WaterLevel.SURROUNDED }),
    );
    expect(r.level).toBe(Urgency.RED);
    expect(r.reasons).toContain(TriageReason.TRAPPED_ESCALATED);
  });

  it("ออกเองไม่ได้ + ผู้ป่วยติดเตียง + ไม่ทราบระดับน้ำ (น้ำระดับใดก็ได้) → แดง", () => {
    const r = computeTriage(base({ canSelfEvacuate: false, bedridden: 1, waterLevel: undefined }));
    expect(r.level).toBe(Urgency.RED);
  });

  it("ออกเองไม่ได้ + น้ำถึงเอวขึ้นไป → แดง (ตารางให้แดงอยู่แล้ว ไม่ต้องปรับซ้ำ)", () => {
    const r = computeTriage(base({ canSelfEvacuate: false, waterLevel: WaterLevel.WAIST_CHEST }));
    expect(r.level).toBe(Urgency.RED);
    expect(r.reasons).not.toContain(TriageReason.TRAPPED_ESCALATED);
  });

  it("ออกเองได้ + ผู้พิการ → ไม่ปรับขึ้น (เหลืองตามตาราง)", () => {
    const r = computeTriage(base({ canSelfEvacuate: true, hasDisabled: true }));
    expect(r.level).toBe(Urgency.YELLOW);
    expect(r.reasons).not.toContain(TriageReason.TRAPPED_ESCALATED);
  });

  it("ออกเองไม่ได้ น้ำตื้น ไม่มีกลุ่มเสี่ยง → เหลือง ไม่ปรับขึ้น", () => {
    const r = computeTriage(base({ canSelfEvacuate: false }));
    expect(r.level).toBe(Urgency.YELLOW);
  });
});

describe("triageReasonLabel", () => {
  it("ทุกเหตุผลมีข้อความภาษาไทย และไม่บอกรายละเอียดสุขภาพรายคน", () => {
    for (const code of Object.values(TriageReason)) {
      const label = triageReasonLabel[code];
      expect(label.trim()).not.toBe("");
      expect(label).not.toMatch(/หมดสติ|หายใจ|เลือด|หน้าอก/);
    }
  });
});

// ── TF-88 กติกาตามประเภทเหตุ ───────────────────────────────────────────────
// เคสตั้งต้นที่ไม่ใช่น้ำท่วม: ไม่มีระดับน้ำ ออกเองได้ ไม่มีคนเจ็บ ไม่เลือกความต้องการ
const other = (
  incidentType: IncidentType,
  details: Record<string, unknown>,
  overrides: Partial<TriageInput> = {},
): TriageInput => base({ incidentType, waterLevel: undefined, needs: [], details, ...overrides });

describe("computeTriage — TF-88 แดงตามประเภทเหตุ (ไม่ต้องติ๊กสัญญาณอันตราย)", () => {
  it.each<[string, IncidentType, Record<string, unknown>]>([
    ["รถชน มีคนติดค้าง", IncidentType.ROAD_ACCIDENT, { isTrapped: true, injuredCount: 0 }],
    ["งูกัด", IncidentType.ANIMAL, { animalType: "SNAKE", hasBittenOrStung: true }],
    ["คนตกน้ำ 1 คน", IncidentType.WATER_RESCUE, { victimsInWater: 1, isFloatingVisible: true }],
    ["ติดใต้ซากอาคาร", IncidentType.COLLAPSE, { isTrappedUnderDebris: true }],
    ["ติดในควันไฟ", IncidentType.FIRE, { isTrappedInSmoke: true }],
    ["หายใจลำบาก", IncidentType.MEDICAL, { symptomGroup: "BREATHING" }],
    ["เจ็บหน้าอก / หัวใจ", IncidentType.MEDICAL, { symptomGroup: "CHEST_HEART" }],
    ["อ่อนแรง / ชัก / ซึม", IncidentType.MEDICAL, { symptomGroup: "STROKE_SEIZURE" }],
  ])("%s → แดง (INCIDENT_CRITICAL)", (_name, type, details) => {
    const r = computeTriage(other(type, details));
    expect(r).toEqual({ level: Urgency.RED, reasons: [TriageReason.INCIDENT_CRITICAL] });
  });

  it.each<[string, IncidentType, Record<string, unknown>]>([
    ["รถชน ไม่มีคนติดค้าง", IncidentType.ROAD_ACCIDENT, { isTrapped: false }],
    ["ตึกถล่ม ไม่มีคนติดใต้ซาก", IncidentType.COLLAPSE, { isTrappedUnderDebris: false }],
    ["ไฟไหม้ ไม่มีคนติดในควัน", IncidentType.FIRE, { isTrappedInSmoke: false }],
    [
      "งูเข้าบ้าน ไม่มีใครถูกกัด",
      IncidentType.ANIMAL,
      { animalType: "SNAKE", hasBittenOrStung: false },
    ],
  ])("%s → กติกาใหม่ไม่ยกระดับ", (_name, type, details) => {
    expect(computeTriage(other(type, details)).level).toBe(Urgency.GREEN);
  });

  it('ค่าที่ไม่ใช่ true จริง (เช่น สตริง "true") ไม่นับ', () => {
    const r = computeTriage(other(IncidentType.ROAD_ACCIDENT, { isTrapped: "true" }));
    expect(r.level).toBe(Urgency.GREEN);
  });
});

describe("computeTriage — TF-88 อย่างน้อยเหลืองตามประเภทเหตุ", () => {
  it.each(["INJURY_BLEEDING", "OTHER_SYMPTOM", undefined])(
    "อาการทางการแพทย์อื่น (%s) → เหลือง",
    (symptomGroup) => {
      const r = computeTriage(other(IncidentType.MEDICAL, { symptomGroup, patientCount: 1 }));
      expect(r).toEqual({ level: Urgency.YELLOW, reasons: [TriageReason.INCIDENT_NEEDS_CARE] });
    },
  );

  it.each(["MONITOR_LIZARD", "CROCODILE", "WASPS_BEES", "OTHER_ANIMAL"])(
    "ถูก %s กัด/ต่อย (ไม่ใช่งู) → เหลือง",
    (animalType) => {
      const r = computeTriage(other(IncidentType.ANIMAL, { animalType, hasBittenOrStung: true }));
      expect(r).toEqual({ level: Urgency.YELLOW, reasons: [TriageReason.INCIDENT_NEEDS_CARE] });
    },
  );
});

describe("computeTriage — TF-88 ทีมจัดการสัตว์ไม่ทำให้ได้เหลือง", () => {
  it("ต้องการแค่ทีมจัดการสัตว์ → เขียว ANIMAL_REMOVAL_ONLY", () => {
    const r = computeTriage(
      other(
        IncidentType.ANIMAL,
        { animalType: "SNAKE", hasBittenOrStung: false },
        {
          needs: [Need.ANIMAL_RESPONSE],
        },
      ),
    );
    expect(r).toEqual({ level: Urgency.GREEN, reasons: [TriageReason.ANIMAL_REMOVAL_ONLY] });
  });

  it("ทีมจัดการสัตว์ + รถพยาบาล → ยังเหลืองจากรถพยาบาล", () => {
    const r = computeTriage(
      other(
        IncidentType.ANIMAL,
        { animalType: "SNAKE", hasBittenOrStung: false },
        {
          needs: [Need.ANIMAL_RESPONSE, Need.AMBULANCE],
        },
      ),
    );
    expect(r).toEqual({ level: Urgency.YELLOW, reasons: [TriageReason.NEEDS_RESCUE] });
  });
});

describe("computeTriage — TF-88 ตัวอย่างตามการ์ด", () => {
  // hasInjured ตั้งแบบเดียวกับ create-case: ถูกกัด/ต่อย หรือ injuredCount > 0 = มีคนเจ็บ
  const snakeHome = { animalType: "SNAKE", isInsideHome: true };
  const cases: [string, TriageInput, Urgency][] = [
    [
      "งูเข้าบ้าน ไม่มีใครถูกกัด",
      other(
        IncidentType.ANIMAL,
        { ...snakeHome, hasBittenOrStung: false },
        {
          needs: [Need.ANIMAL_RESPONSE],
        },
      ),
      Urgency.GREEN,
    ],
    [
      "งูเข้าบ้าน มีผู้สูงอายุ",
      other(
        IncidentType.ANIMAL,
        { ...snakeHome, hasBittenOrStung: false },
        {
          needs: [Need.ANIMAL_RESPONSE],
          elderly: 1,
        },
      ),
      Urgency.YELLOW,
    ],
    [
      "งูกัด ไม่มีอาการ",
      other(
        IncidentType.ANIMAL,
        { ...snakeHome, hasBittenOrStung: true },
        {
          needs: [Need.ANIMAL_RESPONSE],
          hasInjured: true,
        },
      ),
      Urgency.RED,
    ],
    [
      "ตะกวดกัดขา",
      other(
        IncidentType.ANIMAL,
        { animalType: "MONITOR_LIZARD", hasBittenOrStung: true },
        {
          needs: [Need.ANIMAL_RESPONSE],
          hasInjured: true,
        },
      ),
      Urgency.YELLOW,
    ],
    [
      "ต่อต่อยแล้วหายใจลำบาก (ติ๊กสัญญาณอันตราย)",
      other(
        IncidentType.ANIMAL,
        { animalType: "WASPS_BEES", hasBittenOrStung: true },
        {
          dangerSigns: ["VENOMOUS_BITE"],
          hasInjured: true,
        },
      ),
      Urgency.RED,
    ],
    [
      "รถชน ไม่มีคนเจ็บ",
      other(IncidentType.ROAD_ACCIDENT, {
        vehicleTypes: ["CAR"],
        isTrapped: false,
        injuredCount: 0,
      }),
      Urgency.GREEN,
    ],
    [
      "รถชน มีคนเจ็บ",
      other(
        IncidentType.ROAD_ACCIDENT,
        { vehicleTypes: ["CAR"], isTrapped: false, injuredCount: 2 },
        { hasInjured: true },
      ),
      Urgency.YELLOW,
    ],
    [
      "รถชน ติดค้าง ไม่ติ๊กสัญญาณอันตราย",
      other(IncidentType.ROAD_ACCIDENT, {
        vehicleTypes: ["CAR"],
        isTrapped: true,
        injuredCount: 0,
      }),
      Urgency.RED,
    ],
  ];
  it.each(cases)("%s", (_name, input, expected) => {
    expect(computeTriage(input).level).toBe(expected);
  });
});

describe("computeTriage — TF-88 ยกระดับขึ้นอย่างเดียว ไม่ดึงลง", () => {
  it("อาการอื่น (เหลือง) แต่ติ๊กสัญญาณอันตราย → ยังแดง", () => {
    const r = computeTriage(
      other(
        IncidentType.MEDICAL,
        { symptomGroup: "OTHER_SYMPTOM" },
        { dangerSigns: ["UNCONSCIOUS"] },
      ),
    );
    expect(r).toEqual({ level: Urgency.RED, reasons: [TriageReason.DANGER_SIGN] });
  });

  it("อาการอื่น + ออกเองไม่ได้ → เหลือง พร้อมทั้งสองเหตุผล", () => {
    const r = computeTriage(
      other(IncidentType.MEDICAL, { symptomGroup: "OTHER_SYMPTOM" }, { canSelfEvacuate: false }),
    );
    expect(r.level).toBe(Urgency.YELLOW);
    expect(r.reasons).toEqual([
      TriageReason.CANNOT_SELF_EVACUATE,
      TriageReason.INCIDENT_NEEDS_CARE,
    ]);
  });

  it("ประเภท OTHER ไม่มีกติกาตามประเภทเหตุ", () => {
    expect(computeTriage(other(IncidentType.OTHER, { description: "x" })).level).toBe(
      Urgency.GREEN,
    );
  });
});

describe("computeTriage — TF-88 เคสน้ำท่วมได้ผลเหมือนเดิมเมื่อส่ง details มา", () => {
  const floodInputs: Partial<TriageInput>[] = [
    {},
    { waterLevel: WaterLevel.ROOF },
    { waterLevel: WaterLevel.WAIST_CHEST, canSelfEvacuate: false },
    { waterLevel: undefined },
    { canSelfEvacuate: false, hasDisabled: true },
    { bedridden: 1, waterLevel: WaterLevel.FIRST_FLOOR },
    { needs: [Need.EVACUATION_BOAT] },
    { needs: [Need.ANIMAL_RESPONSE] },
    { dangerSigns: ["UNCONSCIOUS"] },
  ];
  it.each(floodInputs)("%j", (patch) => {
    const without = computeTriage(base(patch));
    // details ของประเภทอื่นที่บังเอิญติดมา (เช่น isTrapped) ไม่มีผลกับน้ำท่วม
    const withDetails = computeTriage(
      base({
        ...patch,
        details: { waterLevel: patch.waterLevel, isTrapped: true, symptomGroup: "BREATHING" },
      }),
    );
    expect(withDetails).toEqual(without);
  });
});

describe("TF-88 สัญญาณอันตราย BITE_HEAD_NECK_CHEST", () => {
  it("อยู่ในทะเบียนเหตุ ANIMAL พร้อมข้อความ 2 ภาษาและแหล่งอ้างอิง CBD", () => {
    const sign = INCIDENT_REGISTRY[IncidentType.ANIMAL].dangerSigns.find(
      (s) => s.key === "BITE_HEAD_NECK_CHEST",
    );
    expect(sign).toMatchObject({
      label: { th: "ถูกกัดที่หน้า คอ หรือหน้าอก", en: "Bitten on the face, neck or chest" },
      source: "https://tcep.or.th/sites/default/files/dispatch_final_.pdf",
    });
  });

  it("ติ๊กแล้วได้แดง", () => {
    const r = computeTriage(
      other(
        IncidentType.ANIMAL,
        { animalType: "MONITOR_LIZARD", hasBittenOrStung: true },
        {
          dangerSigns: ["BITE_HEAD_NECK_CHEST"],
        },
      ),
    );
    expect(r).toEqual({ level: Urgency.RED, reasons: [TriageReason.DANGER_SIGN] });
  });
});

describe("triageReasonLabelEn (TF-88)", () => {
  it("ทุกเหตุผลมีข้อความภาษาอังกฤษ และไม่บอกรายละเอียดสุขภาพรายคน", () => {
    for (const code of Object.values(TriageReason)) {
      const label = triageReasonLabelEn[code];
      expect(label.trim()).not.toBe("");
      expect(label).not.toMatch(/unconscious|breathing|bleeding|chest pain|stroke|seizure/i);
    }
  });

  it("เหตุผลใหม่ใช้ข้อความตามการ์ด", () => {
    expect(triageReasonLabel[TriageReason.INCIDENT_CRITICAL]).toBe(
      "เหตุที่ต้องช่วยด่วนตามประเภทเหตุ (ติดค้าง / งูกัด / คนในน้ำ / อาการรุนแรง)",
    );
    expect(triageReasonLabels("en")).toBe(triageReasonLabelEn);
    expect(triageReasonLabels()).toBe(triageReasonLabel);
  });
});
