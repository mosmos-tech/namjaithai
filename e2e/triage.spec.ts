import { test, expect, type Page } from "@playwright/test";
import { adminDb, closeTestCases, createCaseViaApi, randomPhone } from "./helpers/db";
import { applySession, createAccount, deleteAccount } from "./helpers/accounts";
import {
  answerDangerQuestions,
  goToStep2,
  expectStep,
  nextButton,
  openFreshSosForm,
  seedLocationIntoDraft,
  expectSentCase,
} from "./helpers/sos";

// TF-55: ระบบคำนวณความเร่งด่วนจากคำตอบ ผู้แจ้งไม่เลือกสีและไม่เห็นระดับที่ได้

async function caseInDb(caseCode: string) {
  const { data, error } = await adminDb()
    .from("cases")
    .select("id, urgency, triage_reasons, details, case_sensitive_details(details)")
    .eq("case_code", caseCode)
    .single();
  if (error) throw error;
  // case_sensitive_details ผูก 1:1 กับเคส (case_id เป็น primary key) จึงได้ object เดียว
  return data as unknown as {
    id: string;
    urgency: string;
    triage_reasons: string[];
    details: Record<string, unknown>;
    case_sensitive_details: { details: Record<string, unknown> } | null;
  };
}

test("ส่งจากฟอร์มพร้อมสัญญาณอันตราย: ระบบให้แดง เก็บข้อมูลสุขภาพแยก และผู้แจ้งไม่เห็นระดับ", async ({
  page,
}) => {
  await openFreshSosForm(page);
  await goToStep2(page);
  await answerDangerQuestions(page, { dangerSigns: ["มีคนหมดสติ"], canSelfEvacuate: true });
  await page.getByRole("radio", { name: "ระดับข้อเท้า–เข่า" }).click();
  await nextButton(page).click();
  await expectStep(page, 3);
  await seedLocationIntoDraft(page);
  for (const step of [4, 5]) {
    await nextButton(page).click();
    await expectStep(page, step);
  }

  await page.getByPlaceholder("เช่น สมชาย ใจดี (หรือชื่อเล่น)").fill("ทดสอบ TF-55");
  await page.getByPlaceholder("เช่น 0812345678 หรือ 081-234-5678").fill(randomPhone());
  await page.getByRole("checkbox", { name: /^ยินยอมให้ใช้ข้อมูลเพื่อ/ }).check();
  await page.getByRole("checkbox", { name: /^ยินยอมให้ใช้ข้อมูลสุขภาพ/ }).check();
  const responsePromise = page.waitForResponse(
    (r) => r.url().endsWith("/api/cases") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "แจ้งขอความช่วยเหลือทันที" }).click();
  const response = await responsePromise;
  const body = (await response.json()) as Record<string, unknown>;

  // เบราว์เซอร์ของผู้แจ้งไม่ได้รับระดับหรือคะแนน
  expect(body).not.toHaveProperty("urgency");
  expect(body).not.toHaveProperty("priorityScore");
  await expectSentCase(page);
  await expect(page.getByText(/วิกฤต|สีแดง/)).toHaveCount(0);

  const saved = await caseInDb(body.caseCode as string);
  expect(saved.urgency).toBe("RED");
  expect(saved.triage_reasons[0]).toBe("DANGER_SIGN");
  expect(saved.details).toEqual({ waterLevel: "ANKLE_KNEE", canSelfEvacuate: true });
  expect(saved.case_sensitive_details?.details).toEqual({ dangerSigns: ["UNCONSCIOUS"] });

  // หน้าติดตามเคสก็ไม่ส่งระดับมา
  const track = await page.request.get(
    `/api/track/${body.caseCode}?t=${encodeURIComponent(body.trackingToken as string)}`,
  );
  expect(track.ok()).toBe(true);
  expect(await track.json()).not.toHaveProperty("urgency");
});

test("API: ส่ง urgency มาเองถูกเมิน ใช้ระดับที่ระบบคำนวณ", async ({ baseURL }) => {
  const created = await createCaseViaApi(baseURL!, {
    urgency: "GREEN",
    dangerSigns: ["PERSON_IN_WATER"],
    canSelfEvacuate: true,
  });
  const saved = await caseInDb(created.caseCode);
  expect(saved.urgency).toBe("RED");
});

test("API: ไม่ตอบระดับน้ำ ทั้งที่ตอบอย่างอื่นเป็นเขียว ได้เหลือง พร้อมเหตุผล ไม่ทราบระดับน้ำ", async ({
  baseURL,
}) => {
  const created = await createCaseViaApi(baseURL!, {
    canSelfEvacuate: true,
    needs: ["DRINKING_WATER"],
  });
  const saved = await caseInDb(created.caseCode);
  expect(saved.urgency).toBe("YELLOW");
  expect(saved.triage_reasons).toContain("WATER_LEVEL_UNKNOWN");
});

// ── TF-88: ระดับตามคำตอบเฉพาะประเภทเหตุ — ไม่ติ๊กสัญญาณอันตรายก็ได้แดง และกู้ภัยเห็นแท็กแดง ──
const TF88_CASES = [
  {
    name: "งูกัด ไม่มีอาการ",
    type: "ANIMAL",
    answer: async (page: Page) => {
      await page.getByTestId("question-animalType-option-SNAKE").click();
      await page.getByTestId("question-isInsideHome-yes").click();
      await page.getByTestId("question-hasBittenOrStung-yes").click();
    },
  },
  {
    name: "รถชน มีคนติดค้าง",
    type: "ROAD_ACCIDENT",
    answer: async (page: Page) => {
      await page.getByTestId("question-vehicleTypes-option-CAR").click();
      await page.getByTestId("question-isTrapped-yes").click();
      await page.getByTestId("question-injuredCount-input").fill("0");
    },
  },
];

for (const item of TF88_CASES) {
  test(`TF-88: ${item.name} ไม่ติ๊กสัญญาณอันตราย → กู้ภัยเห็นแท็กแดง`, async ({
    page,
    browser,
  }, testInfo) => {
    await openFreshSosForm(page);
    await page.getByTestId(`incident-type-${item.type}`).click();
    await page.getByRole("radio", { name: "อยู่ที่จุดเกิดเหตุ", exact: true }).click();
    await nextButton(page).click();
    await expectStep(page, 2);
    await answerDangerQuestions(page, { canSelfEvacuate: true });
    await item.answer(page);
    await nextButton(page).click();
    await expectStep(page, 3);
    await seedLocationIntoDraft(page);
    for (const step of [4, 5]) {
      await nextButton(page).click();
      await expectStep(page, step);
    }
    await page.getByPlaceholder("เช่น สมชาย ใจดี (หรือชื่อเล่น)").fill(`ทดสอบ TF-88 ${item.type}`);
    await page.getByPlaceholder("เช่น 0812345678 หรือ 081-234-5678").fill(randomPhone());
    await page.getByRole("checkbox", { name: /^ยินยอมให้ใช้ข้อมูลเพื่อ/ }).check();
    await page.getByRole("checkbox", { name: /^ยินยอมให้ใช้ข้อมูลสุขภาพ/ }).check();
    const responsePromise = page.waitForResponse(
      (r) => r.url().endsWith("/api/cases") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "แจ้งขอความช่วยเหลือทันที" }).click();
    const body = (await (await responsePromise).json()) as { caseCode: string };
    await expectSentCase(page, body.caseCode);

    const saved = await caseInDb(body.caseCode);
    expect(saved.urgency).toBe("RED");
    expect(saved.triage_reasons).toEqual(["INCIDENT_CRITICAL"]);
    // ไม่ได้ติ๊กสัญญาณอันตราย (รถชนที่ไม่มีคนเจ็บไม่มีแถวข้อมูลสุขภาพเลย)
    expect(saved.case_sensitive_details?.details ?? {}).not.toHaveProperty("dangerSigns");

    // กู้ภัยในหน่วยจังหวัดเดียวกับเคสเปิดรายละเอียดเคส
    const db = adminDb();
    const { data: row } = await db
      .from("cases")
      .select("province")
      .eq("id", saved.id)
      .single()
      .throwOnError();
    const tag = `TF88${testInfo.project.name[0]}${crypto.randomUUID().slice(0, 8)}`;
    const rescuer = await createAccount({ displayName: `กู้ภัย ${tag}`, role: "RESCUER" });
    const { data: unit } = await db
      .from("units")
      .insert({ name: `หน่วย ${tag}`, province: row!.province })
      .select("id")
      .single()
      .throwOnError();
    try {
      await db
        .from("unit_members")
        .insert({
          unit_id: unit!.id,
          user_id: rescuer.id,
          role_in_unit: "MEMBER",
          status: "APPROVED",
        })
        .throwOnError();
      const context = await browser.newContext();
      await applySession(context, rescuer);
      const rescuerPage = await context.newPage();
      await rescuerPage.goto(`/rescue/cases/${saved.id}`);
      const triageTag = rescuerPage.getByTestId("triage-tag");
      await expect(triageTag).toContainText("วิกฤต");
      await expect(triageTag).toContainText(
        "เหตุที่ต้องช่วยด่วนตามประเภทเหตุ (ติดค้าง / งูกัด / คนในน้ำ / อาการรุนแรง)",
      );
      await context.close();
    } finally {
      await closeTestCases([saved.id]);
      await db.from("unit_members").delete().eq("unit_id", unit!.id);
      await db.from("units").delete().eq("id", unit!.id);
      await deleteAccount(rescuer);
    }
  });
}
