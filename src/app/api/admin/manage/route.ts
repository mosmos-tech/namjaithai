import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  clampPage,
  escapeIlikePattern,
  pageRange,
  parseAdminUserQuery,
  shouldSearchAllRoles,
  type AdminUserFilter,
} from "@/features/admin/user-list-query";
import { getCurrentAppUser } from "@/features/auth/server/app-user";
import { UnitCapability } from "@/lib/domain/incidents";
import { createClient } from "@/lib/supabase/server";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_unit"),
    name: z.string().trim().min(1).max(150),
    province: z.string().min(1).max(100),
    leaderId: z.uuid(),
  }),
  z.object({ action: z.literal("assign_leader"), unitId: z.uuid(), userId: z.uuid() }),
  z.object({
    action: z.literal("user_status"),
    userId: z.uuid(),
    status: z.enum(["ACTIVE", "SUSPENDED"]),
  }),
  z.object({
    action: z.literal("capabilities"),
    unitId: z.uuid(),
    capabilities: z.array(z.enum(UnitCapability)).max(7),
  }),
  // TF-59: พิกัดที่ตั้งหน่วย (null ทั้งคู่ = ล้าง กลับไปใช้จุดกลางอำเภอ/จังหวัด)
  z.object({
    action: z.literal("unit_location"),
    unitId: z.uuid(),
    lat: z.number().min(5).max(21).nullable(),
    lng: z.number().min(97).max(106).nullable(),
  }),
  z.object({
    action: z.literal("incident_type"),
    code: z.string().regex(/^[A-Z_]+$/),
    enabled: z.boolean(),
  }),
]);
const noStore = { "Cache-Control": "no-store" };
async function isAdmin() {
  const user = await getCurrentAppUser();
  return user?.status === "ACTIVE" && user.role === "ADMIN";
}
function buildUsersQuery(
  db: Awaited<ReturnType<typeof createClient>>,
  filter: AdminUserFilter,
  q: string,
  options?: { head?: boolean },
) {
  let query = db.from("users").select("id,display_name,role,status", {
    count: "exact",
    head: options?.head ?? false,
  });
  if (filter === "STAFF") {
    if (!shouldSearchAllRoles(filter, q)) {
      query = query.or("role.neq.USER,status.eq.SUSPENDED");
    }
  } else if (filter === "SUSPENDED") {
    query = query.eq("status", "SUSPENDED");
  } else if (filter !== "ALL") {
    query = query.eq("role", filter);
  }
  if (q) query = query.ilike("display_name", `%${escapeIlikePattern(q)}%`);
  return query
    .order("display_name", { ascending: true })
    .order("id", { ascending: true });
}

export async function GET(request: NextRequest) {
  const actor = await getCurrentAppUser();
  if (!actor || actor.status !== "ACTIVE" || actor.role !== "ADMIN")
    return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });
  const { q, filter, page, pageSize, includeUsers } = parseAdminUserQuery(
    request.nextUrl.searchParams,
  );
  const db = await createClient();
  const initialRange = pageRange(page, pageSize);
  const usersPromise = includeUsers
    ? buildUsersQuery(db, filter, q).range(initialRange.from, initialRange.to)
    : Promise.resolve({ data: [], count: 0, error: null });
  const [usersResult, units, capabilities, incidents, provinces] = await Promise.all([
    usersPromise,
    db
      .from("units")
      .select("id,name,province,lead_user_id,is_active,source,location_lat,location_lng")
      .order("name")
      .limit(300),
    db.from("unit_capabilities").select("unit_id,capability"),
    db.from("incident_types").select("code,is_enabled,content_approved").order("sort_order"),
    db.from("provinces").select("name_th").order("name_th"),
  ]);

  let usersData = usersResult.data ?? [];
  let usersTotal = usersResult.count ?? 0;
  let usersPage = includeUsers ? page : 1;
  let usersError = usersResult.error;

  // หากหน้าที่ขอเกินจำนวนหน้าจริง (เช่น หลังระงับ/อนุมัติคนสุดท้ายของหน้าสุดท้าย) ให้ถอยกลับมาหน้าสุดท้ายที่มีข้อมูล
  if (includeUsers && page > 1 && usersError?.code === "PGRST103") {
    const countCheck = await buildUsersQuery(db, filter, q, { head: true });
    if (countCheck.error) {
      usersError = countCheck.error;
    } else {
      usersTotal = countCheck.count ?? 0;
      usersPage = clampPage(page, usersTotal, pageSize);
      if (usersTotal === 0) {
        usersData = [];
        usersError = null;
      } else {
        const clamped = pageRange(usersPage, pageSize);
        const retry = await buildUsersQuery(db, filter, q).range(clamped.from, clamped.to);
        usersData = retry.data ?? [];
        usersTotal = retry.count ?? usersTotal;
        usersError = retry.error;
      }
    }
  } else if (includeUsers && !usersError) {
    const clampedPage = clampPage(page, usersTotal, pageSize);
    if (usersTotal > 0 && clampedPage !== page) {
      usersPage = clampedPage;
      const clamped = pageRange(usersPage, pageSize);
      const retry = await buildUsersQuery(db, filter, q).range(clamped.from, clamped.to);
      usersData = retry.data ?? [];
      usersTotal = retry.count ?? usersTotal;
      usersError = retry.error;
    } else if (usersTotal === 0) {
      usersPage = 1;
    }
  }

  if (usersError || [units, capabilities, incidents, provinces].some((result) => result.error))
    return NextResponse.json({ error: "load_failed" }, { status: 500, headers: noStore });
  return NextResponse.json(
    {
      currentUserId: actor.id,
      users: usersData,
      usersTotal,
      usersPage,
      usersPageSize: pageSize,
      units: units.data,
      capabilities: capabilities.data,
      incidents: incidents.data,
      provinces: provinces.data,
    },
    { headers: noStore },
  );
}
export async function POST(request: NextRequest) {
  if (!(await isAdmin()))
    return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "invalid" }, { status: 400, headers: noStore });
  const { action, ...input } = parsed.data;
  const { data, error } = await (
    await createClient()
  ).rpc("admin_manage", { p_action: action, p_input: input });
  if (error)
    return NextResponse.json(
      { error: "action_failed" },
      { status: error.code === "42501" ? 403 : 400, headers: noStore },
    );
  return NextResponse.json({ result: data }, { headers: noStore });
}
