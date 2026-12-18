import type { CaseStatus } from "./case-status";
import { GPS_MAX_ACCEPTABLE_ACCURACY_M, LocationSource } from "./geo";
import type { IncidentDefinition, IncidentQuestion } from "./incidents";

// ── รายการเคสสำหรับกู้ภัย (TF-23) — กติกาเดียวกับ list_rescue_cases() ในฐานข้อมูล ──

export const RescueCaseSort = {
  PRIORITY: "PRIORITY",
  DISTANCE: "DISTANCE",
  WAITING: "WAITING",
} as const;
export type RescueCaseSort = (typeof RescueCaseSort)[keyof typeof RescueCaseSort];

export const rescueCaseSortLabel: Record<RescueCaseSort, string> = {
  PRIORITY: "เร่งด่วนก่อน",
  DISTANCE: "ใกล้ก่อน",
  WAITING: "รอนานก่อน",
};

// สถานะที่ยังไม่ปิด — คำสำหรับฝั่งกู้ภัย ใช้กับงานของฉัน/หน้ารายละเอียดเคส/ไฟล์ส่งออก
// รายการเคสและแผนที่ (list_rescue_cases) แสดงแค่ NEW–ON_SITE: เคสรอผู้แจ้งยืนยันไม่ใช่งานที่กู้ภัยคนอื่นต้องหยิบ (TF-96)
export const openCaseStatusLabel: Partial<Record<CaseStatus, string>> = {
  NEW: "รอรับเคส",
  ACCEPTED: "รับเคสแล้ว",
  EN_ROUTE: "กำลังเดินทาง",
  ON_SITE: "ถึงจุดเกิดเหตุ",
  AWAITING_CONFIRMATION: "รอผู้แจ้งยืนยัน",
};

// ฐานข้อมูลรับเฉพาะ 3 ค่านี้ (null = ทั้งหมด)
export const RESCUE_RADIUS_OPTIONS_M = [5000, 10000, 20000] as const;
export type RescueRadiusM = (typeof RESCUE_RADIUS_OPTIONS_M)[number];

// ฐานข้อมูลส่งกลับครั้งละไม่เกินนี้ แล้วกด "โหลดเพิ่ม"
export const RESCUE_CASE_PAGE_SIZE = 100;

// รอกดรับเกินนี้ เวลารอเปลี่ยนเป็นสีแดง
export const LONG_WAIT_MS = 60 * 60 * 1000;

/** TF-113: จุดสังเกตไม่บังคับ — ไม่ได้ระบุ (null/ว่าง) แสดงข้อความนี้แทนบนหน้ากู้ภัย/แอดมิน */
export const LANDMARK_NOT_PROVIDED = "ไม่ได้ระบุ";

/** "จุดสังเกต: …" สำหรับหน้ากู้ภัย/แอดมิน — ไม่ได้ระบุก็บอกตรงๆ ไม่ซ่อน */
export function landmarkText(landmark: string | null | undefined): string {
  return `จุดสังเกต: ${landmark?.trim() || LANDMARK_NOT_PROVIDED}`;
}

/** "รอมาแล้ว 2 ชม. 15 นาที" — ใช้กับเคสที่ยังไม่มีคนรับ */
export function formatWaitDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60_000));
  if (totalMinutes < 1) return "รอมาแล้วไม่ถึง 1 นาที";
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `รอมาแล้ว ${minutes} นาที`;
  return minutes === 0 ? `รอมาแล้ว ${hours} ชม.` : `รอมาแล้ว ${hours} ชม. ${minutes} นาที`;
}

export function isLongWait(ms: number): boolean {
  return ms > LONG_WAIT_MS;
}

/** ระยะทาง: ไม่ถึง 1 กม. เป็นเมตร, ไม่ถึง 10 กม. ทศนิยม 1 ตำแหน่ง, ไกลกว่านั้นจำนวนเต็ม */
export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} ม.`;
  return `${formatKm(meters)} กม.`;
}

// toFixed ปัด 0.35 เป็น 0.3 (ทศนิยมแบบ float) จึงปัดเองด้วย Math.round
function formatKm(meters: number): string {
  const km = meters / 1000;
  return km < 10 ? (Math.round(km * 10) / 10).toFixed(1) : String(Math.round(km));
}

// GPS คลาดเกินนี้ขึ้นป้ายเตือนบนรายการเคส (เท่ากับเกณฑ์เตือนในฟอร์ม SOS ขั้นที่ 2)
export const RESCUE_ACCURACY_WARN_M = 100;

export type LocationAccuracyWarning = {
  // danger = คลาดเกิน 1,000 ม. ต้องโทรยืนยันก่อนออก
  level: "warn" | "danger";
  text: string;
};

export const SMS_LOCATION_LABEL = "พิกัดจาก SMS";
export const ADMIN_AREA_LOCATION_LABEL = "พิกัดจุดกลางตำบล · อาจคลาดเคลื่อน";
export const ON_BEHALF_MANUAL_PIN_LABEL = "แจ้งแทน · ปักหมุดเอง อาจคลาดเคลื่อน";
export const ON_BEHALF_ADMIN_AREA_LABEL = "แจ้งแทน · จุดกลางตำบล อาจคลาดเคลื่อน";
export const UNKNOWN_PROXY_ANSWER_LABEL = "ไม่ทราบ (ผู้แจ้งแทนตอบ)";
export const NO_VICTIM_PHONE_LABEL = "ไม่มีเบอร์ ติดต่อผ่านผู้แจ้ง";

/**
 * ป้ายเตือนเคสแจ้งแทน (TF-101D)
 * แสดงบนการ์ดรายการเคส, หมุด/แผ่นแผนที่, รายละเอียดเคส, งานของฉัน และเคสแอดมิน
 */
export function onBehalfLocationBadge(
  reportedOnBehalf: boolean | null | undefined,
  locationSource: string | null | undefined,
): string | null {
  if (!reportedOnBehalf) return null;
  return locationSource === LocationSource.ADMIN_AREA
    ? ON_BEHALF_ADMIN_AREA_LABEL
    : ON_BEHALF_MANUAL_PIN_LABEL;
}

export const BYSTANDER_LABEL = "ผู้พบเห็นเหตุแจ้ง";
export const BYSTANDER_MANUAL_PIN_LABEL = "ผู้พบเห็นเหตุแจ้ง · ปักหมุดเอง";

/**
 * ป้ายผู้แจ้งสำหรับกู้ภัย/แอดมิน (TF-111C) — ฟังก์ชันใหม่ ไม่แก้ onBehalfLocationBadge เดิม
 * - ผู้พบเห็นเหตุ: "ผู้พบเห็นเหตุแจ้ง" (+ " · ปักหมุดเอง" เมื่อปักหมุดเอง)
 *   GPS ของผู้พบเห็น = จุดเกิดเหตุ (ยืนอยู่ที่เกิดเหตุ) จึงไม่ต้องเตือนเพิ่ม
 * - แจ้งแทน: ใช้ป้ายเดิมของ TF-101D
 * - แจ้งเอง: ไม่มีป้าย
 */
export function reporterBadge(input: {
  reportedOnBehalf?: boolean | null;
  reportedByBystander?: boolean | null;
  locationSource?: string | null;
}): string | null {
  if (input.reportedByBystander) {
    return input.locationSource === LocationSource.MANUAL_PIN
      ? BYSTANDER_MANUAL_PIN_LABEL
      : BYSTANDER_LABEL;
  }
  return onBehalfLocationBadge(input.reportedOnBehalf, input.locationSource);
}

/**
 * ป้ายเตือนพิกัดไม่แม่น (TF-23 ใช้ข้อมูลจาก TF-65)
 * พิกัดจาก GPS ดูจากค่าความคลาดเคลื่อน — ปักเอง/วางลิงก์ไม่มีค่าความคลาดเคลื่อน
 * พิกัดจาก SMS (TF-36) ขึ้นป้ายเสมอ เพราะอาจพิมพ์เองและไม่รู้ว่าแม่นแค่ไหน
 * พิกัดจุดกลางตำบล (ADMIN_AREA) ขึ้นป้ายเสมอหากไม่ได้แสดงผ่านป้ายแจ้งแทนแล้ว
 */
export function locationAccuracyWarning(
  source: string | null | undefined,
  accuracyM: number | null | undefined,
): LocationAccuracyWarning | null {
  if (source === LocationSource.SMS) return { level: "warn", text: SMS_LOCATION_LABEL };
  if (source === LocationSource.ADMIN_AREA) {
    return { level: "warn", text: ADMIN_AREA_LOCATION_LABEL };
  }
  if (source !== LocationSource.GPS || typeof accuracyM !== "number") return null;
  if (accuracyM <= RESCUE_ACCURACY_WARN_M) return null;
  const text = `พิกัดคลาดได้ ~${formatKm(accuracyM)} กม.`;
  return accuracyM > GPS_MAX_ACCEPTABLE_ACCURACY_M
    ? { level: "danger", text: `${text} · โทรยืนยันตำแหน่งก่อนออก` }
    : { level: "warn", text };
}

/** แปลงค่า details.canSelfEvacuate สำหรับแสดงฝั่งกู้ภัย/แอดมิน/ส่งออก (TF-101B/TF-101D) */
export function formatCanSelfEvacuate(value: unknown): string | null {
  if (value === "UNKNOWN") return UNKNOWN_PROXY_ANSWER_LABEL;
  if (value === true) return "ได้";
  if (value === false) return "ไม่ได้";
  return null;
}

/** แปลงคำตอบคำถามเฉพาะประเภทเหตุ — กันค่า "UNKNOWN" ถูกตีความแบบ boolean เป็น "ใช่" โดยไม่ทับตัวเลือก UNKNOWN ที่มีอยู่ใน choice */
export function formatQuestionAnswer(question: IncidentQuestion, value: unknown): string {
  if (question.kind === "choice") {
    if (Array.isArray(value)) {
      return value
        .map((item) => question.options.find((option) => option.value === item)?.label.th ?? String(item))
        .join(", ");
    }
    const matched = question.options.find((option) => option.value === value);
    if (matched) return matched.label.th;
    if (value === "UNKNOWN") return UNKNOWN_PROXY_ANSWER_LABEL;
    return String(value);
  }
  if (value === "UNKNOWN") return UNKNOWN_PROXY_ANSWER_LABEL;
  if (question.kind === "boolean") {
    return value === true ? "ใช่" : "ไม่ใช่";
  }
  return String(value);
}

/** แปลงสัญญาณอันตรายจาก case_sensitive_details รวมกรณีผู้แจ้งแทนตอบไม่ทราบ (TF-101B/TF-101D) */
export function formatDangerSigns(
  sensitive: Record<string, unknown> | null | undefined,
  incident: IncidentDefinition | undefined,
): { signs: string[]; unknown: boolean; unknownLabel: string | null } {
  const signs =
    sensitive && Array.isArray(sensitive.dangerSigns)
      ? sensitive.dangerSigns.flatMap((code: unknown) => {
          const sign = incident?.dangerSigns.find((candidate) => candidate.key === code);
          return sign ? [sign.label.th] : [];
        })
      : [];
  const unknown = sensitive?.dangerSignsUnknown === true;
  return {
    signs,
    unknown,
    unknownLabel: unknown ? UNKNOWN_PROXY_ANSWER_LABEL : null,
  };
}

export type RevealedContactInput = {
  name: string | null;
  phone: string | null;
  lineId: string | null;
  address: string | null;
  role?: "REPORTER" | "VICTIM" | string | null;
  relationship?: string | null;
};

export type FormattedContactItem = {
  role: "VICTIM" | "REPORTER";
  heading: string | null;
  name: string | null;
  phone: string | null;
  noPhoneNotice: string | null;
  lineId: string | null;
  address: string | null;
  relationship: string | null;
};

/**
 * จัดลำดับและป้ายข้อมูลติดต่อสำหรับกู้ภัยและแอดมิน (TF-101D)
 * - เคสแจ้งแทน (มี VICTIM หรือมากกว่า 1 รายการ): แสดงผู้ประสบภัยก่อนเสมอ แล้วตามด้วยผู้แจ้งแทน
 * - หากผู้ประสบภัยไม่มีเบอร์โทร: แสดง "ไม่มีเบอร์ ติดต่อผ่านผู้แจ้ง"
 * - เคสปกติ (มีผู้แจ้งคนเดียว): คืน 1 รายการโดยไม่ใส่ heading ซ้ำซ้อน
 */
export function formatRevealedContacts(
  contacts: readonly RevealedContactInput[],
  reportedOnBehalf?: boolean,
): FormattedContactItem[] {
  const hasVictim = contacts.some((c) => c.role === "VICTIM");
  const isOnBehalf = Boolean(reportedOnBehalf || hasVictim);

  const ordered = isOnBehalf
    ? [...contacts].sort((a, b) => {
        const aVictim = a.role === "VICTIM" ? 0 : 1;
        const bVictim = b.role === "VICTIM" ? 0 : 1;
        return aVictim - bVictim;
      })
    : [...contacts];

  return ordered.map((c) => {
    const role: "VICTIM" | "REPORTER" = c.role === "VICTIM" ? "VICTIM" : "REPORTER";
    const relationship = c.relationship?.trim() || null;
    const phone = c.phone?.trim() || null;
    const heading = !isOnBehalf
      ? null
      : role === "VICTIM"
        ? relationship
          ? `ผู้ประสบภัย (${relationship})`
          : "ผู้ประสบภัย"
        : "ผู้แจ้งแทน";
    const noPhoneNotice = role === "VICTIM" && !phone ? NO_VICTIM_PHONE_LABEL : null;
    return {
      role,
      heading,
      name: c.name?.trim() || null,
      phone,
      noPhoneNotice,
      lineId: c.lineId?.trim() || null,
      address: c.address?.trim() || null,
      relationship,
    };
  });
}
