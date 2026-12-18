import { expect, test, type Page } from "@playwright/test";
import { waitForSosFormReady } from "./helpers/sos";

/**
 * TF-116: แถบ "มีสัญญาณอันตราย" ติดใต้ header (แถบสายด่วน + เมนู) ไม่ทับ และหน้าไม่เด้งตอนเลื่อน
 * จำลองสภาพจากคลิป: แถบเคสของคุณ (FL-2612-0001 รอรับเคส) อยู่ใต้ header · จอคอม Retina และมือถือ 360px
 * หมายเหตุ: อาการหน้าเด้งในคลิปจำลองใน headless ไม่ได้ — เทสนี้กันไม่ให้ถอยหลัง (ตำแหน่ง/scroll ต้องนิ่งทุกเฟรม)
 */
const SIZES = [
  { name: "จอคอม 1440×900 Retina", width: 1440, height: 900, deviceScaleFactor: 2 },
  { name: "มือถือ 360×740", width: 360, height: 740, deviceScaleFactor: 2 },
] as const;

async function openStep2WithDangerSign(page: Page) {
  await page.goto("/request");
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem(
      "namjaithai:confirmation-cases",
      JSON.stringify([
        { caseCode: "FL-2612-0001", trackingToken: "a".repeat(32), lastStatus: "NEW" },
      ]),
    );
  });
  await page.reload();
  await waitForSosFormReady(page);
  await page.getByTestId("incident-type-FLOOD").click();
  await page
    .getByRole("button", { name: /^ถัดไป/ })
    .filter({ visible: true })
    .click();
  await expect(page.getByText("ขั้นที่ 2 จาก 5")).toBeVisible();
  await page.getByRole("checkbox", { name: "มีคนหมดสติ", exact: true }).click();
  await expect(page.getByTestId("danger-call-bar")).toBeVisible();
}

/** เก็บ scrollY + ขอบแถบ/header ทุกเฟรม (requestAnimationFrame) จำนวน n เฟรม */
function sampleFrames(page: Page, n: number) {
  return page.evaluate(
    (count) =>
      new Promise<{ scrollY: number; barTop: number; barBottom: number; headerBottom: number }[]>(
        (resolve) => {
          const out: {
            scrollY: number;
            barTop: number;
            barBottom: number;
            headerBottom: number;
          }[] = [];
          const tick = () => {
            const bar = document.querySelector('[data-testid="danger-call-bar"]')!;
            const header = document.querySelector("header.sticky")!;
            const b = bar.getBoundingClientRect();
            out.push({
              scrollY: Math.round(window.scrollY),
              barTop: Math.round(b.top),
              barBottom: Math.round(b.bottom),
              headerBottom: Math.round(header.getBoundingClientRect().bottom),
            });
            if (out.length >= count) resolve(out);
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        },
      ),
    n,
  );
}

for (const size of SIZES) {
  test(`TF-116 ${size.name}: เลื่อนลงแล้วแถบติดใต้ header ไม่ทับ และ scroll/ตำแหน่งนิ่งทุกเฟรม`, async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: size.deviceScaleFactor,
    });
    const page = await context.newPage();
    try {
      await openStep2WithDangerSign(page);
      const bar = page.getByTestId("danger-call-bar");
      await expect(page.getByText("FL-2612-0001")).toBeVisible();

      // เลื่อนเป็นช่วงๆ แบบ trackpad จนแถบติดใต้ header และเลยลงไปอีก
      let previous = -1;
      for (const delta of [60, 120, 240, 480, 900]) {
        await page.mouse.wheel(0, delta);
        await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).not.toBe(previous);
        // รอจนหยุดเลื่อน (2 ครั้งติดกันเท่ากัน) แล้วเก็บหลายเฟรม
        await expect
          .poll(async () => {
            const [a, b] = await sampleFrames(page, 2);
            return a.scrollY === b.scrollY;
          })
          .toBe(true);
        const frames = await sampleFrames(page, 30);
        previous = frames[0].scrollY;

        // ไม่เด้ง: scrollY และตำแหน่งแถบเท่ากันทุกเฟรม
        expect(new Set(frames.map((f) => f.scrollY)).size, JSON.stringify(frames)).toBe(1);
        expect(new Set(frames.map((f) => f.barTop)).size, JSON.stringify(frames)).toBe(1);
        // ไม่ทับ header: ขอบบนแถบไม่ขึ้นไปเหนือขอบล่าง header
        for (const f of frames) expect(f.barTop).toBeGreaterThanOrEqual(f.headerBottom - 1);
      }

      // เลื่อนลงไปไกลแล้ว แถบติดอยู่ใต้ header พอดี และ header ยังกดได้ (ไม่มีแถบแดงบัง)
      const [stuck] = await sampleFrames(page, 1);
      expect(Math.abs(stuck.barTop - stuck.headerBottom)).toBeLessThanOrEqual(1);
      const headerTopIsHeader = await page.evaluate(() => {
        const header = document.querySelector("header.sticky")!;
        const r = header.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 4);
        return !!hit && header.contains(hit);
      });
      expect(headerTopIsHeader).toBe(true);

      // ปุ่มโทรสูงอย่างน้อย 44px และไม่ถูกอะไรบัง
      const call = bar.getByRole("link", { name: /โทร 1669/ });
      expect((await call.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(
        await call.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return hit === el || el.contains(hit);
        }),
      ).toBe(true);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
    } finally {
      await context.close();
    }
  });
}

test("TF-116: ขนาดจอเปลี่ยน (header สูงเปลี่ยน) แถบยังติดใต้ header พอดี", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    await openStep2WithDangerSign(page);
    await page.mouse.wheel(0, 1500);
    for (const width of [1440, 768, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await expect
        .poll(async () => {
          const [f] = await sampleFrames(page, 1);
          return Math.abs(f.barTop - f.headerBottom);
        })
        .toBeLessThanOrEqual(1);
    }
  } finally {
    await context.close();
  }
});
