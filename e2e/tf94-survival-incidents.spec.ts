import { expect, test, type Page } from "@playwright/test";
import { adminDb } from "./helpers/db";

// TF-94: /survival และ /en/survival แสดงคำแนะนำเฉพาะประเภทที่ content_approved = true
// test นี้ไม่แก้ incident_types (ข้อมูลร่วม — e2e อื่นที่รันขนานจะเห็นค่าผิด) การตัดสินว่าประเภทไหนแสดง/ไม่แสดง
// test ด้วยข้อมูลปลอมใน src/features/survival/__tests__ · ที่นี่เช็กกับค่าจริงในฐานข้อมูลอย่างเดียว:
// ยังไม่มีประเภทอื่นผ่านการตรวจ → ไม่แสดงส่วนนี้ · คู่มือน้ำท่วมครบ · ไม่ล้นจอ

/** ประเภทอื่น (ไม่ใช่น้ำท่วม) ที่ผ่านการตรวจตอนนี้ — อ่านอย่างเดียว */
async function approvedOtherCodes(): Promise<string[]> {
  const { data } = await adminDb()
    .from("incident_types")
    .select("code")
    .eq("content_approved", true)
    .neq("code", "FLOOD")
    .order("code")
    .throwOnError();
  return (data ?? []).map((row) => row.code as string);
}

/** ประเภทที่หน้าแสดงอยู่ (เรียงตามรหัส) */
async function shownCodes(page: Page): Promise<string[]> {
  const ids = await page
    .locator('[data-testid^="survival-incident-"]')
    .evaluateAll((els) =>
      els.map((el) => el.getAttribute("data-testid")!.replace("survival-incident-", "")),
    );
  return ids.sort();
}

/**
 * หน้าแสดงตรงกับค่าในฐานข้อมูลตอนนั้น — e2e/tf73-incident-review.spec.ts เปิด COLLAPSE ชั่วคราวระหว่างรัน
 * จึงอ่านค่าใหม่และโหลดหน้าใหม่จนตรงกัน (รอเงื่อนไข ไม่ใช่เวลาตายตัว)
 */
async function expectShownMatchesDatabase(page: Page, path: string): Promise<string[]> {
  let matched: string[] = [];
  await expect
    .poll(async () => {
      const expected = await approvedOtherCodes();
      await page.goto(path);
      matched = expected;
      return JSON.stringify(await shownCodes(page)) === JSON.stringify(expected);
    })
    .toBe(true);
  // ค่าที่หน้านี้แสดงอยู่ (หน้าไม่เปลี่ยนจนกว่าจะโหลดใหม่ แม้ฐานข้อมูลเปลี่ยนต่อ)
  return matched;
}

test("TF-94: /survival และ /en/survival แสดงเฉพาะประเภทที่ผ่านการตรวจ (ยังไม่มี = ไม่แสดงส่วนนี้) คู่มือน้ำท่วมครบ และไม่ล้นจอ", async ({
  page,
}) => {
  // ── ภาษาไทย ──
  const thShown = await expectShownMatchesDatabase(page, "/survival");
  await expect(page.getByRole("heading", { name: "คู่มือเอาตัวรอดจากน้ำท่วม" })).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(12);
  // น้ำท่วมมีคู่มือเต็มอยู่แล้ว ไม่ซ้ำในส่วนเหตุอื่น
  await expect(page.getByTestId("survival-incident-FLOOD")).toHaveCount(0);
  // ค่าจริงตอนนี้ยังไม่มีประเภทอื่นผ่านการตรวจ (ไม่เปิดใน migration/seed) → ไม่แสดงหัวข้อส่วนเหตุอื่น
  if (thShown.length === 0) {
    await expect(page.getByTestId("survival-other-incidents")).toHaveCount(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );

  // ── ภาษาอังกฤษ ──
  const enShown = await expectShownMatchesDatabase(page, "/en/survival");
  await expect(page.getByRole("heading", { name: "Flood survival guide" })).toBeVisible();
  await expect(page.getByTestId("survival-incident-FLOOD")).toHaveCount(0);
  if (enShown.length === 0) {
    await expect(page.getByTestId("survival-other-incidents")).toHaveCount(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
