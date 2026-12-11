import { expect, test, type Page } from "@playwright/test";
import { applySession, createAccount } from "./helpers/accounts";

/**
 * TF-91: แอดมินไปหน้าผลงานหน่วย (/unit/dashboard) ได้จากเมนู Navbar และกล่องทางลัดในห้องสั่งการ
 * (เดิมเป็นลิงก์เล็กใต้คิวตรวจผลงานที่ยาวตามจำนวนเคส และเมนูแอดมินไม่มีผลงานหน่วย)
 * มือถือ 360px ใช้เมนูพับเดิม — เช็กว่า nav ไม่ล้นจอ (ฟอร์มสร้างลิงก์สมัครที่ล้นอยู่แล้วเป็นการ์ด TF-92)
 */
async function openMenuOnMobile(page: Page, mobile: boolean) {
  if (mobile)
    await page.getByRole("navigation").first().getByRole("button", { name: "เปิดเมนู" }).click();
}

for (const [device, width, height] of [
  ["จอคอม", 1280, 900],
  ["มือถือ", 360, 800],
] as const) {
  test(`แอดมินกดเมนูผลงานหน่วยบน${device} ไปถึง /unit/dashboard`, async ({ page, context }) => {
    const mobile = width === 360;
    await applySession(
      context,
      await createAccount({ role: "ADMIN", displayName: `TF91 admin ${device}` }),
    );
    await page.setViewportSize({ width, height });
    await page.goto("/admin");
    const nav = page.getByRole("navigation").first();
    await expect(nav).toHaveAttribute("data-nav-role", "ADMIN");
    await openMenuOnMobile(page, mobile);

    // ต่อจาก "สร้างและค้นหาหน่วยกู้ภัย" (TF-100) และยังไม่ใช่หน้าปัจจุบัน
    const visibleLinks = nav.locator("a:visible");
    const labels = await visibleLinks.allInnerTexts();
    expect(labels.indexOf("ผลงานหน่วย")).toBe(labels.indexOf("สร้างและค้นหาหน่วยกู้ภัย") + 1);
    const link = nav.getByRole("link", { name: "ผลงานหน่วย", exact: true }).last();
    await expect(link).toBeVisible();
    await expect(link).not.toHaveAttribute("aria-current", "page");
    // เมนู (รวมเมนูพับที่เปิดอยู่) ไม่กว้างเกินจอ
    expect(await nav.evaluate((element) => element.scrollWidth <= innerWidth)).toBe(true);

    await link.click();
    await expect(page).toHaveURL(/\/unit\/dashboard$/);
    await expect(page.getByRole("heading", { name: "ผลงานหน่วย", level: 1 })).toBeVisible();
    await openMenuOnMobile(page, mobile);
    const current = page.getByRole("navigation").first().locator('a[aria-current="page"]:visible');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveText("ผลงานหน่วย");
  });
}

test("ห้องสั่งการมีกล่องทางลัดผลงานหน่วยต่อจากสถิติ กดปุ่มแล้วไปถึง /unit/dashboard", async ({
  page,
  context,
}) => {
  await applySession(context, await createAccount({ role: "ADMIN", displayName: "TF91 shortcut" }));
  await page.goto("/admin");
  const box = page.getByRole("region", { name: "ผลงานหน่วย" });
  await expect(box).toBeVisible();
  await expect(box).toContainText("ดูตัวเลขสรุปและกราฟช่วยสำเร็จรายเดือนของแต่ละหน่วย");
  // อยู่ต่อจากสถิติห้องสั่งการ ก่อนคิวตรวจผลงานที่ติดด่าน
  const stats = page.getByRole("region", { name: "สถิติห้องสั่งการ" });
  const review = page.getByRole("region", { name: /ตรวจผลงานที่ติดด่าน/ });
  const top = async (locator: typeof box) => (await locator.boundingBox())!.y;
  expect(await top(box)).toBeGreaterThan(await top(stats));
  expect(await top(box)).toBeLessThan(await top(review));
  // ลิงก์เล็กแบบเดิมไม่อยู่แล้ว: ในเนื้อหาหน้ามีลิงก์ไป /unit/dashboard แค่ปุ่มในกล่อง
  await expect(page.locator('main a[href="/unit/dashboard"]')).toHaveCount(1);

  await box.getByRole("link", { name: "ดูผลงานหน่วย" }).click();
  await expect(page).toHaveURL(/\/unit\/dashboard$/);
  await expect(page.getByRole("heading", { name: "ผลงานหน่วย", level: 1 })).toBeVisible();
});

test("จอ 768–1024 เมนูแอดมิน 6 รายการไม่ล้น และปุ่มหน้าของฉันไม่ถูกบีบ", async ({
  page,
  context,
}) => {
  await applySession(context, await createAccount({ role: "ADMIN", displayName: "TF91 tablet" }));
  for (const width of [768, 820, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin");
    const nav = page.getByRole("navigation").first();
    const account = nav.getByRole("link", { name: "หน้าของฉัน", exact: true });
    await expect(account).toBeVisible();
    await expect(nav.getByRole("link", { name: "ผลงานหน่วย", exact: true })).toBeVisible();
    // ข้อความในปุ่มไม่ล้นกรอบ (เดิมที่ 768 ถูกบีบเป็น 3 บรรทัด)
    expect(await account.evaluate((link) => link.scrollHeight <= link.clientHeight)).toBe(true);
    expect(await nav.evaluate((element) => element.scrollWidth <= innerWidth)).toBe(true);
  }
});
