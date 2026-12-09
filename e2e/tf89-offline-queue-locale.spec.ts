import { expect, test, type Page } from "@playwright/test";

/**
 * TF-89: หน้าคิว SOS ออฟไลน์เลือกภาษาจาก path (/en = อังกฤษ) แทน useI18n เพื่อไม่โหลดข้อความทั้งฟอร์มและ zod
 * เทียบว่าได้ผลเหมือนเดิม: ภาษาของหน้าคิวต้องตรงกับภาษาของหน้า และไม่มี hydration mismatch ใน console
 * หน้า /en ต้องเป็นภาษาอังกฤษตั้งแต่ข้อความแรกที่ขึ้นจอ (ไม่มีภาษาไทยโผล่แล้วค่อยเปลี่ยน)
 * lease ของคำขอตั้งไว้อนาคต คิวจึงไม่ส่งจริงระหว่าง test (การส่งจริงอยู่ใน e2e/pwa.spec.ts TF-15/TF-66/TF-24)
 */
const BODY = JSON.stringify({ phone: "0812345678", incidentType: "FLOOD", lat: 13.75, lng: 100.5 });
const THAI = /[฀-๿]/;

type QueueItem = Record<string, unknown>;
const PENDING: QueueItem = { id: "tf89-pending", body: BODY, status: "pending", lease: 0 };
const BLOCKED: QueueItem = {
  id: "tf89-blocked",
  body: BODY,
  status: "blocked",
  lease: 0,
  error: "ประเภทเหตุนี้ปิดรับแจ้งชั่วคราว",
};
const SENT: QueueItem = {
  id: "tf89-sent",
  body: BODY,
  status: "sent",
  lease: 0,
  caseCode: "FL-2612-0891",
  trackingToken: "s".repeat(32),
  photoWarning: "ไม่สามารถแนบรูปได้",
};

async function withQueue(page: Page, item: QueueItem) {
  await page.addInitScript((item) => {
    localStorage.setItem("namjaithai-onboarding-seen-v1", "true");
    if (window.top !== window) return;
    // ข้อความทุกชิ้นที่เคยขึ้นในหน้าคิว (เต็มจอ + แถบส้ม/แดง) ตั้งแต่ render แรก
    const seen: string[] = [];
    (window as unknown as { __queueTexts: string[] }).__queueTexts = seen;
    new MutationObserver(() => {
      document
        .querySelectorAll("main.fixed, button.bg-orange-600, button.bg-red-700")
        .forEach((element) => seen.push((element as HTMLElement).innerText));
    }).observe(document, { childList: true, subtree: true, characterData: true });
    const request = indexedDB.open("namjaithai-offline-sos", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("queue");
    request.onsuccess = () =>
      request.result
        .transaction("queue", "readwrite")
        .objectStore("queue")
        .put(
          {
            ...item,
            lastAttempt: new Date().toISOString(),
            // คำขอที่รอส่ง: lease อนาคต = มีคนกำลังส่งอยู่ คิวจึงไม่ส่งจริงระหว่าง test
            lease: item.status === "pending" ? Date.now() + 10 * 60_000 : 0,
          },
          "current",
        );
  }, item);
}

/** ข้อความ error / warning ที่บอกว่า HTML จากเซิร์ฟเวอร์ไม่ตรงกับ render แรกของเบราว์เซอร์ */
function watchHydration(page: Page) {
  const problems: string[] = [];
  const hydration = /hydrat|did not match|Minified React error #(418|423|425)/i;
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type()) && hydration.test(message.text()))
      problems.push(message.text());
  });
  page.on("pageerror", (error) => {
    if (hydration.test(error.message)) problems.push(error.message);
  });
  return problems;
}

const queueTexts = (page: Page) =>
  page.evaluate(() => (window as unknown as { __queueTexts: string[] }).__queueTexts.join("\n"));

for (const [path, locale] of [
  ["/", "th"],
  ["/request", "th"],
  ["/en/request", "en"],
  ["/en/hotlines", "en"],
] as const) {
  test(`${path}: หน้าคิวรอส่งเป็นภาษาเดียวกับหน้า (${locale}) และไม่มี hydration mismatch`, async ({
    page,
  }) => {
    const problems = watchHydration(page);
    await withQueue(page, PENDING);
    await page.goto(path);
    const full = page.locator("main.fixed");
    if (locale === "en") {
      await expect(
        full.getByRole("heading", {
          name: "Saved on this device — it has not reached a rescue team yet",
        }),
      ).toBeVisible();
      await expect(full.getByRole("link", { name: "Call 1669" })).toHaveAttribute(
        "href",
        "tel:1669",
      );
      await full.getByRole("button", { name: "Back to the website" }).click();
      await expect(
        page.getByRole("button", { name: "1 request waiting to be sent — tap for details" }),
      ).toBeVisible();
      // ไม่มีภาษาไทยโผล่ในหน้าคิวเลย แม้แต่ render แรก (และ observer เก็บข้อความได้จริง)
      const texts = await queueTexts(page);
      expect(texts).toContain("Saved on this device");
      expect(THAI.test(texts)).toBe(false);
    } else {
      await expect(
        full.getByRole("heading", { name: "บันทึกไว้ในเครื่องแล้ว — ยังไม่ถึงทีมกู้ภัย" }),
      ).toBeVisible();
      await expect(full.getByRole("link", { name: "โทร 1669" })).toHaveAttribute(
        "href",
        "tel:1669",
      );
      await full.getByRole("button", { name: "กลับไปหน้าเว็บ" }).click();
      await expect(
        page.getByRole("button", { name: "มี 1 คำขอรอส่ง — กดดูรายละเอียด" }),
      ).toBeVisible();
      const texts = await queueTexts(page);
      expect(texts).toContain("บันทึกไว้ในเครื่องแล้ว");
      expect(texts).not.toContain("Saved on this device");
    }
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("th");
    expect(problems).toEqual([]);
  });
}

for (const path of ["/", "/en/request"]) {
  test(`${path}: ไม่มีคิวในเครื่อง ไม่มี hydration mismatch`, async ({ page }) => {
    const problems = watchHydration(page);
    await page.addInitScript(() => localStorage.setItem("namjaithai-onboarding-seen-v1", "true"));
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("main.fixed")).toHaveCount(0);
    expect(problems).toEqual([]);
  });
}

test("ส่งไม่สำเร็จบน /en: ภาษาอังกฤษทั้งหน้า ไม่แสดง error ภาษาไทยจากเซิร์ฟเวอร์", async ({
  page,
}) => {
  await withQueue(page, BLOCKED);
  await page.goto("/en/request");
  const full = page.locator("main.fixed");
  await expect(
    full.getByRole("heading", {
      name: "Your request was not sent — it has not reached a rescue team",
    }),
  ).toBeVisible();
  await expect(full.getByRole("alert")).toHaveText("The system could not accept this request");
  await expect(full.getByRole("link", { name: "Call 1669" })).toBeVisible();
  expect(THAI.test(await queueTexts(page))).toBe(false);
});

test("ส่งถึงระบบแล้วแต่รูปไม่ผ่าน: /en ใช้ข้อความอังกฤษ หน้าไทยใช้ข้อความจากเซิร์ฟเวอร์", async ({
  page,
}) => {
  await withQueue(page, SENT);
  await page.goto("/en/request");
  const full = page.locator("main.fixed");
  await expect(full.getByRole("heading", { name: /Received by the system/ })).toBeVisible();
  await expect(full.getByRole("alert")).toHaveText(
    "Photos could not be attached right now, but the rescue team has received your request.",
  );
  await expect(full.getByRole("link", { name: "View details and track the case" })).toHaveAttribute(
    "href",
    "/en/sos/sent",
  );
  expect(THAI.test(await queueTexts(page))).toBe(false);

  await page.goto("/request");
  await expect(
    full.getByRole("heading", { name: "ส่งถึงระบบแล้ว รอทีมกู้ภัยรับเคส" }),
  ).toBeVisible();
  await expect(full.getByRole("alert")).toHaveText("ไม่สามารถแนบรูปได้");
  await expect(full.getByRole("link", { name: "ดูรายละเอียดและติดตามเคส" })).toHaveAttribute(
    "href",
    "/sos/sent",
  );
});
