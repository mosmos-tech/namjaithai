import { beforeEach, describe, expect, it, vi } from "vitest";

const deps = vi.hoisted(() => ({
  user: vi.fn(),
  advance: vi.fn(),
  caseRow: vi.fn(),
  createClient: vi.fn(),
  createAdminClient: vi.fn(),
}));
vi.mock("@/features/auth/server/app-user", () => ({ getCurrentAppUser: deps.user }));
vi.mock("@/features/rescue/actions", () => ({ advanceCaseStatus: deps.advance }));
vi.mock("@/lib/supabase/server", () => ({ createClient: deps.createClient }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: deps.createAdminClient }));
import { POST } from "@/app/api/rescue/cases/[id]/start-route/route";

const CASE_ID = "11111111-1111-4111-8111-111111111111";
const ME = "22222222-2222-4222-8222-222222222222";

function call(body: unknown = { version: 4 }, id = CASE_ID) {
  return POST(
    new Request(`http://localhost/api/rescue/cases/${id}/start-route`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

describe("TF-76 POST /api/rescue/cases/[id]/start-route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    deps.user.mockResolvedValue({ id: ME, status: "ACTIVE", role: "RESCUER" });
    deps.caseRow.mockResolvedValue({
      data: { status: "ACCEPTED", assigned_rescuer_id: ME },
      error: null,
    });
    // client ของผู้ใช้ (RLS) — อ่านเคสได้เฉพาะที่มองเห็น
    deps.createClient.mockResolvedValue({
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: deps.caseRow }) }) }),
    });
    deps.advance.mockResolvedValue({ result: { status: "UPDATED" }, message: "อัปเดตสถานะแล้ว" });
  });

  it("ไม่ได้ล็อกอิน: 401 และไม่แตะฐานข้อมูล", async () => {
    deps.user.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    expect(deps.createClient).not.toHaveBeenCalled();
    expect(deps.advance).not.toHaveBeenCalled();
  });

  it("บัญชีถูกระงับ: 401", async () => {
    deps.user.mockResolvedValue({ id: ME, status: "SUSPENDED", role: "RESCUER" });
    expect((await call()).status).toBe(401);
  });

  it("ไม่ใช่คนรับเคส (เช่น หัวหน้า/กู้ภัยอื่น): 403 และไม่เปลี่ยนสถานะ", async () => {
    deps.caseRow.mockResolvedValue({
      data: { status: "ACCEPTED", assigned_rescuer_id: "33333333-3333-4333-8333-333333333333" },
      error: null,
    });
    expect((await call()).status).toBe(403);
    expect(deps.advance).not.toHaveBeenCalled();
  });

  it("มองไม่เห็นเคส (RLS ไม่คืนแถว): 403", async () => {
    deps.caseRow.mockResolvedValue({ data: null, error: null });
    expect((await call()).status).toBe(403);
  });

  it("ข้อมูลไม่ถูกต้อง: 400", async () => {
    expect((await call({ version: "x" })).status).toBe(400);
    expect((await call({ version: 1 }, "not-a-uuid")).status).toBe(400);
  });

  it("ACCEPTED: เปลี่ยนเป็น EN_ROUTE ผ่าน advanceCaseStatus ทางเดิม ด้วย session ของผู้ใช้", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect(deps.advance).toHaveBeenCalledWith(CASE_ID, 4, "ACCEPTED");
    expect(deps.createAdminClient).not.toHaveBeenCalled();
  });

  it("กดรัว: เคสเป็น EN_ROUTE แล้ว ตอบสำเร็จโดยไม่เปลี่ยนซ้ำ", async () => {
    deps.caseRow.mockResolvedValue({
      data: { status: "EN_ROUTE", assigned_rescuer_id: ME },
      error: null,
    });
    expect((await call()).status).toBe(200);
    expect(deps.advance).not.toHaveBeenCalled();
  });

  it("เปลี่ยนสถานะไม่สำเร็จ (version ชน/ลำดับผิด): 409", async () => {
    deps.advance.mockResolvedValue({ error: "ข้อมูลเคสเพิ่งเปลี่ยน" });
    expect((await call()).status).toBe(409);
  });
});
