"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { caseBarText, type CaseBarText } from "@/lib/i18n/case-bar-text";
import { stripLocale, type Locale } from "@/lib/i18n/locale";

/**
 * TF-86: ภาษาของแถบเคสของฉันและปุ่มยืนยันปิดเคส — เลือกจาก path (/en = อังกฤษ ตามกติกา TF-63)
 * แทน useI18n ที่ต้องโหลดข้อความทั้งฟอร์ม ได้ผลเท่าเดิมเพราะหน้า /en ทุกหน้าอยู่ใต้ I18nProvider ภาษาอังกฤษ
 * และหน้าที่ไม่ขึ้นต้นด้วย /en ไม่มี provider (useI18n คืนภาษาไทย) — e2e tf86-case-bar-locale.spec.ts เทียบให้
 */
export function useCaseBarText(): { locale: Locale; t: CaseBarText } {
  const { locale } = stripLocale(useSafePathname());
  return { locale, t: caseBarText(locale) };
}

/** usePathname ที่ใช้ได้ทั้ง App Router และหน้าแรก (Pages Router) — นอก router ใช้ window.location แทน */
export function useSafePathname(): string {
  let navPath: string | null = null;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    navPath = usePathname();
  } catch {
    navPath = null;
  }
  const [windowPath, setWindowPath] = useState(() =>
    typeof window !== "undefined" ? window.location.pathname : "/",
  );

  useEffect(() => {
    if (navPath) return;
    const update = () => {
      if (typeof window !== "undefined") {
        setWindowPath(window.location.pathname);
      }
    };
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, [navPath]);

  return navPath || windowPath;
}
