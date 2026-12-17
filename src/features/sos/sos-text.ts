import {
  ADDRESS_REQUIRED_FOR_INACCURATE_GPS_MESSAGE,
  INACCURATE_LOCATION_MESSAGE,
} from "../../lib/domain/geo";
import { OFFLINE_TEXT_TH } from "../../lib/i18n/offline-text";

/**
 * TF-63: ข้อความของตัวตรวจและตัวส่งฟอร์ม SOS (draft-storage.ts) — ภาษาไทยเป็นค่าเริ่มต้น
 * ภาษาอังกฤษอยู่ใน sos-text.en.ts (type เดียวกัน ขาด key แล้ว typecheck ล้ม) และโหลดเฉพาะหน้า /en
 * ข้อความที่มีตัวแปรใช้ {ชื่อ} แล้วแทนค่าด้วย format() จาก src/lib/i18n/locale.ts
 */
export const SOS_TEXT_TH = {
  locale: "th" as "th" | "en",
  steps: [
    {
      title: "เกิดเหตุอะไร",
      shortLabel: "ประเภทเหตุ",
      description: "เลือกประเภทเหตุ และยืนยันว่าคุณอยู่ที่จุดเกิดเหตุ",
    },
    {
      title: "รายละเอียดเหตุ",
      shortLabel: "รายละเอียด",
      description: "ตอบคำถามเรื่องอันตรายและจำนวนคน เพื่อให้ทีมกู้ภัยจัดลำดับความช่วยเหลือ",
    },
    {
      title: "ตำแหน่งที่เกิดเหตุ",
      shortLabel: "ตำแหน่ง",
      description: "ระบุพิกัด GPS หรือปักหมุดบนแผนที่ พร้อมจุดสังเกตที่มองเห็นได้ชัดเจน",
    },
    {
      title: "สิ่งที่ต้องการความช่วยเหลือ",
      shortLabel: "สิ่งที่ต้องการ",
      description: "เลือกสิ่งที่ต้องการเร่งด่วน เช่น อพยพ น้ำดื่ม อาหาร หรือยารักษาโรค",
    },
    {
      title: "ข้อมูลติดต่อผู้แจ้ง",
      shortLabel: "ข้อมูลติดต่อ",
      description: "ระบุชื่อและเบอร์โทรศัพท์เพื่อให้ทีมกู้ภัยติดต่อกลับเมื่อรับเคสแล้ว",
    },
  ],
  stepProgress: "ขั้นที่ {step} จาก {total}",
  /** คั่นรายการที่ยังขาด: "ก, ข" และ "กและข" */
  listComma: ", ",
  listAnd: "และ",
  v: {
    // ขั้น 1
    atSceneOnly: "แจ้งแทนคนอื่นไม่ได้ กรุณาโทรสายด่วนฉุกเฉินแทน",
    reportModeRequired: "กรุณาเลือกว่าแจ้งให้ตัวเองหรือแจ้งแทนคนอื่น",
    sumReportMode: "ผู้ที่ต้องการความช่วยเหลือ",
    incidentInvalid: "ไม่มีประเภทเหตุนี้",
    incidentRequired: "กรุณาเลือกประเภทเหตุ",
    sumAtScene: "อยู่ที่จุดเกิดเหตุ",
    sumIncident: "ประเภทเหตุ",
    // ขั้น 2
    dangerRequired: 'กรุณาเลือกข้อที่ตรง หรือกด "ไม่มีข้อใดเลย"',
    dangerInvalid: "ไม่มีตัวเลือกนี้",
    sumDanger: "สัญญาณอันตราย",
    selfEvacRequired: "กรุณาตอบว่าออกจากที่นั่นเองได้ไหม",
    sumSelfEvac: "ออกเองได้ไหม",
    waterLevelInvalid: "ไม่มีตัวเลือกระดับน้ำนี้",
    sumWaterLevel: "ระดับน้ำ",
    questionRequired: 'กรุณาตอบคำถาม "{label}"',
    questionChoiceInvalid: 'ตัวเลือกของ "{label}" ไม่ถูกต้อง',
    questionNumberRange: 'กรุณาระบุ "{label}" เป็นตัวเลขระหว่าง {min}–{max}',
    questionTextTooLong: '"{label}" ต้องไม่เกิน {max} ตัวอักษร',
    peopleRequired: "ต้องมีผู้ติดค้างอย่างน้อย 1 คน (ไม่นับรวมสัตว์เลี้ยง)",
    sumPeople: "จำนวนผู้ติดค้างอย่างน้อย 1 คน",
    // ขั้น 3
    locationRequired: "กรุณาดึงพิกัด GPS หรือแตะปักหมุดตำแหน่งบนแผนที่",
    onBehalfPinRequired: "กรุณาแตะหรือลากหมุดบนแผนที่เพื่อปักตำแหน่งของผู้ประสบภัย",
    subdistrictRequired: "กรุณาเลือกจังหวัด อำเภอ และตำบลของผู้ประสบภัย",
    sumSubdistrict: "ตำบลของผู้ประสบภัย",
    locationInaccurate: INACCURATE_LOCATION_MESSAGE,
    locationOutsideThailand: "พิกัดอยู่นอกประเทศไทย",
    sumLocation: "พิกัดตำแหน่ง",
    addressRequired: ADDRESS_REQUIRED_FOR_INACCURATE_GPS_MESSAGE,
    sumAddress: "ที่อยู่",
    landmarkRequired: "กรุณาระบุจุดสังเกต เช่น สีหลังคา จำนวนชั้น หรือสถานที่ใกล้เคียง",
    sumLandmark: "จุดสังเกต",
    // ขั้น 4
    otherDetailRequired: "กรุณาระบุรายละเอียดสิ่งที่ต้องการอื่นๆ ก่อนไปขั้นถัดไป",
    sumOtherDetail: "รายละเอียดสิ่งที่ต้องการอื่นๆ",
    otherDetailTooLong: "รายละเอียดสิ่งที่ต้องการอื่นๆ ต้องไม่เกิน 200 ตัวอักษร",
    sumOtherDetailTooLong: "รายละเอียดสิ่งที่ต้องการอื่นๆ ไม่เกิน 200 ตัวอักษร",
    // ขั้น 5
    nameRequired: "กรุณาระบุชื่อผู้แจ้งหรือผู้ติดต่อ",
    sumName: "ชื่อผู้แจ้ง",
    phoneRequired: "กรุณาระบุเบอร์โทรศัพท์สำหรับติดต่อกลับ",
    phoneInvalid: "กรุณาระบุเบอร์โทรศัพท์ไทยที่ถูกต้อง (เช่น 0812345678)",
    sumPhone: "เบอร์โทรศัพท์",
    sumPhoneInvalid: "เบอร์โทรศัพท์ไทยที่ถูกต้อง",
    notesTooLong: "รายละเอียดเพิ่มเติมต้องไม่เกิน 500 ตัวอักษร",
    sumNotesTooLong: "รายละเอียดเพิ่มเติมไม่เกิน 500 ตัวอักษร",
    sumNotes: "รายละเอียดเพิ่มเติม",
    consentRequired: "กรุณายินยอมก่อนส่งคำขอ",
    sumConsent: "ความยินยอมในการใช้ข้อมูล",
    healthConsentRequired: "กรุณายินยอมให้ใช้ข้อมูลสุขภาพ",
    sumHealthConsent: "ความยินยอมข้อมูลสุขภาพ",
    victimNameRequired: "กรุณาระบุชื่อผู้ประสบภัย",
    victimNameTooLong: "ชื่อผู้ประสบภัยต้องไม่เกิน 100 ตัวอักษร",
    sumVictimName: "ชื่อผู้ประสบภัย",
    relationshipRequired: "กรุณาระบุความสัมพันธ์กับผู้ประสบภัย",
    relationshipTooLong: "ความสัมพันธ์ต้องไม่เกิน 50 ตัวอักษร",
    sumRelationship: "ความสัมพันธ์กับผู้ประสบภัย",
    victimPhoneInvalid: "กรุณาระบุเบอร์โทรศัพท์ไทยของผู้ประสบภัยให้ถูกต้อง (เช่น 0812345678)",
    sumVictimPhoneInvalid: "เบอร์โทรศัพท์ผู้ประสบภัยที่ถูกต้อง",
    thirdPartyConsentRequired: "กรุณายืนยันความยินยอมให้ข้อมูลบุคคลที่สามก่อนส่งคำขอ",
    sumThirdPartyConsent: "ความยินยอมข้อมูลบุคคลที่สาม",
    photosTooMany: "แนบรูปได้ไม่เกิน {max} รูป",
    sumPhotosTooMany: "รูปถ่ายไม่เกิน {max} รูป",
    photoTooLarge: "มีรูปถ่ายที่ขนาดเกิน 500 KB กรุณาลบแล้วเลือกใหม่",
    sumPhotoTooLarge: "ขนาดรูปไม่เกิน 500 KB",
  },
  gps: {
    deniedDesktop:
      "ไม่ได้รับอนุญาตให้ใช้ GPS · คุณยังสามารถแตะหรือลากหมุดบนแผนที่เพื่อปักหมุดตำแหน่งเองได้",
    deniedMobile: "ไม่อนุญาต GPS · แตะหรือลากหมุดบนแผนที่เพื่อปักหมุดเองได้",
    failedDesktop: "ดึงพิกัด GPS ไม่สำเร็จ · กรุณาแตะหรือลากหมุดบนแผนที่เพื่อปักหมุดตำแหน่งเอง",
    failedMobile: "ดึง GPS ไม่สำเร็จ · แตะหรือลากหมุดบนแผนที่เพื่อปักหมุดเองได้",
    inaccurateDesktop: "{message} (คลาดเคลื่อน ±{meters} เมตร)",
    lowDesktop:
      "ความแม่นยำ ±{meters} เมตร (คลาดเคลื่อนเกิน 100 ม.) · กรุณาแตะหรือลากหมุดบนแผนที่เพื่อปักหมุดเพิ่มให้ตรงจุด",
    lowMobile: "ความแม่นยำ ±{meters} ม. (เกิน 100 ม.) กรุณาเลื่อนหมุดปักหมุดเพิ่มบนแผนที่",
    okDesktop: "ได้ตำแหน่งแล้ว · แม่นยำ ±{meters} เมตร · ลากหมุดบนแผนที่เพื่อปรับได้",
    okMobile: "ได้ตำแหน่งแล้ว (แม่นยำ ±{meters} ม.)",
    pinnedDesktop: "ปักหมุดตำแหน่งแล้ว · ลากหมุดบนแผนที่เพื่อปรับได้",
    pinnedMobile: "ปักหมุดตำแหน่งแล้ว",
  },
  submit: {
    invalidStep5: "ยังส่งคำขอไม่ได้ กรุณาตรวจสอบ: {items}",
    invalidStep1: "ยังส่งคำขอไม่ได้ กรุณาตอบ{items} ในขั้นที่ 1",
    invalidStep2: "ยังส่งคำขอไม่ได้ กรุณาตรวจสอบข้อมูลในขั้นที่ 2: {items}",
    invalidStep4: "ยังส่งคำขอไม่ได้ กรุณาระบุรายละเอียดสิ่งที่ต้องการอื่นๆ ในขั้นที่ 4",
    invalidStep3: "ยังส่งคำขอไม่ได้ กรุณาระบุ{items} ในขั้นที่ 3 ก่อนส่งคำขอ",
    apiError: "ไม่สามารถส่งคำขอได้ในขณะนี้ กรุณาลองใหม่อีกครั้งหรือโทรสายด่วน 1669 / 1784",
    onBehalfDisabled:
      "ยังไม่เปิดรับแจ้งแทนคนอื่นในขณะนี้ กรุณาโทรสายด่วนฉุกเฉิน 1669 / 1784 แทน",
    // TF-111: สวิตช์ REPORT_BYSTANDER ปิด (เซิร์ฟเวอร์ตอบ REPORT_BYSTANDER_DISABLED)
    bystanderDisabled:
      "ยังไม่เปิดรับแจ้งแบบผู้พบเห็นเหตุในขณะนี้ กรุณาโทรสายด่วนฉุกเฉิน 1669 / 199 แทน",
    networkError: "ไม่สามารถเชื่อมต่อเครือข่ายได้ ระบบบันทึกข้อมูลร่างไว้ในเครื่องแล้ว",
    photoRejected: "ไม่สามารถแนบรูปได้ แต่ทีมกู้ภัยได้รับคำขอของคุณแล้ว",
    photoFailed: OFFLINE_TEXT_TH.photoFailed,
    success: "ส่งคำขอสำเร็จ รหัสเคสของคุณคือ {code}",
    successWithWarning: "ส่งคำขอสำเร็จ รหัสเคสของคุณคือ {code} — {warning}",
    // TF-74: เบอร์เดิมจากเครื่องอื่น — ระบบไม่บอกรหัสเคสเดิม
    supplemented: "ส่งข้อมูลเพิ่มให้ทีมแล้ว ถ้าต้องการติดตามเคส ใช้รหัสที่ได้ตอนแจ้งครั้งแรก",
  },
  // TF-74: กล่องถามเมื่อพบเคสที่อาจซ้ำ (ไม่แสดงรหัส/ข้อมูลใดๆ ของเคสเดิม)
  duplicate: {
    samePhoneTitle: "เบอร์นี้มีคำขอที่ยังเปิดอยู่",
    samePhoneBody:
      "ถ้าเป็นเหตุเดิม กด “อัปเดตเคสเดิม” เพื่อส่งข้อมูลใหม่ให้ทีม ถ้าเป็นเหตุใหม่ กด “สร้างเคสใหม่”",
    nearbyTitle: "มีคนแจ้งเหตุใกล้คุณแล้ว",
    nearbyBody: "ทีมกู้ภัยจะเห็นทั้งสองเคส กดส่งคำขอของคุณได้เลย",
    updateExisting: "อัปเดตเคสเดิม",
    createNew: "สร้างเคสใหม่",
    sendMine: "ส่งคำขอของฉัน",
    sending: "กำลังส่ง…",
    back: "กลับไปแก้ไขข้อมูล",
  },
};

export type SosText = typeof SOS_TEXT_TH;
