import { expect, test, type Page } from "@playwright/test";
import { adminDb, closeTestCases, stepTestCase } from "./helpers/db";
import { clientOf, createAccount, type TestAccount } from "./helpers/accounts";

/**
 * TF-104 กล่อง "ได้รับความช่วยเหลือแล้วหรือยัง?" (TF-58) ขึ้นบนสุดของหน้า แต่ผู้แจ้งเลื่อนลงไปดูด้านล่างอยู่
 * - กู้ภัยกด "ช่วยเสร็จแล้ว" ขณะผู้แจ้งเปิดหน้าอยู่ → จอเลื่อนมาที่กล่องเอง 1 ครั้ง โฟกัสอยู่ที่หัวข้อกล่อง
 *   และมีข้อความให้โปรแกรมอ่านหน้าจอ (aria-live)
 * - รีเฟรช/ดึงข้อมูลรอบถัดไปไม่เลื่อนซ้ำ · เปิดหน้ามาตอนรอยืนยันอยู่แล้ว กล่องอยู่บนสุดตามปกติ
 * - แถบเคสของฉันบนหน้าแรกทำแบบเดียวกัน · หน้าแรกที่เครื่องไม่มีเคสไม่โหลดโค้ดแถบเคส (ไม่หนักขึ้น)
 *   (ขนาดหน้าแรกตอนมีเคสวัดใน e2e/pwa.spec.ts › TF-86)
 * ทดสอบบนจอมือถือ 375px เท่านั้น — ปัญหาเกิดบนมือถือที่หน้ายาวกว่าจอ
 */
test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

const PROVINCE = "ลพบุรี";
const STORAGE_KEY = "namjaithai:confirmation-cases";
const HEADING = "ได้รับความช่วยเหลือแล้วหรือยัง?";

let rescuer: TestAccount | undefined;
let unitId: string | undefined;
const caseIds: string[] = [];

type OnSiteCase = { id: string; code: string; trackingToken: string; confirmationToken: string };

test.beforeEach(async ({}, info) => {
  test.skip(info.project.name !== "mobile", "TF-104 เป็นปัญหาบนจอมือถือ");
});

test.beforeAll(async ({}, info) => {
  if (info.project.name !== "mobile") return;
  const db = adminDb();
  const tag = `TF104${crypto.randomUUID().slice(0, 6)}`;
  rescuer = await createAccount({ displayName: `${tag} กู้ภัย`, role: "RESCUER" });
  const { data: unit } = await db
    .from("units")
    .insert({ name: `${tag} หน่วย`, province: PROVINCE })
    .select("id")
    .single()
    .throwOnError();
  unitId = unit!.id;
  await db
    .from("unit_members")
    .insert({ unit_id: unitId, user_id: rescuer.id, role_in_unit: "MEMBER", status: "APPROVED" })
    .throwOnError();
});

test.afterAll(async () => {
  const db = adminDb();
  if (caseIds.length) await closeTestCases(caseIds);
  if (unitId) await db.from("units").update({ is_active: false }).eq("id", unitId);
  if (rescuer) await db.from("users").update({ status: "SUSPENDED" }).eq("id", rescuer.id);
});

/** เคสที่กู้ภัยรับแล้วและถึงที่เกิดเหตุ (ON_SITE) — ขั้นถัดไปคือกด "ช่วยเสร็จแล้ว" */
async function onSiteCase(): Promise<OnSiteCase> {
  const db = adminDb();
  const code = `FL-2612-${Math.floor(Math.random() * 8_000_000) + 1_000_000}`;
  const { data } = await db
    .from("cases")
    .insert({
      case_code: code,
      urgency: "YELLOW",
      lat: 14.8 + Math.random() / 100,
      lng: 100.6 + Math.random() / 100,
      province: PROVINCE,
      landmark: "TF104 หน้าวัด",
      incident_type: "FLOOD",
    })
    .select("id, version, tracking_token")
    .single()
    .throwOnError();
  caseIds.push(data!.id);
  const accepted = await clientOf(rescuer!).rpc("accept_case", {
    p_case_id: data!.id,
    p_expected_version: data!.version,
  });
  expect(accepted.error).toBeNull();
  await stepTestCase(code, ["EN_ROUTE", "ON_SITE"]);
  const secret = await db.rpc("confirmation_secret_for_case", { p_case_code: code });
  if (secret.error || !secret.data) throw new Error("missing confirmation token");
  return {
    id: data!.id,
    code,
    trackingToken: data!.tracking_token,
    confirmationToken: secret.data as string,
  };
}

/** กู้ภัยกด "ช่วยเสร็จแล้ว" (RPC เดียวกับปุ่มในหน้างานของฉัน) */
async function rescuerCompletes(item: OnSiteCase) {
  const { data } = await adminDb()
    .from("cases")
    .select("version")
    .eq("id", item.id)
    .single()
    .throwOnError();
  const { error } = await clientOf(rescuer!).rpc("advance_case_status", {
    p_case_id: item.id,
    p_expected_version: data!.version,
    p_to_status: "AWAITING_CONFIRMATION",
    p_note: null,
    p_outcome: "HELPED",
    p_people_helped: 1,
  });
  expect(error).toBeNull();
}

async function rememberOnDevice(page: Page, item: OnSiteCase) {
  await page.addInitScript(
    ({ key, ref }) => {
      localStorage.setItem("namjaithai-onboarding-seen-v1", "true");
      localStorage.setItem(key, JSON.stringify([ref]));
    },
    {
      key: STORAGE_KEY,
      ref: {
        caseCode: item.code,
        trackingToken: item.trackingToken,
        confirmationToken: item.confirmationToken,
        lastStatus: "ON_SITE",
      },
    },
  );
}

async function scrollToBottom(page: Page): Promise<number> {
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }),
  );
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  return page.evaluate(() => window.scrollY);
}

test("หน้าติดตามเคส: เลื่อนลงล่างสุด กู้ภัยกดช่วยเสร็จ → กล่องยืนยันอยู่ในจอเองและได้โฟกัส · รีเฟรชไม่เลื่อนซ้ำ", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const item = await onSiteCase();
  await rememberOnDevice(page, item);
  await page.goto(`/track/${item.code}?t=${item.trackingToken}`);
  await expect(page.getByTestId("track-panel")).toContainText("ทีมถึงแล้ว");
  const prompt = page.getByRole("region", { name: "ยืนยันการช่วยเหลือ" });
  await expect(prompt).toHaveCount(0);

  await scrollToBottom(page);
  await rescuerCompletes(item);

  // ไม่เลื่อนจอเอง — หน้ารู้สถานะใหม่จากการดึงข้อมูลรอบถัดไป (ทุก 20 วินาที)
  await expect(prompt).toBeInViewport({ ratio: 1, timeout: 35_000 });
  await expect(prompt.getByRole("heading", { name: HEADING })).toBeFocused();
  await expect(page.getByTestId("case-bar-announcer")).toContainText(
    "ทีมแจ้งว่าช่วยเสร็จแล้ว กรุณายืนยัน",
  );
  // หัวกล่องไม่ถูกแถบบนสุดที่ติดจอบัง
  // TF-108: กล่องเลื่อนแบบนุ่ม toBeInViewport ผ่านตั้งแต่กล่องเข้าจอครบระหว่างทาง — รอจนกล่องไปถึงที่ ไม่วัดค่ากลางทาง
  const headerBottom = await page
    .locator("header.sticky")
    .evaluate((el) => el.getBoundingClientRect().bottom);
  await expect
    .poll(() => prompt.evaluate((el) => el.getBoundingClientRect().top))
    .toBeGreaterThanOrEqual(headerBottom);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();

  // เปิดหน้าใหม่ตอนรอยืนยันอยู่แล้ว: กล่องอยู่บนสุดตามปกติ · ดึงข้อมูลรอบถัดไปไม่เลื่อนจอ
  await page.reload();
  await expect(prompt).toBeVisible();
  // TF-108: กล่องยืนยันขึ้นก่อนข้อมูลเคสมาครบ (หน้ายังสั้น) — รอแผงสถานะก่อน ไม่งั้นเลื่อนได้ไม่ถึงล่างสุดจริง
  await expect(page.getByTestId("track-panel")).toContainText("ทีมแจ้งว่าช่วยเหลือเสร็จแล้ว");
  const bottom = await scrollToBottom(page);
  const nextPoll = page.waitForResponse((res) => res.url().includes(`/api/track/${item.code}?`), {
    timeout: 30_000,
  });
  await nextPoll;
  // ให้หน้าวาดผลของรอบนั้นก่อนวัด (รอเงื่อนไข ไม่ใช่เวลาตายตัว)
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(null))));
  expect(await page.evaluate(() => window.scrollY)).toBe(bottom);
  await expect(prompt).not.toBeInViewport();
});

test("แถบเคสของฉันบนหน้าแรก: เลื่อนลงล่างสุด กู้ภัยกดช่วยเสร็จ → กล่องยืนยันอยู่ในจอเอง", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const item = await onSiteCase();
  await rememberOnDevice(page, item);
  await page.goto("/");
  const bar = page.getByTestId("my-case-bar");
  await expect(bar).toContainText(item.code);
  await expect(bar).toContainText("ทีมถึงแล้ว");

  await scrollToBottom(page);
  await rescuerCompletes(item);

  const prompt = page.getByRole("region", { name: "ยืนยันการช่วยเหลือ" });
  await expect(prompt).toBeInViewport({ ratio: 1, timeout: 35_000 });
  await expect(prompt.getByRole("heading", { name: HEADING })).toBeFocused();
  await expect(page.getByTestId("case-bar-announcer")).toContainText(
    "ทีมแจ้งว่าช่วยเสร็จแล้ว กรุณายืนยัน",
  );
});

test("/en: กล่องยืนยันเลื่อนมาเองเหมือนหน้าไทย และหน้าแรกที่ไม่มีเคสไม่โหลดแถบเคส", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const item = await onSiteCase();
  await rememberOnDevice(page, item);
  await page.goto(`/en/track/${item.code}?t=${item.trackingToken}`);
  await expect(page.getByTestId("track-panel")).toBeVisible();
  await scrollToBottom(page);
  await rescuerCompletes(item);
  const prompt = page.getByRole("region", { name: "Confirm that you received help" });
  await expect(prompt).toBeInViewport({ ratio: 1, timeout: 35_000 });
  await expect(prompt.getByRole("heading", { name: "Have you received help?" })).toBeFocused();
  await expect(page.getByTestId("case-bar-announcer")).toContainText(
    "The team says they have finished helping",
  );

  // หน้าแรกของเครื่องที่ไม่เคยส่ง SOS: แถบเคส (และโค้ด TF-104 ที่อยู่ในนั้น) ไม่ถูกโหลด
  const fresh = await page
    .context()
    .browser()!
    .newPage({ viewport: { width: 375, height: 667 } });
  await fresh.addInitScript(() => localStorage.setItem("namjaithai-onboarding-seen-v1", "true"));
  await fresh.goto(new URL("/", page.url()).toString());
  await expect(fresh.getByRole("link", { name: /ไม่ต้องสมัคร/ })).toBeVisible();
  await expect(fresh.getByTestId("case-bar-announcer")).toHaveCount(0);
  await fresh.close();
});
