import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { applySession, createAccount, type TestAccount } from "./helpers/accounts";
import { adminDb, closeTestCases, createCaseViaApi } from "./helpers/db";

/**
 * TF-102: แจ้งเคสใหม่แล้วกู้ภัย/หัวหน้าไม่เห็นใน /rescue/cases
 * สาเหตุ: ตัวกรอง "แสดงเฉพาะเหตุที่หน่วยช่วยได้" เปิดเป็นค่าเริ่มต้นทุกครั้งที่โหลดหน้า
 * ตอนนี้แจ้งได้แค่น้ำท่วม (ต้องใช้ เรือ/กู้ภัยทางน้ำ/อพยพ) หน่วยที่ไม่มี 3 อย่างนี้จึงไม่เห็นเคสใหม่เลย
 * และไม่มีปุ่มล้าง ติ๊กออกแล้ว reload/ไปแผนที่ก็เด้งกลับ
 *
 * แก้แล้ว: ปิดเป็นค่าเริ่มต้น · จำค่าในเครื่อง (รายการกับแผนที่ใช้ค่าเดียวกัน) · ปุ่ม "แสดงทั้งหมด" / "ล้างตัวกรอง"
 * · บอกจังหวัดของหน่วย เพราะกู้ภัยเห็นเฉพาะเคสในจังหวัดของหน่วย (RLS) แม้ให้ตำแหน่งและเลือกรัศมี "ทั้งหมด"
 *
 * จังหวัดของไฟล์นี้เอง (ไม่มีไฟล์อื่นใช้): หน่วย/เคส + เคสต่างจังหวัด
 */
test.describe.configure({ mode: "serial" });

const AREAS = {
  desktop: {
    home: { province: "แม่ฮ่องสอน", lat: 19.302, lng: 97.9654 },
    other: { province: "ยโสธร", lat: 15.7924, lng: 104.1453 },
  },
  mobile: {
    home: { province: "อำนาจเจริญ", lat: 15.8657, lng: 104.6258 },
    other: { province: "มุกดาหาร", lat: 16.5425, lng: 104.7235 },
  },
} as const;
const OPEN = ["NEW", "ACCEPTED", "EN_ROUTE", "ON_SITE", "AWAITING_CONFIRMATION"];
const FILTER = "แสดงเฉพาะเหตุที่หน่วยช่วยได้";

let area: (typeof AREAS)[keyof typeof AREAS];
let tag: string;
let rescuer: TestAccount;
let unitId: string;
let homeCode: string;
let otherCode: string;
const caseIds: string[] = [];

test.beforeAll(async ({}, testInfo) => {
  area = AREAS[testInfo.project.name as keyof typeof AREAS];
  tag = `TF102${testInfo.project.name[0]}${crypto.randomUUID().slice(0, 6)}`;
  const db = adminDb();
  // เคสค้างจากรอบที่หยุดกลางคัน: ปิดทั้งสองจังหวัดของไฟล์นี้
  const { data: leftovers } = await db
    .from("cases")
    .select("id")
    .in("province", [area.home.province, area.other.province])
    .eq("is_demo", false)
    .in("status", OPEN)
    .throwOnError();
  await closeTestCases((leftovers ?? []).map((row) => row.id));

  rescuer = await createAccount({ displayName: `${tag} กู้ภัย`, role: "RESCUER" });
  const { data: unit } = await db
    .from("units")
    .insert({ name: `${tag} หน่วยไม่มีเรือ`, province: area.home.province })
    .select("id")
    .single()
    .throwOnError();
  unitId = unit!.id;
  await db
    .from("unit_members")
    .insert({ unit_id: unitId, user_id: rescuer.id, role_in_unit: "MEMBER", status: "APPROVED" })
    .throwOnError();
  // มีความสามารถ แต่ไม่ใช่เรือ/กู้ภัยทางน้ำ/อพยพ → ตัวกรองจะซ่อนเคสน้ำท่วม
  await db.from("unit_capabilities").insert({ unit_id: unitId, capability: "EMS" }).throwOnError();

  homeCode = await report(area.home, "จังหวัดของหน่วย", testInfo.project.use.baseURL!);
  otherCode = await report(area.other, "ต่างจังหวัด", testInfo.project.use.baseURL!);
});

test.afterAll(async () => {
  const db = adminDb();
  await closeTestCases(caseIds);
  if (unitId) await db.from("units").update({ is_active: false }).eq("id", unitId);
  if (rescuer) await db.from("users").update({ status: "SUSPENDED" }).eq("id", rescuer.id);
});

async function report(
  point: { province: string; lat: number; lng: number },
  label: string,
  baseURL: string,
) {
  const jitter = () => (Math.random() - 0.5) * 0.004;
  const sent = await createCaseViaApi(baseURL, {
    lat: point.lat + jitter(),
    lng: point.lng + jitter(),
    landmark: `${tag} ${label}`,
  });
  const { data } = await adminDb()
    .from("cases")
    .select("id, province, incident_type")
    .eq("case_code", sent.caseCode)
    .single()
    .throwOnError();
  caseIds.push(data!.id);
  expect(data).toMatchObject({ province: point.province, incident_type: "FLOOD" });
  return sent.caseCode;
}

async function openAs(
  context: BrowserContext,
  page: Page,
  at: { lat: number; lng: number },
  path: string,
) {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: at.lat, longitude: at.lng, accuracy: 20 });
  await applySession(context, rescuer);
  await page.goto(path);
}

const card = (page: Page, code: string) =>
  page.getByTestId("rescue-case-card").filter({ hasText: code });

test("ค่าเริ่มต้นไม่ซ่อนเคส: หน่วยไม่มีเรือเห็นเคสน้ำท่วมทันที และหน้าจอบอกว่าเห็นเฉพาะจังหวัดของหน่วย", async ({
  page,
  context,
}) => {
  // ยืนอยู่ข้างเคสต่างจังหวัด: เคสนั้นไม่ขึ้นเพราะการออกแบบ (RLS) และหน้าจอบอกเหตุผล
  await openAs(context, page, area.other, "/rescue/cases");
  await expect(card(page, homeCode)).toBeVisible();
  await expect(page.getByLabel(FILTER)).not.toBeChecked();
  await expect(page.getByTestId("case-count")).not.toContainText("ซ่อน");
  await expect(page.getByRole("button", { name: "ล้างตัวกรอง" })).toHaveCount(0);
  await expect(page.getByTestId("unit-scope")).toHaveText(
    `เห็นเคสในจังหวัดของหน่วย: ${area.home.province} และเคสที่หน่วยรับอยู่`,
  );
  await expect(card(page, otherCode)).toHaveCount(0);

  await page.goto("/rescue/map");
  await expect(page.getByTestId("rescue-map-container")).toHaveAttribute("data-active-pins", "1");
  await expect(page.getByLabel(FILTER)).not.toBeChecked();
  await expect(page.getByTestId("unit-scope")).toContainText(area.home.province);
});

test("เปิดตัวกรองแล้วจำค่า: reload และไปแผนที่ยังเปิดอยู่ · ซ่อนแล้วบอกเหตุผลพร้อมปุ่มแสดงทั้งหมด", async ({
  page,
  context,
}) => {
  await openAs(context, page, area.home, "/rescue/cases");
  await expect(card(page, homeCode)).toBeVisible();
  await page.getByLabel(FILTER).check();
  await expect(card(page, homeCode)).toHaveCount(0);
  await expect(page.getByTestId("case-count")).toContainText("ซ่อน 1 เคสที่หน่วยอาจช่วยไม่ได้");
  await expect(page.getByTestId("case-list-empty")).toContainText("ถูกซ่อน");

  await page.reload();
  await expect(page.getByLabel(FILTER)).toBeChecked();
  await expect(card(page, homeCode)).toHaveCount(0);

  await page.goto("/rescue/map");
  await expect(page.getByLabel(FILTER)).toBeChecked();
  await expect(page.getByTestId("rescue-map-container")).toHaveAttribute("data-active-pins", "0");
  await expect(page.getByTestId("capability-hidden")).toHaveText("ซ่อน 1 เคสที่หน่วยอาจช่วยไม่ได้");
  await page.getByRole("button", { name: "แสดงทั้งหมด" }).click();
  await expect(page.getByLabel(FILTER)).not.toBeChecked();
  await expect(page.getByTestId("rescue-map-container")).toHaveAttribute("data-active-pins", "1");

  // ปิดจากแผนที่ → รายการก็ปิดด้วย
  await page.goto("/rescue/cases");
  await expect(card(page, homeCode)).toBeVisible();
  await expect(page.getByLabel(FILTER)).not.toBeChecked();

  // เปิดอีกครั้ง แล้วกด "แสดงทั้งหมด" บนรายการ
  await page.getByLabel(FILTER).check();
  await expect(card(page, homeCode)).toHaveCount(0);
  await page.getByRole("button", { name: "แสดงทั้งหมด" }).click();
  await expect(card(page, homeCode)).toBeVisible();
  await expect(page.getByLabel(FILTER)).not.toBeChecked();
});

test("ล้างตัวกรอง: รายการล้างรัศมี+ความสามารถ · แผนที่ล้างสี สถานะ ประเภทเหตุ รัศมี และความสามารถ", async ({
  page,
  context,
}) => {
  await openAs(context, page, area.home, "/rescue/cases");
  await expect(card(page, homeCode)).toBeVisible();
  const radius = page.getByLabel("รัศมีจากตำแหน่งของคุณ");
  await radius.selectOption("5000");
  await page.getByLabel(FILTER).check();
  await expect(card(page, homeCode)).toHaveCount(0);
  await page.getByRole("button", { name: "ล้างตัวกรอง" }).click();
  await expect(card(page, homeCode)).toBeVisible();
  await expect(radius).toHaveValue("");
  await expect(page.getByLabel(FILTER)).not.toBeChecked();
  await expect(page.getByRole("button", { name: "ล้างตัวกรอง" })).toHaveCount(0);

  await page.goto("/rescue/map");
  const pins = page.getByTestId("rescue-map-container");
  await expect(pins).toHaveAttribute("data-active-pins", "1");
  await page
    .getByRole("group", { name: "กรองความเร่งด่วน" })
    .getByRole("button", { name: /วิกฤต/ })
    .click();
  await page.getByLabel("ตัวกรองสถานะ").selectOption("ACCEPTED");
  await page.getByLabel("ตัวกรองประเภทเหตุ").selectOption("FIRE");
  await page.getByLabel("ตัวกรองรัศมี").selectOption("5000");
  await page.getByLabel(FILTER).check();
  await expect(pins).toHaveAttribute("data-active-pins", "0");

  await page.getByRole("button", { name: "ล้างตัวกรอง" }).click();
  await expect(pins).toHaveAttribute("data-active-pins", "1");
  await expect(
    page.getByRole("group", { name: "กรองความเร่งด่วน" }).getByRole("button", { name: /ทั้งหมด/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("ตัวกรองสถานะ")).toHaveValue("ALL");
  await expect(page.getByLabel("ตัวกรองประเภทเหตุ")).toHaveValue("ALL");
  await expect(page.getByLabel("ตัวกรองรัศมี")).toHaveValue("");
  await expect(page.getByLabel(FILTER)).not.toBeChecked();
  await expect(page.getByRole("button", { name: "ล้างตัวกรอง" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
