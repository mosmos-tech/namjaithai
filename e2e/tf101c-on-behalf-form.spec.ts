import { expect, test, type Page } from "@playwright/test";
import { sosSchema } from "../src/lib/domain";
import { adminDb } from "./helpers/db";
import { waitForSosFormReady } from "./helpers/sos";

const THAI_CHAR_REGEX = /[\u0E00-\u0E7F]/;

async function mockFeatureFlagEnabled(page: Page) {
  await page.route(/\/rest\/v1\/feature_flags/, (route) =>
    route.fulfill({ status: 200, json: [{ is_enabled: true }] }),
  );
}

async function openFreshForm(page: Page, path: string) {
  const ip = `10.101.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  await page.route("**/api/cases", (route) =>
    route.fallback({ headers: { ...route.request().headers(), "x-forwarded-for": ip } }),
  );
  await page.goto(path);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitForSosFormReady(page);
}

async function clickNext(page: Page, locale: "th" | "en") {
  await page
    .getByRole("button", { name: locale === "th" ? /^ถัดไป/ : /^Next/ })
    .filter({ visible: true })
    .click();
}

async function assertNoHorizontalOverflow(page: Page) {
  const fits = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(fits).toBe(true);
}

test("TF-101C: สวิตช์ปิด (ค่าเริ่มต้นใน DB) ซ่อนตัวเลือกแจ้งแทนทั้ง TH และ /en", async ({
  page,
}) => {
  const { data: flag } = await adminDb()
    .from("feature_flags")
    .select("is_enabled")
    .eq("key", "REPORT_ON_BEHALF")
    .single()
    .throwOnError();
  expect(flag?.is_enabled).toBe(false);

  await openFreshForm(page, "/request");
  await expect(page.getByTestId("report-mode-ON_BEHALF")).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "อยู่ที่จุดเกิดเหตุ", exact: true })).toBeVisible();

  await openFreshForm(page, "/en/request");
  await expect(page.getByTestId("report-mode-ON_BEHALF")).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "I am at the scene", exact: true })).toBeVisible();
});

test("TF-101C: แจ้งแทนครบเส้นทางภาษาไทย (ขั้น 1–5, ปุ่มไม่ทราบ, ไม่มี GPS, ปักหมุดเอง, ข้อมูลผู้ประสบภัย)", async ({
  page,
}) => {
  let capturedBody: Record<string, unknown> | null = null;
  await mockFeatureFlagEnabled(page);
  await openFreshForm(page, "/request");
  await page.route("**/api/cases", async (route) => {
    capturedBody = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
    await route.fulfill({
      status: 201,
      json: {
        caseId: "00000000-0000-4000-8000-00000000101c",
        caseCode: "FL-2612-1011",
        trackingToken: "a".repeat(32),
        confirmationToken: "b".repeat(32),
        status: "NEW",
      },
    });
  });

  // ขั้น 1: เลือกน้ำท่วม + แจ้งแทนคนอื่น
  await expect(page.getByTestId("report-mode-ON_BEHALF")).toBeVisible();
  await page.getByTestId("incident-type-FLOOD").click();
  await page.getByTestId("report-mode-ON_BEHALF").click();
  await clickNext(page, "th");

  // ขั้น 2: ปุ่ม "ไม่ทราบ" ทั้งสัญญาณอันตรายและออกเองได้ไหม
  await expect(page.getByText("ขั้นที่ 2 จาก 5")).toBeVisible();
  await page.getByTestId("danger-signs-unknown").click();
  await page.getByTestId("self-evac-unknown").click();
  await clickNext(page, "th");

  // ขั้น 3: ไม่มีปุ่ม GPS บังคับเลือกจังหวัด/อำเภอ/ตำบล แล้วแตะปักหมุดบนแผนที่
  await expect(page.getByText("ขั้นที่ 3 จาก 5")).toBeVisible();
  await expect(page.getByTestId("gps-locate-button")).toHaveCount(0);
  await expect(page.getByTestId("on-behalf-no-gps-notice")).toBeVisible();

  await expect(page.locator("#sos-province option")).not.toHaveCount(1, { timeout: 10_000 });
  await page.locator("#sos-province").selectOption("10");
  await expect(page.locator("#sos-district option")).not.toHaveCount(1, { timeout: 10_000 });
  await page.locator("#sos-district").selectOption("1001");
  await expect(page.locator("#sos-subdistrict option")).not.toHaveCount(1, { timeout: 10_000 });
  await page.locator("#sos-subdistrict").selectOption("100101");

  const mapContainer = page.getByTestId("step3-map-container");
  await expect(mapContainer).toBeVisible();
  await mapContainer.click();
  await expect(page.getByTestId("step3-pin-coordinates")).toBeVisible({ timeout: 10_000 });

  await page.locator("#sos-landmark").fill("บ้านหลังคาแดง 2 ชั้น ใกล้ศาลหลักเมือง");
  await clickNext(page, "th");

  // ขั้น 4: สิ่งที่ต้องการ
  await expect(page.getByText("ขั้นที่ 4 จาก 5")).toBeVisible();
  await clickNext(page, "th");

  // ขั้น 5: ข้อมูลผู้ประสบภัย + ผู้แจ้ง + ยินยอม 3 ข้อ
  await expect(page.getByText("ขั้นที่ 5 จาก 5")).toBeVisible();
  await expect(page.getByTestId("on-behalf-victim-section")).toBeVisible();
  await page.getByTestId("input-victim-name").fill("สมศรี ใจดี");
  await page.getByTestId("input-victim-relationship").fill("แม่");
  await page.getByTestId("input-victim-phone").fill("0891112222");
  await page.getByTestId("input-contact-name").fill("สมชาย ใจดี");
  await page.getByTestId("input-contact-phone").fill("0812345678");
  await page.getByRole("checkbox", { name: /^ยินยอมให้ใช้ข้อมูลเพื่อ/ }).check();
  await page.getByRole("checkbox", { name: /^ยินยอมให้ใช้ข้อมูลสุขภาพ/ }).check();
  await page.getByTestId("checkbox-third-party-consent").check();

  await page.getByTestId("step5-submit-button").click();
  await expect(page).toHaveURL(/\/sos\/sent$/, { timeout: 15_000 });
  await expect(page.getByTestId("sent-case-code")).toHaveText("FL-2612-1011");

  expect(capturedBody).not.toBeNull();
  expect(capturedBody!.atScene).toBeUndefined();
  expect(capturedBody!.locationSource).toBe("MANUAL_PIN");
  expect(capturedBody!.canSelfEvacuate).toBe("UNKNOWN");
  expect(capturedBody!.dangerSignsUnknown).toBe(true);
  expect(capturedBody!.reporterLocale).toBe("th");
  expect(capturedBody!.onBehalf).toEqual({
    victimName: "สมศรี ใจดี",
    relationship: "แม่",
    victimPhone: "0891112222",
  });
  expect(sosSchema.safeParse(capturedBody).success).toBe(true);
});

test("TF-101C: /en แจ้งแทนครบเส้นทาง + จอมือถือ 360px ไม่ล้นจอ + ไม่มีภาษาไทยปน", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 360, height: 740 },
  });
  const page = await context.newPage();
  try {
    let capturedBody: Record<string, unknown> | null = null;
    await mockFeatureFlagEnabled(page);
    await openFreshForm(page, "/en/request");
    await page.route("**/api/cases", async (route) => {
      capturedBody = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
      await route.fulfill({
        status: 201,
        json: {
          caseId: "00000000-0000-4000-8000-00000000101e",
          caseCode: "FL-2612-1012",
          trackingToken: "c".repeat(32),
          confirmationToken: "d".repeat(32),
          status: "NEW",
        },
      });
    });

    async function assertPureEnglishAndFits360() {
      await assertNoHorizontalOverflow(page);
      const cleaned = await page.locator("main").evaluate((el) => {
        const clone = el.cloneNode(true) as HTMLElement;
        clone
          .querySelectorAll('nav[aria-label="Change language"], nav[aria-label="Language"]')
          .forEach((n) => n.remove());
        return clone.innerText;
      });
      expect(THAI_CHAR_REGEX.test(cleaned), `Found Thai text on /en/request: ${cleaned}`).toBe(
        false,
      );
    }

    // Step 1
    await expect(page.getByTestId("report-mode-ON_BEHALF")).toBeVisible();
    await page.getByTestId("incident-type-FLOOD").click();
    await page.getByTestId("report-mode-ON_BEHALF").click();
    await assertPureEnglishAndFits360();
    await clickNext(page, "en");

    // Step 2
    await expect(page.getByText("Step 2 of 5")).toBeVisible();
    await page.getByTestId("danger-signs-unknown").click();
    await page.getByTestId("self-evac-unknown").click();
    await assertPureEnglishAndFits360();
    await clickNext(page, "en");

    // Step 3
    await expect(page.getByText("Step 3 of 5")).toBeVisible();
    await expect(page.getByTestId("gps-locate-button")).toHaveCount(0);
    await expect(page.locator("#sos-province option")).not.toHaveCount(1, { timeout: 10_000 });
    await page.locator("#sos-province").selectOption("10");
    await expect(page.locator("#sos-district option")).not.toHaveCount(1, { timeout: 10_000 });
    await page.locator("#sos-district").selectOption("1001");
    await expect(page.locator("#sos-subdistrict option")).not.toHaveCount(1, { timeout: 10_000 });
    await page.locator("#sos-subdistrict").selectOption("100101");
    await page.getByTestId("step3-map-container").click();
    await expect(page.getByTestId("step3-pin-coordinates")).toBeVisible({ timeout: 10_000 });
    await page.locator("#sos-landmark").fill("Red roof two-storey house near temple");
    await assertPureEnglishAndFits360();
    await clickNext(page, "en");

    // Step 4
    await expect(page.getByText("Step 4 of 5")).toBeVisible();
    await assertPureEnglishAndFits360();
    await clickNext(page, "en");

    // Step 5 (leave victimPhone blank to test optional)
    await expect(page.getByText("Step 5 of 5")).toBeVisible();
    await page.getByTestId("input-victim-name").fill("Somsri Jaidee");
    await page.getByTestId("input-victim-relationship").fill("Mother");
    await page.getByTestId("input-contact-name").fill("Somchai Jaidee");
    await page.getByTestId("input-contact-phone").fill("0812345678");
    await page.getByRole("checkbox", { name: /^I consent to the use of my information/ }).check();
    await page.getByRole("checkbox", { name: /^I consent to the use of health information/ }).check();
    await page.getByTestId("checkbox-third-party-consent").check();
    await assertPureEnglishAndFits360();

    await page.getByTestId("step5-submit-button").click();
    await expect(page).toHaveURL(/\/en\/sos\/sent$/, { timeout: 15_000 });
    await expect(page.getByTestId("sent-case-code")).toHaveText("FL-2612-1012");

    expect(capturedBody).not.toBeNull();
    expect(capturedBody!.reporterLocale).toBe("en");
    expect(capturedBody!.onBehalf).toEqual({
      victimName: "Somsri Jaidee",
      relationship: "Mother",
    });
    expect(sosSchema.safeParse(capturedBody).success).toBe(true);
  } finally {
    await context.close();
  }
});

test("TF-101C: เซิร์ฟเวอร์จริงปิดสวิตช์ (403) แสดงข้อความสายด่วน 1669 / 1784 ทั้ง TH และ /en", async ({
  page,
}) => {
  for (const locale of ["th", "en"] as const) {
    await mockFeatureFlagEnabled(page);
    await openFreshForm(page, locale === "th" ? "/request" : "/en/request");
    await page.evaluate(() => {
      localStorage.setItem(
        "namjaithai-sos-draft-v2",
        JSON.stringify({
          currentStep: 5,
          incidentType: "FLOOD",
          reportMode: "ON_BEHALF",
          atScene: false,
          dangerSigns: [],
          dangerSignsUnknown: true,
          canSelfEvacuate: "UNKNOWN",
          adults: 1,
          provinceCode: "10",
          province: "กรุงเทพมหานคร",
          districtCode: "1001",
          district: "พระนคร",
          subdistrictCode: "100101",
          subdistrict: "พระบรมมหาราชวัง",
          lat: 13.7513,
          lng: 100.4926,
          locationSource: "MANUAL_PIN",
          landmark: "Red roof house",
          needs: [],
          name: "Somchai",
          phone: "0812345678",
          victimName: "Somsri",
          victimRelationship: "Mother",
          updatedAt: new Date().toISOString(),
        }),
      );
    });
    await page.reload();
    await waitForSosFormReady(page);

    await page
      .getByRole("checkbox", {
        name:
          locale === "th" ? /^ยินยอมให้ใช้ข้อมูลเพื่อ/ : /^I consent to the use of my information/,
      })
      .check();
    await page
      .getByRole("checkbox", {
        name:
          locale === "th"
            ? /^ยินยอมให้ใช้ข้อมูลสุขภาพ/
            : /^I consent to the use of health information/,
      })
      .check();
    await page.getByTestId("checkbox-third-party-consent").check();

    // ยิงไปที่ /api/cases จริง → Postgres จริง (REPORT_ON_BEHALF = false) → 403
    await page.getByTestId("step5-submit-button").click();
    const errBox = page.getByTestId("step5-submit-error");
    await expect(errBox).toBeVisible({ timeout: 10_000 });
    await expect(errBox).toContainText("1669 / 1784");
    if (locale === "en") {
      const errText = await errBox.innerText();
      expect(THAI_CHAR_REGEX.test(errText)).toBe(false);
    }
  }
});
