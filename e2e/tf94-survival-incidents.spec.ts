import { expect, test } from "@playwright/test";
import { INCIDENT_REGISTRY, type IncidentType } from "../src/lib/domain/incidents";
import { adminDb } from "./helpers/db";

// TF-94: /survival และ /en/survival แสดงคำแนะนำเฉพาะประเภทที่ content_approved = true
// มือถือและจอคอมรันพร้อมกัน จึงแยกคู่รหัสประเภทเหตุคนละชุดที่ไม่มี test อื่นแตะ content_approved และคืนค่าเดิมทั้งหมดใน finally
test("TF-94: /survival และ /en/survival แสดงเฉพาะประเภทที่ content_approved = true พร้อมแหล่งที่มา และไม่ล้นจอ", async ({
  page,
  isMobile,
}) => {
  const approvedCode: IncidentType = isMobile ? "ANIMAL" : "ROAD_ACCIDENT";
  const unapprovedCode: IncidentType = isMobile ? "OTHER" : "FIRE";
  const incident = INCIDENT_REGISTRY[approvedCode];
  const db = adminDb();

  const { data: originals } = await db
    .from("incident_types")
    .select("code, content_approved")
    .in("code", [approvedCode, unapprovedCode])
    .throwOnError();

  try {
    // 1. ก่อนผ่านการตรวจ (content_approved = false ทั้งคู่): ต้องไม่แสดงทั้ง /survival และ /en/survival
    await db
      .from("incident_types")
      .update({ content_approved: false })
      .in("code", [approvedCode, unapprovedCode])
      .throwOnError();

    await page.goto("/survival");
    await expect(page.getByTestId(`survival-incident-${approvedCode}`)).toHaveCount(0);
    await expect(page.getByTestId(`survival-incident-${unapprovedCode}`)).toHaveCount(0);
    await expect(page.getByTestId("survival-incident-FLOOD")).toHaveCount(0);

    await page.goto("/en/survival");
    await expect(page.getByTestId(`survival-incident-${approvedCode}`)).toHaveCount(0);
    await expect(page.getByTestId(`survival-incident-${unapprovedCode}`)).toHaveCount(0);

    // 2. หลังผ่านการตรวจ (approvedCode = true, unapprovedCode = false): แสดงเฉพาะประเภทที่ผ่าน
    await db
      .from("incident_types")
      .update({ content_approved: true })
      .eq("code", approvedCode)
      .throwOnError();

    // ── ภาษาไทย (/survival) ──
    await page.goto("/survival");
    // น้ำท่วมคงคู่มือเต็ม 3 ช่วง + เช็กลิสต์ 12 ข้อ และไม่ซ้ำในส่วนเหตุอื่น
    await expect(page.getByRole("heading", { name: "คู่มือเอาตัวรอดจากน้ำท่วม" })).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveCount(12);
    await expect(page.getByTestId("survival-incident-FLOOD")).toHaveCount(0);

    // ประเภทที่ยังไม่ผ่านยังคงไม่แสดง
    await expect(page.getByTestId(`survival-incident-${unapprovedCode}`)).toHaveCount(0);

    // ประเภทที่ผ่านแสดงเป็น <details> พับอยู่ แล้วกดเปิดอ่านได้
    const thDetails = page.getByTestId(`survival-incident-${approvedCode}`);
    await expect(thDetails).toBeVisible();
    await expect(thDetails).not.toHaveAttribute("open");
    await thDetails.locator("summary").click();
    await expect(thDetails).toHaveAttribute("open", "");
    for (const item of incident.waitingAdvice) {
      await expect(thDetails).toContainText(item.text.th);
    }
    const thSourceLink = thDetails.locator("a[href]").first();
    await expect(thSourceLink).toBeVisible();
    await expect(thSourceLink).toHaveAttribute("href", incident.waitingAdvice[0].source);
    await expect(thSourceLink).toHaveAttribute("target", "_blank");
    await expect(thSourceLink).toHaveAttribute("rel", /noopener/);

    // ไม่ล้นจอ (รวมจอมือถือ 375px)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
      true,
    );

    // ── ภาษาอังกฤษ (/en/survival) ──
    await page.goto("/en/survival");
    await expect(page.getByRole("heading", { name: "Flood survival guide" })).toBeVisible();
    await expect(page.getByTestId(`survival-incident-${unapprovedCode}`)).toHaveCount(0);
    await expect(page.getByTestId("survival-incident-FLOOD")).toHaveCount(0);

    const enDetails = page.getByTestId(`survival-incident-${approvedCode}`);
    await expect(enDetails).toBeVisible();
    await enDetails.locator("summary").click();
    await expect(enDetails).toHaveAttribute("open", "");
    for (const item of incident.waitingAdvice) {
      await expect(enDetails).toContainText(item.text.en);
    }
    const enSourceLink = enDetails.locator("a[href]").first();
    await expect(enSourceLink).toBeVisible();
    await expect(enSourceLink).toHaveAttribute("href", incident.waitingAdvice[0].source);
    await expect(enSourceLink).toHaveAttribute("target", "_blank");
    await expect(enSourceLink).toHaveAttribute("rel", /noopener/);

    // โหมด EN ห้ามมีอักษรไทยในส่วนคำแนะนำเหตุฉุกเฉินอื่น
    const enSectionText = await page.getByTestId("survival-other-incidents").innerText();
    expect(enSectionText).not.toMatch(/[\u0E00-\u0E7F]/);

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
      true,
    );
  } finally {
    for (const row of originals ?? []) {
      await db
        .from("incident_types")
        .update({ content_approved: row.content_approved })
        .eq("code", row.code);
    }
  }
});
