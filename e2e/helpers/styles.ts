import type { Page } from "@playwright/test";

/**
 * TF-85: class บนหน้าจอที่ไม่มี rule ใน CSS ที่โหลดอยู่ (= สไตล์หาย)
 * หน้าแรกใช้ home.css ที่สแกนเฉพาะไฟล์ของหน้าแรก ถ้าลืมไฟล์ไหน class ของไฟล์นั้นจะโผล่ที่นี่
 * ยกเว้น lucide-* ที่ไลบรารีไอคอนติดไว้เป็นชื่อเฉยๆ ไม่มี CSS
 */
export async function unstyledClasses(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const known = new Set<string>();
    const walk = (rules: CSSRuleList) => {
      for (const rule of rules) {
        const selector = (rule as CSSStyleRule).selectorText;
        if (selector)
          for (const match of selector.matchAll(/\.((?:\\.|[\w-])+)/g))
            known.add(match[1].replace(/\\(.)/g, "$1"));
        const nested = (rule as CSSGroupingRule).cssRules;
        if (nested) walk(nested);
      }
    };
    for (const sheet of document.styleSheets) walk(sheet.cssRules);
    const used = new Set<string>();
    for (const element of document.querySelectorAll("[class]"))
      for (const name of element.classList) used.add(name);
    return [...used].filter((name) => !known.has(name) && !name.startsWith("lucide")).sort();
  });
}

/** ไฟล์ CSS ที่หน้านี้โหลดอยู่ */
export async function stylesheetPaths(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map(
      (link) => new URL(link.href).pathname,
    ),
  );
}
