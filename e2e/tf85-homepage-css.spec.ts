import { expect, test, type Page } from "@playwright/test";
import { stylesheetPaths, unstyledClasses } from "./helpers/styles";

/**
 * TF-85 หน้าแรกใช้ CSS ของตัวเอง (src/pages/home.css) แยกจาก globals.css ของหน้า App Router
 * - หน้าแรกทุกสถานะ (popup แนะนำ · แถบเคสของฉัน) ไม่มี class ไหนขาดสไตล์
 * - กดจากหน้าแรกไปหน้า App Router แล้วหน้าปลายทางโหลด CSS ของตัวเอง ไม่ค้าง home.css อย่างเดียว
 */
async function openHome(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("link", { name: /ไม่ต้องสมัคร/ })).toBeVisible();
  const sheets = await stylesheetPaths(page);
  expect(sheets).toHaveLength(1);
  return sheets[0];
}

async function expectOwnStyles(page: Page, homeCss: string) {
  const sheets = await stylesheetPaths(page);
  expect(sheets.length).toBeGreaterThan(0);
  expect(sheets).not.toContain(homeCss);
  expect(await unstyledClasses(page)).toEqual([]);
}

test("หน้าแรกทุกสถานะมีสไตล์ครบด้วย home.css", async ({ page }) => {
  await page.route("**/api/track/**", (route) => route.abort());
  await openHome(page);
  await expect(page.getByTestId("onboarding-popup")).toBeVisible();
  expect(await unstyledClasses(page)).toEqual([]);

  await page.getByTestId("onboarding-skip").click();
  await page.evaluate(() =>
    localStorage.setItem(
      "namjaithai:confirmation-cases",
      JSON.stringify([
        { caseCode: "FL-2612-0085", trackingToken: "t".repeat(32), lastStatus: "EN_ROUTE" },
      ]),
    ),
  );
  await page.reload();
  await expect(page.getByTestId("my-case-bar")).toBeVisible();
  expect(await unstyledClasses(page)).toEqual([]);
});

test("กดจากหน้าแรกไป /request และ /hotlines แล้วหน้าปลายทางมีสไตล์ครบ", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("namjaithai-onboarding-seen-v1", "true"));
  let homeCss = await openHome(page);
  await page.getByRole("link", { name: /ไม่ต้องสมัคร/ }).click();
  await expect(page).toHaveURL(/\/request$/);
  await expect(page.getByRole("radio", { name: "น้ำท่วม" })).toBeVisible();
  await expectOwnStyles(page, homeCss);

  homeCss = await openHome(page);
  await page.getByRole("link", { name: /ดูเบอร์ทั้งหมด/ }).click();
  await expect(page).toHaveURL(/\/hotlines$/);
  await expect(page.getByRole("heading", { name: "เบอร์สายด่วนฉุกเฉิน" })).toBeVisible();
  await expectOwnStyles(page, homeCss);
});

test("เปิด /rescue ต่อจากหน้าแรก (ยังไม่ล็อกอิน → /login) มีสไตล์ครบ", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("namjaithai-onboarding-seen-v1", "true"));
  const homeCss = await openHome(page);
  await page.goto("/rescue");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading").first()).toBeVisible();
  await expectOwnStyles(page, homeCss);
});
