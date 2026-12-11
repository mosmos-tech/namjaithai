"use client";

import { useEffect, useRef, type RefObject } from "react";
import { CaseStatus } from "@/lib/domain/case-status";

/**
 * TF-104: กล่องที่ให้ผู้แจ้งทำอะไรบางอย่าง (เช่น "ได้รับความช่วยเหลือแล้วหรือยัง?" TF-58)
 * ขึ้นด้านบนของหน้า — คนที่เลื่อนลงไปดูด้านล่างอยู่จะไม่เห็น ฟังก์ชันนี้เลื่อนไปที่กล่อง 1 ครั้ง
 * และย้ายโฟกัสไปที่หัวข้อกล่อง (โปรแกรมอ่านหน้าจออ่านหัวข้อให้ทันที)
 *
 * - เลื่อนแบบนุ่ม ถ้าเครื่องตั้ง "ลดการเคลื่อนไหว" (prefers-reduced-motion) กระโดดทันที
 * - เผื่อที่ให้แถบบนสุดที่ติดจอ (header.sticky) ไม่ให้บังหัวกล่อง
 * ไฟล์นี้ห้าม import หนัก (โหลดบนหน้าแรกพร้อมแถบเคสของฉัน — case-bar-bundle.test.ts)
 */
export function revealPrompt(element: HTMLElement): void {
  const reduce =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const header = document.querySelector<HTMLElement>("header.sticky");
  const offset = header ? header.getBoundingClientRect().height : 0;
  element.style.scrollMarginTop = `${Math.ceil(offset) + 8}px`;
  element.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  const heading = element.querySelector<HTMLElement>("h2, h3") ?? element;
  if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
  // preventScroll: ไม่ให้ focus กระชากจอทับการเลื่อนแบบนุ่มด้านบน
  heading.focus({ preventScroll: true });
}

/**
 * เรียก revealPrompt ครั้งเดียวเมื่อ active เป็น true และกล่อง (ref) ขึ้นจอแล้ว
 * active กลับเป็น false แล้วเป็น true ใหม่ (สถานะเปลี่ยนมาอีกรอบ) = เลื่อนได้อีก 1 ครั้ง
 */
export function useRevealOnce(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  onRevealed?: () => void,
): void {
  const done = useRef(false);
  useEffect(() => {
    if (!active) {
      done.current = false;
      return;
    }
    if (done.current || !ref.current) return;
    done.current = true;
    revealPrompt(ref.current);
    onRevealed?.();
  });
}

/**
 * จำสถานะที่เห็นจากเซิร์ฟเวอร์รอบก่อน แล้วบอกว่ารอบนี้ "เพิ่งเปลี่ยนเป็นรอยืนยัน" หรือไม่
 * - รอบแรกที่เปิดหน้า (ยังไม่เคยเห็นสถานะ) = ไม่ใช่ ถึงจะรอยืนยันอยู่แล้วก็ตาม (กล่องอยู่บนสุดตามปกติ)
 * - ดึงข้อมูลรอบถัดไปแล้วยังรอยืนยันเหมือนเดิม = ไม่ใช่ (ไม่เลื่อนซ้ำ)
 */
export function arrivedAtConfirmation(
  previous: CaseStatus | string | null | undefined,
  next: CaseStatus | string,
): boolean {
  return (
    next === CaseStatus.AWAITING_CONFIRMATION &&
    previous != null &&
    previous !== CaseStatus.AWAITING_CONFIRMATION
  );
}
