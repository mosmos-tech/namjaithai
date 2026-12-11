import { expect, test, type Page } from "@playwright/test";
import { applySession, createAccount, deleteAccount, type TestAccount } from "./helpers/accounts";
import { adminDb } from "./helpers/db";

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test("TF-99: ผู้ใช้ 120 คน — กรองบทบาท แบ่งหน้า ไม่ล้นจอ 360px และแต่งตั้งคนที่ 100+ เป็นหัวหน้าหน่วยได้", async ({
  page,
  context,
  isMobile,
}) => {
  test.setTimeout(120_000);
  const db = adminDb();
  const tag = crypto.randomUUID().slice(0, 8);
  const prefix = `ZZ TF99 ${tag}`;
  let admin: TestAccount | undefined;
  let regularUser: TestAccount | undefined;
  const seededUserIds: string[] = [];
  const appointedUserIds: string[] = [];
  const createdUnitIds: string[] = [];

  try {
    admin = await createAccount({ displayName: `Admin TF99 ${tag}`, role: "ADMIN" });
    regularUser = await createAccount({ displayName: `Caller TF99 ${tag}`, role: "USER" });

    // สร้างผู้ใช้ทดสอบ 120 คน (105 USER ปกติ + 10 RESCUER + 3 UNIT_LEAD + 2 USER ถูกระงับ)
    const rows = Array.from({ length: 120 }, (_, idx) => {
      const n = idx + 1;
      const id = crypto.randomUUID();
      seededUserIds.push(id);
      const role = n <= 105 ? "USER" : n <= 115 ? "RESCUER" : n <= 118 ? "UNIT_LEAD" : "USER";
      const status = n >= 119 ? "SUSPENDED" : "ACTIVE";
      return {
        id,
        display_name: `${prefix} ${String(n).padStart(3, "0")}`,
        line_user_id: `UTF99${id.replaceAll("-", "")}`,
        role,
        status,
      };
    });
    const { error: insertError } = await db.from("users").insert(rows);
    if (insertError) throw insertError;

    const user104 = rows[103]; // คนที่ 104 (USER, ACTIVE)
    const user105 = rows[104]; // คนที่ 105 (USER, ACTIVE)
    appointedUserIds.push(user104.id, user105.id);

    // หน่วยสำหรับทดสอบ "แต่งตั้งหัวหน้า"
    const existingUnitName = `หน่วยแต่งตั้ง TF99 ${tag}`;
    const { data: unitRow, error: unitErr } = await db
      .from("units")
      .insert({ name: existingUnitName, province: "ตราด", is_active: true, source: "ADMIN" })
      .select("id")
      .single();
    if (unitErr) throw unitErr;
    const existingUnitId = unitRow!.id as string;
    createdUnitIds.push(existingUnitId);

    // 1. ผู้ใช้ทั่วไปเรียก /api/admin/users ไม่ได้ (403)
    await applySession(context, regularUser);
    expect((await page.request.get("/api/admin/users")).status()).toBe(403);

    // 2. แอดมินเปิด /admin (มือถือทดสอบที่ 360px)
    await applySession(context, admin);
    if (isMobile) await page.setViewportSize({ width: 360, height: 800 });

    // ตรวจค่าเริ่มต้นจาก API: STAFF ไม่คืน USER ที่ ACTIVE และ page ใหญ่เกินไม่พัง 500
    const defaultApi = await page.request.get("/api/admin/manage?filter=STAFF&page=1&pageSize=20");
    expect(defaultApi.status()).toBe(200);
    const hugePageApi = await page.request.get("/api/admin/manage?filter=ALL&page=1000000000000000000");
    expect(hugePageApi.status()).toBe(200);
    const defaultPayload = (await defaultApi.json()) as {
      users: { role: string; status: string }[];
      usersTotal: number;
    };
    expect(defaultPayload.users.every((u) => u.role !== "USER" || u.status === "SUSPENDED")).toBe(
      true,
    );

    await page.goto("/admin");
    const usersRegion = page.getByRole("region", { name: "ผู้ใช้และสิทธิ์" });
    await expect(usersRegion).toBeVisible();
    await expect(usersRegion.getByLabel("กรองตามบทบาท")).toHaveValue("STAFF");
    await noHorizontalOverflow(page);

    // ปุ่มในแถวผู้ใช้ต้องกดง่ายสูง >= 44px
    const firstActionBtn = usersRegion.getByRole("list", { name: "รายการผู้ใช้" }).locator("button").first();
    await expect(firstActionBtn).toBeVisible();
    const actionBox = (await firstActionBtn.boundingBox())!;
    expect(actionBox.height).toBeGreaterThanOrEqual(44);

    // 3. สลับตัวกรองเป็น "ทั้งหมด" → เห็นจำนวนรวม >= 120 แสดงทีละ 20 คน และกดเปลี่ยนหน้าได้จริง
    // TF-109: ยอดของ STAFF ที่ยังค้างบนจออาจ >= 120 อยู่แล้ว (บัญชีเจ้าหน้าที่สะสมจาก test อื่นบน CI)
    // รอคำตอบของตัวกรอง "ทั้งหมด" และให้จอแสดงยอดนั้นก่อน แล้วค่อยเช็ก/อ่าน allTotal — ไม่อ่านยอดของตัวกรองเดิม
    const rangeText = usersRegion.getByTestId("users-range");
    const allResponse = page.waitForResponse((res) => {
      const url = new URL(res.url());
      return url.pathname === "/api/admin/manage" && url.searchParams.get("filter") === "ALL";
    });
    await usersRegion.getByLabel("กรองตามบทบาท").selectOption("ALL");
    const { usersTotal: allResponseTotal } = (await (await allResponse).json()) as {
      usersTotal: number;
    };
    await expect(rangeText).toHaveText(`แสดง 1–20 จาก ${allResponseTotal} คน`);
    await expect
      .poll(async () => {
        const text = (await rangeText.textContent()) ?? "";
        const match = text.match(/^แสดง 1–20 จาก (\d+) คน$/);
        return Number(match?.[1] ?? 0);
      })
      .toBeGreaterThanOrEqual(120);
    const allTotal = Number(((await rangeText.textContent())!.match(/จาก (\d+) คน/) ?? [])[1]);

    const userList = usersRegion.getByRole("list", { name: "รายการผู้ใช้" });
    await expect(userList.getByRole("listitem")).toHaveCount(20);
    const page1Names = await userList.getByRole("listitem").allTextContents();

    const nextBtn = usersRegion.getByRole("button", { name: "ถัดไป" });
    const prevBtn = usersRegion.getByRole("button", { name: "ก่อนหน้า" });
    await expect(prevBtn).toBeDisabled();
    await expect(nextBtn).toBeEnabled();
    expect(((await nextBtn.boundingBox())!).height).toBeGreaterThanOrEqual(44);

    await nextBtn.click();
    await expect(rangeText).toHaveText(/^แสดง 21–40 จาก \d+ คน$/);
    await expect(userList.getByRole("listitem")).toHaveCount(20);
    const page2Names = await userList.getByRole("listitem").allTextContents();
    expect(page2Names.some((text) => page1Names.includes(text))).toBe(false);
    await expect(prevBtn).toBeEnabled();
    await noHorizontalOverflow(page);

    await prevBtn.click();
    await expect(rangeText).toHaveText(/^แสดง 1–20 จาก \d+ คน$/);

    // 4. กรอง "ผู้ใช้ทั่วไป" → เห็นจำนวน >= 105 และน้อยกว่ายอดทั้งหมด (เพราะไม่รวมแอดมิน/กู้ภัย/หัวหน้าหน่วย)
    await usersRegion.getByLabel("กรองตามบทบาท").selectOption("USER");
    await expect
      .poll(async () => {
        const text = (await rangeText.textContent()) ?? "";
        const match = text.match(/^แสดง 1–20 จาก (\d+) คน$/);
        const count = Number(match?.[1] ?? 0);
        return count >= 105 && count < allTotal;
      })
      .toBe(true);

    // 5. กลับค่าเริ่มต้น STAFF แล้วพิมพ์ค้นหาชื่อ USER คนที่ 105 → ค้นหาครอบคลุมทุกบทบาทและเจอทันที
    await usersRegion.getByLabel("กรองตามบทบาท").selectOption("STAFF");
    await usersRegion.getByLabel("ค้นหาผู้ใช้").fill(user105.display_name);
    await usersRegion.getByRole("button", { name: "ค้นหา", exact: true }).click();
    await expect(usersRegion.getByText("กำลังค้นหาจากผู้ใช้ทุกบทบาท")).toBeVisible();
    await expect(userList).toContainText(user105.display_name);
    await expect(rangeText).toHaveText("แสดง 1–1 จาก 1 คน");

    // 6. ไปหน้า /admin/units (360px ไม่ล้นจอ) และแต่งตั้งผู้ใช้คนที่ 105 และ 104 เป็นหัวหน้าหน่วยได้
    await page.goto("/admin/units");
    await expect(
      page.getByRole("heading", { level: 1, name: "สร้างและค้นหาหน่วยกู้ภัย" }),
    ).toBeVisible();
    await noHorizontalOverflow(page);

    // 6a. แต่งตั้งคนที่ 105 เป็นหัวหน้าหน่วยที่มีอยู่แล้ว
    const manageRegion = page.getByRole("region", { name: "หัวหน้าและความสามารถหน่วย" });
    await manageRegion.getByLabel("เลือกหน่วย", { exact: true }).selectOption(existingUnitId);
    const assignPicker = manageRegion.getByTestId("assign-unit-leader-picker");
    await assignPicker.click();
    const assignSearch = manageRegion.getByRole("combobox", { name: "ค้นหาหัวหน้าหน่วยคนใหม่" });
    await assignSearch.fill(user105.display_name);
    const option105 = manageRegion.getByRole("option").filter({ hasText: user105.display_name });
    await expect(option105).toHaveCount(1);
    await option105.click();
    await expect(assignPicker).toContainText(user105.display_name);
    await manageRegion.getByRole("button", { name: "แต่งตั้งหัวหน้า", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "แต่งตั้งหัวหน้าแล้ว" })).toBeVisible();

    const updatedUnit = await db
      .from("units")
      .select("lead_user_id")
      .eq("id", existingUnitId)
      .single()
      .throwOnError();
    expect(updatedUnit.data!.lead_user_id).toBe(user105.id);

    // 6b. สร้างหน่วยใหม่พร้อมแต่งตั้งคนที่ 104 — ทดสอบกด Enter ทันทีตอนพิมพ์ต้องไม่เลือกคนเก่าผิดตัว แล้วค่อย Enter หลังผลลัพธ์มา
    const newUnitName = `หน่วยสร้างใหม่ TF99 ${tag}`;
    const createRegion = page.getByRole("region", { name: "สร้างหน่วยและแต่งตั้งหัวหน้า" });
    await createRegion.getByLabel("ชื่อหน่วย").fill(newUnitName);
    await createRegion
      .getByRole("combobox", { name: "จังหวัด", exact: true })
      .selectOption({ label: "กรุงเทพมหานคร" });
    const createPicker = createRegion.getByTestId("create-unit-leader-picker");
    await createPicker.click();
    const createSearch = createRegion.getByRole("combobox", { name: "ค้นหาหัวหน้าหน่วย" });
    await createSearch.fill(user104.display_name);
    // กด Enter ทันทีระหว่าง debounce ต้องไม่ปิด dropdown ไปเลือกคนแรกของรายการเก่า
    await createSearch.press("Enter");
    await expect(createSearch).toBeVisible();
    await expect(
      createRegion.getByRole("option").filter({ hasText: user104.display_name }),
    ).toHaveCount(1);
    await createSearch.press("Enter");
    await expect(createPicker).toContainText(user104.display_name);
    await createRegion.getByRole("button", { name: "สร้างหน่วย", exact: true }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "สร้างหน่วยและแต่งตั้งหัวหน้าแล้ว" }),
    ).toBeVisible();

    const createdUnit = await db
      .from("units")
      .select("id,lead_user_id")
      .eq("name", newUnitName)
      .single()
      .throwOnError();
    createdUnitIds.push(createdUnit.data!.id as string);
    expect(createdUnit.data!.lead_user_id).toBe(user104.id);

    // ตรวจว่า picker ทั้งสองช่องแยก state กันจริง (assignPicker ยังแสดง user105)
    await expect(assignPicker).toContainText(user105.display_name);
    await noHorizontalOverflow(page);
  } finally {
    if (createdUnitIds.length > 0) {
      await db.from("units").delete().in("id", createdUnitIds).throwOnError();
    }
    // ผู้ใช้ที่ถูกแต่งตั้งเป็นหัวหน้ามีแถวใน audit_logs (append-only) จึงระงับแทนการลบ เหมือน deleteAccount
    if (appointedUserIds.length > 0) {
      await db
        .from("users")
        .update({ status: "SUSPENDED", line_user_id: null })
        .in("id", appointedUserIds)
        .throwOnError();
    }
    const deletableUserIds = seededUserIds.filter((id) => !appointedUserIds.includes(id));
    if (deletableUserIds.length > 0) {
      await db.from("users").delete().in("id", deletableUserIds).throwOnError();
    }
    if (regularUser) await deleteAccount(regularUser);
    if (admin) await deleteAccount(admin);
  }
});
