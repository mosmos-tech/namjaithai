import { expect, test, type Page } from "@playwright/test";

/**
 * TF-86: แถบเคสของฉัน (TF-81) และปุ่มยืนยันปิดเคสเลือกภาษาจาก path (/en = อังกฤษ) แทน useI18n
 * เทียบว่าได้ผลเหมือนเดิม: ภาษาของแถบเคสต้องตรงกับภาษาของ layout ที่ครอบอยู่
 * (หน้า /en อยู่ใน <div lang="en"> ใต้ I18nProvider ภาษาอังกฤษ — ที่เดียวกับที่ useI18n เดิมอ่าน · หน้าไทยใช้ <html lang="th">)
 * สถานะเคสตอบจาก route mock ไม่ต้องมีเคสจริงในฐานข้อมูล
 */
const STORAGE_KEY = "namjaithai:confirmation-cases";
const TRACKING = {
  caseCode: "FL-2612-0861",
  trackingToken: "a".repeat(32),
  lastStatus: "EN_ROUTE",
};
const CONFIRM = {
  caseCode: "FL-2612-0863",
  trackingToken: "c".repeat(32),
  lastStatus: "AWAITING_CONFIRMATION",
  confirmationToken: "d".repeat(32),
};

async function withStoredCases(page: Page, cases: object[]) {
  await page.addInitScript(
    ({ key, cases }) => {
      localStorage.setItem("namjaithai-onboarding-seen-v1", "true");
      localStorage.setItem(key, JSON.stringify(cases));
    },
    { key: STORAGE_KEY, cases },
  );
  await page.route("**/api/track/**", (route) => {
    const code = decodeURIComponent(new URL(route.request().url()).pathname.split("/")[3]);
    return route.fulfill({
      json: { status: code === CONFIRM.caseCode ? CONFIRM.lastStatus : "EN_ROUTE" },
    });
  });
}

/** ภาษาของ layout ที่ครอบแถบเคส (ที่มาของภาษาที่ useI18n เดิมได้) */
function layoutLang(page: Page) {
  return page
    .getByTestId("my-case-bar")
    .evaluate((bar) => bar.closest("[lang]")?.getAttribute("lang"));
}

async function expectBarLanguage(page: Page, locale: "th" | "en") {
  const bar = page.getByTestId("my-case-bar");
  await expect(bar).toBeVisible();
  expect(await layoutLang(page)).toBe(locale);
  if (locale === "en") {
    await expect(bar).toContainText(`Your case ${TRACKING.caseCode}`);
    await expect(bar).toContainText("Team on the way");
    await expect(bar.getByRole("link", { name: "View status" })).toHaveAttribute(
      "href",
      `/en/track/${TRACKING.caseCode}?t=${TRACKING.trackingToken}`,
    );
    expect(/[฀-๿]/.test(await bar.innerText())).toBe(false);
  } else {
    await expect(bar).toContainText(`เคสของคุณ ${TRACKING.caseCode}`);
    await expect(bar).toContainText("ทีมกำลังมา");
    await expect(bar.getByRole("link", { name: "ดูสถานะ" })).toHaveAttribute(
      "href",
      `/track/${TRACKING.caseCode}?t=${TRACKING.trackingToken}`,
    );
  }
}

for (const [path, locale] of [
  ["/", "th"],
  ["/hotlines", "th"],
  ["/request", "th"],
  ["/en", "en"], // TF-90: /en พาไป /en/request (เดิมเป็น 404 จึงไม่มีแถบเคส)
  ["/en/hotlines", "en"],
  ["/en/request", "en"],
] as const) {
  test(`${path}: แถบเคสเป็นภาษาเดียวกับหน้า (${locale})`, async ({ page }) => {
    await withStoredCases(page, [TRACKING]);
    await page.goto(path);
    await expectBarLanguage(page, locale);
  });
}

for (const path of ["/sos/sent", "/en/sos/sent"]) {
  test(`${path}: ไม่มีแถบเคส (เหมือนเดิม)`, async ({ page }) => {
    await withStoredCases(page, [TRACKING]);
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("my-case-bar")).toHaveCount(0);
  });
}

test("กดสลับภาษา ไทย → EN → ไทย แถบเคสเปลี่ยนภาษาตามหน้า", async ({ page }) => {
  await withStoredCases(page, [TRACKING]);
  await page.goto("/hotlines");
  await expectBarLanguage(page, "th");

  await page.locator('a[hreflang="en"]').filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/en\/hotlines$/);
  await expectBarLanguage(page, "en");

  await page.locator('a[hreflang="th"]').filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/hotlines$/);
  expect(new URL(page.url()).pathname).toBe("/hotlines");
  await expectBarLanguage(page, "th");
});

test("โหมดยืนยันปิดเคสบน /en เป็นภาษาอังกฤษ และบนหน้าไทยเป็นภาษาไทย", async ({ page }) => {
  await withStoredCases(page, [CONFIRM]);
  await page.goto("/en/hotlines");
  const bar = page.getByTestId("my-case-bar");
  await expect(bar).toContainText(`Your case ${CONFIRM.caseCode}`);
  await expect(bar).toContainText("Needs confirmation");
  await expect(bar.getByRole("heading", { name: "Have you received help?" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "I have received help" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Not yet" })).toBeVisible();
  expect(await layoutLang(page)).toBe("en");
  expect(/[฀-๿]/.test(await bar.innerText())).toBe(false);

  await page.goto("/hotlines");
  await expect(bar.getByRole("heading", { name: "ได้รับความช่วยเหลือแล้วหรือยัง?" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "ฉันได้รับความช่วยเหลือแล้ว" })).toBeVisible();
  expect(await layoutLang(page)).toBe("th");
});

test("ปุ่มยืนยันบน /en ตอบผิดพลาดเป็นภาษาอังกฤษ", async ({ page }) => {
  await withStoredCases(page, [CONFIRM]);
  await page.route("**/api/track/*/confirmation", (route) =>
    route.fulfill({ status: 500, json: {} }),
  );
  await page.goto("/en/hotlines");
  const bar = page.getByTestId("my-case-bar");
  await bar.getByRole("button", { name: "I have received help" }).click();
  await expect(bar.getByText("Something went wrong. Please try again.")).toBeVisible();
});
