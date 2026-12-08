import { expect, test, type BrowserContext } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { applySession, createAccount, type TestAccount } from "./helpers/accounts";
import { adminDb, closeTestCases, createCaseViaApi } from "./helpers/db";

/**
 * TF-76 กู้ภัยกด "เริ่มเดินทางและนำทาง" ครั้งเดียว:
 * สถานะ ACCEPTED → EN_ROUTE + เปิด Google Maps (แท็บใหม่จากลิงก์ <a>) + เปิดโหมดปฏิบัติงาน (TF-28)
 * ผู้แจ้งเห็น "กำลังมา" · หลังเริ่มเดินทางแล้วปุ่มนำทางเปิดแผนที่อย่างเดียว
 * แต่ละ test มีกู้ภัย/หน่วย/เคสของตัวเอง (รันขนานกันได้ และกู้ภัยถือเคสได้ไม่เกิน 2 เคส)
 */
const SWITCH = "แชร์ตำแหน่ง (โหมดปฏิบัติงาน)";
const caseIds: string[] = [];
const unitIds: string[] = [];
const rescuers: TestAccount[] = [];

function clientOf(account: TestAccount) {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { cookies: { getAll: () => account.cookies, setAll: () => undefined } },
  );
}

/** เคสจริงจาก /api/cases ที่กู้ภัยคนใหม่รับไว้แล้ว (ACCEPTED) */
async function acceptedCase(baseURL: string, label: string) {
  const tag = `TF76${label}${crypto.randomUUID().slice(0, 6)}`;
  const created = await createCaseViaApi(baseURL);
  const { data: item } = await adminDb()
    .from("cases")
    .select("id, province, lat, lng, version")
    .eq("case_code", created.caseCode)
    .single()
    .throwOnError();
  caseIds.push(item!.id);
  const rescuer = await createAccount({ displayName: `${tag} กู้ภัย`, role: "RESCUER" });
  rescuers.push(rescuer);
  const { data: unit } = await adminDb()
    .from("units")
    .insert({ name: `${tag} หน่วย`, province: item!.province })
    .select("id")
    .single()
    .throwOnError();
  unitIds.push(unit!.id);
  await adminDb()
    .from("unit_members")
    .insert({ unit_id: unit!.id, user_id: rescuer.id, role_in_unit: "MEMBER", status: "APPROVED" })
    .throwOnError();
  const { data: accepted, error } = await clientOf(rescuer).rpc("accept_case", {
    p_case_id: item!.id,
    p_expected_version: item!.version,
  });
  expect(error).toBeNull();
  expect(accepted.status).toBe("ACCEPTED");
  return {
    ...created,
    id: item!.id as string,
    lat: item!.lat as number,
    lng: item!.lng as number,
    rescuer,
    mapsUrl: `https://www.google.com/maps/dir/?api=1&destination=${item!.lat},${item!.lng}`,
  };
}

async function caseRow(id: string) {
  const { data } = await adminDb()
    .from("cases")
    .select("status, version")
    .eq("id", id)
    .single()
    .throwOnError();
  return data as { status: string; version: number };
}

/** แท็บแผนที่ไม่ต้องออกเน็ตจริง */
async function stubMaps(context: BrowserContext) {
  await context.route("https://www.google.com/**", (route) => route.fulfill({ body: "maps" }));
}

test.afterAll(async () => {
  const db = adminDb();
  await closeTestCases(caseIds);
  if (unitIds.length) await db.from("units").update({ is_active: false }).in("id", unitIds);
  const users = rescuers.map((user) => user.id);
  if (users.length) {
    await db.from("rescuer_locations").delete().in("user_id", users);
    await db.from("users").update({ status: "SUSPENDED" }).in("id", users);
  }
});

test("หน้ารายละเอียดเคส: กดครั้งเดียว = EN_ROUTE + แผนที่ + แท็บเดิมไปงานของฉันพร้อมโหมดปฏิบัติงาน", async ({
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(90_000);
  const item = await acceptedCase(baseURL!, testInfo.project.name[0]);
  const context = await browser.newContext({ ...testInfo.project.use });
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: item.lat, longitude: item.lng, accuracy: 20 });
  await stubMaps(context);
  await applySession(context, item.rescuer);
  const page = await context.newPage();

  await page.goto(`/rescue/cases/${item.id}`);
  const start = page.getByRole("link", { name: "เริ่มเดินทางและนำทาง" });
  await expect(start).toHaveAttribute("href", item.mapsUrl);
  await expect(page.getByRole("link", { name: "นำทางไปจุดเกิดเหตุ" })).toHaveCount(0);

  const [maps] = await Promise.all([page.waitForEvent("popup"), start.click()]);
  expect(maps.url()).toBe(item.mapsUrl);
  await maps.close();

  // แท็บเดิมไปงานของฉัน (TF-28 แชร์ตำแหน่งได้เฉพาะที่นี่) และเปิดโหมดปฏิบัติงานให้เอง
  await expect(page).toHaveURL(/\/rescue\/my-tasks$/);
  await expect(page.getByRole("switch", { name: SWITCH })).toHaveAttribute("aria-checked", "true");
  await expect
    .poll(async () => {
      const { count } = await adminDb()
        .from("rescuer_locations")
        .select("user_id", { count: "exact", head: true })
        .eq("user_id", item.rescuer.id);
      return count;
    })
    .toBe(1);
  const card = page.getByTestId("my-task-card").filter({ hasText: item.caseCode });
  await expect(card.getByTestId("my-task-status")).toHaveText("กำลังเดินทาง");
  expect((await caseRow(item.id)).status).toBe("EN_ROUTE");

  // ผู้แจ้งเห็น "กำลังมา"
  const reporter = await browser.newPage();
  await reporter.goto(`/track/${item.caseCode}?t=${item.trackingToken}`);
  await expect(
    reporter.getByTestId("track-panel").getByRole("heading", { level: 1 }),
  ).toContainText("กำลังมา");
  await reporter.close();

  // EN_ROUTE: ปุ่มนำทางเปิดแผนที่อย่างเดียว ไม่ยิงคำขอเปลี่ยนสถานะ
  const before = await caseRow(item.id);
  const startRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/start-route")) startRequests.push(request.url());
  });
  const navigate = card.getByRole("link", { name: "นำทางไปจุดเกิดเหตุ" });
  await expect(navigate).toHaveAttribute("href", item.mapsUrl);
  await expect(card.getByRole("link", { name: "เริ่มเดินทางและนำทาง" })).toHaveCount(0);
  const [again] = await Promise.all([page.waitForEvent("popup"), navigate.click()]);
  expect(again.url()).toBe(item.mapsUrl);
  await again.close();
  await expect(card.getByTestId("my-task-status")).toHaveText("กำลังเดินทาง");
  expect(await caseRow(item.id)).toEqual(before);
  expect(startRequests).toEqual([]);
  await context.close();
});

test("ไม่ได้รับสิทธิ์ตำแหน่ง: ยังเริ่มเดินทางได้ และขึ้นคำเตือนสั้นๆ", async ({
  browser,
  baseURL,
}, testInfo) => {
  const item = await acceptedCase(baseURL!, testInfo.project.name[0]);
  const context = await browser.newContext({ ...testInfo.project.use, permissions: [] });
  await stubMaps(context);
  await applySession(context, item.rescuer);
  const page = await context.newPage();

  await page.goto("/rescue/my-tasks");
  const card = page.getByTestId("my-task-card").filter({ hasText: item.caseCode });
  const [maps] = await Promise.all([
    page.waitForEvent("popup"),
    card.getByRole("link", { name: "เริ่มเดินทางและนำทาง" }).click(),
  ]);
  await maps.close();
  await expect(card.getByTestId("my-task-status")).toHaveText("กำลังเดินทาง");
  await expect(card.getByRole("status")).toHaveText(
    "เปิดแชร์ตำแหน่งไม่ได้ ผู้แจ้งจะยังไม่เห็นตำแหน่งทีม",
  );
  await expect(page.getByRole("switch", { name: SWITCH })).toHaveAttribute("aria-checked", "false");
  expect((await caseRow(item.id)).status).toBe("EN_ROUTE");
  await context.close();
});

test("เปลี่ยนสถานะไม่สำเร็จ: แผนที่ยังเปิด กดรัวยิงคำขอครั้งเดียว และบอกให้กดอีกครั้ง", async ({
  browser,
  baseURL,
}, testInfo) => {
  const item = await acceptedCase(baseURL!, testInfo.project.name[0]);
  const context = await browser.newContext({ ...testInfo.project.use, permissions: [] });
  await stubMaps(context);
  await applySession(context, item.rescuer);
  const page = await context.newPage();
  let attempts = 0;
  let releaseFailure: () => void = () => undefined;
  const failing = new Promise<void>((resolve) => (releaseFailure = resolve));
  // เน็ตหลุด: ค้างไว้จนกดซ้ำเสร็จ แล้วค่อยล้ม
  await page.route("**/api/rescue/cases/*/start-route", async (route) => {
    attempts++;
    await failing;
    await route.abort("internetdisconnected");
  });

  await page.goto("/rescue/my-tasks");
  const card = page.getByTestId("my-task-card").filter({ hasText: item.caseCode });
  const start = card.getByRole("link", { name: "เริ่มเดินทางและนำทาง" });
  const [maps] = await Promise.all([page.waitForEvent("popup"), start.click()]);
  expect(maps.url()).toBe(item.mapsUrl);
  // กดรัวระหว่างคำขอแรกยังไม่จบ: แผนที่เปิดอีกแท็บได้ แต่ไม่ยิงคำขอซ้ำ
  const [second] = await Promise.all([page.waitForEvent("popup"), start.click()]);
  await Promise.all([maps.close(), second.close()]);
  releaseFailure();

  await expect(card.getByRole("alert")).toHaveText(
    "เริ่มเดินทางไม่สำเร็จ — กด “เริ่มเดินทางและนำทาง” อีกครั้ง",
  );
  expect(attempts).toBe(1);
  expect((await caseRow(item.id)).status).toBe("ACCEPTED");
  await expect(card.getByTestId("my-task-status")).toHaveText("รับเคสแล้ว");

  // เน็ตกลับมา กดอีกครั้งได้
  await page.unroute("**/api/rescue/cases/*/start-route");
  const [retry] = await Promise.all([page.waitForEvent("popup"), start.click()]);
  await retry.close();
  await expect(card.getByTestId("my-task-status")).toHaveText("กำลังเดินทาง");
  expect((await caseRow(item.id)).status).toBe("EN_ROUTE");
  await context.close();
});
