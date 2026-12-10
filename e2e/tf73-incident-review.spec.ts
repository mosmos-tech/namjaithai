import { test, expect } from "@playwright/test";
import { applySession, createAccount, deleteAccount } from "./helpers/accounts";
import { adminDb } from "./helpers/db";
import { saveEvidence } from "./helpers/evidence";
import { answerDangerQuestions, expectStep, nextButton, openFreshSosForm } from "./helpers/sos";

// TF-73: เนื้อหาอุบัติเหตุทางถนนหลังแก้ตามการตรวจ — ไม่ถามเรื่อง "ติดค้างในยานพาหนะ" ซ้ำ 2 ที่ในขั้น 2
// ใช้ ROAD_ACCIDENT ที่ global-setup เปิดไว้ให้ทุก test แล้ว จึงไม่แตะ incident_types เอง
test.skip(({ isMobile }) => !isMobile, "ทดสอบบนจอมือถือ 375px เท่านั้น");

test("TF-73: อุบัติเหตุทางถนน ถามเรื่องคนติดค้างที่คำถามเดียว ไม่ซ้ำในสัญญาณอันตราย และไม่ล้นจอ 375px", async ({
  page,
}) => {
  await openFreshSosForm(page);
  await page.getByTestId("incident-type-ROAD_ACCIDENT").click();
  await page.getByRole("radio", { name: "อยู่ที่จุดเกิดเหตุ", exact: true }).click();
  await nextButton(page).click();
  await expectStep(page, 2);

  // สัญญาณอันตรายเหลือแค่ชุดสากล 4 ข้อ + "ไม่มีข้อใดเลย"
  for (const label of ["มีคนหมดสติ", "มีคนหายใจผิดปกติ", "มีคนเลือดออกมาก", "มีคนเจ็บหน้าอก"]) {
    await expect(page.getByRole("checkbox", { name: label, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("checkbox", { name: /ติดค้าง/ })).toHaveCount(0);
  await expect(page.getByText("มีผู้ติดค้างอยู่ในยานพาหนะ")).toHaveCount(0);

  // เรื่องคนติดค้างถามที่คำถามเฉพาะประเภทข้อเดียว
  const trapped = page.getByTestId("incident-question-isTrapped");
  await expect(trapped).toBeVisible();
  await expect(trapped).toContainText("มีคนติดค้างในยานพาหนะไหม");

  await answerDangerQuestions(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await saveEvidence(page, "tf73-road-accident-step2", test.info());
});

// แอดมินเปิดประเภทที่ผ่านการตรวจแล้วได้เอง (content_approved) แล้วผู้แจ้งเห็นในกริด
// ใช้ COLLAPSE เพราะไม่มี test อื่นเปิด/ปิดประเภทนี้ · ตั้งค่าตอนเริ่มและคืนค่าเดิมตอนจบ
test("TF-73: แอดมินเปิดรับประเภทเหตุที่ผ่านการตรวจแล้ว และผู้แจ้งเลือกได้", async ({
  page,
  context,
}) => {
  const db = adminDb();
  const { data: original } = await db
    .from("incident_types")
    .select("is_enabled, content_approved")
    .eq("code", "COLLAPSE")
    .single()
    .throwOnError();
  const admin = await createAccount({ displayName: "TF73 แอดมิน", role: "ADMIN" });
  try {
    await db
      .from("incident_types")
      .update({ content_approved: true, is_enabled: false })
      .eq("code", "COLLAPSE")
      .throwOnError();
    await applySession(context, admin);
    await page.goto("/admin");
    const row = page
      .getByRole("region", { name: "ประเภทเหตุที่เปิดรับ" })
      .getByRole("listitem")
      .filter({ hasText: "อาคารถล่ม" });
    await expect(row.getByText("รอเนื้อหาผ่านการตรวจ")).toHaveCount(0);
    await row.getByRole("button", { name: "เปิดรับ" }).click();
    await expect(page.getByRole("status")).toContainText("เปลี่ยนสถานะประเภทเหตุแล้ว");
    await expect(row.getByRole("button", { name: "ปิดรับ" })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    await openFreshSosForm(page);
    await expect(page.getByTestId("incident-type-COLLAPSE")).toBeVisible();
  } finally {
    await db
      .from("incident_types")
      .update({ is_enabled: original!.is_enabled, content_approved: original!.content_approved })
      .eq("code", "COLLAPSE");
    await deleteAccount(admin);
  }
});
