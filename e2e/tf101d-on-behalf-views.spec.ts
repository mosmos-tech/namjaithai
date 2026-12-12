import crypto from "node:crypto";
import { expect, test } from "@playwright/test";
import { applySession, createAccount, deleteAccount, type TestAccount } from "./helpers/accounts";
import { adminDb, closeTestCases } from "./helpers/db";

function randomCaseCode(prefix: string) {
  const num = crypto.randomInt(10000, 99999);
  return `FL-2612-${prefix}${num}`;
}

test("TF-101D: กู้ภัยหน่วยที่รับเห็นป้ายแจ้งแทน/UNKNOWN/เบอร์สองคน · หน่วยอื่นไม่เห็นเบอร์ · แอดมินเห็น · ญาติยืนยันได้ PROXY_CONFIRMED และนับแยกในผลงาน/ส่งออก · ไม่ยืนยันเข้าคิวหัวหน้า", async ({
  browser,
  isMobile,
}) => {
  // แยกจังหวัดระหว่าง mobile และ desktop ไม่ให้ export CSV ชนกันตอนรันขนาน
  const province = isMobile ? "น่าน" : "แพร่";
  const district = isMobile ? "เมืองน่าน" : "เมืองแพร่";
  const subdistrict = isMobile ? "ในเวียง" : "ในเวียง";
  const baseLat = isMobile ? 18.7756 : 18.1446;
  const baseLng = isMobile ? 100.773 : 100.1403;
  const db = adminDb();
  const suffix = crypto.randomBytes(3).toString("hex");
  const createdCaseIds: string[] = [];
  const createdUnitIds: string[] = [];
  const accounts: TestAccount[] = [];

  const lead = await createAccount({ displayName: `TF101D หัวหน้า ${suffix}`, role: "UNIT_LEAD" });
  const rescuerA = await createAccount({ displayName: `TF101D กู้ภัย A ${suffix}`, role: "RESCUER" });
  const rescuerB = await createAccount({ displayName: `TF101D กู้ภัย B ${suffix}`, role: "RESCUER" });
  const admin = await createAccount({ displayName: `TF101D แอดมิน ${suffix}`, role: "ADMIN" });
  accounts.push(lead, rescuerA, rescuerB, admin);

  const unitA = await db
    .from("units")
    .insert({ name: `หน่วยรับ TF101D ${suffix}`, province, lead_user_id: lead.id, is_active: true })
    .select("id")
    .single()
    .throwOnError();
  const unitB = await db
    .from("units")
    .insert({ name: `หน่วยอื่น TF101D ${suffix}`, province, is_active: true })
    .select("id")
    .single()
    .throwOnError();
  createdUnitIds.push(unitA.data!.id, unitB.data!.id);

  await db
    .from("unit_members")
    .insert([
      { unit_id: unitA.data!.id, user_id: lead.id, role_in_unit: "LEAD", status: "APPROVED" },
      { unit_id: unitA.data!.id, user_id: rescuerA.id, role_in_unit: "MEMBER", status: "APPROVED" },
      { unit_id: unitB.data!.id, user_id: rescuerB.id, role_in_unit: "MEMBER", status: "APPROVED" },
    ])
    .throwOnError();

  // Case 1: แจ้งแทน + MANUAL_PIN + เบอร์สองคน + UNKNOWN (ทั้ง canSelfEvacuate และ dangerSignsUnknown)
  const case1Code = randomCaseCode("1");
  const victim1Phone = "0891112233";
  const reporter1Phone = "0814445566";
  const case1Res = await db
    .from("cases")
    .insert({
      case_code: case1Code,
      tracking_token: crypto.randomBytes(16).toString("hex"),
      status: "ACCEPTED",
      urgency: "YELLOW",
      incident_type: "FLOOD",
      lat: baseLat,
      lng: baseLng,
      location_source: "MANUAL_PIN",
      province,
      district,
      subdistrict,
      landmark: `บ้านป้าแจ้งแทน ${suffix}`,
      details: { waterLevel: "WAIST_CHEST", canSelfEvacuate: "UNKNOWN" },
      triage_reasons: ["ANSWER_UNKNOWN"],
      reported_on_behalf: true,
      assigned_unit_id: unitA.data!.id,
      assigned_rescuer_id: rescuerA.id,
      accepted_at: new Date().toISOString(),
    })
    .select("id, case_code, tracking_token, created_at")
    .single()
    .throwOnError();
  createdCaseIds.push(case1Res.data!.id);

  await db
    .from("case_sensitive_details")
    .insert({ case_id: case1Res.data!.id, details: { dangerSignsUnknown: true } })
    .throwOnError();
  await db
    .from("case_contacts")
    .insert([
      {
        case_id: case1Res.data!.id,
        name: "ญาติผู้แจ้งเคส 1",
        phone: reporter1Phone,
        phone_last4: reporter1Phone.slice(-4),
        is_primary: true,
        contact_role: "REPORTER",
      },
      {
        case_id: case1Res.data!.id,
        name: "คุณแม่ผู้ประสบภัย",
        phone: victim1Phone,
        phone_last4: victim1Phone.slice(-4),
        is_primary: false,
        contact_role: "VICTIM",
        relationship: "แม่",
      },
    ])
    .throwOnError();

  // Case 2: แจ้งแทน + ADMIN_AREA (จุดกลางตำบล) + ไม่มีเบอร์ผู้ประสบภัย + รอยืนยันปิดเคส (ญาติกดยืนยัน -> PROXY_CONFIRMED)
  const case2Code = randomCaseCode("2");
  const reporter2Phone = "0827778899";
  const case2Res = await db
    .from("cases")
    .insert({
      case_code: case2Code,
      tracking_token: crypto.randomBytes(16).toString("hex"),
      status: "AWAITING_CONFIRMATION",
      urgency: "YELLOW",
      incident_type: "FLOOD",
      lat: baseLat + 0.01,
      lng: baseLng + 0.01,
      location_source: "ADMIN_AREA",
      province,
      district,
      subdistrict,
      landmark: `บ้านพ่อจุดกลางตำบล ${suffix}`,
      details: { canSelfEvacuate: "UNKNOWN" },
      triage_reasons: ["ANSWER_UNKNOWN"],
      reported_on_behalf: true,
      assigned_unit_id: unitA.data!.id,
      assigned_rescuer_id: rescuerA.id,
      rescued_count: 2,
    })
    .select("id, case_code, tracking_token")
    .single()
    .throwOnError();
  createdCaseIds.push(case2Res.data!.id);

  await db
    .from("case_contacts")
    .insert([
      {
        case_id: case2Res.data!.id,
        name: "ลูกสาวผู้แจ้งเคส 2",
        phone: reporter2Phone,
        phone_last4: reporter2Phone.slice(-4),
        is_primary: true,
        contact_role: "REPORTER",
      },
      {
        case_id: case2Res.data!.id,
        name: "ชื่อลับคุณพ่อห้ามรั่ว",
        phone: null,
        phone_last4: null,
        is_primary: false,
        contact_role: "VICTIM",
        relationship: "พ่อ",
      },
    ])
    .throwOnError();

  // Case 3: แจ้งแทน + รอยืนยันปิดเคส -> ญาติกด "ยังไม่ได้รับ" -> กลับ NEW + เข้าคิวหัวหน้า
  const case3Code = randomCaseCode("3");
  const reporter3Phone = "0835556677";
  const case3Res = await db
    .from("cases")
    .insert({
      case_code: case3Code,
      tracking_token: crypto.randomBytes(16).toString("hex"),
      status: "AWAITING_CONFIRMATION",
      urgency: "YELLOW",
      incident_type: "FLOOD",
      lat: baseLat + 0.02,
      lng: baseLng + 0.02,
      location_source: "MANUAL_PIN",
      province,
      district,
      subdistrict,
      landmark: `บ้านป้าไม่ยืนยัน ${suffix}`,
      reported_on_behalf: true,
      assigned_unit_id: unitA.data!.id,
      assigned_rescuer_id: rescuerA.id,
      rescued_count: 1,
    })
    .select("id, case_code, tracking_token")
    .single()
    .throwOnError();
  createdCaseIds.push(case3Res.data!.id);

  await db
    .from("case_contacts")
    .insert([
      {
        case_id: case3Res.data!.id,
        name: "หลานผู้แจ้งเคส 3",
        phone: reporter3Phone,
        phone_last4: reporter3Phone.slice(-4),
        is_primary: true,
        contact_role: "REPORTER",
      },
      {
        case_id: case3Res.data!.id,
        name: "คุณป้าเคส 3",
        phone: null,
        phone_last4: null,
        is_primary: false,
        contact_role: "VICTIM",
        relationship: "ป้า",
      },
    ])
    .throwOnError();

  const secret2 = await db
    .rpc("confirmation_secret_for_case", { p_case_code: case2Code })
    .throwOnError();
  const secret3 = await db
    .rpc("confirmation_secret_for_case", { p_case_code: case3Code })
    .throwOnError();

  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const ctxAdmin = await browser.newContext();
  const ctxProxy = await browser.newContext();
  const ctxLead = await browser.newContext();

  try {
    // ── 1. กู้ภัยหน่วยที่รับ (Rescuer A): รายการเคส + รายละเอียดเคส + งานของฉัน ──
    await applySession(ctxA, rescuerA);
    const pageA = await ctxA.newPage();

    // 1a. รายการเคสเห็นป้ายแจ้งแทน และไม่ล้นจอ
    await pageA.goto("/rescue/cases");
    const card1 = pageA.getByTestId("rescue-case-card").filter({ hasText: case1Code });
    await expect(card1).toBeVisible();
    await expect(card1.getByTestId("on-behalf-badge")).toHaveText(
      "แจ้งแทน · ปักหมุดเอง อาจคลาดเคลื่อน",
    );
    expect(
      await pageA.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    // 1a-map. แผนที่เคสแสดงหมุดแจ้งแทน (ถ้าแผนที่โหลดหมุดได้ในเครื่องนี้ ตรวจแผ่นรายละเอียดด้วย)
    await pageA.goto("/rescue/map");
    const mapPin1 = pageA.locator(`[data-testid="map-pin"][data-case-code="${case1Code}"]`);
    if (await mapPin1.isVisible({ timeout: 5000 }).catch(() => false)) {
      await expect(mapPin1).toHaveAttribute("data-on-behalf", "true");
      await mapPin1.click();
      await expect(pageA.getByTestId("case-detail-sheet").getByTestId("on-behalf-badge")).toHaveText(
        "แจ้งแทน · ปักหมุดเอง อาจคลาดเคลื่อน",
      );
    }

    // 1b. รายละเอียดเคส 1: เห็นป้ายแจ้งแทน + UNKNOWN ทั้ง 2 ข้อ + เบอร์สองคน (ผู้ประสบภัยก่อน แล้วผู้แจ้ง)
    await pageA.goto(`/rescue/cases/${case1Res.data!.id}`);
    await expect(pageA.getByTestId("on-behalf-badge")).toHaveText(
      "แจ้งแทน · ปักหมุดเอง อาจคลาดเคลื่อน",
    );
    await expect(pageA.getByText("ไม่ทราบ (ผู้แจ้งแทนตอบ)")).toHaveCount(2);
    await expect(pageA.getByTestId("danger-signs-unknown")).toHaveText("ไม่ทราบ (ผู้แจ้งแทนตอบ)");
    await pageA.getByRole("button", { name: "แสดงเบอร์โทร" }).click();
    const revealed = pageA.getByTestId("revealed-contacts");
    await expect(revealed).toBeVisible();
    const contactBlocks = revealed.locator("[data-testid^='contact-item-']");
    await expect(contactBlocks).toHaveCount(2);
    await expect(contactBlocks.nth(0)).toContainText("ผู้ประสบภัย (แม่)");
    await expect(contactBlocks.nth(0)).toContainText(victim1Phone);
    await expect(contactBlocks.nth(1)).toContainText("ผู้แจ้งแทน");
    await expect(contactBlocks.nth(1)).toContainText(reporter1Phone);
    expect(
      await pageA.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    // 1c. รายละเอียดเคส 2 (ADMIN_AREA + ไม่มีเบอร์ผู้ประสบภัย)
    await pageA.goto(`/rescue/cases/${case2Res.data!.id}`);
    await expect(pageA.getByTestId("on-behalf-badge")).toHaveText(
      "แจ้งแทน · จุดกลางตำบล อาจคลาดเคลื่อน",
    );
    await pageA.getByRole("button", { name: "แสดงเบอร์โทร" }).click();
    await expect(pageA.getByTestId("victim-no-phone")).toHaveText("ไม่มีเบอร์ ติดต่อผ่านผู้แจ้ง");
    await expect(pageA.getByTestId("revealed-contacts")).toContainText(reporter2Phone);

    // 1d. งานของฉัน: เห็นป้ายแจ้งแทนและเปิดดูทั้งสองเบอร์ได้
    await pageA.goto("/rescue/my-tasks");
    const task1 = pageA.getByTestId("my-task-card").filter({ hasText: case1Code });
    await expect(task1).toBeVisible();
    await expect(task1.getByTestId("on-behalf-badge")).toHaveText(
      "แจ้งแทน · ปักหมุดเอง อาจคลาดเคลื่อน",
    );
    await task1.getByRole("button", { name: "แสดงเบอร์โทร" }).click();
    await expect(task1).toContainText(victim1Phone);
    await expect(task1).toContainText(reporter1Phone);
    expect(
      await pageA.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    // ── 2. กู้ภัยหน่วยอื่น (Rescuer B): ไม่เห็นเบอร์ติดต่อ ──
    await applySession(ctxB, rescuerB);
    const pageB = await ctxB.newPage();
    await pageB.goto(`/rescue/cases/${case1Res.data!.id}`);
    await expect(pageB.getByTestId("on-behalf-badge")).toBeVisible();
    await expect(pageB.getByRole("button", { name: "แสดงเบอร์โทร" })).toHaveCount(0);
    await expect(pageB.locator("body")).not.toContainText(victim1Phone);
    await expect(pageB.locator("body")).not.toContainText(reporter1Phone);

    // ── 3. แอดมิน (/admin/cases): เห็นป้ายแจ้งแทน + UNKNOWN + เบอร์สองคน ──
    // /admin/cases ดึง 50 เคสที่เก่าสุด (created_at ASC) — ใน CI มีเคสค้างจาก test อื่นเกิน 50 จึงปักหมุดเวลาสร้างไว้หน้าแรกชั่วคราว (หลัง tf31/tf96) แล้วคืนค่าเดิมก่อนส่งออก CSV วันนี้
    await db
      .from("cases")
      .update({ created_at: "2020-02-02T00:00:00Z" })
      .eq("id", case1Res.data!.id)
      .throwOnError();
    await applySession(ctxAdmin, admin);
    const pageAdmin = await ctxAdmin.newPage();
    try {
      await pageAdmin.goto("/admin/cases");
      const adminRow1 = pageAdmin.getByRole("button", { name: new RegExp(case1Code) });
      await expect(adminRow1).toBeVisible();
      await expect(adminRow1).toContainText("แจ้งแทน · ปักหมุดเอง อาจคลาดเคลื่อน");
      await adminRow1.click();
      await expect(pageAdmin.getByTestId("admin-can-self-evacuate")).toContainText(
        "ไม่ทราบ (ผู้แจ้งแทนตอบ)",
      );
      await expect(pageAdmin.getByTestId("admin-danger-signs-unknown")).toContainText(
        "ไม่ทราบ (ผู้แจ้งแทนตอบ)",
      );
      await pageAdmin.getByRole("button", { name: "แสดงข้อมูลติดต่อ" }).click();
      await expect(pageAdmin.getByTestId("admin-contact-victim")).toContainText(victim1Phone);
      await expect(pageAdmin.getByTestId("admin-contact-reporter")).toContainText(reporter1Phone);
      expect(
        await pageAdmin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
    } finally {
      await db
        .from("cases")
        .update({ created_at: case1Res.data!.created_at })
        .eq("id", case1Res.data!.id)
        .throwOnError();
    }

    // ── 4. ญาติเปิด /track/[code] เห็น "คุณแจ้งแทนผู้ประสบภัย (พ่อ)" (ไม่รั่วชื่อลับ) และยืนยันปิดเคส -> PROXY_CONFIRMED ──
    const pageProxy = await ctxProxy.newPage();
    await pageProxy.goto(`/track/${case2Code}?t=${case2Res.data!.tracking_token}`);
    await expect(pageProxy.getByTestId("track-on-behalf")).toHaveText(
      "คุณแจ้งแทนผู้ประสบภัย (พ่อ)",
    );
    await expect(pageProxy.locator("body")).not.toContainText("ชื่อลับคุณพ่อห้ามรั่ว");
    expect(
      await pageProxy.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    // ตรวจหน้าติดตามภาษาอังกฤษด้วย
    await pageProxy.goto(`/en/track/${case2Code}?t=${case2Res.data!.tracking_token}`);
    await expect(pageProxy.getByTestId("track-on-behalf")).toContainText(
      "You reported this case on behalf of someone else (พ่อ)",
    );
    await pageProxy.goto(`/track/${case2Code}?t=${case2Res.data!.tracking_token}`);

    await pageProxy.evaluate(
      (ref) => localStorage.setItem("namjaithai:confirmation-cases", JSON.stringify([ref])),
      {
        caseCode: case2Code,
        trackingToken: case2Res.data!.tracking_token,
        confirmationToken: secret2.data,
      },
    );
    await pageProxy.reload();
    const confirmRegion = pageProxy.getByRole("region", { name: "ยืนยันการช่วยเหลือ" });
    await expect(confirmRegion).toBeVisible();
    await confirmRegion.getByRole("button", { name: "ฉันได้รับความช่วยเหลือแล้ว" }).click();
    await expect(confirmRegion).toHaveCount(0);

    const case2After = await db
      .from("cases")
      .select("status, close_confirmation")
      .eq("id", case2Res.data!.id)
      .single()
      .throwOnError();
    expect(case2After.data).toEqual({ status: "RESOLVED", close_confirmation: "PROXY_CONFIRMED" });

    // อนุมัติ review หากมี เพื่อให้ผลงานหน่วยนับทันที
    await db
      .from("case_performance_reviews")
      .update({ status: "APPROVED" })
      .eq("case_id", case2Res.data!.id);

    // 4b. ผลงานหน่วย (/unit/dashboard + CSV) นับแยกผู้แจ้งแทนยืนยันออกจาก helped
    await applySession(ctxLead, lead);
    const pageLead = await ctxLead.newPage();
    await pageLead.goto(`/unit/dashboard?unit=${unitA.data!.id}`);
    await expect(pageLead.getByTestId("stat-helped-all")).toContainText("0");
    await expect(pageLead.getByTestId("stat-proxy-confirmed")).toContainText("1");
    expect(
      await pageLead.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    const unitCsvRes = await ctxLead.request.get(`/unit/dashboard/csv?unit=${unitA.data!.id}`);
    expect(unitCsvRes.ok()).toBe(true);
    const unitCsv = await unitCsvRes.text();
    expect(unitCsv).toContain("ช่วยสำเร็จ (ผู้แจ้งแทนยืนยัน)");

    // 4c. ไฟล์ส่งออกแอดมิน (/api/admin/cases/export) แสดง "ผู้แจ้งแทนยืนยัน" และไม่ error กับเคส UNKNOWN
    const todayBkk = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(
      new Date(),
    );
    const adminCsvRes = await ctxAdmin.request.get(
      `/api/admin/cases/export?from=${todayBkk}&to=${todayBkk}&province=${encodeURIComponent(province)}`,
    );
    expect(adminCsvRes.ok()).toBe(true);
    const adminCsv = await adminCsvRes.text();
    expect(adminCsv).toContain(`${case2Code},`);
    expect(adminCsv).toContain(",ผู้แจ้งแทนยืนยัน,");
    expect(adminCsv).toContain(`${case1Code},`);

    // ── 5. ญาติกด "ยังไม่ได้รับ" -> กลับ NEW + เข้าคิวหัวหน้าเดิม (TF-58) ──
    await pageProxy.goto(`/track/${case3Code}?t=${case3Res.data!.tracking_token}`);
    await expect(pageProxy.getByTestId("track-on-behalf")).toHaveText(
      "คุณแจ้งแทนผู้ประสบภัย (ป้า)",
    );
    await pageProxy.evaluate(
      (ref) => localStorage.setItem("namjaithai:confirmation-cases", JSON.stringify([ref])),
      {
        caseCode: case3Code,
        trackingToken: case3Res.data!.tracking_token,
        confirmationToken: secret3.data,
      },
    );
    await pageProxy.reload();
    const rejectRegion = pageProxy.getByRole("region", { name: "ยืนยันการช่วยเหลือ" });
    await expect(rejectRegion).toBeVisible();
    await rejectRegion.getByRole("button", { name: "ยังไม่ได้รับ" }).click();
    await expect(rejectRegion).toHaveCount(0);

    const case3After = await db
      .from("cases")
      .select("status")
      .eq("id", case3Res.data!.id)
      .single()
      .throwOnError();
    expect(case3After.data!.status).toBe("NEW");

    const queueRes = await ctxLead.request.get("/api/unit/confirmation-queue");
    expect(queueRes.ok()).toBe(true);
    expect((await queueRes.json()).items).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: case3Res.data!.id, kind: "NOT_RECEIVED" })]),
    );
  } finally {
    await Promise.all([
      ctxA.close(),
      ctxB.close(),
      ctxAdmin.close(),
      ctxProxy.close(),
      ctxLead.close(),
    ]);
    await closeTestCases(createdCaseIds);
    for (const id of createdUnitIds) {
      await db.from("units").update({ is_active: false }).eq("id", id);
    }
    for (const acc of accounts) {
      await deleteAccount(acc);
    }
  }
});
