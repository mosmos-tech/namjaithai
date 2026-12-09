import type { Locale } from "./locale";

/**
 * TF-89: ข้อความของหน้าคิว SOS ออฟไลน์ (OfflineSosSupport) แยกจาก reporter-text.ts
 * หน้าแรกโหลดคิวตอนเครื่องมีคำขอค้าง — คนที่เน็ตแย่ที่สุด ไม่ต้องโหลดข้อความทั้งฟอร์ม (และ zod ที่ติดมากับ reporter-text)
 * reporter-text.ts / .en.ts และ sos-text.ts / .en.ts ใช้ object ชุดนี้ ข้อความจึงอยู่ที่เดียว
 * ไฟล์นี้ห้าม import ข้อความหรือ domain อื่น (test กันลืมใน offline-queue-bundle.test.ts)
 */
export const OFFLINE_TEXT_TH = {
  offline: {
    barBlocked: "ส่งคำขอไม่สำเร็จ — กดดูวิธีขอความช่วยเหลือ",
    barPhotos: "ส่งคำขอแล้ว กำลังส่งรูป — กดดูรายละเอียด",
    barPending: "มี 1 คำขอรอส่ง — กดดูรายละเอียด",
    blockedTitle: "ส่งคำขอไม่สำเร็จ — ยังไม่ถึงทีมกู้ภัย",
    blockedDefaultError: "ระบบรับคำขอนี้ไม่ได้",
    blockedHelp: "กรุณาโทรสายด่วนหรือส่ง SMS ขอความช่วยเหลือทันที",
    call1784: "โทร 1784",
    sendBySms: "ส่งทาง SMS",
    smsToSystemHint: "ใช้ได้แม้ไม่มีเน็ต กดส่งข้อความโดยไม่ต้องแก้ ระบบจะตอบรหัสเคสกลับ",
    smsToContactHint: "เปิดแอปข้อความพร้อมพิกัด เลือกส่งให้ญาติหรือคนที่ช่วยได้",
    retrying: "กำลังลองส่ง…",
    retry: "ลองส่งอีกครั้ง",
    discard: "ลบคำขอนี้แล้วกรอกใหม่",
    backToSite: "กลับไปหน้าเว็บ",
    pendingPhotosTitle: "ส่งคำขอถึงระบบแล้ว — กำลังส่งรูป",
    pendingTitle: "บันทึกไว้ในเครื่องแล้ว — ยังไม่ถึงทีมกู้ภัย",
    pendingHelp: "ระบบจะลองส่งเมื่อกลับมาออนไลน์ หากต้องการความช่วยเหลือด่วนกรุณาโทรสายด่วน",
    caseCode: "รหัสเคส: {code}",
    keepOpen: "เปิดหน้านี้ค้างไว้จนกว่าจะส่งสำเร็จ",
    lastAttempt: "ลองส่งล่าสุด: {time}",
    errorSuffix: "{error} กรุณาโทรสายด่วนหากยังส่งไม่ได้",
    genericError: "ยังส่งไม่สำเร็จ",
    sentTitle: "ส่งถึงระบบแล้ว รอทีมกู้ภัยรับเคส",
    yourCaseCode: "รหัสเคสของคุณ",
    noteCaseCode: "โปรดจดรหัสเคสและเปิดเสียงโทรศัพท์ไว้",
    acknowledge: "รับทราบ",
    viewAndTrack: "ดูรายละเอียดและติดตามเคส",
  },
  call1669: "โทร 1669",
  photoFailed: "ไม่สามารถแนบรูปได้ในขณะนี้ แต่ทีมกู้ภัยได้รับคำขอของคุณแล้ว",
};

export type OfflineText = typeof OFFLINE_TEXT_TH;

export const OFFLINE_TEXT_EN: OfflineText = {
  offline: {
    barBlocked: "Your request was not sent — tap to see how to get help",
    barPhotos: "Request sent, sending photos — tap for details",
    barPending: "1 request waiting to be sent — tap for details",
    blockedTitle: "Your request was not sent — it has not reached a rescue team",
    blockedDefaultError: "The system could not accept this request",
    blockedHelp: "Please call a hotline or send an SMS for help right now",
    call1784: "Call 1784",
    sendBySms: "Send by SMS",
    smsToSystemHint:
      "Works without internet. Send the message without editing it and the system will reply with your case code.",
    smsToContactHint:
      "Opens your messages app with your location so you can send it to family or someone who can help",
    retrying: "Trying to send…",
    retry: "Try sending again",
    discard: "Delete this request and fill in a new one",
    backToSite: "Back to the website",
    pendingPhotosTitle: "Your request reached the system — sending photos",
    pendingTitle: "Saved on this device — it has not reached a rescue team yet",
    pendingHelp:
      "It will be sent automatically when you are back online. If you need help urgently, please call a hotline.",
    caseCode: "Case code: {code}",
    keepOpen: "Keep this page open until it has been sent",
    lastAttempt: "Last attempt: {time}",
    errorSuffix: "{error}. Please call a hotline if it still cannot be sent.",
    genericError: "Not sent yet",
    sentTitle: "Received by the system — waiting for a rescue team to accept",
    yourCaseCode: "Your case code",
    noteCaseCode: "Please write down your case code and keep your phone sound on",
    acknowledge: "OK",
    viewAndTrack: "View details and track the case",
  },
  call1669: "Call 1669",
  photoFailed:
    "Photos could not be attached right now, but the rescue team has received your request.",
};

export function offlineText(locale: Locale): OfflineText {
  return locale === "en" ? OFFLINE_TEXT_EN : OFFLINE_TEXT_TH;
}
