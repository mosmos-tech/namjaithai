import { expect, test, type Page } from "@playwright/test";

/**
 * TF-101E: นโยบายความเป็นส่วนตัว — หัวข้อแจ้งแทนคนอื่น (ข้อมูลบุคคลที่สาม)
 * /privacy (ไทย) และ /en/privacy (ใหม่ ฉบับแปล ยึดฉบับไทยถ้าไม่ตรงกัน) · ฝั่งอังกฤษลิงก์มาหน้าอังกฤษ
 * consent.spec.ts (เดิม) ยังเช็กหน้าไทยและประโยคเรื่องระบบลบอัตโนมัติอยู่
 */
async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test("/privacy มีหัวข้อแจ้งแทน: ฐาน ม.24(2) + ม.26(1) · 90 วัน · ขอลบด้วยรหัสเคส · อาจยืนยันตัวตน และไม่ล้นจอ 360px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/privacy");
  await expect(
    page.getByRole("heading", { name: "นโยบายความเป็นส่วนตัว", level: 1 }),
  ).toBeVisible();
  const section = page.getByTestId("privacy-on-behalf");
  await expect(section.getByRole("heading", { name: "เมื่อแจ้งแทนคนอื่น" })).toBeVisible();
  await expect(section).toContainText("มาตรา 24(2)");
  await expect(section).toContainText("26(1)");
  await expect(section).toContainText("ลบหลังปิดเคส 90 วัน");
  await expect(section).toContainText("รหัสเคส");
  await expect(section).toContainText("ยืนยันตัวตน");
  await noHorizontalOverflow(page);
});

test("/en/privacy ฉบับอังกฤษ: หัวข้อแจ้งแทน ยึดฉบับไทยถ้าไม่ตรงกัน ไม่มีอักษรไทยในเนื้อหา และไม่ล้นจอ 360px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/en/privacy");
  await expect(page.getByRole("heading", { name: "Privacy policy", level: 1 })).toBeVisible();
  await expect(page.getByTestId("privacy-thai-prevails")).toContainText(
    "the Thai version prevails",
  );
  await expect(page.getByRole("link", { name: "Thai version" })).toHaveAttribute(
    "href",
    "/privacy",
  );

  const section = page.getByTestId("privacy-on-behalf");
  await expect(
    section.getByRole("heading", { name: "When you report for someone else" }),
  ).toBeVisible();
  await expect(section).toContainText("Section 24(2)");
  await expect(section).toContainText("Section 26(1)");
  await expect(section).toContainText("90 days");
  await expect(section).toContainText("case code");
  await expect(section).toContainText("verify identity");

  expect(await page.locator("article").innerText()).not.toMatch(/[฀-๿]/);
  await noHorizontalOverflow(page);
});

test("ฟุตเตอร์ฝั่งอังกฤษลิงก์ไป /en/privacy ส่วนฝั่งไทยยังเป็น /privacy", async ({ page }) => {
  await page.goto("/en/hotlines");
  const enLink = page
    .locator("footer:not([data-root-footer])")
    .getByRole("link", { name: "Privacy policy", exact: true });
  await expect(enLink).toHaveAttribute("href", "/en/privacy");
  await enLink.click();
  await expect(page).toHaveURL(/\/en\/privacy$/);
  await expect(page.getByRole("heading", { name: "Privacy policy", level: 1 })).toBeVisible();

  await page.goto("/hotlines");
  await expect(page.getByRole("link", { name: "นโยบายความเป็นส่วนตัว" }).first()).toHaveAttribute(
    "href",
    "/privacy",
  );
});
