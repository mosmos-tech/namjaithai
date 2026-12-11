import type { Locale } from "./locale";

/**
 * TF-86: ข้อความของแถบเคสของฉัน (TF-81) และปุ่มยืนยันปิดเคส แยกจาก reporter-text.ts
 * แถบเคสโหลดบนหน้าแรกตอนเครื่องมีเคส — ไม่ต้องโหลดข้อความทั้งฟอร์ม (และ zod ที่ติดมากับ sos-text)
 * reporter-text.ts / .en.ts ใช้ object ชุดนี้ ข้อความจึงอยู่ที่เดียว
 * ไฟล์นี้ห้าม import ข้อความหรือ domain อื่น (test กันลืมใน case-bar-bundle.test.ts)
 */
export const CASE_BAR_TEXT_TH = {
  confirm: {
    stale: "สถานะเคสเปลี่ยนแล้ว กรุณาโหลดใหม่",
    failed: "ทำรายการไม่สำเร็จ กรุณาลองอีกครั้ง",
    regionLabel: "ยืนยันการช่วยเหลือ",
    heading: "ได้รับความช่วยเหลือแล้วหรือยัง?",
    body: "ทีมแจ้งว่าช่วยเสร็จแล้ว กรุณายืนยันสถานะของคุณ",
    received: "ฉันได้รับความช่วยเหลือแล้ว",
    notReceived: "ยังไม่ได้รับ",
    checkFailed: "ตรวจสอบสิทธิ์ยืนยันไม่สำเร็จ กรุณาโหลดหน้าอีกครั้ง",
    lineRegionLabel: "ยืนยันด้วยบัญชี LINE",
    lineHeading: "ยืนยันการช่วยเหลือ",
    lineSignedOut: "หากแจ้งเคสขณะเข้าสู่ระบบ LINE ให้ใช้บัญชีเดียวกันเพื่อยืนยัน",
    lineLogin: "เข้าสู่ระบบด้วย LINE",
    lineOtherAccount: "บัญชีนี้ไม่ใช่บัญชีที่ใช้แจ้งเคส กรุณาใช้บัญชี LINE ที่แจ้งเคส",
    logout: "ออกจากระบบ",
    reopenFromLine: "หลังออกจากระบบ ให้เปิดลิงก์จาก LINE อีกครั้ง",
    deviceCase: "เคส {code}",
    arrivedAnnouncement: "ทีมแจ้งว่าช่วยเสร็จแล้ว กรุณายืนยันว่าได้รับความช่วยเหลือแล้วหรือยัง",
  },
  caseBar: {
    regionLabel: "สถานะเคสของคุณ",
    caseSummary: "เคสของคุณ {code}",
    offlineHint: "(สถานะล่าสุด)",
    viewStatus: "ดูสถานะ",
    hideLabel: "ซ่อน",
    moreCases: "อีก {count} เคส",
    hideMoreCases: "ซ่อนเคสอื่น",
    otherCasesLabel: "เคสอื่นของคุณ",
    confirmBarHeading: "ยืนยันการช่วยเหลือ",
    status: {
      NEW: "รอรับเคส",
      ACCEPTED: "รับเคสแล้ว",
      EN_ROUTE: "ทีมกำลังมา",
      ON_SITE: "ทีมถึงแล้ว",
      AWAITING_CONFIRMATION: "รอยืนยันปิดเคส",
    },
  },
};

export type CaseBarText = typeof CASE_BAR_TEXT_TH;

export const CASE_BAR_TEXT_EN: CaseBarText = {
  confirm: {
    stale: "The case status has changed. Please reload the page.",
    failed: "Something went wrong. Please try again.",
    regionLabel: "Confirm that you received help",
    heading: "Have you received help?",
    body: "The team says they have finished helping. Please confirm your situation.",
    received: "I have received help",
    notReceived: "Not yet",
    checkFailed: "Could not check your permission to confirm. Please reload the page.",
    lineRegionLabel: "Confirm with your LINE account",
    lineHeading: "Confirm that you received help",
    lineSignedOut:
      "If you were signed in with LINE when you reported the case, use the same account to confirm",
    lineLogin: "Sign in with LINE",
    lineOtherAccount:
      "This is not the account that reported the case. Please use the LINE account you reported with.",
    logout: "Sign out",
    reopenFromLine: "After signing out, open the link from LINE again",
    deviceCase: "Case {code}",
    arrivedAnnouncement:
      "The team says they have finished helping. Please confirm whether you received help.",
  },
  caseBar: {
    regionLabel: "Your case status",
    caseSummary: "Your case {code}",
    offlineHint: "(last known)",
    viewStatus: "View status",
    hideLabel: "Hide",
    moreCases: "+{count} more",
    hideMoreCases: "Hide other cases",
    otherCasesLabel: "Other cases",
    confirmBarHeading: "Confirm assistance",
    status: {
      NEW: "Waiting",
      ACCEPTED: "Accepted",
      EN_ROUTE: "Team on the way",
      ON_SITE: "Arrived",
      AWAITING_CONFIRMATION: "Needs confirmation",
    },
  },
};

export function caseBarText(locale: Locale): CaseBarText {
  return locale === "en" ? CASE_BAR_TEXT_EN : CASE_BAR_TEXT_TH;
}
