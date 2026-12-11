import { expect, test } from "@playwright/test";
import { applySession, createAccount, deleteAccount, type TestAccount } from "./helpers/accounts";
import { adminDb } from "./helpers/db";

/**
 * TF-92: หน้า /admin/units (เดิม /admin ก่อน TF-100) บนมือถือ 360px (และ 375px) ต้องไม่กว้างเกินจอเมื่อมีหน่วยชื่อยาว
 * ฟอร์มสร้างลิงก์สมัครใช้ UnitPicker ตัวเดียวกับ /unit/dashboard:
 * อ่านชื่อหน่วยเต็มได้ครบ เลือกด้วยแป้นพิมพ์ได้ โปรแกรมอ่านหน้าจออ่านชื่อเต็ม และสร้างลิงก์สมัครได้เหมือนเดิม
 */
test("TF-92: หน้า /admin/units ที่ 360px และ 375px ไม่ล้นจอ อ่านชื่อหน่วยเต็มได้ เลือกด้วยคีย์บอร์ดและสร้างลิงก์สมัครได้", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const db = adminDb();
  const tag = crypto.randomUUID().slice(0, 8);
  const longUnitName = `ศูนย์ประสานงานอาสากู้ภัยทางน้ำและอพยพผู้ประสบภัยฉุกเฉินพื้นที่ลุ่มน้ำเจ้าพระยาตอนล่าง ${tag}`;
  let admin: TestAccount | undefined;
  let unitId: string | undefined;

  try {
    admin = await createAccount({ role: "ADMIN", displayName: `TF92 admin ${tag}` });
    const { data: unit, error: unitError } = await db
      .from("units")
      .insert({
        name: longUnitName,
        branch_name: longUnitName,
        district: "พระนครศรีอยุธยา",
        province: "พระนครศรีอยุธยา",
        is_active: true,
        source: "ADMIN",
      })
      .select("id")
      .single();
    if (unitError || !unit) throw unitError ?? new Error("create unit failed");
    unitId = unit.id;

    await applySession(context, admin);

    for (const width of [360, 375]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/admin/units");

      const inviteSection = page.getByRole("region", { name: "ลิงก์เชิญกู้ภัยผ่าน LINE" });
      await expect(inviteSection).toBeVisible();
      const pickerButton = inviteSection.getByTestId("unit-picker-button");
      await expect(pickerButton).toBeVisible();

      // ทั้งหน้า /admin/units (รวมฟอร์มสร้างลิงก์สมัครและแผงจัดการทั้งหมด) ต้องไม่ล้นจอแนวนอน
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      const sectionBox = await inviteSection.boundingBox();
      expect(sectionBox!.x + sectionBox!.width).toBeLessThanOrEqual(width);
    }

    // ตรวจสอบการอ่านชื่อหน่วยเต็ม การเลือกด้วยแป้นพิมพ์ การอ่านของ screen reader และการสร้างลิงก์ที่ 360px
    await page.setViewportSize({ width: 360, height: 800 });
    const inviteSection = page.getByRole("region", { name: "ลิงก์เชิญกู้ภัยผ่าน LINE" });
    const pickerButton = inviteSection.getByTestId("unit-picker-button");

    // โปรแกรมอ่านหน้าจอเห็นชื่อเต็มผ่าน accessible name (aria-labelledby ชี้ที่ label + value)
    await pickerButton.focus();
    await page.keyboard.press("Enter");

    const search = inviteSection.getByRole("combobox", { name: "ค้นหาหน่วย" });
    await expect(search).toBeFocused();
    await search.fill(tag);

    const listbox = inviteSection.getByRole("listbox", { name: "หน่วย" });
    await expect(listbox.getByRole("group", { name: "พระนครศรีอยุธยา" })).toBeVisible();
    const option = listbox.getByRole("option");
    await expect(option).toHaveCount(1);
    const fullLabel = `${longUnitName} (พระนครศรีอยุธยา พระนครศรีอยุธยา)`;
    await expect(option).toContainText(fullLabel);
    await expect(search).toHaveAttribute("aria-activedescendant", /option-0$/);

    // ตัวเลือกใน listbox ขึ้นบรรทัดใหม่ได้ ไม่ถูกตัดและไม่ล้นจอ 360px
    const optionBox = await option.boundingBox();
    expect(optionBox!.x + optionBox!.width).toBeLessThanOrEqual(360);
    expect(await option.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );

    // กด Esc ปิดและคืนโฟกัสให้ปุ่ม
    await search.press("Escape");
    await expect(listbox).toHaveCount(0);
    await expect(pickerButton).toBeFocused();

    // เปิดอีกครั้งด้วย Enter พิมพ์ค้นหา และกด Enter เพื่อเลือกหน่วยชื่อยาว
    await page.keyboard.press("Enter");
    await page.keyboard.type(tag);
    await expect(listbox.getByRole("option")).toHaveCount(1);
    await page.keyboard.press("Enter");

    await expect(pickerButton).toHaveAccessibleName(`หน่วย ${fullLabel}`);
    expect(await pickerButton.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );

    // สร้างลิงก์สมัครได้เหมือนเดิม และการ์ดลิงก์ที่สร้างไม่ล้นจอ 360px
    await inviteSection.getByLabel("จำนวนผู้สมัครสูงสุด").fill("3");
    const expiry = new Date(Date.now() + 2 * 86400000);
    expiry.setMinutes(expiry.getMinutes() - expiry.getTimezoneOffset());
    await inviteSection.getByLabel("หมดอายุวันที่และเวลา").fill(expiry.toISOString().slice(0, 16));
    await inviteSection.getByRole("button", { name: "สร้างลิงก์สมัคร" }).click();

    await expect(inviteSection.getByRole("status")).toContainText("สร้างลิงก์แล้ว");
    const createdInvite = inviteSection
      .getByRole("listitem")
      .filter({ hasText: longUnitName })
      .first();
    await expect(createdInvite).toContainText("ใช้แล้ว 0/3");
    await expect(createdInvite.getByText(/\/join\/[a-f0-9]{64}/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );

    // ยกเลิกลิงก์ที่สร้างเพื่อความสะอาด
    await createdInvite.getByRole("button", { name: "ยกเลิก" }).click();
    await expect(inviteSection.getByRole("status")).toContainText("ยกเลิกลิงก์แล้ว");
  } finally {
    if (unitId) await db.from("units").delete().eq("id", unitId);
    if (admin) await deleteAccount(admin);
  }
});
