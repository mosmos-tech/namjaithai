import crypto from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { applySession, createAccount, deleteAccount, type TestAccount } from "./helpers/accounts";
import { adminDb, closeTestCases } from "./helpers/db";

/**
 * TF-111C: ผู้พบเห็นเหตุ — ฝั่งกู้ภัย/แอดมิน/ติดตาม + /privacy
 * - กู้ภัย/แอดมินเห็นป้าย "ผู้พบเห็นเหตุแจ้ง" (+ "· ปักหมุดเอง")
 * - ผู้พบเห็นไม่เห็นปุ่มยืนยันปิดเคส (หน้าติดตาม + แถบเคสของเครื่อง) และเซิร์ฟเวอร์ปฏิเสธ (403)
 * - /privacy และ /en/privacy มีหัวข้อผู้พบเห็นเหตุ ไม่ล้นจอ 375px
 */

function randomCaseCode(prefix: string) {
  return `FL-2612-${prefix}${crypto.randomInt(10000, 99999)}`;
}

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

test("TF-111C: กู้ภัยและแอดมินเห็นป้ายผู้พบเห็นเหตุ · ผู้พบเห็นไม่เห็นปุ่มยืนยันปิดเคส และเซิร์ฟเวอร์ปฏิเสธ", async ({
  browser,
  isMobile,
}) => {
  // แยกจังหวัดระหว่าง mobile และ desktop ไม่ให้ชนกันตอนรันขนาน
  const province = isMobile ? "ลำพูน" : "ลำปาง";
  const baseLat = isMobile ? 18.5745 : 18.2888;
  const baseLng = isMobile ? 99.0087 : 99.4928;
  const db = adminDb();
  const suffix = crypto.randomBytes(3).toString("hex");
  const createdCaseIds: string[] = [];
  const accounts: TestAccount[] = [];

  const lead = await createAccount({ displayName: `TF111C หัวหน้า ${suffix}`, role: "UNIT_LEAD" });
  const rescuer = await createAccount({ displayName: `TF111C กู้ภัย ${suffix}`, role: "RESCUER" });
  const admin = await createAccount({ displayName: `TF111C แอดมิน ${suffix}`, role: "ADMIN" });
  accounts.push(lead, rescuer, admin);

  const unit = await db
    .from("units")
    .insert({ name: `หน่วย TF111C ${suffix}`, province, lead_user_id: lead.id, is_active: true })
    .select("id")
    .single()
    .throwOnError();
  const unitId = unit.data!.id;
  await db
    .from("unit_members")
    .insert([
      { unit_id: unitId, user_id: lead.id, role_in_unit: "LEAD", status: "APPROVED" },
      { unit_id: unitId, user_id: rescuer.id, role_in_unit: "MEMBER", status: "APPROVED" },
    ])
    .throwOnError();

  // เคส 1: ผู้พบเห็น + ปักหมุดเอง · กู้ภัยรับแล้ว (รายการเคส/รายละเอียด/งานของฉัน)
  const pinCode = randomCaseCode("1");
  const pinCase = await db
    .from("cases")
    .insert({
      case_code: pinCode,
      tracking_token: crypto.randomBytes(16).toString("hex"),
      status: "ACCEPTED",
      urgency: "RED",
      incident_type: "FIRE",
      lat: baseLat,
      lng: baseLng,
      location_source: "MANUAL_PIN",
      province,
      landmark: `บ้านไฟไหม้ ${suffix}`,
      reported_by_bystander: true,
      assigned_unit_id: unitId,
      assigned_rescuer_id: rescuer.id,
      accepted_at: new Date().toISOString(),
    })
    .select("id, created_at")
    .single()
    .throwOnError();
  createdCaseIds.push(pinCase.data!.id);

  // เคส 2: ผู้พบเห็น + GPS · รอยืนยันปิดเคส (หน้าติดตาม)
  const gpsCode = randomCaseCode("2");
  const gpsToken = crypto.randomBytes(16).toString("hex");
  const gpsCase = await db
    .from("cases")
    .insert({
      case_code: gpsCode,
      tracking_token: gpsToken,
      status: "AWAITING_CONFIRMATION",
      urgency: "RED",
      incident_type: "FIRE",
      lat: baseLat + 0.01,
      lng: baseLng + 0.01,
      location_source: "GPS",
      accuracy_m: 15,
      province,
      landmark: null,
      reported_by_bystander: true,
      assigned_unit_id: unitId,
      assigned_rescuer_id: rescuer.id,
      rescued_count: 1,
    })
    .select("id")
    .single()
    .throwOnError();
  createdCaseIds.push(gpsCase.data!.id);
  const secret = await db
    .rpc("confirmation_secret_for_case", { p_case_code: gpsCode })
    .throwOnError();

  const ctxRescuer = await browser.newContext();
  const ctxAdmin = await browser.newContext();
  const ctxBystander = await browser.newContext({ viewport: { width: 375, height: 812 } });

  try {
    // ── 1. กู้ภัย: รายการเคส / รายละเอียด / งานของฉัน ──
    await applySession(ctxRescuer, rescuer);
    const pageR = await ctxRescuer.newPage();

    await pageR.goto("/rescue/cases");
    const card = pageR.getByTestId("rescue-case-card").filter({ hasText: pinCode });
    await expect(card).toBeVisible();
    await expect(card.getByTestId("bystander-badge")).toHaveText("ผู้พบเห็นเหตุแจ้ง · ปักหมุดเอง");
    await expect(card.getByTestId("on-behalf-badge")).toHaveCount(0);
    await noHorizontalOverflow(pageR);

    await pageR.goto(`/rescue/cases/${pinCase.data!.id}`);
    await expect(pageR.getByTestId("bystander-badge")).toHaveText("ผู้พบเห็นเหตุแจ้ง · ปักหมุดเอง");

    await pageR.goto(`/rescue/cases/${gpsCase.data!.id}`);
    await expect(pageR.getByTestId("bystander-badge")).toHaveText("ผู้พบเห็นเหตุแจ้ง");

    await pageR.goto("/rescue/my-tasks");
    const task = pageR.getByTestId("my-task-card").filter({ hasText: pinCode });
    await expect(task.getByTestId("bystander-badge")).toHaveText("ผู้พบเห็นเหตุแจ้ง · ปักหมุดเอง");
    await noHorizontalOverflow(pageR);

    // ── 2. แอดมิน: /admin/cases (ปักเวลาสร้างไว้หน้าแรกชั่วคราวแบบ TF-101D แล้วคืนค่า) ──
    await db
      .from("cases")
      .update({ created_at: "2020-02-03T00:00:00Z" })
      .eq("id", pinCase.data!.id)
      .throwOnError();
    try {
      await applySession(ctxAdmin, admin);
      const pageA = await ctxAdmin.newPage();
      await pageA.goto("/admin/cases");
      const row = pageA.getByRole("button", { name: new RegExp(pinCode) });
      await expect(row).toBeVisible();
      await expect(row.getByTestId("bystander-badge")).toHaveText("ผู้พบเห็นเหตุแจ้ง · ปักหมุดเอง");
      await row.click();
      // แผงรายละเอียดของเคสที่เลือก (นอกปุ่มรายการ)
      await expect(pageA.locator('[data-testid="bystander-badge"]:not(button *)')).toHaveText(
        "ผู้พบเห็นเหตุแจ้ง · ปักหมุดเอง",
      );
    } finally {
      await db
        .from("cases")
        .update({ created_at: pinCase.data!.created_at })
        .eq("id", pinCase.data!.id)
        .throwOnError();
    }

    // ── 3. ผู้พบเห็น: หน้าติดตาม (375px) ไม่มีปุ่มยืนยัน แม้เครื่องนี้มี token ยืนยัน ──
    const pageB = await ctxBystander.newPage();
    await pageB.goto("/hotlines");
    await pageB.evaluate(
      (ref) => localStorage.setItem("namjaithai:confirmation-cases", JSON.stringify([ref])),
      {
        caseCode: gpsCode,
        trackingToken: gpsToken,
        confirmationToken: secret.data,
        lastStatus: "AWAITING_CONFIRMATION",
      },
    );
    await pageB.goto(`/track/${gpsCode}?t=${gpsToken}`);
    const banner = pageB.getByTestId("track-bystander");
    await expect(banner).toContainText("คุณแจ้งในฐานะผู้พบเห็นเหตุ");
    await expect(banner).toContainText("คุณไม่ต้องกดยืนยันปิดเคส");
    await expect(pageB.getByRole("button", { name: "ฉันได้รับความช่วยเหลือแล้ว" })).toHaveCount(0);
    await expect(pageB.getByRole("button", { name: "ยังไม่ได้รับ" })).toHaveCount(0);
    await noHorizontalOverflow(pageB);

    // แถบเคสของเครื่องบนหน้าอื่น: แสดงแบบติดตาม ไม่ใช่ปุ่มยืนยัน (ธงผู้พบเห็นจากผลติดตามของเซิร์ฟเวอร์)
    await pageB.goto("/hotlines");
    const bar = pageB.getByTestId("my-case-bar");
    await expect(bar).toContainText(gpsCode);
    await expect(bar.getByRole("link", { name: "ดูสถานะ" })).toBeVisible();
    await expect(bar.getByRole("button", { name: "ฉันได้รับความช่วยเหลือแล้ว" })).toHaveCount(0);

    await pageB.goto(`/en/track/${gpsCode}?t=${gpsToken}`);
    await expect(pageB.getByTestId("track-bystander")).toContainText(
      "You reported this case as a witness at the scene",
    );
    await noHorizontalOverflow(pageB);

    // เซิร์ฟเวอร์ปฏิเสธจริง (ไม่ใช่แค่ซ่อนปุ่ม)
    const res = await ctxBystander.request.post(`/api/track/${gpsCode}/confirmation`, {
      headers: { "X-Confirmation-Token": secret.data as string },
      data: { decision: "CONFIRM" },
    });
    expect(res.status()).toBe(403);
    expect((await res.json()).code).toBe("BYSTANDER_NO_CONFIRM");
    const after = await db
      .from("cases")
      .select("status, close_confirmation")
      .eq("id", gpsCase.data!.id)
      .single()
      .throwOnError();
    expect(after.data).toEqual({ status: "AWAITING_CONFIRMATION", close_confirmation: null });
  } finally {
    await Promise.all([ctxRescuer.close(), ctxAdmin.close(), ctxBystander.close()]);
    await closeTestCases(createdCaseIds);
    await db.from("units").update({ is_active: false }).eq("id", unitId);
    for (const acc of accounts) await deleteAccount(acc);
  }
});

test("TF-111C: /privacy และ /en/privacy มีหัวข้อผู้พบเห็นเหตุ (GPS = จุดเกิดเหตุ · ข้อมูลผู้ประสบภัยไม่บังคับ · ม.24(2)/26(1)) ไม่ล้นจอ 375px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });

  await page.goto("/privacy");
  const th = page.getByTestId("privacy-bystander");
  await expect(th.getByRole("heading", { name: "เมื่อแจ้งในฐานะผู้พบเห็นเหตุ" })).toBeVisible();
  await expect(th).toContainText("ตำแหน่งเกิดเหตุ");
  await expect(th).toContainText("ไม่บังคับ");
  await expect(th).toContainText("มาตรา 24(2)");
  await expect(th).toContainText("26(1)");
  await expect(th).toContainText("ลบหลังปิดเคส 90 วัน");
  await noHorizontalOverflow(page);

  await page.goto("/en/privacy");
  const en = page.getByTestId("privacy-bystander");
  await expect(en.getByRole("heading", { name: "When you report as a witness" })).toBeVisible();
  await expect(en).toContainText("incident location");
  await expect(en).toContainText("optional");
  await expect(en).toContainText("Section 24(2)");
  await expect(en).toContainText("Section 26(1)");
  expect(await page.locator("article").innerText()).not.toMatch(/[฀-๿]/);
  await noHorizontalOverflow(page);
});
