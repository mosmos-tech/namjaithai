import { expect, test } from "@playwright/test";

/**
 * TF-90: เปิด /en แล้วพาไปหน้าภาษาอังกฤษ (/en/request) ไม่เป็น 404
 * ตรวจทั้งออนไลน์, ก่อน JS โหลด, ปุ่มสลับภาษา ไทย/EN และจอมือถือ 375px
 */
test("TF-90: เปิด /en เห็นเนื้อหาภาษาอังกฤษ ไม่เป็น 404 และสลับภาษาได้ปกติ", async ({
  page,
  context,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });

  const response = await page.goto("/en");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/\/en\/request$/);
  await expect(page.getByText("Step 1 of 5")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Flood" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const cookies = await context.cookies();
  expect(cookies.find((cookie) => cookie.name === "nj_locale")?.value).toBe("en");

  // ปุ่มสลับภาษาบนหน้าที่เกี่ยวข้องยังทำงานเหมือนเดิม
  const langSwitch = page.getByTestId("language-switch");
  await langSwitch.getByRole("link", { name: "ไทย" }).click();
  await expect(page).toHaveURL(/\/request$/);
  await expect(page.getByText("ขั้นที่ 1 จาก 5")).toBeVisible();

  await page.getByTestId("language-switch").getByRole("link", { name: "EN" }).click();
  await expect(page).toHaveURL(/\/en\/request$/);
  await expect(page.getByText("Step 1 of 5")).toBeVisible();
});

test("TF-90: เปิด /en ตอนปิด JS ก็พาไปหน้าภาษาอังกฤษได้ ไม่เป็น 404", async ({ browser }) => {
  const context = await browser.newContext({
    ...test.info().project.use,
    javaScriptEnabled: false,
  });
  try {
    const page = await context.newPage();
    const response = await page.goto("/en");
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(/\/en\/request$/);
    await expect(page.getByText("Step 1 of 5")).toBeVisible();
  } finally {
    await context.close();
  }
});
