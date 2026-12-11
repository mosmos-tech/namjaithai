import { z } from "zod";
import "./zod-locale";
import { Need, Urgency, WaterLevel } from "./enums";
import { IncidentType } from "./incidents";

/**
 * ระบบคำนวณความเร่งด่วน (TF-55) — ผู้แจ้งไม่เลือกสีเอง ระบบคิดจากคำตอบ
 *
 * ตารางกติกา (เจอข้อแรกที่ตรง ไล่จากบนลงล่าง) ตามการ์ด TF-55:
 *   แดง    มีสัญญาณอันตรายของประเภทเหตุ
 *   แดง    น้ำถึงหลังคา หรือถึงอกและออกมาเองไม่ได้
 *   แดง    มีผู้ป่วยติดเตียง และน้ำถึงเอวขึ้นไป
 *   เหลือง ออกมาเองไม่ได้ หรือมีผู้สูงอายุ เด็กเล็ก ผู้พิการ หรือผู้บาดเจ็บที่รู้สึกตัว
 *   เขียว  ออกมาเองได้ ไม่มีคนเจ็บ ต้องการแค่เสบียงหรือของ
 *
 * กติกาเพิ่มที่ตกลงกับทีม (5 พ.ย. 2569) ใช้หลังตาราง:
 *   1. น้ำท่วมแต่ไม่ตอบระดับน้ำ = ไม่ทราบ ห้ามได้เขียว (อย่างน้อยเหลือง)
 *   2. ออกเองไม่ได้ และ (น้ำถึงเอวขึ้นไป หรือมีผู้ป่วยติดเตียง/ผู้พิการกับน้ำระดับใดก็ได้)
 *      → ขึ้นจากผลตารางอย่างน้อย 1 ระดับ
 *
 * กติกาตามประเภทเหตุ (TF-88) ใช้ต่อจากแถวสัญญาณอันตราย ก่อนแถวเหลือง — ยกระดับขึ้นอย่างเดียว ไม่ดึงลง
 * ใช้คำตอบเฉพาะประเภทเหตุ (details = publicDetails + sensitiveDetails) แหล่งอ้างอิงดู docs/triage-evidence.md
 *   แดง    อุบัติเหตุทางถนนมีคนติดค้าง · งูกัด · มีคนตกน้ำ/จมน้ำ · ติดใต้ซากอาคาร · ติดในควันไฟ
 *          · อาการทางการแพทย์กลุ่มหายใจ หัวใจ หรือหลอดเลือดสมอง/ชัก
 *   เหลือง อาการทางการแพทย์อื่น · ถูกสัตว์อื่นที่ไม่ใช่งูกัด/ต่อย
 *   ทีมจัดการสัตว์อันตราย (ANIMAL_RESPONSE) ไม่ทำให้ได้เหลือง — งูเข้าบ้าน ไม่มีใครถูกกัด ออกเองได้ = เขียว
 *
 * การตีความ:
 *   - ระดับน้ำในระบบรวม "เอว–หน้าอก" เป็นช่องเดียว จึงนับ "ถึงอก" = เอว–หน้าอก ขึ้นไป
 *     (เอนไปทางให้ระดับสูงไว้ก่อน ตามหลัก over-triage)
 *   - ผู้ป่วยติดเตียงนับเป็นกลุ่มเปราะบาง (เหลือง) เหมือนผู้พิการ
 *   - ขอเรืออพยพ อพยพผู้ป่วย ตัดไฟ หรือ "อื่นๆ" ไม่ใช่ "แค่เสบียงหรือของ" จึงไม่ได้เขียว
 */

export const TriageReason = {
  DANGER_SIGN: "DANGER_SIGN",
  WATER_ROOF: "WATER_ROOF",
  WATER_CHEST_TRAPPED: "WATER_CHEST_TRAPPED",
  BEDRIDDEN_DEEP_WATER: "BEDRIDDEN_DEEP_WATER",
  CANNOT_SELF_EVACUATE: "CANNOT_SELF_EVACUATE",
  VULNERABLE_PEOPLE: "VULNERABLE_PEOPLE",
  NEEDS_RESCUE: "NEEDS_RESCUE",
  SUPPLIES_ONLY: "SUPPLIES_ONLY",
  WATER_LEVEL_UNKNOWN: "WATER_LEVEL_UNKNOWN",
  TRAPPED_ESCALATED: "TRAPPED_ESCALATED",
  // TF-88 กติกาตามประเภทเหตุ
  INCIDENT_CRITICAL: "INCIDENT_CRITICAL",
  INCIDENT_NEEDS_CARE: "INCIDENT_NEEDS_CARE",
  ANIMAL_REMOVAL_ONLY: "ANIMAL_REMOVAL_ONLY",
  // TF-101B แจ้งแทน: ผู้แจ้งไม่ทราบคำตอบบางข้อ (สัญญาณอันตราย / ออกเองได้ไหม)
  ANSWER_UNKNOWN: "ANSWER_UNKNOWN",
  // เคสที่แจ้งก่อนมีระบบคำนวณ (ผู้แจ้งเลือกสีเอง) — ตั้งให้ใน migration ของ TF-55
  REPORTER_SELECTED: "REPORTER_SELECTED",
} as const;
export type TriageReason = (typeof TriageReason)[keyof typeof TriageReason];

/**
 * ข้อความเหตุผลบนแท็กที่กู้ภัยเห็น — กู้ภัยในพื้นที่ที่ยังไม่รับเคสก็เห็น
 * จึงเขียนกว้างๆ ไม่บอกว่าใครเป็นอะไร (รายละเอียดสุขภาพอยู่ใน case_sensitive_details)
 */
export const triageReasonLabel: Record<TriageReason, string> = {
  DANGER_SIGN: "มีสัญญาณอันตรายต่อชีวิต",
  WATER_ROOF: "น้ำถึงหลังคา",
  WATER_CHEST_TRAPPED: "น้ำถึงอกขึ้นไป และออกมาเองไม่ได้",
  BEDRIDDEN_DEEP_WATER: "มีผู้ป่วยติดเตียง และน้ำถึงเอวขึ้นไป",
  CANNOT_SELF_EVACUATE: "ออกมาเองไม่ได้",
  VULNERABLE_PEOPLE:
    "มีกลุ่มเปราะบาง (ผู้สูงอายุ เด็กเล็ก ผู้ป่วยติดเตียง ผู้พิการ หรือผู้บาดเจ็บ)",
  NEEDS_RESCUE: "ต้องการอพยพหรือความช่วยเหลือที่ไม่ใช่แค่สิ่งของ",
  SUPPLIES_ONLY: "ออกมาเองได้ ไม่มีคนเจ็บ ต้องการแค่สิ่งของ",
  WATER_LEVEL_UNKNOWN: "ไม่ทราบระดับน้ำ",
  TRAPPED_ESCALATED: "ออกมาเองไม่ได้ ในน้ำลึกหรือมีผู้ป่วยติดเตียง/ผู้พิการ — ปรับขึ้น 1 ระดับ",
  INCIDENT_CRITICAL: "เหตุที่ต้องช่วยด่วนตามประเภทเหตุ (ติดค้าง / งูกัด / คนในน้ำ / อาการรุนแรง)",
  INCIDENT_NEEDS_CARE: "มีผู้เจ็บป่วยหรือถูกสัตว์ทำร้าย ต้องดูแลโดยเร็ว",
  ANIMAL_REMOVAL_ONLY: "ไม่มีคนถูกกัด ออกมาเองได้ ต้องการทีมจัดการสัตว์",
  ANSWER_UNKNOWN: "ผู้แจ้งแทนไม่ทราบบางคำตอบ (สัญญาณอันตราย / ออกเองได้ไหม) — โทรถามก่อนออก",
  REPORTER_SELECTED: "ผู้แจ้งเลือกสีเอง (แจ้งก่อนมีระบบคำนวณ)",
};

/** TF-88: ข้อความเหตุผลภาษาอังกฤษ — ขาดรหัสไหน typecheck ล้ม */
export const triageReasonLabelEn: Record<TriageReason, string> = {
  DANGER_SIGN: "Life-threatening danger sign",
  WATER_ROOF: "Water up to the roof",
  WATER_CHEST_TRAPPED: "Water at chest level or higher and cannot get out",
  BEDRIDDEN_DEEP_WATER: "Bedridden person with water at waist level or higher",
  CANNOT_SELF_EVACUATE: "Cannot get out on their own",
  VULNERABLE_PEOPLE:
    "Vulnerable people present (older adults, young children, bedridden, disabled or injured)",
  NEEDS_RESCUE: "Needs evacuation or help beyond supplies",
  SUPPLIES_ONLY: "Can get out, no one injured, only needs supplies",
  WATER_LEVEL_UNKNOWN: "Water level unknown",
  TRAPPED_ESCALATED:
    "Cannot get out, in deep water or with a bedridden/disabled person — raised one level",
  INCIDENT_CRITICAL:
    "Urgent by incident type (trapped / snakebite / person in water / severe symptoms)",
  INCIDENT_NEEDS_CARE: "Someone is ill or was attacked by an animal and needs prompt care",
  ANIMAL_REMOVAL_ONLY: "No one bitten, can leave safely, needs an animal response team",
  ANSWER_UNKNOWN:
    "Reported on someone's behalf; some answers unknown (danger signs / can get out) — call first",
  REPORTER_SELECTED: "Reporter chose the color (reported before automatic triage)",
};

export function triageReasonLabels(locale: "th" | "en" = "th"): Record<TriageReason, string> {
  return locale === "en" ? triageReasonLabelEn : triageReasonLabel;
}

export interface TriageInput {
  incidentType: IncidentType;
  /** key ของสัญญาณอันตรายที่ผู้แจ้งติ๊ก (ว่าง = ไม่มี) */
  dangerSigns: readonly string[];
  /** ไม่ส่งมา = ไม่ทราบระดับน้ำ */
  waterLevel?: WaterLevel;
  canSelfEvacuate: boolean;
  elderly: number;
  bedridden: number;
  children: number;
  hasDisabled: boolean;
  hasInjured: boolean;
  needs: readonly Need[];
  /**
   * TF-88: คำตอบเฉพาะประเภทเหตุ ({ ...publicDetails, ...sensitiveDetails }) ไม่ส่ง = ไม่ใช้กติกาตามประเภทเหตุ
   */
  details?: Readonly<Record<string, unknown>>;
  /**
   * TF-101B: คำตอบ "ไม่ทราบ" (ใช้ได้เฉพาะแจ้งแทน — ตรวจที่ sosSchema) ห้ามทำให้ระดับต่ำกว่าคำตอบที่เบาที่สุด
   * - canSelfEvacuate: ไม่ทราบ = ออกเองไม่ได้ (ค่า canSelfEvacuate ที่ส่งมาถูกเมิน)
   * - dangerSigns: ไม่ทราบ = ไม่ขึ้นแดงจากข้อนี้ แต่ระดับขั้นต่ำเหลือง
   */
  unknownAnswers?: { dangerSigns?: boolean; canSelfEvacuate?: boolean };
}

export interface TriageResult {
  level: Urgency;
  reasons: TriageReason[];
}

// น้ำถึงเอวขึ้นไป (ใช้ทั้ง "ถึงอก" และ "ถึงเอวขึ้นไป" เพราะระบบรวมเอว–หน้าอกเป็นช่องเดียว)
const DEEP_WATER: readonly WaterLevel[] = [
  WaterLevel.WAIST_CHEST,
  WaterLevel.FIRST_FLOOR,
  WaterLevel.ROOF,
];

// ความต้องการที่ไม่ทำให้ได้เหลือง: เสบียงหรือของ + ทีมจัดการสัตว์อันตราย (TF-88)
const SUPPLY_NEEDS: readonly Need[] = [
  Need.DRINKING_WATER,
  Need.FOOD,
  Need.MEDICINE,
  Need.BABY_SUPPLIES,
  Need.FLASHLIGHT_POWER,
  Need.LIFE_JACKET,
  Need.PET_FOOD,
];
const NON_URGENT_NEEDS: readonly Need[] = [...SUPPLY_NEEDS, Need.ANIMAL_RESPONSE];

const CRITICAL_SYMPTOMS: readonly unknown[] = ["BREATHING", "CHEST_HEART", "STROKE_SEIZURE"];

/** TF-88: ระดับขั้นต่ำตามคำตอบเฉพาะประเภทเหตุ (null = ไม่มีกติกาตรง) */
function incidentFloor(input: TriageInput): Urgency | null {
  const d = input.details;
  if (!d) return null;
  switch (input.incidentType) {
    case IncidentType.ROAD_ACCIDENT:
      return d.isTrapped === true ? Urgency.RED : null;
    case IncidentType.ANIMAL:
      if (d.hasBittenOrStung !== true) return null;
      return d.animalType === "SNAKE" ? Urgency.RED : Urgency.YELLOW;
    case IncidentType.WATER_RESCUE:
      return typeof d.victimsInWater === "number" && d.victimsInWater >= 1 ? Urgency.RED : null;
    case IncidentType.COLLAPSE:
      return d.isTrappedUnderDebris === true ? Urgency.RED : null;
    case IncidentType.FIRE:
      return d.isTrappedInSmoke === true ? Urgency.RED : null;
    case IncidentType.MEDICAL:
      return CRITICAL_SYMPTOMS.includes(d.symptomGroup) ? Urgency.RED : Urgency.YELLOW;
    default:
      return null;
  }
}

const LEVEL_ORDER: readonly Urgency[] = [Urgency.GREEN, Urgency.YELLOW, Urgency.RED];
const rank = (level: Urgency) => LEVEL_ORDER.indexOf(level);
const higher = (a: Urgency, b: Urgency) => (rank(a) >= rank(b) ? a : b);
const oneUp = (level: Urgency) => LEVEL_ORDER[Math.min(rank(level) + 1, LEVEL_ORDER.length - 1)];

// ตารางกติกา: คืนผลของแถวแรกที่ตรง
function applyTable(input: TriageInput, isFlood: boolean): TriageResult {
  const deep = isFlood && input.waterLevel !== undefined && DEEP_WATER.includes(input.waterLevel);

  if (input.dangerSigns.length > 0) {
    return { level: Urgency.RED, reasons: [TriageReason.DANGER_SIGN] };
  }
  const floor = incidentFloor(input);
  if (floor === Urgency.RED) {
    return { level: Urgency.RED, reasons: [TriageReason.INCIDENT_CRITICAL] };
  }
  if (isFlood && input.waterLevel === WaterLevel.ROOF) {
    return { level: Urgency.RED, reasons: [TriageReason.WATER_ROOF] };
  }
  if (deep && !input.canSelfEvacuate) {
    return { level: Urgency.RED, reasons: [TriageReason.WATER_CHEST_TRAPPED] };
  }
  if (deep && input.bedridden > 0) {
    return { level: Urgency.RED, reasons: [TriageReason.BEDRIDDEN_DEEP_WATER] };
  }

  const yellow: TriageReason[] = [];
  if (!input.canSelfEvacuate) yellow.push(TriageReason.CANNOT_SELF_EVACUATE);
  if (
    input.elderly > 0 ||
    input.children > 0 ||
    input.bedridden > 0 ||
    input.hasDisabled ||
    input.hasInjured
  ) {
    yellow.push(TriageReason.VULNERABLE_PEOPLE);
  }
  if (input.needs.some((need) => !NON_URGENT_NEEDS.includes(need))) {
    yellow.push(TriageReason.NEEDS_RESCUE);
  }
  if (floor === Urgency.YELLOW) yellow.push(TriageReason.INCIDENT_NEEDS_CARE);
  if (yellow.length > 0) return { level: Urgency.YELLOW, reasons: yellow };

  if (input.needs.includes(Need.ANIMAL_RESPONSE)) {
    return { level: Urgency.GREEN, reasons: [TriageReason.ANIMAL_REMOVAL_ONLY] };
  }
  return { level: Urgency.GREEN, reasons: [TriageReason.SUPPLIES_ONLY] };
}

export function computeTriage(rawInput: TriageInput): TriageResult {
  const unknown = rawInput.unknownAnswers ?? {};
  // TF-101B: ไม่ทราบว่าออกเองได้ไหม → คิดเป็นออกเองไม่ได้ (ใช้ทุกกติกาด้านล่าง รวมการปรับขึ้น 1 ระดับ)
  const input = unknown.canSelfEvacuate ? { ...rawInput, canSelfEvacuate: false } : rawInput;
  const isFlood = input.incidentType === IncidentType.FLOOD;
  const table = applyTable(input, isFlood);
  let level = table.level;
  const reasons = [...table.reasons];

  // TF-101B: สัญญาณอันตรายไม่ทราบ → อย่างน้อยเหลือง (ไม่ใช่แดงทุกเคส) · ไม่ทราบข้อใดก็บอกกู้ภัย
  if (unknown.dangerSigns) level = higher(level, Urgency.YELLOW);
  if (unknown.dangerSigns || unknown.canSelfEvacuate) reasons.push(TriageReason.ANSWER_UNKNOWN);

  // กติกาเพิ่ม 1: น้ำท่วมแต่ไม่ทราบระดับน้ำ → ห้ามเขียว
  if (isFlood && input.waterLevel === undefined) {
    level = higher(level, Urgency.YELLOW);
    reasons.push(TriageReason.WATER_LEVEL_UNKNOWN);
  }

  // กติกาเพิ่ม 2: ออกเองไม่ได้ ในน้ำลึก หรือมีผู้ป่วยติดเตียง/ผู้พิการ (น้ำระดับใดก็ได้ รวมไม่ทราบ)
  const deep = input.waterLevel !== undefined && DEEP_WATER.includes(input.waterLevel);
  const trappedAtRisk =
    isFlood && !input.canSelfEvacuate && (deep || input.bedridden > 0 || input.hasDisabled);
  if (trappedAtRisk) {
    const escalated = higher(level, oneUp(table.level));
    if (escalated !== level) {
      level = escalated;
      reasons.push(TriageReason.TRAPPED_ESCALATED);
    }
  }

  return { level, reasons };
}

// ── กู้ภัยปรับระดับเอง ──────────────────────────────────────────────────────
// ต้องใส่เหตุผลเสมอ (บันทึกใน audit_logs) และส่ง version ที่เห็นอยู่มา กันทับการแก้ของคนอื่น
export const triageOverrideSchema = z.object({
  caseId: z.uuid({ error: "รหัสเคสไม่ถูกต้อง" }),
  urgency: z.enum(Object.values(Urgency) as [Urgency, ...Urgency[]], {
    error: "กรุณาเลือกระดับความเร่งด่วน",
  }),
  reason: z
    .string({ error: "กรุณาระบุเหตุผลที่ปรับระดับ" })
    .trim()
    .min(5, "กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษร")
    .max(300, "เหตุผลต้องไม่เกิน 300 ตัวอักษร"),
  expectedVersion: z.number().int().positive(),
});
export type TriageOverrideInput = z.infer<typeof triageOverrideSchema>;
