import { expect, test, type Page } from "@playwright/test";
import { applySession, createAccount, type TestAccount } from "./helpers/accounts";
import { adminDb, closeTestCases, randomPhone, uniqueTestPoint } from "./helpers/db";
import { expectSentCase, goToLocationStep, nextButton, openFreshSosForm } from "./helpers/sos";

/**
 * TF-113: จุดสังเกตไม่บังคับ — ไม่กรอกก็ผ่านขั้นตำแหน่งและส่งได้ (ไทย + /en) · กู้ภัยเห็น "จุดสังเกต: ไม่ได้ระบุ"
 * แจ้งแทนไม่กรอกจุดสังเกตทดสอบใน unit (tf113-landmark-optional.test.ts) และ pgTAP (tf113) เพราะสวิตช์ปิดอยู่
 */
const DRAFT_KEY = "namjaithai-sos-draft-v2";
const caseIds: string[] = [];
const accounts: TestAccount[] = [];
const unitIds: string[] = [];

test.afterAll(async () => {
  const db = adminDb();
  await closeTestCases(caseIds);
  if (unitIds.length) await db.from("units").update({ is_active: false }).in("id", unitIds);
  for (const account of accounts) {
    await db.from("users").update({ status: "SUSPENDED" }).eq("id", account.id);
  }
});

/** ใส่ตำแหน่งในร่างโดยไม่มีจุดสังเกต (แบบ helpers/sos.ts seedLocationIntoDraft แต่ไม่กรอกจุดสังเกต) */
async function seedLocationWithoutLandmark(page: Page) {
  await page.evaluate(
    ({ key, point }) => {
      const draft = JSON.parse(localStorage.getItem(key) ?? "{}");
      localStorage.setItem(
        key,
        JSON.stringify({ ...draft, ...point, accuracyM: 10, landmark: "" }),
      );
      window.dispatchEvent(new Event("storage"));
    },
    { key: DRAFT_KEY, point: uniqueTestPoint() },
  );
}

test("ไทย: ช่องจุดสังเกตขึ้น (ไม่บังคับ) ไม่มี * และไม่กรอกก็ไปขั้น 4 ได้", async ({ page }) => {
  await openFreshSosForm(page);
  await goToLocationStep(page);
  await seedLocationWithoutLandmark(page);
  const label = page.locator('label[for="sos-landmark"]');
  await expect(label).toContainText("(ไม่บังคับ)");
  await expect(label).not.toContainText("*");
  await expect(page.locator("#sos-landmark")).toHaveValue("");
  await expect(page.locator("#sos-landmark")).toHaveAttribute(
    "placeholder",
    "เช่น บ้านหลังคาสีแดง 2 ชั้น ตรงข้ามศาลาวัด",
  );
  await nextButton(page).click();
  await expect(page.getByText("ขั้นที่ 4 จาก 5")).toBeVisible();
  await expect(page.getByText("ยังไปขั้นถัดไปไม่ได้:")).toHaveCount(0);
});

test("/en: ส่ง SOS โดยไม่กรอกจุดสังเกตสำเร็จ ฐานข้อมูลเก็บ null และกู้ภัยเห็น จุดสังเกต: ไม่ได้ระบุ", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const next = () => page.getByRole("button", { name: /^Next/ }).filter({ visible: true });
  const step = (n: number) => expect(page.getByText(`Step ${n} of 5`)).toBeVisible();
  const ip = `10.113.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  await page.route("**/api/cases", (route) =>
    route.fallback({ headers: { ...route.request().headers(), "x-forwarded-for": ip } }),
  );
  await page.goto("/en/request");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await step(1);
  await expect(page.getByTestId("hydration-pending")).toHaveCount(0);

  await page.getByRole("radio", { name: "Flood" }).click();
  await page.getByRole("radio", { name: "I am at the scene" }).click();
  await next().click();
  await step(2);
  await page.getByRole("checkbox", { name: "None of these" }).click();
  await page.getByRole("radio", { name: "No, I am trapped" }).click();
  await page.getByRole("radio", { name: "Waist to chest deep" }).click();
  await next().click();

  await step(3);
  await seedLocationWithoutLandmark(page);
  await expect(page.locator('label[for="sos-landmark"]')).toContainText("(optional)");
  await next().click();
  await step(4);
  await next().click();
  await step(5);
  await page.getByLabel(/^Your name or a contact name/).fill("TF-113 no landmark");
  await page.getByLabel(/^Phone number to call you back/).fill(randomPhone());
  await page.getByRole("checkbox", { name: /^I consent to the use of my information/ }).check();
  await page.getByRole("checkbox", { name: /^I consent to the use of health information/ }).check();
  await page.getByRole("button", { name: "Request help now" }).click();
  const caseCode = await expectSentCase(page);

  const db = adminDb();
  const { data: row } = await db
    .from("cases")
    .select("id, landmark, province")
    .eq("case_code", caseCode)
    .single()
    .throwOnError();
  caseIds.push(row!.id);
  expect(row!.landmark).toBeNull();

  // กู้ภัยหน่วยในจังหวัดของเคสเปิดหน้ารายละเอียด
  const rescuer = await createAccount({ displayName: `TF113 กู้ภัย ${caseCode}`, role: "RESCUER" });
  accounts.push(rescuer);
  const { data: unit } = await db
    .from("units")
    .insert({ name: `TF113 หน่วย ${caseCode}`, province: row!.province })
    .select("id")
    .single()
    .throwOnError();
  unitIds.push(unit!.id);
  await db
    .from("unit_members")
    .insert({ unit_id: unit!.id, user_id: rescuer.id, role_in_unit: "MEMBER", status: "APPROVED" })
    .throwOnError();
  const context = await browser.newContext({ ...test.info().project.use });
  await applySession(context, rescuer);
  const rescuerPage = await context.newPage();
  await rescuerPage.goto(`/rescue/cases/${row!.id}`);
  await expect(rescuerPage.getByText("จุดสังเกต: ไม่ได้ระบุ")).toBeVisible();
  await context.close();
});
