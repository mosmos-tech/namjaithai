"use client";

import { offlineText, type OfflineText } from "@/lib/i18n/offline-text";
import { stripLocale, type Locale } from "@/lib/i18n/locale";
import { useSafePathname } from "./case-bar-locale";

/**
 * TF-89: ภาษาของหน้าคิว SOS ออฟไลน์ — เลือกจาก path (/en = อังกฤษ ตามกติกา TF-63) แบบเดียวกับแถบเคส TF-86
 * แทน useI18n ที่ต้องโหลดข้อความทั้งฟอร์ม ได้ผลเท่าเดิมเพราะหน้า /en ทุกหน้าอยู่ใต้ I18nProvider ภาษาอังกฤษ
 * และหน้าที่ไม่ขึ้นต้นด้วย /en ไม่มี provider (useI18n คืนภาษาไทย) — e2e tf89-offline-queue-locale.spec.ts เทียบให้
 * ต่างจากเดิมข้อเดียว: หน้า /en ได้ภาษาอังกฤษตั้งแต่ render แรก (เดิมรอ I18nProvider ประกาศภาษาใน useEffect)
 */
export function useOfflineText(): { locale: Locale; t: OfflineText } {
  const { locale } = stripLocale(useSafePathname());
  return { locale, t: offlineText(locale) };
}
