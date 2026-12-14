import { Need, WATER_LEVEL_DISPLAY_ORDER, waterLevelLabel, waterLevelLabelEn } from "../enums";
import {
  IncidentType,
  UNIVERSAL_DANGER_SIGNS,
  UnitCapability,
  type IncidentDefinition,
} from "./types";

/**
 * สิ่งที่ควรทำระหว่างน้ำท่วม — ใช้ทั้งหน้า /survival และคำแนะนำระหว่างรอทีม
 * TODO(TF-54): ตรวจกับแหล่งทางการ (ปภ.) แล้วเปลี่ยน source เป็นแหล่งนั้น
 */
export const FLOOD_DURING_TIPS = [
  "อย่าเดินลุยน้ำที่ไม่รู้ความลึก — น้ำแค่ 15 ซม. อาจพัดให้ล้มได้",
  "ปิดสวิตช์ไฟฟ้าหลักทันทีที่น้ำเข้าบ้าน แล้วโทรแจ้งการไฟฟ้า 1182",
  "ห้ามขับรถผ่านถนนที่น้ำท่วม แม้รถจะดูสูงพอ",
  "ฟังประกาศจากวิทยุพกพาหรือ ปภ. อย่างสม่ำเสมอ",
  "หากติดอยู่บนหลังคา ให้สัญญาณด้วยนกหวีด 3 ครั้งต่อเนื่อง หรือโบกผ้าสีสด",
];

export const FLOOD_DURING_TIPS_EN = [
  "Do not walk through flood water of unknown depth — just 15 cm of moving water can knock you down.",
  "Turn off the main power switch immediately if water enters your home, then call the electricity authority at 1182.",
  "Never drive through flooded roads, even if your vehicle looks high enough.",
  "Listen regularly to updates from a portable radio or DDPM.",
  "If trapped on a roof, blow a whistle 3 times in a row or wave a brightly colored cloth to signal for help.",
];

export const flood: IncidentDefinition = {
  code: IncidentType.FLOOD,
  label: { th: "น้ำท่วม", en: "Flood" },
  // TF-66: หัวข้อตัวนับคนในขั้นรายละเอียดเหตุ
  peopleLabel: { th: "จำนวนผู้ติดค้าง", en: "People trapped" },
  icon: "Waves",
  capabilities: [UnitCapability.BOAT, UnitCapability.WATER_RESCUE, UnitCapability.EVACUATION],
  questions: [
    {
      key: "waterLevel",
      kind: "choice",
      label: { th: "ระดับน้ำรอบตัวคุณ", en: "Water level around you" },
      // ไม่บังคับ แต่ถ้าไม่ตอบ computeTriage จะไม่ให้ระดับเขียว (ถือว่าไม่ทราบระดับน้ำ)
      required: false,
      options: WATER_LEVEL_DISPLAY_ORDER.map((level) => ({
        value: level,
        label: { th: waterLevelLabel[level], en: waterLevelLabelEn[level] },
      })),
    },
    {
      key: "canSelfEvacuate",
      kind: "boolean",
      label: { th: "ออกจากที่นั่นเองได้ไหม", en: "Can you get out of there by yourself?" },
      required: true,
    },
    {
      key: "hasInjured",
      kind: "boolean",
      label: { th: "มีผู้บาดเจ็บ (ยังรู้สึกตัว)", en: "Someone is injured (still conscious)" },
      required: false,
      sensitive: true,
    },
  ],
  dangerSigns: [
    ...UNIVERSAL_DANGER_SIGNS,
    { key: "PERSON_IN_WATER", label: { th: "มีคนอยู่ในน้ำ", en: "Someone is in the water" }, source: "https://www.disaster.go.th/" },
  ],
  needs: [Need.EVACUATION_BOAT, Need.EVACUATE_BEDRIDDEN, Need.DRINKING_WATER, Need.FOOD, Need.MEDICINE, Need.BABY_SUPPLIES, Need.FLASHLIGHT_POWER, Need.LIFE_JACKET, Need.PET_FOOD, Need.CUT_POWER, Need.OTHER],
  // FEMA flood guidance; these items are separate from the legacy survival checklist.
  waitingAdvice: [
    {
      text: { th: "หลีกเลี่ยงการเดินหรือขับรถผ่านน้ำท่วม", en: "Avoid walking or driving through flood water." },
      source: "https://www.ready.gov/floods",
    },
    {
      text: { th: "หากติดในอาคาร ให้ขึ้นไปยังจุดสูงที่ปลอดภัยและส่งสัญญาณขอความช่วยเหลือ", en: "If you are trapped in a building, go to the highest safe place and signal for help." },
      source: "https://www.ready.gov/floods",
    },
    {
      text: {
        th: "อย่าสัมผัสอุปกรณ์ไฟฟ้าที่เปียกหรือขณะยืนอยู่ในน้ำ ปิดไฟเฉพาะเมื่อทำได้อย่างปลอดภัย", en: "Do not touch electrical equipment if it is wet or while you are standing in water. Turn off the power only if it is safe to do so.",
      },
      source: "https://www.ready.gov/floods",
    },
  ],
  // TF-112: แถบสัญญาณอันตรายให้โทรเบอร์นี้ก่อน
  dangerHotline: {
    number: "1669",
    callFirst: { th: "โทรกู้ชีพก่อน", en: "call 1669 (emergency medical) first" },
    // รอผู้ตรวจ TF-73 ยืนยัน: เอกสารน้ำท่วมที่ใช้ไม่ระบุเบอร์สำหรับสัญญาณอันตรายตรงๆ
  },
};
