import { expect, test, type Page } from "@playwright/test";
import { applySession, createAccount, deleteAccount, type TestAccount } from "./helpers/accounts";
import { adminDb } from "./helpers/db";

/**
 * TF-100: หน้าใหม่ /admin/units "สร้างและค้นหาหน่วยกู้ภัย" (แอดมินเท่านั้น)
 * - มี 4 ส่วน: ค้นหาหน่วย · สร้างหน่วยและแต่งตั้งหัวหน้า · หัวหน้าและความสามารถหน่วย · ลิงก์สมัคร
 * - /admin ไม่มีกล่องเหล่านี้แล้ว · เมนูแอดมินเปลี่ยนเป็น "สร้างและค้นหาหน่วยกู้ภัย" → /admin/units
 * - /units สาธารณะเหมือนเดิม · Navbar แอดมินที่ 768/1280 ไม่ล้น · มือถือ 360px ไม่ล้นจอ
 */
const MENU = "สร้างและค้นหาหน่วยกู้ภัย";
const UNIT_SECTIONS = [
  "ค้นหาหน่วย",
  "สร้างหน่วยและแต่งตั้งหัวหน้า",
  "หัวหน้าและความสามารถหน่วย",
  "ลิงก์เชิญกู้ภัยผ่าน LINE",
];

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test("TF-100 หน้า /admin/units มีครบ 4 ส่วน และ /admin ไม่มีกล่องหน่วยแล้ว", async ({
  page,
  context,
}) => {
  const admin = await createAccount({ role: "ADMIN", displayName: "TF100 sections" });
  try {
    await applySession(context, admin);
    await page.goto("/admin/units");
    await expect(page.getByRole("heading", { level: 1, name: MENU })).toBeVisible();
    for (const name of UNIT_SECTIONS)
      await expect(page.getByRole("region", { name, exact: true })).toBeVisible();

    await page.goto("/admin");
    await expect(page.getByRole("heading", { level: 1, name: "ห้องสั่งการ" })).toBeVisible();
    // ที่เหลือใน /admin: สถิติ ผลงานหน่วย ผู้ใช้และสิทธิ์ ประเภทเหตุ
    await expect(page.getByRole("region", { name: "สถิติห้องสั่งการ" })).toBeVisible();
    await expect(page.getByRole("region", { name: "ผลงานหน่วย" })).toBeVisible();
    await expect(page.getByRole("region", { name: "ผู้ใช้และสิทธิ์" })).toBeVisible();
    await expect(page.getByRole("region", { name: "ประเภทเหตุที่เปิดรับ" })).toBeVisible();
    for (const name of UNIT_SECTIONS)
      await expect(page.getByRole("region", { name, exact: true })).toHaveCount(0);
  } finally {
    await deleteAccount(admin);
  }
});

test("TF-100 เข้า /admin/units ได้เฉพาะแอดมิน", async ({ page, context }) => {
  await page.goto("/admin/units");
  await expect(page).toHaveURL(/\/login/);
  // ไม่ใช่แอดมิน → พากลับหน้าของตัวเองพร้อม ?denied=1 (กู้ภัยที่ยังไม่อยู่หน่วยอาจไปหน้าเคสของฉัน)
  for (const role of ["USER", "RESCUER", "UNIT_LEAD"] as const) {
    const account = await createAccount({ role, displayName: `TF100 ${role}` });
    try {
      await applySession(context, account);
      await page.goto("/admin/units");
      await expect(page).toHaveURL(/\?denied=1$/);
      expect(new URL(page.url()).pathname.startsWith("/admin")).toBe(false);
      await expect(page.getByRole("region", { name: "สร้างหน่วยและแต่งตั้งหัวหน้า" })).toHaveCount(
        0,
      );
    } finally {
      await deleteAccount(account);
    }
  }
});

for (const [device, width, height] of [
  ["จอคอม 1280", 1280, 900],
  ["แท็บเล็ต 768", 768, 1024],
  ["มือถือ 360", 360, 800],
] as const) {
  test(`TF-100 เมนูแอดมิน "${MENU}" บน${device} ไปถึง /admin/units โดยเมนูไม่ล้น`, async ({
    page,
    context,
  }) => {
    const mobile = width < 768;
    const admin = await createAccount({ role: "ADMIN", displayName: `TF100 nav ${width}` });
    try {
      await applySession(context, admin);
      await page.setViewportSize({ width, height });
      await page.goto("/admin");
      const nav = page.getByRole("navigation").first();
      await expect(nav).toHaveAttribute("data-nav-role", "ADMIN");
      if (mobile) await nav.getByRole("button", { name: "เปิดเมนู" }).click();
      // ชื่อเมนูเดิม "หน่วยกู้ภัย" (/units) ไม่อยู่ในเมนูแอดมินแล้ว
      await expect(nav.getByRole("link", { name: "หน่วยกู้ภัย", exact: true })).toHaveCount(0);
      const link = nav.locator("a:visible").filter({ hasText: MENU });
      await expect(link).toHaveCount(1);
      await expect(link).toHaveAttribute("href", "/admin/units");

      // ทุกลิงก์และปุ่ม "หน้าของฉัน" อยู่ในจอ ไม่ทับกัน
      expect(await nav.evaluate((element) => element.scrollWidth <= innerWidth)).toBe(true);
      const account = nav.locator("a:visible").filter({ hasText: "หน้าของฉัน" });
      const accountBox = (await account.boundingBox())!;
      expect(accountBox.x + accountBox.width).toBeLessThanOrEqual(width);
      if (!mobile) {
        const linkBox = (await link.boundingBox())!;
        // ชื่อยาวขึ้นต้องไม่ดันจนลิงก์ทับปุ่มบัญชี
        const lastLink = nav.locator("a:visible").filter({ hasText: "ผลงานหน่วย" });
        const lastBox = (await lastLink.boundingBox())!;
        expect(linkBox.x + linkBox.width).toBeLessThanOrEqual(lastBox.x + 1);
        expect(lastBox.x + lastBox.width).toBeLessThanOrEqual(accountBox.x + 1);
      }
      await noHorizontalOverflow(page);

      await link.click();
      await expect(page).toHaveURL(/\/admin\/units$/);
      await expect(page.getByRole("heading", { level: 1, name: MENU })).toBeVisible();
      if (mobile)
        await page
          .getByRole("navigation")
          .first()
          .getByRole("button", { name: "เปิดเมนู" })
          .click();
      const current = page
        .getByRole("navigation")
        .first()
        .locator('a[aria-current="page"]:visible');
      await expect(current).toHaveCount(1);
      await expect(current).toHaveText(MENU);
      await expect(page.getByRole("region", { name: "หัวหน้าและความสามารถหน่วย" })).toBeVisible();
      await noHorizontalOverflow(page);
    } finally {
      await deleteAccount(admin);
    }
  });
}

test("TF-100 หน้า /units สาธารณะเหมือนเดิม คนทั่วไปเห็นเมนู หน่วยกู้ภัย", async ({ page }) => {
  await page.goto("/units");
  await expect(page.getByRole("heading", { level: 1, name: "หน่วยกู้ภัย" })).toBeVisible();
  await expect(page).toHaveURL(/\/units$/);
});

test("TF-100 ค้นหาหน่วยแล้วจัดการหน่วยนั้นได้ และหน้า 360px ไม่ล้นจอ", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const db = adminDb();
  const tag = crypto.randomUUID().slice(0, 8);
  const name = `หน่วยค้นหา TF100 ${tag}`;
  let admin: TestAccount | undefined;
  let unitId: string | undefined;
  try {
    admin = await createAccount({ role: "ADMIN", displayName: `TF100 search ${tag}` });
    const { data: unit } = await db
      .from("units")
      .insert({ name, province: "ตราด", is_active: true, source: "ADMIN" })
      .select("id")
      .single()
      .throwOnError();
    const id = unit!.id as string;
    unitId = id;
    await applySession(context, admin);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/admin/units");

    const search = page.getByRole("region", { name: "ค้นหาหน่วย", exact: true });
    const picker = search.getByTestId("unit-picker-button");
    await picker.click();
    const box = search.getByRole("combobox", { name: "ค้นหาหน่วยที่ต้องการจัดการ" });
    await expect(box).toBeFocused();
    await box.fill(tag);
    await expect(search.getByRole("option")).toHaveCount(1);
    await box.press("Enter");
    await expect(picker).toContainText(name);

    // หน่วยที่ค้นเจอถูกเลือกในกล่อง "หัวหน้าและความสามารถหน่วย" (รวมพิกัดหน่วย)
    const manage = page.getByRole("region", { name: "หัวหน้าและความสามารถหน่วย" });
    await expect(manage.getByLabel("เลือกหน่วย", { exact: true })).toHaveValue(id);
    await expect(manage.getByRole("group", { name: `พิกัดที่ตั้งหน่วย ${name}` })).toBeVisible();
    await expect(search.getByRole("link", { name: "ดูหน้าหน่วย" })).toHaveAttribute(
      "href",
      `/units/${id}`,
    );
    await search.getByRole("link", { name: "จัดการหน่วยนี้" }).click();
    await expect(
      manage.getByRole("heading", { name: "หัวหน้าและความสามารถหน่วย" }),
    ).toBeInViewport();
    await noHorizontalOverflow(page);
  } finally {
    if (unitId) await db.from("units").delete().eq("id", unitId);
    if (admin) await deleteAccount(admin);
  }
});
