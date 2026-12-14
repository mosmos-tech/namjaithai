import { expect, test, type Page } from "@playwright/test";
import { UNIVERSAL_DANGER_SIGNS } from "../src/lib/domain/incidents";
import { waitForSosFormReady } from "./helpers/sos";

/**
 * TF-112: แจ้งไฟไหม้แล้วติ๊กสัญญาณอันตราย → แถบแดงบอกให้โทรดับเพลิง 199 (เดิมขึ้น 1669 ทุกประเภท)
 * FIRE ยังไม่เปิดรับแจ้งในฐานข้อมูล — จำลองรายการประเภทที่เปิดเฉพาะ context ของ test นี้
 * (ไม่แก้ incident_types ที่ test อื่นใช้ร่วม) · เซิร์ฟเวอร์ยังตรวจ is_enabled ตอนส่งเสมอ แต่ test นี้ไม่ได้ส่งเคส
 */
const UNCONSCIOUS = UNIVERSAL_DANGER_SIGNS.find((sign) => sign.key === "UNCONSCIOUS")!.label;

/** เปิดฟอร์มแบบเริ่มใหม่ทั้งไทยและ /en (helper เดิมรอข้อความไทยอย่างเดียว) — ไม่ส่งเคสจึงไม่ต้องแยก IP */
async function openFreshForm(page: Page, locale: "th" | "en") {
  await page.goto(locale === "th" ? "/request" : "/en/request");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("incident-type-grid")).toBeVisible();
  await waitForSosFormReady(page);
}

async function enableFireForThisPage(page: Page) {
  await page.route(/\/rest\/v1\/incident_types/, (route) =>
    route.fulfill({ status: 200, json: [{ code: "FLOOD" }, { code: "FIRE" }] }),
  );
}

for (const locale of ["th", "en"] as const) {
  test(`ไฟไหม้ + ติ๊กสัญญาณอันตราย (${locale}): แถบแดงให้โทรดับเพลิง 199 ไม่ใช่ 1669`, async ({
    page,
  }) => {
    await enableFireForThisPage(page);
    await openFreshForm(page, locale);
    await page.getByTestId("incident-type-FIRE").click();
    await page
      .getByRole("button", { name: locale === "th" ? /^ถัดไป/ : /^Next/ })
      .filter({ visible: true })
      .click();

    const bar = page.getByTestId("danger-call-bar");
    await expect(bar).toHaveCount(0);
    await page.getByRole("checkbox", { name: UNCONSCIOUS[locale], exact: true }).click();

    await expect(bar).toBeVisible();
    await expect(bar).toContainText(
      locale === "th"
        ? "มีสัญญาณอันตราย โทรดับเพลิงก่อน แล้วค่อยกรอกต่อ"
        : "Danger signs: call 199 (fire service) first, then continue filling in the form",
    );
    const call = bar.getByRole("link", { name: locale === "th" ? "โทร 199" : "Call 199" });
    await expect(call).toHaveAttribute("href", "tel:199");
    await expect(bar.locator('a[href="tel:1669"]')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}

test("น้ำท่วม + ติ๊กสัญญาณอันตราย: แถบแดงยังให้โทรกู้ชีพ 1669 เหมือนเดิม", async ({ page }) => {
  await openFreshForm(page, "th");
  await page.getByTestId("incident-type-FLOOD").click();
  await page
    .getByRole("button", { name: /^ถัดไป/ })
    .filter({ visible: true })
    .click();
  await page.getByRole("checkbox", { name: UNCONSCIOUS.th, exact: true }).click();
  const bar = page.getByTestId("danger-call-bar");
  await expect(bar).toContainText("มีสัญญาณอันตราย โทรกู้ชีพก่อน แล้วค่อยกรอกต่อ");
  await expect(bar.getByRole("link", { name: "โทร 1669" })).toHaveAttribute("href", "tel:1669");
});
