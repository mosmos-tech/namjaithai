import { Need } from "../enums";
import {
  IncidentType,
  UNIVERSAL_DANGER_SIGNS,
  UnitCapability,
  type IncidentDefinition,
} from "./types";

// TF-114: เดิมคู่มือ สพฉ. (niems.go.th …/410634) 404 → กรมควบคุมโรค แนวทางเฝ้าระวังภัยสุขภาพในโรงเรียน (หัวข้อ CPR)
const MEDICAL_OFFICIAL_SOURCE =
  "https://www.ddc.moph.go.th/uploads/publish/1666520250113085031.pdf";

export const medical: IncidentDefinition = {
  code: IncidentType.MEDICAL,
  label: { th: "เจ็บป่วยฉุกเฉิน", en: "Medical emergency" },
  // TF-66: หัวข้อตัวนับคนในขั้นรายละเอียดเหตุ
  peopleLabel: { th: "จำนวนผู้บาดเจ็บหรือผู้ป่วย", en: "Injured or sick people" },
  icon: "HeartPulse",
  capabilities: [UnitCapability.EMS],
  questions: [
    {
      key: "symptomGroup",
      kind: "choice",
      label: { th: "อาการสำคัญของผู้ป่วย", en: "Primary symptom" },
      required: true,
      sensitive: true,
      options: [
        { value: "BREATHING", label: { th: "หายใจลำบาก / หอบเหนื่อย", en: "Difficulty breathing" } },
        { value: "CHEST_HEART", label: { th: "เจ็บแน่นหน้าอก / โรคหัวใจ", en: "Chest pain / heart condition" } },
        { value: "STROKE_SEIZURE", label: { th: "แขนขาอ่อนแรง / ชัก / ซึมลง", en: "Weakness / seizure / drowsiness" } },
        { value: "INJURY_BLEEDING", label: { th: "บาดแผล / เลือดออก / กระดูกหัก", en: "Wound / bleeding / fracture" } },
        { value: "OTHER_SYMPTOM", label: { th: "อาการเจ็บป่วยฉุกเฉินอื่นๆ", en: "Other emergency symptom" } },
      ],
    },
    {
      key: "patientCount",
      kind: "number",
      label: { th: "จำนวนผู้ป่วยที่ต้องนำส่ง", en: "Number of patients" },
      min: 1,
      max: 99,
      required: true,
    },
    {
      key: "hasChronicCondition",
      kind: "boolean",
      label: { th: "มีโรคประจำตัวที่ต้องแจ้งทีมกู้ชีพไหม", en: "Any chronic condition to inform EMS?" },
      required: false,
      sensitive: true,
    },
  ],
  dangerSigns: [
    ...UNIVERSAL_DANGER_SIGNS,
    {
      key: "CRITICAL_MEDICAL_EMERGENCY",
      // TF-114: "ไม่รู้สึกตัว ไม่หายใจ หรือหายใจเฮือก" · "เขียวคล้ำ" มีในเอกสารแค่บริบทโรคอื่น — รอผู้ตรวจ TF-73
      label: { th: "หมดสติ ปลุกไม่ตื่น หยุดหายใจ หรือเขียวคล้ำ", en: "Unconscious, cannot be woken, not breathing, or turning blue" },
      source: MEDICAL_OFFICIAL_SOURCE,
    },
  ],
  needs: [Need.AMBULANCE, Need.MEDICINE, Need.EVACUATE_BEDRIDDEN, Need.OTHER],
  waitingAdvice: [
    {
      text: {
        th: "จัดผู้ป่วยให้นอนนิ่งๆ ในที่อากาศถ่ายเทสะดวก หากหมดสติแต่หายใจให้จัดท่านอนตะแคงกึ่งคว่ำ", en: "Keep the patient lying still in a well-ventilated place. If they are unconscious but breathing, place them in the recovery position (on their side).",
      },
      // TF-114: "หากผู้ป่วยตื่น รู้สึกตัว หรือหายใจเองได้ ให้จัดท่านอนตะแคง"
      source: MEDICAL_OFFICIAL_SOURCE,
    },
    {
      text: {
        th: "หากผู้ป่วยหยุดหายใจหรือไม่รู้สึกตัว ให้เริ่มทำ CPR กดหน้าอกทันทีตามคำแนะนำของเจ้าหน้าที่ 1669", en: "If the patient stops breathing or is unresponsive, start CPR chest compressions right away, following the instructions of the 1669 operator.",
      },
      // TF-114: "ขั้นตอนที่ 5 : เริ่มทำ CPR หากผู้ป่วยไม่รู้สึกตัว ไม่หายใจ หรือหายใจเฮือก ต้องรีบกดหน้าอก"
      source: MEDICAL_OFFICIAL_SOURCE,
    },
    {
      text: { th: "ห้ามป้อนน้ำ ยา หรืออาหารแก่ผู้ป่วยที่หมดสติหรือซึมลงโดยเด็ดขาด", en: "Never give water, medicine, or food to a patient who is unconscious or becoming drowsy." },
      // TF-114: ไม่พบประโยคนี้ในเอกสารที่เปิดได้ — รอผู้ตรวจ TF-73
      source: MEDICAL_OFFICIAL_SOURCE,
    },
  ],
  // TF-112: แถบสัญญาณอันตรายให้โทรเบอร์นี้ก่อน
  dangerHotline: {
    number: "1669",
    callFirst: { th: "โทรกู้ชีพก่อน", en: "call 1669 (emergency medical) first" },
    // กรมควบคุมโรค แนวทางเฝ้าระวังภัยสุขภาพในโรงเรียน ขั้นตอนที่ 4: "โทรแจ้ง 1669 แจ้งว่ามีคนหมดสติ ไม่หายใจ"
    source: "https://www.ddc.moph.go.th/uploads/publish/1666520250113085031.pdf",
  },
};
