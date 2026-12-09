import { z } from "zod";
import "./zod-locale";
import { CaseOutcome } from "./case-status";

// TF-86: แยกจาก case-status.ts เพื่อให้หน้าที่ใช้แค่ CaseStatus (แถบเคสของฉัน) ไม่ต้องโหลด zod

export const CASE_NOTE_MAX = 500;
export const PEOPLE_HELPED_MAX = 999;

const noteSchema = z
  .string()
  .trim()
  .max(CASE_NOTE_MAX, `โน้ตต้องไม่เกิน ${CASE_NOTE_MAX} ตัวอักษร`);

/** ข้อมูลตอนกด "ช่วยเสร็จแล้ว" — ฐานข้อมูลตรวจกติกาเดียวกันอีกชั้น */
export const caseCompletionSchema = z
  .object({
    outcome: z.enum(CaseOutcome, { error: "กรุณาเลือกผลการช่วยเหลือ" }),
    peopleHelped: z
      .number({ error: "กรุณาระบุจำนวนคนที่ช่วยได้" })
      .int("จำนวนคนต้องเป็นจำนวนเต็ม")
      .min(0, "จำนวนคนต้องไม่ติดลบ")
      .max(PEOPLE_HELPED_MAX, `จำนวนคนต้องไม่เกิน ${PEOPLE_HELPED_MAX}`),
    note: noteSchema.default(""),
  })
  .refine((value) => value.outcome !== CaseOutcome.OTHER || value.note.length > 0, {
    message: "เลือก อื่นๆ แล้วกรุณาเขียนโน้ตว่าเกิดอะไรขึ้น",
    path: ["note"],
  });

export const caseNoteSchema = noteSchema.min(1, "กรุณาพิมพ์โน้ต");
