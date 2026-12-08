import { z } from "zod";
import { getCurrentAppUser } from "@/features/auth/server/app-user";
import { advanceCaseStatus } from "@/features/rescue/actions";
import { CaseStatus } from "@/lib/domain";
import { createClient } from "@/lib/supabase/server";

const headers = { "Cache-Control": "no-store" };
const bodySchema = z.object({ version: z.number().int() }).strict();

/**
 * POST /api/rescue/cases/[id]/start-route — TF-76 "เริ่มเดินทางและนำทาง" (ACCEPTED → EN_ROUTE)
 * หน้าเว็บยิงด้วย fetch keepalive ตอนกดลิงก์แผนที่ (server action ส่งแบบ keepalive ไม่ได้)
 * ใช้ session ของผู้ใช้ (RLS) และเปลี่ยนสถานะผ่าน advanceCaseStatus → RPC advance_case_status ทางเดิม
 * เฉพาะคนที่รับเคสเท่านั้น (หัวหน้าหน่วยเลื่อนสถานะได้จากทางเดิม แต่ไม่ได้ออกนำทางเอง)
 */
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/rescue/cases/[id]/start-route">,
) {
  const user = await getCurrentAppUser();
  if (!user || user.status !== "ACTIVE")
    return Response.json({ error: "unauthorized" }, { status: 401, headers });

  const { id } = await ctx.params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!z.uuid().safeParse(id).success || !parsed.success)
    return Response.json({ error: "invalid" }, { status: 400, headers });

  const supabase = await createClient();
  const { data: item, error } = await supabase
    .from("cases")
    .select("status, assigned_rescuer_id")
    .eq("id", id)
    .maybeSingle<{ status: CaseStatus; assigned_rescuer_id: string | null }>();
  if (error) return Response.json({ error: "load_failed" }, { status: 500, headers });
  if (!item || item.assigned_rescuer_id !== user.id)
    return Response.json({ error: "forbidden" }, { status: 403, headers });

  // กดรัว: คำขอแรกเปลี่ยนไปแล้ว ถือว่าสำเร็จ
  if (item.status === CaseStatus.EN_ROUTE) return Response.json({ ok: true }, { headers });

  const result = await advanceCaseStatus(id, parsed.data.version, CaseStatus.ACCEPTED);
  if (result.error) return Response.json({ error: result.error }, { status: 409, headers });
  return Response.json({ ok: true }, { headers });
}
