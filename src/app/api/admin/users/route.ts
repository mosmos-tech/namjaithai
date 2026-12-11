import { NextResponse, type NextRequest } from "next/server";
import {
  escapeIlikePattern,
  parseAdminUserPickerQuery,
} from "@/features/admin/user-list-query";
import { getCurrentAppUser } from "@/features/auth/server/app-user";
import { createClient } from "@/lib/supabase/server";

const noStore = { "Cache-Control": "no-store" };

/**
 * TF-99: ค้นหารายชื่อผู้ใช้สำหรับตัวเลือกหัวหน้าหน่วย (/admin/units)
 * แยกจากรายการผู้ใช้แบบแบ่งหน้าใน /admin เพื่อค้นหาผู้ใช้ที่ใช้งานอยู่ได้ทุกคนโดยไม่โหลดข้อมูลหน่วย/จังหวัดซ้ำ
 */
export async function GET(request: NextRequest) {
  const actor = await getCurrentAppUser();
  if (!actor || actor.status !== "ACTIVE" || actor.role !== "ADMIN")
    return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });

  const { q, status, limit } = parseAdminUserPickerQuery(request.nextUrl.searchParams);
  const db = await createClient();
  let query = db
    .from("users")
    .select("id,display_name,role,status", { count: "exact" })
    .order("display_name", { ascending: true })
    .order("id", { ascending: true })
    .limit(limit);

  if (status === "ACTIVE") query = query.eq("status", "ACTIVE");
  if (q) query = query.ilike("display_name", `%${escapeIlikePattern(q)}%`);

  const { data, count, error } = await query;
  if (error) return NextResponse.json({ error: "load_failed" }, { status: 500, headers: noStore });

  return NextResponse.json(
    {
      users: data ?? [],
      total: count ?? 0,
    },
    { headers: noStore },
  );
}
