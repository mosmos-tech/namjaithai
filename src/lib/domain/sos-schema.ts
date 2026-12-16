import { z } from "zod";
import "./zod-locale";
import { WaterLevel, Need } from "./enums";
import {
  accuracyForLocationSource,
  accuracyMSchema,
  ADDRESS_REQUIRED_FOR_INACCURATE_GPS_MESSAGE,
  isInaccurateGps,
  latSchema,
  lngSchema,
  locationSourceSchema,
} from "./geo";
import {
  FORBIDDEN_DETAIL_KEYS,
  INCIDENT_REGISTRY,
  IncidentType,
  UNIVERSAL_DANGER_SIGNS,
  isQuestionVisible,
} from "./incidents";

const waterLevelValues = Object.values(WaterLevel) as [WaterLevel, ...WaterLevel[]];
const needValues = Object.values(Need) as [Need, ...Need[]];
const incidentTypeValues = Object.values(IncidentType) as [
  IncidentType,
  ...IncidentType[],
];

// เบอร์โทรไทย: มือถือ 06x-09x (10 หลัก) หรือบ้าน/สำนักงาน 02x-05x (9-10 หลัก)
export const THAI_PHONE_REGEX = /^(0[6-9]\d{8}|0[2-5]\d{7,8})$/;

/**
 * เบอร์ที่ผู้แจ้งพิมพ์ → รูปแบบที่ตรวจและเก็บ: ตัดช่องว่าง/ขีด แล้วแปลงรหัสประเทศ +66 เป็น 0
 * "+66 81 234 5678" → "0812345678" · ไม่ใช่รูปแบบ +66 คืนค่าที่ตัดช่องว่างแล้ว (ให้ THAI_PHONE_REGEX ตัดสิน)
 */
export function normalizePhoneInput(raw: string): string {
  const compact = raw.replace(/[\s\-]/g, "");
  return compact.startsWith("+66") ? `0${compact.slice(3)}` : compact;
}

// สัญญาณอันตรายทั้งหมดจากทะเบียนประเภทเหตุ (TF-49 / TF-50 / TF-55)
const allDangerSignKeys = Array.from(
  new Set([
    ...UNIVERSAL_DANGER_SIGNS.map((s) => s.key),
    ...Object.values(INCIDENT_REGISTRY).flatMap((def) =>
      def.dangerSigns.map((s) => s.key),
    ),
  ]),
) as [string, ...string[]];

// ── ขั้น 1: สถานการณ์ (TF-50 / TF-55: เลือกประเภทเหตุ + อยู่ที่จุดเกิดเหตุ + คำถามสัญญาณอันตราย) ──
export const step1Schema = z.object({
  incidentType: z
    .enum(incidentTypeValues, { error: "ไม่มีประเภทเหตุนี้" })
    .optional(),
  // ถ้าตอบว่าไม่ได้อยู่ที่จุดเกิดเหตุ (false) จะไม่ผ่านการตรวจและไม่สร้างเคส (TF-50)
  atScene: z
    .literal(true, { error: "แจ้งแทนคนอื่นไม่ได้ กรุณาโทรสายด่วนฉุกเฉินแทน" })
    .optional(),
  // ต้องตอบ: ติ๊กสัญญาณอันตราย หรือกด "ไม่มี" (= array ว่าง)
  dangerSigns: z.array(z.enum(allDangerSignKeys, { error: "ไม่มีตัวเลือกนี้" }), {
    error: "กรุณาตอบว่ามีสัญญาณอันตรายข้อใดไหม",
  }),
  canSelfEvacuate: z.boolean({ error: "กรุณาตอบว่าออกจากที่นั่นเองได้ไหม" }),
  // ไม่บังคับ แต่ไม่ตอบ = ไม่ทราบระดับน้ำ ระบบจะไม่ให้ระดับเขียว
  waterLevel: z.enum(waterLevelValues, { error: "ไม่มีตัวเลือกระดับน้ำนี้" }).optional(),
});

// ── ขั้น 2: ตำแหน่ง ──────────────────────────────────────────────────────────
// province/district/subdistrict เป็น optional เพราะเซิร์ฟเวอร์จะเติมจากพิกัดทีหลัง
// ตอนออฟไลน์ geocode ไม่ได้ เลยต้องไม่บังคับกรอกหน้าฟอร์ม
export const step2Schema = z.object({
  lat: latSchema,
  lng: lngSchema,
  accuracyM: accuracyMSchema.optional(),
  // TF-65: ไม่บังคับ เพราะร่างที่บันทึกก่อน TF-65 ไม่มีค่านี้ เคสจะเก็บเป็น null (ไม่ทราบ)
  locationSource: locationSourceSchema.optional(),
  // ที่อยู่ละเอียด (เก็บใน case_contacts เห็นเฉพาะทีมที่รับเคสและแอดมิน)
  // บังคับเมื่อ GPS คลาดเคลื่อนเกิน 1000 ม. — ดู refine ท้าย sosSchema
  addressLine: z.string().trim().max(300, "ที่อยู่ต้องไม่เกิน 300 ตัวอักษร").optional(),
  province: z.string().optional(),
  district: z.string().optional(),
  subdistrict: z.string().optional(),
  // TF-113: จุดสังเกตไม่บังคับ (ส่งช้าตอนอันตราย) — trim แล้ว ว่าง = ไม่ระบุ (ฐานข้อมูลเก็บ null)
  landmark: z
    .string()
    .optional()
    .transform((s) => s?.trim() || undefined),
});

// ── ขั้น 3: ผู้ติดค้าง ───────────────────────────────────────────────────────
const peopleCount = z
  .number({ error: "กรุณาระบุจำนวนเป็นตัวเลข" })
  .int("จำนวนต้องเป็นจำนวนเต็ม")
  .min(0, "จำนวนติดลบไม่ได้")
  .max(99, "จำนวนต้องไม่เกิน 99");

// แยก base (ZodObject) ไว้สำหรับ merge ทีหลัง เพราะ .refine() คืน ZodEffects merge ไม่ได้
export const step3BaseSchema = z.object({
  adults: peopleCount,
  elderly: peopleCount,
  bedridden: peopleCount,
  children: peopleCount,
  pets: peopleCount,
  // TF-55: ใช้คำนวณระดับ เป็นข้อมูลสุขภาพ เก็บใน case_sensitive_details
  hasDisabled: z.boolean().default(false),
  hasInjured: z.boolean().default(false),
});

export const step3Schema = step3BaseSchema.refine(
  (d) => d.adults + d.elderly + d.bedridden + d.children > 0,
  { message: "ต้องมีผู้ติดค้างอย่างน้อย 1 คน", path: ["adults"] },
);

// ── ขั้น 4: สิ่งที่ต้องการ ───────────────────────────────────────────────────
// needs เป็น optional (ไม่บังคับ min 1) เพราะอาจไม่รู้ว่าต้องการอะไรตอนออฟไลน์
export const step4BaseSchema = z.object({
  needs: z.array(z.enum(needValues, { error: "ไม่มีตัวเลือกนี้ในรายการสิ่งที่ต้องการ" }), {
    error: "กรุณาระบุสิ่งที่ต้องการ",
  }),
  otherDetail: z.string().max(200, "รายละเอียดอื่นๆ ต้องไม่เกิน 200 ตัวอักษร").optional(),
});

export const step4Schema = step4BaseSchema.refine(
  (d) => !d.needs.includes(Need.OTHER) || (d.otherDetail?.trim().length ?? 0) > 0,
  { message: "กรุณาระบุรายละเอียดสิ่งที่ต้องการอื่นๆ", path: ["otherDetail"] },
);

// ── ขั้น 5: ข้อมูลติดต่อ ─────────────────────────────────────────────────────
export const step5Schema = z.object({
  // trim ก่อนตรวจ — ป้องกันส่งช่องว่างเปล่า
  name: z
    .string({ error: "กรุณาระบุชื่อ" })
    .transform((s) => s.trim())
    .pipe(z.string().min(1, "กรุณาระบุชื่อ")),
  // ตัดช่องว่างและขีด และแปลง +66 เป็น 0 ก่อนตรวจและเก็บ (TF-63) — รับ 081-234-5678 / +66 81 234 5678 เก็บเป็น 0812345678
  phone: z
    .string({ error: "กรุณาระบุเบอร์โทรศัพท์" })
    .transform(normalizePhoneInput)
    .pipe(
      z.string().regex(THAI_PHONE_REGEX, "กรุณาระบุเบอร์โทรศัพท์ไทยที่ถูกต้อง (เช่น 0812345678)"),
    ),
  lineId: z.string().optional(),
  notes: z.string().max(500, "รายละเอียดเพิ่มเติมต้องไม่เกิน 500 ตัวอักษร").optional(),
});

// ── ฟอร์ม SOS ครบทุกขั้น ─────────────────────────────────────────────────────
// merge ใช้ base schema (ZodObject) ไม่ใช่ refined เพราะ ZodEffects merge ไม่ได้
// ── TF-101B: แจ้งแทนคนอื่น (ข้อมูลผู้ประสบภัย แยกจากชื่อ/เบอร์ผู้แจ้ง) ─────────────────
// ฐานข้อมูลตรวจซ้ำใน create_sos_case (TF-101A) และปฏิเสธเมื่อสวิตช์ REPORT_ON_BEHALF ปิด
// ฉบับข้อความยินยอมที่บันทึกใน cases.consent_version (create_sos_case ตรวจซ้ำ)
// TF-101E: แจ้งแทนใช้ฉบับแยก เพราะยินยอมเพิ่มเรื่องข้อมูลบุคคลที่สาม (ผู้ประสบภัย) — แจ้งเองยังเป็นฉบับเดิม
export const WEB_CONSENT_VERSION = "2026-11-06";
export const ON_BEHALF_CONSENT_VERSION = "2026-12-14-ON-BEHALF";
// TF-111: ผู้พบเห็นเหตุใช้ฉบับแยก (หน้า privacy มีหัวข้อผู้พบเห็น) · create_sos_case ตรวจซ้ำ
export const BYSTANDER_CONSENT_VERSION = "2026-12-16-BYSTANDER";

export const onBehalfSchema = z.object({
  victimName: z
    .string({ error: "กรุณาระบุชื่อผู้ประสบภัย" })
    .transform((s) => s.trim())
    .pipe(z.string().min(1, "กรุณาระบุชื่อผู้ประสบภัย").max(100, "ชื่อต้องไม่เกิน 100 ตัวอักษร")),
  relationship: z
    .string({ error: "กรุณาระบุความสัมพันธ์กับผู้ประสบภัย" })
    .transform((s) => s.trim())
    .pipe(
      z
        .string()
        .min(1, "กรุณาระบุความสัมพันธ์กับผู้ประสบภัย")
        .max(50, "ความสัมพันธ์ต้องไม่เกิน 50 ตัวอักษร"),
    ),
  // ไม่บังคับ (ญาติอาจไม่รู้/ผู้ประสบภัยไม่มีโทรศัพท์) — ช่องว่าง = ไม่มี
  victimPhone: z
    .string()
    .transform((s) => normalizePhoneInput(s))
    .pipe(
      z.union([
        z.literal("").transform(() => undefined),
        z.string().regex(THAI_PHONE_REGEX, "เบอร์ผู้ประสบภัยไม่ถูกต้อง (เช่น 0812345678)"),
      ]),
    )
    .optional(),
});
export type OnBehalfData = z.infer<typeof onBehalfSchema>;

// ── TF-111: ผู้พบเห็นเหตุ (อยู่ที่เกิดเหตุแต่ไม่ใช่ผู้ประสบภัย) ─────────────────────────────────
// ชื่อ/เบอร์ผู้ประสบภัยไม่บังคับ (ผู้พบเห็นมักไม่รู้) · ไม่มีความสัมพันธ์ · ส่ง {} ได้
// ฐานข้อมูลตรวจซ้ำใน create_sos_case และปฏิเสธเมื่อสวิตช์ REPORT_BYSTANDER ปิด
export const bystanderSchema = z.object({
  victimName: z
    .string()
    .transform((s) => s.trim() || undefined)
    .pipe(z.string().max(100, "ชื่อต้องไม่เกิน 100 ตัวอักษร").optional())
    .optional(),
  victimPhone: onBehalfSchema.shape.victimPhone,
});
export type BystanderData = z.infer<typeof bystanderSchema>;

export const sosSchema = step1Schema
  .merge(step2Schema)
  .merge(step3BaseSchema)
  .merge(step4BaseSchema)
  .merge(step5Schema)
  .extend({
    consent: z.literal(true, { error: "กรุณายินยอมก่อนส่งคำขอ" }),
    healthConsent: z.literal(true, { error: "กรุณายินยอมให้ใช้ข้อมูลสุขภาพ" }),
    // TF-63: ภาษาของฟอร์มที่ผู้แจ้งใช้ — คำตอบยังเป็นรหัสเดิม ค่านี้ใช้ทำป้ายฝั่งกู้ภัยและลิงก์ติดตาม
    reporterLocale: z.enum(["th", "en"]).optional(),
    // TF-101B/C: แจ้งแทน + คำตอบ "ไม่ทราบ" + ออฟไลน์ส่งด้วยรหัสตำบล (ADMIN_AREA)
    lat: latSchema.optional(),
    lng: lngSchema.optional(),
    subdistrictCode: z
      .number({ error: "รหัสตำบลต้องเป็นตัวเลข" })
      .int("รหัสตำบลต้องเป็นจำนวนเต็ม")
      .min(100000, "รหัสตำบลไม่ถูกต้อง")
      .max(999999, "รหัสตำบลไม่ถูกต้อง")
      .optional(),
    onBehalf: onBehalfSchema.optional(),
    bystander: bystanderSchema.optional(), // TF-111
    canSelfEvacuate: z.union([z.boolean(), z.literal("UNKNOWN")], {
      error: "กรุณาตอบว่าออกจากที่นั่นเองได้ไหม",
    }),
    dangerSignsUnknown: z.literal(true).optional(),
    // TF-101E: ยินยอมให้ข้อมูลบุคคลที่สาม (บังคับเมื่อแจ้งแทน — ดู refine ด้านล่าง · แจ้งเองส่งมาก็ไม่ใช้)
    thirdPartyConsent: z.literal(true).optional(),
  })
  .check(
    z.refine((d) => d.locationSource === "ADMIN_AREA" || typeof d.lat === "number", {
      message: "กรุณาระบุตำแหน่ง (พิกัด)",
      path: ["lat"],
      when: (payload) =>
        typeof payload.value === "object" &&
        payload.value !== null &&
        (payload.value as Record<string, unknown>).lat === undefined,
    }),
    z.refine((d) => d.locationSource === "ADMIN_AREA" || typeof d.lng === "number", {
      message: "กรุณาระบุตำแหน่ง (พิกัด)",
      path: ["lng"],
      when: (payload) =>
        typeof payload.value === "object" &&
        payload.value !== null &&
        (payload.value as Record<string, unknown>).lng === undefined,
    }),
  )
  .refine((d) => d.adults + d.elderly + d.bedridden + d.children > 0, {
    message: "ต้องมีผู้ติดค้างอย่างน้อย 1 คน",
    path: ["adults"],
  })
  .refine(
    (d) =>
      !isInaccurateGps(accuracyForLocationSource(d.locationSource, d.accuracyM)) ||
      (d.addressLine?.length ?? 0) > 0,
    { message: ADDRESS_REQUIRED_FOR_INACCURATE_GPS_MESSAGE, path: ["addressLine"] },
  )
  .refine((d) => !d.needs.includes(Need.OTHER) || (d.otherDetail?.trim().length ?? 0) > 0, {
    message: "กรุณาระบุรายละเอียดสิ่งที่ต้องการอื่นๆ",
    path: ["otherDetail"],
  })
  // TF-101B: คนที่อยู่จุดเกิดเหตุเองตอบได้เสมอ "ไม่ทราบ" มีเฉพาะคนแจ้งแทน
  // TF-111: ผู้พบเห็นเหตุตอบ "ไม่ทราบ" ได้ด้วย (ไม่รู้ว่าคนข้างในออกเองได้ไหม) — ใช้กติกา TF-101B เดิม
  .refine(
    (d) => d.onBehalf !== undefined || d.bystander !== undefined || d.canSelfEvacuate !== "UNKNOWN",
    {
      message: "ตอบ ไม่ทราบ ได้เฉพาะตอนแจ้งแทนคนอื่น",
      path: ["canSelfEvacuate"],
    },
  )
  .refine(
    (d) =>
      d.onBehalf !== undefined || d.bystander !== undefined || d.dangerSignsUnknown === undefined,
    {
      message: "ตอบ ไม่ทราบ ได้เฉพาะตอนแจ้งแทนคนอื่น",
      path: ["dangerSignsUnknown"],
    },
  )
  .refine((d) => d.dangerSignsUnknown === undefined || d.dangerSigns.length === 0, {
    message: "ติ๊กสัญญาณอันตรายแล้ว ตอบ ไม่ทราบ ไม่ได้",
    path: ["dangerSignsUnknown"],
  })
  // TF-101B/C: แจ้งแทนห้ามใช้ GPS ของคนแจ้ง (รับปักหมุดเอง MANUAL_PIN หรือรหัสตำบล ADMIN_AREA ตอนออฟไลน์)
  .refine(
    (d) =>
      d.onBehalf === undefined ||
      d.locationSource === "MANUAL_PIN" ||
      d.locationSource === "ADMIN_AREA",
    {
      message: "แจ้งแทนต้องปักหมุดตำแหน่งของผู้ประสบภัยเอง หรือเลือกตำบล",
      path: ["locationSource"],
    },
  )
  .refine((d) => d.locationSource !== "ADMIN_AREA" || d.onBehalf !== undefined, {
    message: "ส่งด้วยจุดกลางตำบลได้เฉพาะตอนแจ้งแทนคนอื่น",
    path: ["locationSource"],
  })
  .refine((d) => d.locationSource !== "ADMIN_AREA" || d.subdistrictCode !== undefined, {
    message: "กรุณาเลือกตำบลของผู้ประสบภัย",
    path: ["subdistrictCode"],
  })
  // TF-101E: ความยินยอมบุคคลที่สามบังคับที่เซิร์ฟเวอร์ (create_sos_case ตรวจซ้ำ)
  .refine((d) => d.onBehalf === undefined || d.thirdPartyConsent === true, {
    message: "กรุณายืนยันความยินยอมให้ข้อมูลบุคคลที่สามก่อนส่งคำขอ",
    path: ["thirdPartyConsent"],
  })
  // TF-111: ผู้พบเห็นเหตุ — แยกจากแจ้งแทน · อยู่ที่เกิดเหตุจริง ใช้ GPS/ปักหมุด/ลิงก์แผนที่ได้ ไม่มีจุดกลางตำบล
  .refine((d) => d.bystander === undefined || d.onBehalf === undefined, {
    message: "เลือกได้อย่างเดียว: แจ้งแทนคนอื่น หรือ ผู้พบเห็นเหตุ",
    path: ["bystander"],
  })
  .refine((d) => d.bystander === undefined || d.locationSource !== "ADMIN_AREA", {
    message: "ผู้พบเห็นเหตุต้องใช้ตำแหน่งปัจจุบันหรือปักหมุด",
    path: ["locationSource"],
  })
  .refine((d) => d.bystander === undefined || d.thirdPartyConsent === true, {
    message: "กรุณายืนยันความยินยอมให้ข้อมูลบุคคลที่สามก่อนส่งคำขอ",
    path: ["thirdPartyConsent"],
  });

export type SosFormData = z.infer<typeof sosSchema>;
export type Step1Data = z.infer<typeof step1Schema>;
export type Step2Data = z.infer<typeof step2Schema>;
export type Step3Data = z.infer<typeof step3Schema>;
export type Step4Data = z.infer<typeof step4Schema>;
export type Step5Data = z.infer<typeof step5Schema>;

// ── TF-51 / TF-54: ตรวจ details ตามประเภทเหตุด้วย Zod และแยกข้อมูลสุขภาพ ──────────────
export function incidentDetailsSchema(incidentType: IncidentType) {
  const def = INCIDENT_REGISTRY[incidentType];
  const shape: Record<string, z.ZodTypeAny> = {};

  for (const q of def.questions) {
    let fieldSchema: z.ZodTypeAny;
    if (q.kind === "choice") {
      const optionValues = q.options.map((o) => o.value) as [string, ...string[]];
      const baseEnum = z.enum(optionValues, {
        error: `ตัวเลือกของ "${q.label.th}" ไม่ถูกต้อง`,
      });
      if (q.multiple) {
        fieldSchema = z
          .array(baseEnum, { error: `ตัวเลือกของ "${q.label.th}" ไม่ถูกต้อง` })
          .min(1, `กรุณาเลือกอย่างน้อย 1 ตัวเลือกสำหรับ "${q.label.th}"`);
      } else {
        fieldSchema = baseEnum;
      }
    } else if (q.kind === "number") {
      fieldSchema = z
        .number({ error: `กรุณาระบุ "${q.label.th}" เป็นตัวเลข` })
        .int(`"${q.label.th}" ต้องเป็นจำนวนเต็ม`)
        .min(q.min, `"${q.label.th}" ต้องไม่น้อยกว่า ${q.min}`)
        .max(q.max, `"${q.label.th}" ต้องไม่เกิน ${q.max}`);
    } else if (q.kind === "boolean") {
      fieldSchema = z.boolean({ error: `กรุณาตอบคำถาม "${q.label.th}"` });
    } else {
      fieldSchema = z
        .string({ error: `กรุณาระบุ "${q.label.th}"` })
        .trim()
        .max(q.maxLength, `"${q.label.th}" ต้องไม่เกิน ${q.maxLength} ตัวอักษร`);
    }

    // คำถามที่มี dependsOn จะไม่บังคับที่ระดับ object โดยตรง แต่จะตรวจผ่าน superRefine เมื่อเงื่อนไขตรง
    const isAlwaysRequired = q.required && !q.dependsOn;
    shape[q.key] = isAlwaysRequired ? fieldSchema : fieldSchema.optional();
  }

  // รองรับ legacy vehicleType เดี่ยวสำหรับ ROAD_ACCIDENT เพื่อความเข้ากันได้ย้อนหลัง
  if (def.questions.some((q) => q.key === "vehicleTypes")) {
    shape.vehicleType = z.string().optional();
  }

  return z
    .strictObject(shape, {
      error: `ข้อมูล details ไม่ตรงกับประเภทเหตุ ${def.label.th}`,
    })
    .superRefine((data, ctx) => {
      const record = data as Record<string, unknown>;
      for (const q of def.questions) {
        if (q.dependsOn && q.required) {
          if (isQuestionVisible(q, record)) {
            const val = record[q.key];
            if (
              val === undefined ||
              val === null ||
              val === "" ||
              (Array.isArray(val) && val.length === 0)
            ) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `กรุณาตอบคำถาม "${q.label.th}"`,
                path: [q.key],
              });
            }
          }
        }
      }
    });
}

export type IncidentDetailValue = string | number | boolean | string[];

export interface ValidatedIncidentDetailsSuccess {
  ok: true;
  publicDetails: Record<string, IncidentDetailValue>;
  sensitiveDetails: Record<string, IncidentDetailValue>;
}

export interface ValidatedIncidentDetailsError {
  ok: false;
  error: string;
  fieldErrors: Record<string, string[]>;
  fields: string[];
}

export type ValidatedIncidentDetailsResult =
  | ValidatedIncidentDetailsSuccess
  | ValidatedIncidentDetailsError;

export function validateAndSplitIncidentDetails(
  incidentType: IncidentType,
  rawDetails: unknown,
  topLevel?: {
    waterLevel?: WaterLevel;
    canSelfEvacuate?: boolean;
    hasInjured?: boolean;
  },
): ValidatedIncidentDetailsResult {
  if (
    rawDetails !== undefined &&
    (typeof rawDetails !== "object" || rawDetails === null || Array.isArray(rawDetails))
  ) {
    return {
      ok: false,
      error: "ข้อมูล details ต้องเป็น JSON Object",
      fieldErrors: { details: ["ข้อมูล details ต้องเป็น JSON Object"] },
      fields: ["details"],
    };
  }

  const candidate: Record<string, unknown> = {
    ...(rawDetails as Record<string, unknown> | undefined),
  };

  if (incidentType === IncidentType.FLOOD) {
    if (candidate.canSelfEvacuate === undefined && topLevel?.canSelfEvacuate !== undefined) {
      candidate.canSelfEvacuate = topLevel.canSelfEvacuate;
    }
    if (candidate.waterLevel === undefined && topLevel?.waterLevel !== undefined) {
      candidate.waterLevel = topLevel.waterLevel;
    }
    if (candidate.hasInjured === undefined && topLevel?.hasInjured === true) {
      candidate.hasInjured = true;
    }
  } else {
    // ถ้าส่ง waterLevel มาที่ระดับบนสุดแต่ประเภทเหตุไม่ใช่ FLOOD ให้นำมาตรวจด้วยเพื่อตีกลับ 400
    if (candidate.waterLevel === undefined && topLevel?.waterLevel !== undefined) {
      candidate.waterLevel = topLevel.waterLevel;
    }
  }

  // ความเข้ากันได้ย้อนหลังสำหรับ vehicleType -> vehicleTypes
  const hadLegacyVehicleType = candidate.vehicleType !== undefined;
  const hadVehicleTypes = candidate.vehicleTypes !== undefined;
  if (hadLegacyVehicleType && !hadVehicleTypes) {
    candidate.vehicleTypes = Array.isArray(candidate.vehicleType)
      ? candidate.vehicleType
      : [candidate.vehicleType];
  }

  // ล้างคำตอบของคำถามย่อยที่เงื่อนไข dependsOn ไม่เป็นจริงก่อนตรวจ schema
  for (const q of INCIDENT_REGISTRY[incidentType].questions) {
    if (q.dependsOn && !isQuestionVisible(q, candidate)) {
      delete candidate[q.key];
    }
  }

  const schema = incidentDetailsSchema(incidentType);
  const parsed = schema.safeParse(candidate);

  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    const detailsMessages: string[] = [];

    for (const issue of parsed.error.issues) {
      const msg = issue.message || "ข้อมูล details ไม่ตรงกับประเภทเหตุ";
      detailsMessages.push(msg);
      if (issue.path.length > 0) {
        const key = `details.${String(issue.path[0])}`;
        fieldErrors[key] = [...(fieldErrors[key] ?? []), msg];
      }
    }

    fieldErrors.details =
      detailsMessages.length > 0
        ? detailsMessages
        : [`ข้อมูล details ไม่ตรงกับประเภทเหตุ ${INCIDENT_REGISTRY[incidentType].label.th}`];

    return {
      ok: false,
      error: `ข้อมูล details ไม่ตรงกับประเภทเหตุ ${INCIDENT_REGISTRY[incidentType].label.th}`,
      fieldErrors,
      fields: Object.keys(fieldErrors),
    };
  }

  const publicDetails: Record<string, IncidentDetailValue> = {};
  const sensitiveDetails: Record<string, IncidentDetailValue> = {};
  const data = parsed.data as Record<string, IncidentDetailValue | undefined>;

  for (const q of INCIDENT_REGISTRY[incidentType].questions) {
    const val = data[q.key];
    if (val === undefined) continue;

    // ถ้าคำถามมี dependsOn และเงื่อนไขไม่ตรง ให้ข้ามไม่บันทึกคำตอบเก่า
    if (q.dependsOn && !isQuestionVisible(q, data as Record<string, unknown>)) {
      continue;
    }

    if (q.sensitive || (FORBIDDEN_DETAIL_KEYS as readonly string[]).includes(q.key)) {
      if (q.kind === "boolean") {
        if (val === true) sensitiveDetails[q.key] = true;
      } else if (q.kind === "number") {
        if (typeof val === "number" && val > 0) sensitiveDetails[q.key] = val;
      } else if (typeof val === "string" && val.length > 0) {
        sensitiveDetails[q.key] = val;
      } else if (Array.isArray(val) && val.length > 0) {
        sensitiveDetails[q.key] = val;
      }
    } else {
      if (q.key === "vehicleTypes" && hadLegacyVehicleType && !hadVehicleTypes) {
        publicDetails.vehicleType = candidate.vehicleType as string;
      } else if (typeof val === "string") {
        const trimmed = val.trim();
        if (trimmed.length > 0) publicDetails[q.key] = trimmed;
      } else if (Array.isArray(val)) {
        if (val.length > 0) publicDetails[q.key] = val;
      } else {
        publicDetails[q.key] = val;
      }
    }
  }

  return {
    ok: true,
    publicDetails,
    sensitiveDetails,
  };
}
