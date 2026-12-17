import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { sosSchema } from "../src/lib/domain";
import { adminDb, randomPhone, uniqueTestPoint } from "./helpers/db";
import { waitForSosFormReady } from "./helpers/sos";

/**
 * TF-111B: ฟอร์มโหมด "ผู้พบเห็นเหตุ" (อยู่ที่เกิดเหตุแต่ไม่ใช่ผู้ประสบภัย)
 * สวิตช์ REPORT_BYSTANDER ในฐานข้อมูลปิดอยู่ — จำลองสวิตช์เฉพาะ context ของ test (ไม่แก้ DB ร่วมกับ test อื่น)
 * ส่งเคสจำลองคำตอบ /api/cases แล้วตรวจ payload ด้วย sosSchema · ฐานข้อมูลตรวจซ้ำใน pgTAP tf111a
 * ยกเว้น test สุดท้ายที่ส่งเข้าเซิร์ฟเวอร์จริง (สวิตช์ปิด → 403)
 */
const THAI_CHAR_REGEX = /[฀-๿]/;

/** ตอบสวิตช์ตาม key ใน query (?key=eq.REPORT_BYSTANDER) */
async function mockFlags(
  page: Page,
  flags: { REPORT_ON_BEHALF: boolean; REPORT_BYSTANDER: boolean },
) {
  await page.route(/\/rest\/v1\/feature_flags/, (route) => {
    const key = new URL(route.request().url()).searchParams.get("key")?.replace(/^eq\./, "");
    const enabled = key === "REPORT_BYSTANDER" ? flags.REPORT_BYSTANDER : flags.REPORT_ON_BEHALF;
    return route.fulfill({ status: 200, json: [{ is_enabled: enabled }] });
  });
}

async function openFreshForm(page: Page, path: string) {
  const ip = `10.111.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  await page.route("**/api/cases", (route) =>
    route.fallback({ headers: { ...route.request().headers(), "x-forwarded-for": ip } }),
  );
  await page.goto(path);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitForSosFormReady(page);
}

/** จำลองคำตอบส่งเคสสำเร็จ และเก็บ body ที่ฟอร์มส่ง */
async function captureCaseRequest(page: Page, caseCode: string) {
  const captured: { body: Record<string, unknown> | null } = { body: null };
  await page.route("**/api/cases", async (route) => {
    captured.body = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
    await route.fulfill({
      status: 201,
      json: {
        caseId: "00000000-0000-4000-8000-000000000111",
        caseCode,
        trackingToken: "e".repeat(32),
        confirmationToken: "f".repeat(32),
        status: "NEW",
      },
    });
  });
  return captured;
}

async function useGps(context: BrowserContext) {
  const point = uniqueTestPoint();
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: point.lat, longitude: point.lng, accuracy: 15 });
  return point;
}

async function clickNext(page: Page, locale: "th" | "en") {
  await page
    .getByRole("button", { name: locale === "th" ? /^ถัดไป/ : /^Next/ })
    .filter({ visible: true })
    .click();
}

async function assertNoHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

test("TF-111B: สวิตช์ปิด (ค่าเริ่มต้นใน DB) ไม่มีตัวเลือกผู้พบเห็นทั้ง TH และ /en", async ({
  page,
}) => {
  const { data: flag } = await adminDb()
    .from("feature_flags")
    .select("is_enabled")
    .eq("key", "REPORT_BYSTANDER")
    .single()
    .throwOnError();
  expect(flag?.is_enabled).toBe(false);

  await openFreshForm(page, "/request");
  await expect(page.getByTestId("report-mode-BYSTANDER")).toHaveCount(0);
  await openFreshForm(page, "/en/request");
  await expect(page.getByTestId("report-mode-BYSTANDER")).toHaveCount(0);
});

test("TF-111B: ไทย ผู้พบเห็นครบเส้นทาง (GPS, ปุ่มไม่ทราบ, ข้อมูลผู้ประสบภัยไม่บังคับ, ยินยอมบุคคลที่สาม)", async ({
  page,
  context,
}) => {
  const point = await useGps(context);
  // เปิดแค่สวิตช์ผู้พบเห็น — การ์ดมี ตัวฉันเอง + ผู้พบเห็น (ไม่มีแจ้งแทน)
  await mockFlags(page, { REPORT_ON_BEHALF: false, REPORT_BYSTANDER: true });
  await openFreshForm(page, "/request");
  const captured = await captureCaseRequest(page, "FL-2612-1111");

  // ขั้น 1
  const bystanderCard = page.getByTestId("report-mode-BYSTANDER");
  await expect(bystanderCard).toBeVisible();
  await expect(bystanderCard).toContainText("ฉันอยู่ที่เกิดเหตุ แต่ไม่ใช่ผู้ประสบภัย");
  await expect(bystanderCard).toContainText("เช่น ขับรถผ่านเห็นบ้านไฟไหม้");
  await expect(page.getByTestId("report-mode-SELF")).toBeVisible();
  await expect(page.getByTestId("report-mode-ON_BEHALF")).toHaveCount(0);
  await page.getByTestId("incident-type-FLOOD").click();
  await bystanderCard.click();
  await expect(bystanderCard).toHaveAttribute("aria-checked", "true");
  await clickNext(page, "th");

  // ขั้น 2: ปุ่ม "ไม่ทราบ" ขึ้น (กติกา TF-101B)
  await expect(page.getByText("ขั้นที่ 2 จาก 5")).toBeVisible();
  await page.getByTestId("danger-signs-unknown").click();
  await page.getByTestId("self-evac-unknown").click();
  await clickNext(page, "th");

  // ขั้น 3: บล็อก GPS แบบแจ้งเอง (ไม่ใช่บล็อกเลือกตำบลของแจ้งแทน)
  await expect(page.getByText("ขั้นที่ 3 จาก 5")).toBeVisible();
  await expect(page.getByTestId("on-behalf-no-gps-notice")).toHaveCount(0);
  await page.getByTestId("gps-locate-button").click();
  await expect(page.getByTestId("step3-map-container")).toHaveAttribute("data-pin-lat", /\d/, {
    timeout: 10_000,
  });
  await clickNext(page, "th");

  // ขั้น 4
  await expect(page.getByText("ขั้นที่ 4 จาก 5")).toBeVisible();
  await clickNext(page, "th");

  // ขั้น 5: ข้อมูลผู้ประสบภัย (ถ้าทราบ) ไม่มีช่องความสัมพันธ์ · ต้องติ๊กยินยอมบุคคลที่สาม
  await expect(page.getByText("ขั้นที่ 5 จาก 5")).toBeVisible();
  const victim = page.getByTestId("bystander-victim-section");
  await expect(victim).toContainText("ข้อมูลผู้ประสบภัย (ถ้าทราบ)");
  await expect(page.getByTestId("input-victim-relationship")).toHaveCount(0);
  await expect(page.getByTestId("on-behalf-victim-section")).toHaveCount(0);
  await page.getByTestId("input-victim-phone").fill("089-111-0003");
  await page.getByTestId("input-contact-name").fill("ผู้ขับรถผ่าน");
  await page.getByTestId("input-contact-phone").fill("0812345678");
  await page.getByRole("checkbox", { name: /^ยินยอมให้ใช้ข้อมูลเพื่อ/ }).check();
  await page.getByRole("checkbox", { name: /^ยินยอมให้ใช้ข้อมูลสุขภาพ/ }).check();

  // ยังไม่ติ๊กยินยอมบุคคลที่สาม → ส่งไม่ได้
  await page.getByTestId("step5-submit-button").click();
  await expect(page.getByTestId("error-third-party-consent")).toBeVisible();
  expect(captured.body).toBeNull();

  await page.getByTestId("checkbox-third-party-consent").check();
  await page.getByTestId("step5-submit-button").click();
  await expect(page).toHaveURL(/\/sos\/sent$/, { timeout: 15_000 });
  await expect(page.getByTestId("sent-case-code")).toHaveText("FL-2612-1111");

  const body = captured.body!;
  expect(body).toMatchObject({
    bystander: { victimPhone: "0891110003" },
    thirdPartyConsent: true,
    locationSource: "GPS",
    accuracyM: 15,
    lat: point.lat,
    lng: point.lng,
    canSelfEvacuate: "UNKNOWN",
    dangerSignsUnknown: true,
    reporterLocale: "th",
  });
  expect(body.onBehalf).toBeUndefined();
  expect(body.subdistrictCode).toBeUndefined();
  expect(sosSchema.safeParse(body).success).toBe(true);
});

test("TF-111B: /en จอ 360px สวิตช์เปิดทั้งคู่ — 3 ตัวเลือกไม่ล้นจอ ภาษาอังกฤษล้วน ส่งโดยไม่กรอกข้อมูลผู้ประสบภัย", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 360, height: 740 } });
  const page = await context.newPage();
  try {
    await useGps(context);
    await mockFlags(page, { REPORT_ON_BEHALF: true, REPORT_BYSTANDER: true });
    await openFreshForm(page, "/en/request");
    const captured = await captureCaseRequest(page, "FL-2612-1112");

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

    // Step 1: 3 การ์ด เรียงลง ปุ่มสูงอย่างน้อย 48px
    for (const mode of ["SELF", "ON_BEHALF", "BYSTANDER"]) {
      await expect(page.getByTestId(`report-mode-${mode}`)).toBeVisible();
    }
    const card = page.getByTestId("report-mode-BYSTANDER");
    await expect(card).toContainText("I'm at the scene, but not the one who needs help");
    expect((await card.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    await page.getByTestId("incident-type-FLOOD").click();
    await card.click();
    await assertPureEnglishAndFits360();
    await clickNext(page, "en");

    // Step 2: ตอบได้ปกติ (ไม่ใช้ปุ่มไม่ทราบ)
    await expect(page.getByText("Step 2 of 5")).toBeVisible();
    await expect(page.getByTestId("danger-signs-unknown")).toBeVisible();
    await page.getByRole("checkbox", { name: "None of these" }).click();
    await page.getByRole("radio", { name: "No, I am trapped" }).click();
    await assertPureEnglishAndFits360();
    await clickNext(page, "en");

    // Step 3: GPS
    await expect(page.getByText("Step 3 of 5")).toBeVisible();
    await page.getByTestId("gps-locate-button").click();
    await expect(page.getByTestId("step3-map-container")).toHaveAttribute("data-pin-lat", /\d/, {
      timeout: 10_000,
    });
    await assertPureEnglishAndFits360();
    await clickNext(page, "en");

    // Step 4
    await expect(page.getByText("Step 4 of 5")).toBeVisible();
    await clickNext(page, "en");

    // Step 5: ไม่กรอกข้อมูลผู้ประสบภัย
    await expect(page.getByText("Step 5 of 5")).toBeVisible();
    await expect(page.getByTestId("bystander-victim-section")).toContainText(
      "Person who needs help (if known)",
    );
    await page.getByTestId("input-contact-name").fill("Passing driver");
    await page.getByTestId("input-contact-phone").fill("0812345678");
    await page.getByRole("checkbox", { name: /^I consent to the use of my information/ }).check();
    await page
      .getByRole("checkbox", { name: /^I consent to the use of health information/ })
      .check();
    await page.getByTestId("checkbox-third-party-consent").check();
    await assertPureEnglishAndFits360();

    await page.getByTestId("step5-submit-button").click();
    await expect(page).toHaveURL(/\/en\/sos\/sent$/, { timeout: 15_000 });

    const body = captured.body!;
    expect(body).toMatchObject({
      bystander: {},
      thirdPartyConsent: true,
      locationSource: "GPS",
      canSelfEvacuate: false,
      reporterLocale: "en",
    });
    expect(body.dangerSignsUnknown).toBeUndefined();
    expect(body.onBehalf).toBeUndefined();
    expect(sosSchema.safeParse(body).success).toBe(true);
  } finally {
    await context.close();
  }
});

test("TF-111B: เซิร์ฟเวอร์จริงปิดสวิตช์ผู้พบเห็น (403) แสดงข้อความสายด่วน ทั้ง TH และ /en", async ({
  page,
}) => {
  for (const locale of ["th", "en"] as const) {
    await mockFlags(page, { REPORT_ON_BEHALF: false, REPORT_BYSTANDER: true });
    await openFreshForm(page, locale === "th" ? "/request" : "/en/request");
    const point = uniqueTestPoint();
    await page.evaluate(
      ({ p, phone }) => {
        localStorage.setItem(
          "namjaithai-sos-draft-v2",
          JSON.stringify({
            currentStep: 5,
            incidentType: "FLOOD",
            reportMode: "BYSTANDER",
            atScene: true,
            dangerSigns: [],
            canSelfEvacuate: false,
            adults: 1,
            lat: p.lat,
            lng: p.lng,
            accuracyM: 15,
            locationSource: "GPS",
            needs: [],
            name: "ผู้ขับรถผ่าน",
            phone,
            updatedAt: new Date().toISOString(),
          }),
        );
      },
      { p: point, phone: randomPhone() },
    );
    await page.reload();
    await waitForSosFormReady(page);
    await expect(page.getByTestId("bystander-victim-section")).toBeVisible();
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
    await page.getByTestId("step5-submit-button").click();
    await expect(page.getByTestId("step5-submit-error")).toHaveText(
      locale === "th"
        ? "ยังไม่เปิดรับแจ้งแบบผู้พบเห็นเหตุในขณะนี้ กรุณาโทรสายด่วนฉุกเฉิน 1669 / 199 แทน"
        : "Reporting as a bystander is not available right now. Please call emergency hotlines 1669 / 199 instead.",
    );
  }
});
