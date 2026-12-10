import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { applySession, createAccount, type TestAccount } from "./helpers/accounts";
import { adminDb, closeTestCases, createCaseViaApi, randomPhone } from "./helpers/db";
import { expectSentCase, goToStep5, openFreshSosForm } from "./helpers/sos";
import { reporterStatusView } from "../src/lib/domain/tracking";
import { openCaseStatusLabel } from "../src/lib/domain/rescue-cases";
import { CASE_BAR_TEXT_TH } from "../src/lib/i18n/case-bar-text";
import type { CaseStatus } from "../src/lib/domain/case-status";

/**
 * TF-96 (ก) ทดสอบเต็มระบบหลายบทบาท: ส่งเคส → รับเคส → ปิดเคส ผ่านหน้าจอจริงของทุกบทบาท
 * ทุกขั้นเช็ก 3 จุดว่าเห็นสถานะเดียวกัน (ข้อ 7): หน้าติดตามของผู้แจ้ง · แถบเคสของฉันบนหน้าแรก
 * · การ์ดใน /rescue/cases ของกู้ภัยอีกหน่วยในจังหวัดเดียวกัน (Realtime ไม่ reload)
 * ข้อความที่คาดหวังดึงจากตัวแปลสถานะของแอปเอง (tracking.ts / case-bar-text.ts / rescue-cases.ts)
 *
 * | #  | เส้นทาง                                                          | มีอยู่แล้ว (ไฟล์)                                          | เพิ่มใน TF-96                 |
 * | -- | ---------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------- |
 * | 1  | SOS → หัวหน้ามอบงาน → กู้ภัยเลื่อนสถานะ → ผู้แจ้งยืนยัน              | tf39-full-journey (กู้ภัยกดรับเอง), lead-assign (เคส DB จบที่มอบงาน), my-tasks, reporter-team-tracking | A                             |
 * | 2  | แอดมินมอบเคสให้หน่วยต่างจังหวัด → หน่วยนั้นทำจนปิด                  | tf31-admin-cases (เคส DB เช็กแค่ assigned_unit_id)          | B                             |
 * | 2' | หน่วย A ส่งต่อ (TF-59) → หน่วย B ทำจนปิด                             | case-transfer (จบที่ B รับ ACCEPTED)                         | C                             |
 * | 3  | กู้ภัย 2 คนกดรับพร้อมกัน                                            | claim-case (API 10 รอบ + ข้อความคนช้า), my-tasks (เลื่อนสถานะพร้อมกัน) | — ครอบคลุมแล้ว               |
 * | 4  | ปิดแบบ CANCELLED / UNREACHABLE / DUPLICATE                         | reporter-update, tf31-admin-cases (เคส NEW ไม่มีใครถือ)      | D (ปิดตอนกู้ภัยถือเคสอยู่)      |
 * | 5  | ผู้แจ้งไม่ยืนยัน 24 ชม. → คิวหัวหน้า → ปิด LEAD_UNCONFIRMED          | tf58-confirm-close (เคส DB ตั้งเวลาเก่า)                      | E (จากงานจริง)                |
 * | 5' | ผู้แจ้งกด "ยังไม่ได้รับ" → NEW → กลับมาในรายการของกู้ภัยอื่น          | tf81-my-case-bar, tf58-confirm-close (เช็กแถบเคส/คิวหัวหน้า ไม่ได้ดูรายการกู้ภัย) | E (Realtime ของกู้ภัยอื่น)     |
 * | 6  | ส่ง SOS ออฟไลน์ → ออนไลน์ → กู้ภัยรับ                               | pwa.spec TF-15 (จบที่เคสเข้าฐาน)                              | pwa.spec "TF-96 …"            |
 * | 7  | หน้าติดตาม / แถบเคส / realtime ตรงกันทุกขั้น                        | แยกกันใน tf39, tf81-my-case-bar, realtime-cases              | ทุก test ในไฟล์นี้             |
 *
 * ออกแบบไว้แบบนี้ (ไม่ใช่บั๊ก):
 * - แอดมินมอบหมายได้เฉพาะเคส NEW (admin_case_action) — เคสที่หน่วยถืออยู่ต้องส่งต่อผ่าน TF-59 โดยหน่วยที่ถือ
 * - แอดมินปิด UNREACHABLE / DUPLICATE ได้แม้กู้ภัยถือเคสอยู่ (canTransition โหมด leadClose ไม่จำกัดสถานะต้นทาง)
 * - ไม่มีปิดอัตโนมัติ: ครบ 24 ชม. เข้าคิวหัวหน้า แล้วหัวหน้าปิดเป็น LEAD_UNCONFIRMED (TF-58)
 * - เคสรอผู้แจ้งยืนยัน (AWAITING_CONFIRMATION) ไม่อยู่ใน /rescue/cases และแผนที่ของกู้ภัยอื่น (list_rescue_cases แสดงแค่
 *   NEW–ON_SITE): ไม่ใช่งานที่กู้ภัยคนอื่นต้องหยิบ — คนถือยังเห็นในงานของฉัน แอดมินยังเห็นใน /admin/cases
 *   ถ้าผู้แจ้งกด "ยังไม่ได้รับ" เคสกลับเป็น NEW และกลับมาในรายการของกู้ภัยอื่น
 * - แจ้งเตือน "ยังไม่ได้รับ" (NOT_RECEIVED) ในคิวหัวหน้าบอกว่าลูกทีมกดเสร็จแต่ผู้แจ้งยังไม่ได้รับ
 *   ค้างจนหัวหน้ากด "รับทราบ" เอง แม้เคสจะปิดไปแล้ว (lead_confirmation_queue ไม่ดูสถานะเคส)
 * - ส่งต่อเคส (TF-59) ไม่เปลี่ยนสถานะ แค่เปลี่ยนหน่วย: TRANSFER_REQUESTED / TRANSFER_ACCEPTED บันทึก ACCEPTED → ACCEPTED
 * - หน้า /admin/cases เรียงเคสเก่าก่อนทีละ 50 ไม่มีช่องค้นหา test จึงตั้ง created_at เป็น 2020-02-01 ให้เคสอยู่หน้าแรก
 *   (ต้องหลัง 2020-01-02 ของ tf31-admin-cases ที่เช็กว่าเคสตัวเองอยู่ลำดับแรก)
 *
 * Realtime: event ของเคสหายได้ถ้าเปิดหน้าที่ฟัง Realtime ค้างไว้มากจนเกิน max_events_per_second ของ Realtime
 * (เครื่องนี้ 100/วินาที) และ live-sync ตอนอยู่โหมด realtime ไม่มีรอบดึงตาม หน้าจอจึงค้างสถานะเก่า — บั๊กแยกไว้ที่ TF-97
 * ไฟล์นี้จึงปิดหน้าของทุกบทบาทตอนจบแต่ละ test (afterEach) ไม่ให้ผู้ฟังสะสมข้าม test
 *
 * จังหวัดของไฟล์นี้ไม่มี spec อื่นใช้ (แยกจอคอม/มือถือ) beforeAll จึงปิดเคสค้างทั้งจังหวัดได้
 * test A ใช้ฟอร์มจริงซึ่งสุ่มพิกัดภาคกลาง จึงสร้างหน่วยหลังรู้จังหวัด (แบบ tf39-full-journey)
 */
test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);

type Point = { lat: number; lng: number };
const AREAS = {
  desktop: {
    admin: { province: "ขอนแก่น", point: { lat: 16.4322, lng: 102.8236 } },
    transfer: { province: "สงขลา", point: { lat: 7.0084, lng: 100.4747 } },
    closing: { province: "ลพบุรี", point: { lat: 14.7995, lng: 100.6534 } },
    overdue: { province: "ชัยนาท", point: { lat: 15.1851, lng: 100.1251 } },
    // หน่วยปลายทาง (ไม่มีเคสในจังหวัดนี้)
    other: "มหาสารคาม",
  },
  mobile: {
    admin: { province: "อุดรธานี", point: { lat: 17.4138, lng: 102.7872 } },
    transfer: { province: "ตรัง", point: { lat: 7.5563, lng: 99.6114 } },
    closing: { province: "สระบุรี", point: { lat: 14.5289, lng: 100.9101 } },
    overdue: { province: "อ่างทอง", point: { lat: 14.5896, lng: 100.455 } },
    other: "หนองคาย",
  },
} as const;
const OPEN = ["NEW", "ACCEPTED", "EN_ROUTE", "ON_SITE", "AWAITING_CONFIRMATION"];
const CONFIRMATION_KEY = "namjaithai:confirmation-cases";

let area: (typeof AREAS)[keyof typeof AREAS];
let tag: string;
const caseIds: string[] = [];
const unitIds: string[] = [];
const users: TestAccount[] = [];
const contexts: BrowserContext[] = [];

test.beforeAll(async ({}, testInfo) => {
  area = AREAS[testInfo.project.name as keyof typeof AREAS];
  tag = `TF96${testInfo.project.name[0]}${crypto.randomUUID().slice(0, 6)}`;
  // เคสค้างจากรอบที่หยุดกลางคัน: ปิดทั้งจังหวัดของไฟล์นี้ (case_events แก้ลบไม่ได้ จึงปิดแทนลบ)
  const provinces = [area.admin, area.transfer, area.closing, area.overdue].map((a) => a.province);
  const { data: leftovers } = await adminDb()
    .from("cases")
    .select("id")
    .in("province", provinces)
    .eq("is_demo", false)
    .in("status", OPEN)
    .throwOnError();
  await closeTestCases((leftovers ?? []).map((row) => row.id));
});

// ปิดหน้าของทุกบทบาทตอนจบแต่ละ test: หน้ากู้ภัย/หัวหน้า/แอดมินเปิด Realtime ไว้ ถ้าค้างข้าม test
// จำนวนผู้ฟังจะสะสมจนเกิน max_events_per_second ของ Realtime ในเครื่อง แล้ว event หาย (ดูหัวไฟล์)
test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close().catch(() => undefined);
});

test.afterAll(async () => {
  const db = adminDb();
  const { data: open } = await db
    .from("cases")
    .select("id")
    .in("id", caseIds)
    .in("status", OPEN)
    .throwOnError();
  await closeTestCases((open ?? []).map((row) => row.id));
  if (unitIds.length) await db.from("units").update({ is_active: false }).in("id", unitIds);
  if (users.length)
    await db
      .from("users")
      .update({ status: "SUSPENDED" })
      .in(
        "id",
        users.map((user) => user.id),
      );
});

async function account(role: "RESCUER" | "UNIT_LEAD" | "ADMIN", name: string) {
  const created = await createAccount({ displayName: `${tag} ${name}`, role });
  users.push(created);
  return created;
}

async function unit(
  name: string,
  province: string,
  members: [TestAccount, "LEAD" | "MEMBER"][],
  extra: Record<string, unknown> = {},
) {
  const db = adminDb();
  const { data } = await db
    .from("units")
    .insert({ name: `${tag} ${name}`, province, ...extra })
    .select("id")
    .single()
    .throwOnError();
  unitIds.push(data!.id);
  await db
    .from("unit_members")
    .insert(
      members.map(([member, role]) => ({
        unit_id: data!.id,
        user_id: member.id,
        role_in_unit: role,
        status: "APPROVED",
      })),
    )
    .throwOnError();
  return data!.id as string;
}

async function newContext(browser: Browser, who?: TestAccount) {
  const context = await browser.newContext({ ...test.info().project.use });
  contexts.push(context);
  if (who) await applySession(context, who);
  // ไม่ออกเน็ตจริงตอนกด "เริ่มเดินทางและนำทาง" (TF-76 เปิด Google Maps แท็บใหม่)
  await context.route("https://www.google.com/**", (route) => route.fulfill({ body: "maps" }));
  return context;
}

type Reported = { id: string; code: string; token: string; province: string };

/** เคสจาก API จริง ที่จุดใกล้ๆ จุดกลางของจังหวัด (สุ่มเลื่อนไม่เกิน ~300 ม. ไม่ให้เคสคนละ test อยู่ใน 50 ม.) */
async function reportCase(point: Point, landmark: string, near?: Point): Promise<Reported> {
  const jitter = () => (Math.random() - 0.5) * 0.005;
  const at = near ?? { lat: point.lat + jitter(), lng: point.lng + jitter() };
  const sent = await createCaseViaApi(test.info().project.use.baseURL!, {
    ...at,
    landmark: `${tag} ${landmark}`,
  });
  const { data } = await adminDb()
    .from("cases")
    .select("id, province")
    .eq("case_code", sent.caseCode)
    .single()
    .throwOnError();
  caseIds.push(data!.id);
  await pinToAdminFirstPage(data!.id);
  return { id: data!.id, code: sent.caseCode, token: sent.trackingToken, province: data!.province };
}

/** เครื่องของผู้แจ้ง: จำเคสไว้แบบเดียวกับที่ฟอร์มเก็บหลังส่ง (แถบเคส + ปุ่มยืนยัน TF-58) */
async function reporterDevice(browser: Browser, item: Reported) {
  const { data: secret } = await adminDb()
    .rpc("confirmation_secret_for_case", { p_case_code: item.code })
    .throwOnError();
  const context = await newContext(browser);
  await context.addInitScript(
    ({ key, ref }) => {
      localStorage.setItem("namjaithai-onboarding-seen-v1", "true");
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify([ref]));
    },
    {
      key: CONFIRMATION_KEY,
      ref: { caseCode: item.code, trackingToken: item.token, confirmationToken: secret },
    },
  );
  return context.newPage();
}

/** กู้ภัยอีกหน่วยในจังหวัดเดียวกัน เปิดรายการเคสค้างไว้ (Realtime) */
async function openObserver(browser: Browser, province: string) {
  const observer = await account("RESCUER", "ผู้สังเกต");
  await unit(`หน่วยผู้สังเกต ${province}`, province, [[observer, "MEMBER"]]);
  const page = await (await newContext(browser, observer)).newPage();
  await page.goto("/rescue/cases");
  await expect(page.getByTestId("rescue-live-status")).toHaveAttribute(
    "data-live-mode",
    "realtime",
    { timeout: 15_000 },
  );
  return page;
}

/** แอดมินเปิด /admin/cases ไว้ดูว่าเคสยังอยู่ในคิว */
async function openAdmin(browser: Browser) {
  return (await newContext(browser, await account("ADMIN", "แอดมิน"))).newPage();
}

type Views = { reporter: Page; observer: Page; admin: Page; item: Reported };

/** ทั้ง 3 จุดเห็นสถานะเดียวกัน — ผู้แจ้ง reload (ดึงข้อมูลเองทุก 15–30 วิ) กู้ภัยต้องเปลี่ยนเองผ่าน Realtime */
async function expectSameStatus({ reporter, observer, admin, item }: Views, status: CaseStatus) {
  const card = observer.getByTestId("rescue-case-card").filter({ hasText: item.code });
  const open = OPEN.includes(status);
  // กู้ภัยอื่น: ไม่ reload — Realtime ต้องมาก่อนรอบดึงสำรอง 15 วิ
  // รอผู้แจ้งยืนยันไม่ใช่งานที่กู้ภัยคนอื่นต้องหยิบ จึงหายจากรายการเหมือนเคสที่ปิด (ดูหัวไฟล์)
  if (open && status !== "AWAITING_CONFIRMATION")
    await expect(card).toContainText(openCaseStatusLabel[status]!, { timeout: 10_000 });
  else await expect(card).toHaveCount(0, { timeout: 10_000 });
  if (status === "AWAITING_CONFIRMATION") {
    await admin.goto("/admin/cases");
    await expect(
      admin
        .getByRole("region", { name: "รายการเคส" })
        .getByRole("button", { name: new RegExp(item.code) }),
    ).toBeVisible();
  }

  await reporter.goto(`/track/${item.code}?t=${item.token}`);
  await expect(reporter.getByTestId("track-panel").getByRole("heading", { level: 1 })).toHaveText(
    reporterStatusView(status).title,
  );

  await reporter.goto("/");
  const bar = reporter.getByTestId("my-case-bar");
  if (!open) {
    await expect(bar).toHaveCount(0);
  } else if (status === "AWAITING_CONFIRMATION") {
    await expect(reporter.getByRole("region", { name: "ยืนยันการช่วยเหลือ" })).toBeVisible();
  } else {
    await expect(bar).toContainText(`เคสของคุณ ${item.code}`);
    await expect(bar).toContainText(
      CASE_BAR_TEXT_TH.caseBar.status[status as keyof typeof CASE_BAR_TEXT_TH.caseBar.status],
    );
  }
}

/** กู้ภัยที่ถือเคส: เริ่มเดินทาง → ถึงที่เกิดเหตุ → ช่วยเสร็จแล้ว จากหน้างานของฉัน เช็กทุกจุดทุกขั้น */
async function workUntilDone(rescue: Page, views: Views) {
  await rescue.goto("/rescue/my-tasks");
  const card = rescue.getByTestId("my-task-card").filter({ hasText: views.item.code });
  const [maps] = await Promise.all([
    rescue.waitForEvent("popup"),
    card.getByRole("link", { name: "เริ่มเดินทางและนำทาง" }).click(),
  ]);
  await maps.close();
  await expect(card.getByTestId("my-task-status")).toHaveText("กำลังเดินทาง");
  await expectSameStatus(views, "EN_ROUTE");

  await card.getByRole("button", { name: "ถึงที่เกิดเหตุ" }).click();
  await expect(card.getByTestId("my-task-status")).toHaveText("ถึงจุดเกิดเหตุ");
  await expectSameStatus(views, "ON_SITE");

  await card.getByRole("button", { name: "ช่วยเสร็จแล้ว" }).click();
  await card.getByRole("radio", { name: "ช่วยได้" }).check();
  await card.getByLabel("จำนวนคนที่ช่วยได้").fill("1");
  await card.getByRole("button", { name: "ยืนยัน ช่วยเสร็จแล้ว" }).click();
  await expect(card.getByTestId("my-task-status")).toHaveText("รอผู้แจ้งยืนยัน");
  await expectSameStatus(views, "AWAITING_CONFIRMATION");
  // คนถือยังเห็นในงานของฉันหลังโหลดใหม่
  await rescue.reload();
  await expect(card.getByTestId("my-task-status")).toHaveText("รอผู้แจ้งยืนยัน");
}

/** ผู้แจ้งกดยืนยันจากเครื่องที่ส่ง แล้วทุกจุดเห็นว่าปิดแล้ว */
async function reporterConfirms(views: Views) {
  await views.reporter.goto(`/track/${views.item.code}?t=${views.item.token}`);
  const confirm = views.reporter.getByRole("region", { name: "ยืนยันการช่วยเหลือ" });
  await confirm.getByRole("button", { name: "ฉันได้รับความช่วยเหลือแล้ว" }).click();
  await expect(confirm).toHaveCount(0);
  await expectSameStatus(views, "RESOLVED");
}

/** หัวหน้ามอบงานให้สมาชิกจากหน้ารายละเอียดเคส (TF-29) */
async function leadAssigns(lead: Page, item: Reported, unitId: string, member: TestAccount) {
  await lead.goto(`/rescue/cases/${item.id}`);
  const form = lead.getByRole("region", { name: "มอบหมายเคส" });
  await form.getByLabel("มอบหมายให้สมาชิกในหน่วย").selectOption(`${unitId}:${member.id}`);
  await form.getByRole("button", { name: "มอบหมายเคส", exact: true }).click();
  await expect(form.getByRole("status")).toHaveText("มอบหมายเคสแล้ว");
}

async function statusEvents(caseId: string) {
  const { data } = await adminDb()
    .from("case_events")
    .select("to_status")
    .eq("case_id", caseId)
    .not("to_status", "is", null)
    .order("created_at")
    .throwOnError();
  return data!.map((event) => event.to_status).filter((status) => status !== "NEW");
}

async function caseRow(caseId: string) {
  const { data } = await adminDb()
    .from("cases")
    .select("status, close_confirmation, assigned_unit_id, assigned_rescuer_id")
    .eq("id", caseId)
    .single()
    .throwOnError();
  return data!;
}

/** หน้า /admin/cases เรียงเก่าก่อนทีละ 50 — ตั้งเวลาสร้างให้เก่า เคสจะได้อยู่หน้าแรก (แบบ tf31) */
async function pinToAdminFirstPage(caseId: string) {
  await adminDb()
    .from("cases")
    // หลังเคสของ tf31 (2020-01-01/02) ที่เช็กว่าตัวเองอยู่ลำดับแรก แต่ก่อนเคสปีปัจจุบันของ test อื่น
    .update({ created_at: "2020-02-01T00:00:00Z" })
    .eq("id", caseId)
    .throwOnError();
}

async function openAdminCase(page: Page, code: string) {
  await page.goto("/admin/cases");
  const list = page.getByRole("region", { name: "รายการเคส" });
  await list.getByRole("button", { name: new RegExp(code) }).click();
  return page.getByRole("region", { name: "รายละเอียดเคส" });
}

test("A: ส่ง SOS จากฟอร์ม → หัวหน้ามอบงาน → กู้ภัยทำทีละขั้น → ผู้แจ้งยืนยัน ทุกหน้าจอเห็นตรงกัน", async ({
  page,
  browser,
}) => {
  // ผู้แจ้งส่งจากฟอร์มจริง 5 ขั้น (ฟอร์มเก็บเคสไว้ในเครื่องเองสำหรับแถบเคสและปุ่มยืนยัน)
  await page.addInitScript(() => localStorage.setItem("namjaithai-onboarding-seen-v1", "true"));
  await openFreshSosForm(page);
  await goToStep5(page);
  await page.getByPlaceholder("เช่น สมชาย ใจดี (หรือชื่อเล่น)").fill(`${tag} ผู้แจ้ง`);
  await page.getByPlaceholder("เช่น 0812345678 หรือ 081-234-5678").fill(randomPhone());
  await page.getByRole("checkbox", { name: /^ยินยอมให้ใช้ข้อมูลเพื่อ/ }).check();
  await page.getByRole("checkbox", { name: /^ยินยอมให้ใช้ข้อมูลสุขภาพ/ }).check();
  const submitted = page.waitForResponse(
    (res) => res.url().includes("/api/cases") && res.request().method() === "POST",
  );
  await page.getByTestId("step5-submit-button").click();
  const body = (await (await submitted).json()) as { caseCode: string; trackingToken: string };
  await expectSentCase(page, body.caseCode);
  const { data: created } = await adminDb()
    .from("cases")
    .select("id, province")
    .eq("case_code", body.caseCode)
    .single()
    .throwOnError();
  caseIds.push(created!.id);
  await pinToAdminFirstPage(created!.id);
  const item = {
    id: created!.id,
    code: body.caseCode,
    token: body.trackingToken,
    province: created!.province,
  };

  // หน่วยในจังหวัดของเคส: หัวหน้า + สมาชิก และกู้ภัยอีกหน่วยเปิดรายการค้างไว้
  const lead = await account("UNIT_LEAD", "หัวหน้า A");
  const member = await account("RESCUER", "สมาชิก A");
  const unitId = await unit(`หน่วย A ${item.province}`, item.province, [
    [lead, "LEAD"],
    [member, "MEMBER"],
  ]);
  const observer = await openObserver(browser, item.province);
  const views = { reporter: page, observer, admin: await openAdmin(browser), item };
  await expectSameStatus(views, "NEW");

  const leadPage = await (await newContext(browser, lead)).newPage();
  await leadAssigns(leadPage, item, unitId, member);
  await expectSameStatus(views, "ACCEPTED");

  const rescue = await (await newContext(browser, member)).newPage();
  await workUntilDone(rescue, views);
  await reporterConfirms(views);

  expect(await caseRow(item.id)).toEqual({
    status: "RESOLVED",
    close_confirmation: "REPORTER_CONFIRMED",
    assigned_unit_id: unitId,
    assigned_rescuer_id: member.id,
  });
  expect(await statusEvents(item.id)).toEqual([
    "ACCEPTED",
    "EN_ROUTE",
    "ON_SITE",
    "AWAITING_CONFIRMATION",
    "RESOLVED",
  ]);
});

test("B: แอดมินมอบเคสให้หน่วยต่างจังหวัด → หัวหน้าหน่วยนั้นมอบงาน → ทำจนผู้แจ้งยืนยัน", async ({
  browser,
}) => {
  const item = await reportCase(area.admin.point, "แอดมินมอบหมาย");
  expect(item.province).toBe(area.admin.province);
  const admin = await account("ADMIN", "แอดมิน B");
  const lead = await account("UNIT_LEAD", "หัวหน้า B");
  const member = await account("RESCUER", "สมาชิก B");
  const unitId = await unit("หน่วยต่างจังหวัด B", area.other, [
    [lead, "LEAD"],
    [member, "MEMBER"],
  ]);
  const adminPage = await (await newContext(browser, admin)).newPage();
  const views = {
    reporter: await reporterDevice(browser, item),
    observer: await openObserver(browser, item.province),
    admin: adminPage,
    item,
  };
  await expectSameStatus(views, "NEW");

  const detail = await openAdminCase(adminPage, item.code);
  await detail.getByLabel("เลือกหน่วย").selectOption(unitId);
  await detail.getByRole("button", { name: "มอบหมาย", exact: true }).click();
  await expect(adminPage.getByRole("status")).toContainText("บันทึกเรียบร้อย");
  // มอบให้หน่วยแล้วแต่ยังไม่มีคนรับ: สถานะยัง NEW ทุกจุด
  expect(await caseRow(item.id)).toMatchObject({ status: "NEW", assigned_unit_id: unitId });
  await expectSameStatus(views, "NEW");

  const leadPage = await (await newContext(browser, lead)).newPage();
  await leadAssigns(leadPage, item, unitId, member);
  await expectSameStatus(views, "ACCEPTED");

  await workUntilDone(await (await newContext(browser, member)).newPage(), views);
  await reporterConfirms(views);
  expect(await caseRow(item.id)).toEqual({
    status: "RESOLVED",
    close_confirmation: "REPORTER_CONFIRMED",
    assigned_unit_id: unitId,
    assigned_rescuer_id: member.id,
  });
});

test("C: หน่วย A รับแล้วส่งต่อ (TF-59) → หน่วย B รับต่อและทำจนผู้แจ้งยืนยัน", async ({
  browser,
}) => {
  const item = await reportCase(area.transfer.point, "ส่งต่อ");
  expect(item.province).toBe(area.transfer.province);
  const holder = await account("RESCUER", "ผู้ถือเคส C");
  const receiver = await account("RESCUER", "ผู้รับต่อ C");
  await unit("หน่วยต้นทาง C", item.province, [[holder, "MEMBER"]]);
  // หน่วยเรือตั้งพิกัดติดกับเคส จึงอยู่บนสุดของรายการหน่วยที่เลือกได้ (แบบ case-transfer)
  const { data: located } = await adminDb()
    .from("cases")
    .select("lat, lng")
    .eq("id", item.id)
    .single()
    .throwOnError();
  const targetName = `${tag} หน่วยเรือ C`;
  const targetId = await unit("หน่วยเรือ C", area.other, [[receiver, "MEMBER"]], {
    location: `SRID=4326;POINT(${located!.lng} ${located!.lat + 0.001})`,
  });
  await adminDb()
    .from("unit_capabilities")
    .insert({ unit_id: targetId, capability: "BOAT" })
    .throwOnError();
  const views = {
    reporter: await reporterDevice(browser, item),
    observer: await openObserver(browser, item.province),
    admin: await openAdmin(browser),
    item,
  };

  const holderPage = await (await newContext(browser, holder)).newPage();
  await holderPage.goto(`/rescue/cases/${item.id}`);
  await holderPage.getByRole("button", { name: "รับเคสนี้" }).click();
  await expect(holderPage.getByText("สถานะ: รับเคสแล้ว")).toBeVisible();
  await expectSameStatus(views, "ACCEPTED");

  const box = holderPage.getByRole("region", { name: "ส่งต่อเคส" });
  await box.getByRole("button", { name: "ส่งต่อให้หน่วยอื่น" }).click();
  const form = holderPage.getByRole("form", { name: "ขอส่งต่อเคส" });
  await form.getByRole("checkbox", { name: "เรือ" }).check();
  await form.getByLabel("เหตุผลที่ส่งต่อ (บังคับ)").fill("น้ำสูง ต้องใช้เรือ");
  await form.getByRole("button", { name: "ค้นหาหน่วยที่มีอุปกรณ์" }).click();
  await expect(form.getByRole("radio", { name: new RegExp(targetName) })).toBeChecked();
  await form.getByRole("button", { name: "ส่งคำขอส่งต่อ" }).click();
  await expect(box.getByRole("status")).toContainText("ส่งคำขอแล้ว");
  // ระหว่างรอ สถานะยัง ACCEPTED ทุกจุด และผู้แจ้งเห็นว่ากำลังส่งต่อ
  await expectSameStatus(views, "ACCEPTED");
  await views.reporter.goto(`/track/${item.code}?t=${item.token}`);
  await expect(views.reporter.getByTestId("transfer-pending")).toBeVisible();

  const receiverPage = await (await newContext(browser, receiver)).newPage();
  await receiverPage.goto("/rescue/my-tasks");
  const incoming = receiverPage
    .getByTestId("incoming-transfer-card")
    .filter({ hasText: item.code });
  await incoming.getByRole("button", { name: "รับเคสส่งต่อ" }).click();
  await expect(incoming).toHaveCount(0);
  await expectSameStatus(views, "ACCEPTED");
  await views.reporter.goto(`/track/${item.code}?t=${item.token}`);
  await expect(views.reporter.getByTestId("transfer-pending")).toHaveCount(0);
  await expect(views.reporter.getByText(targetName)).toBeVisible();

  await workUntilDone(receiverPage, views);
  await reporterConfirms(views);
  expect(await caseRow(item.id)).toEqual({
    status: "RESOLVED",
    close_confirmation: "REPORTER_CONFIRMED",
    assigned_unit_id: targetId,
    assigned_rescuer_id: receiver.id,
  });
  // รับเคส → ขอส่งต่อ → รับส่งต่อ ทั้งสามเหตุการณ์คงสถานะ ACCEPTED (TRANSFER_* บันทึก to_status เดิม)
  expect(await statusEvents(item.id)).toEqual([
    "ACCEPTED",
    "ACCEPTED",
    "ACCEPTED",
    "EN_ROUTE",
    "ON_SITE",
    "AWAITING_CONFIRMATION",
    "RESOLVED",
  ]);
});

test("D: ปิดตอนกู้ภัยถือเคสอยู่ — ผู้แจ้งปลอดภัยแล้ว / แอดมินติดต่อไม่ได้ / แอดมินรวมเคสซ้ำ", async ({
  browser,
}) => {
  const rescuer = await account("RESCUER", "กู้ภัย D");
  const admin = await account("ADMIN", "แอดมิน D");
  await unit("หน่วย D", area.closing.province, [[rescuer, "MEMBER"]]);
  const observer = await openObserver(browser, area.closing.province);
  const rescue = await (await newContext(browser, rescuer)).newPage();
  const adminPage = await (await newContext(browser, admin)).newPage();

  /** กู้ภัยรับเคสแล้วกดเริ่มเดินทาง — งานอยู่ในงานของฉัน */
  async function heldCase(item: Reported, views: Views) {
    await rescue.goto(`/rescue/cases/${item.id}`);
    await rescue.getByRole("button", { name: "รับเคสนี้" }).click();
    await expect(rescue.getByText("สถานะ: รับเคสแล้ว")).toBeVisible();
    await rescue.goto("/rescue/my-tasks");
    const card = rescue.getByTestId("my-task-card").filter({ hasText: item.code });
    const [maps] = await Promise.all([
      rescue.waitForEvent("popup"),
      card.getByRole("link", { name: "เริ่มเดินทางและนำทาง" }).click(),
    ]);
    await maps.close();
    await expectSameStatus(views, "EN_ROUTE");
    return card;
  }

  // 1) ผู้แจ้งกด "ปลอดภัยแล้ว" ระหว่างทีมกำลังเดินทาง → CANCELLED
  const safe = await reportCase(area.closing.point, "ปลอดภัยแล้ว");
  const phone = (
    await adminDb()
      .from("case_contacts")
      .select("phone")
      .eq("case_id", safe.id)
      .single()
      .throwOnError()
  ).data!.phone as string;
  const safeViews = {
    reporter: await reporterDevice(browser, safe),
    observer,
    admin: adminPage,
    item: safe,
  };
  const safeCard = await heldCase(safe, safeViews);
  await safeViews.reporter.goto(`/track/${safe.code}?t=${safe.token}`);
  await safeViews.reporter.getByRole("button", { name: "ปลอดภัยแล้ว", exact: true }).click();
  await safeViews.reporter.getByLabel("เบอร์โทรที่ใช้แจ้งเคส", { exact: true }).fill(phone);
  await safeViews.reporter.getByRole("button", { name: "ยืนยันเบอร์โทร", exact: true }).click();
  await safeViews.reporter.getByRole("button", { name: "ยืนยัน ปลอดภัยแล้ว", exact: true }).click();
  await expect(safeViews.reporter.getByRole("heading", { name: "ยกเลิกคำขอแล้ว" })).toBeVisible();
  await expect(safeCard).toHaveCount(0, { timeout: 25_000 });
  await expectSameStatus(safeViews, "CANCELLED");

  // 2) แอดมินปิด "ติดต่อไม่ได้" ระหว่างทีมกำลังเดินทาง → UNREACHABLE
  const unreachable = await reportCase(area.closing.point, "ติดต่อไม่ได้");
  const unreachableViews = {
    reporter: await reporterDevice(browser, unreachable),
    observer,
    admin: adminPage,
    item: unreachable,
  };
  const unreachableCard = await heldCase(unreachable, unreachableViews);
  const detail = await openAdminCase(adminPage, unreachable.code);
  await detail.getByLabel(/เหตุผล/).fill("โทรไม่ติดหลายครั้ง");
  adminPage.once("dialog", (dialog) => dialog.accept());
  await detail.getByRole("button", { name: "ปิดเคส" }).click();
  await expect(adminPage.getByRole("status")).toContainText("บันทึกเรียบร้อย");
  await expect(unreachableCard).toHaveCount(0, { timeout: 25_000 });
  await expectSameStatus(unreachableViews, "UNREACHABLE");

  // 3) เคสซ้ำในระยะ 50 ม. ที่กู้ภัยถืออยู่ → แอดมินรวมเข้าเคสหลัก → DUPLICATE
  const primary = await reportCase(area.closing.point, "เคสหลัก");
  const { data: primaryAt } = await adminDb()
    .from("cases")
    .select("lat, lng")
    .eq("id", primary.id)
    .single()
    .throwOnError();
  const duplicate = await reportCase(area.closing.point, "เคสซ้ำ", {
    lat: primaryAt!.lat + 0.0001,
    lng: primaryAt!.lng,
  });
  const duplicateViews = {
    reporter: await reporterDevice(browser, duplicate),
    observer,
    admin: adminPage,
    item: duplicate,
  };
  const duplicateCard = await heldCase(duplicate, duplicateViews);
  const duplicateDetail = await openAdminCase(adminPage, duplicate.code);
  adminPage.once("dialog", (dialog) => dialog.accept());
  await duplicateDetail
    .locator("div")
    .filter({ hasText: primary.code })
    .getByRole("button", { name: "เลือกเป็นเคสหลัก" })
    .first()
    .click();
  await expect(adminPage.getByRole("status")).toContainText("บันทึกเรียบร้อย");
  await expect(duplicateCard).toHaveCount(0, { timeout: 25_000 });
  await expectSameStatus(duplicateViews, "DUPLICATE");

  for (const [item, status] of [
    [safe, "CANCELLED"],
    [unreachable, "UNREACHABLE"],
    [duplicate, "DUPLICATE"],
  ] as const)
    expect(await caseRow(item.id)).toMatchObject({ status, assigned_rescuer_id: rescuer.id });
  // เคสหลักยังเปิดอยู่ และไม่มีคนถือ
  expect(await caseRow(primary.id)).toMatchObject({ status: "NEW", assigned_rescuer_id: null });
});

test("E: ผู้แจ้งไม่ยืนยันเกิน 24 ชม. → เข้าคิวหัวหน้า → หัวหน้าปิดแบบไม่ได้รับการยืนยัน", async ({
  browser,
}) => {
  const item = await reportCase(area.overdue.point, "ไม่ยืนยัน");
  expect(item.province).toBe(area.overdue.province);
  const lead = await account("UNIT_LEAD", "หัวหน้า E");
  const member = await account("RESCUER", "สมาชิก E");
  const unitId = await unit("หน่วย E", item.province, [
    [lead, "LEAD"],
    [member, "MEMBER"],
  ]);
  const views = {
    reporter: await reporterDevice(browser, item),
    observer: await openObserver(browser, item.province),
    admin: await openAdmin(browser),
    item,
  };
  const leadPage = await (await newContext(browser, lead)).newPage();
  const rescue = await (await newContext(browser, member)).newPage();
  await leadAssigns(leadPage, item, unitId, member);
  await expectSameStatus(views, "ACCEPTED");
  await workUntilDone(rescue, views);

  // ผู้แจ้งกด "ยังไม่ได้รับ" → เคสกลับเป็น NEW และกลับมาในรายการของกู้ภัยอื่นผ่าน Realtime
  await views.reporter.goto(`/track/${item.code}?t=${item.token}`);
  const confirm = views.reporter.getByRole("region", { name: "ยืนยันการช่วยเหลือ" });
  await confirm.getByRole("button", { name: "ยังไม่ได้รับ" }).click();
  await expect(confirm).toHaveCount(0);
  await expectSameStatus(views, "NEW");

  // หัวหน้ามอบงานอีกรอบ ทีมกลับไปช่วยจนกดช่วยเสร็จแล้ว แต่รอบนี้ผู้แจ้งเงียบ
  await leadAssigns(leadPage, item, unitId, member);
  await expectSameStatus(views, "ACCEPTED");
  await workUntilDone(rescue, views);

  // ไม่มีปิดอัตโนมัติ (TF-58): จำลองว่าผ่านไป 25 ชม. แล้วผู้แจ้งยังไม่กดอะไร
  await adminDb()
    .from("cases")
    .update({ last_status_updated_at: new Date(Date.now() - 25 * 3600_000).toISOString() })
    .eq("id", item.id)
    .throwOnError();
  await leadPage.goto("/unit");
  const queue = leadPage.getByRole("region", { name: "คิวยืนยันเคส" });
  const rows = queue.getByRole("listitem").filter({ hasText: item.code });
  const overdue = rows.filter({ hasText: "รอผู้แจ้งยืนยันเกิน 24 ชั่วโมง" });
  const notReceived = rows.filter({ hasText: "ผู้แจ้งระบุว่ายังไม่ได้รับความช่วยเหลือ" });
  await expect(overdue).toHaveCount(1);
  await expect(notReceived).toHaveCount(1);
  leadPage.once("dialog", (dialog) => dialog.accept());
  await overdue.getByRole("button", { name: "ปิดโดยไม่ได้รับการยืนยัน" }).click();
  await expect(overdue).toHaveCount(0);
  await expectSameStatus(views, "RESOLVED");

  // แจ้งเตือน "ยังไม่ได้รับ" ค้างจนหัวหน้ากดรับทราบเอง แม้เคสปิดแล้ว (ดูหัวไฟล์)
  await expect(notReceived).toHaveCount(1);
  await notReceived.getByRole("button", { name: "รับทราบ" }).click();
  await expect(rows).toHaveCount(0);

  expect(await caseRow(item.id)).toEqual({
    status: "RESOLVED",
    close_confirmation: "LEAD_UNCONFIRMED",
    assigned_unit_id: unitId,
    assigned_rescuer_id: member.id,
  });
});
