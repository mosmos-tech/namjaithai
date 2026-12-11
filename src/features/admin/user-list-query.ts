export const ADMIN_USER_PAGE_SIZE = 20;
export const ADMIN_USER_MAX_PAGE_SIZE = 50;
export const ADMIN_USER_MAX_PAGE = 10_000;
export const ADMIN_USER_PICKER_LIMIT = 30;

export const ADMIN_USER_FILTERS = [
  "STAFF",
  "ALL",
  "ADMIN",
  "UNIT_LEAD",
  "RESCUER",
  "USER",
  "SUSPENDED",
] as const;

export type AdminUserFilter = (typeof ADMIN_USER_FILTERS)[number];

export const ADMIN_USER_FILTER_LABELS: Record<AdminUserFilter, string> = {
  STAFF: "เจ้าหน้าที่และผู้ถูกระงับ",
  ALL: "ทั้งหมด",
  ADMIN: "แอดมิน",
  UNIT_LEAD: "หัวหน้าหน่วย",
  RESCUER: "กู้ภัย",
  USER: "ผู้ใช้ทั่วไป",
  SUSPENDED: "ถูกระงับ",
};

export type ParsedAdminUserQuery = {
  q: string;
  filter: AdminUserFilter;
  page: number;
  pageSize: number;
  includeUsers: boolean;
};

export type ParsedAdminUserPickerQuery = {
  q: string;
  status: "ACTIVE" | "ALL";
  limit: number;
};

function parsePositiveInt(raw: string | null, fallback: number, max: number): number {
  if (!raw || !/^\d+$/.test(raw) || /^0+$/.test(raw)) return fallback;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) return max;
  return Math.min(parsed, max);
}

function isAdminUserFilter(value: string | null): value is AdminUserFilter {
  return value !== null && (ADMIN_USER_FILTERS as readonly string[]).includes(value);
}

export function parseAdminUserQuery(params: URLSearchParams): ParsedAdminUserQuery {
  const q = params.get("q")?.trim().slice(0, 100) ?? "";
  const rawFilter = params.get("filter");
  const filter: AdminUserFilter = isAdminUserFilter(rawFilter) ? rawFilter : "STAFF";
  const page = parsePositiveInt(params.get("page"), 1, ADMIN_USER_MAX_PAGE);
  const pageSize = parsePositiveInt(
    params.get("pageSize"),
    ADMIN_USER_PAGE_SIZE,
    ADMIN_USER_MAX_PAGE_SIZE,
  );
  const includeUsers = params.get("includeUsers") !== "0";
  return { q, filter, page, pageSize, includeUsers };
}

export function parseAdminUserPickerQuery(params: URLSearchParams): ParsedAdminUserPickerQuery {
  const q = params.get("q")?.trim().slice(0, 100) ?? "";
  const rawStatus = params.get("status");
  const status: "ACTIVE" | "ALL" = rawStatus === "ALL" ? "ALL" : "ACTIVE";
  const limit = parsePositiveInt(
    params.get("limit"),
    ADMIN_USER_PICKER_LIMIT,
    ADMIN_USER_MAX_PAGE_SIZE,
  );
  return { q, status, limit };
}

/**
 * ค่าเริ่มต้น (STAFF) เมื่อผู้ใช้พิมพ์ค้นหาชื่อ ให้ค้นหาครอบคลุมทุกบทบาท (รวมผู้ใช้ทั่วไป)
 * หากเลือกตัวกรองบทบาทอื่นอย่างเจาะจง ให้คงการกรองบทบาทนั้นไว้คู่กับคำค้น
 */
export function shouldSearchAllRoles(filter: AdminUserFilter, q: string): boolean {
  return filter === "STAFF" && q.length > 0;
}

export function escapeIlikePattern(raw: string): string {
  return raw.replace(/[%_\\]/g, "\\$&");
}

export function pageRange(page: number, pageSize: number): { from: number; to: number } {
  const safePage = Math.max(1, page);
  const from = (safePage - 1) * pageSize;
  return { from, to: from + pageSize - 1 };
}

export function clampPage(page: number, total: number, pageSize: number): number {
  if (total <= 0) return 1;
  const maxPage = Math.max(1, Math.ceil(total / pageSize));
  return Math.min(Math.max(1, page), maxPage);
}

export function formatUserRangeLabel(
  page: number,
  pageSize: number,
  shownCount: number,
  total: number,
): string {
  if (total <= 0 || shownCount <= 0) return "แสดง 0 จาก 0 คน";
  const start = (Math.max(1, page) - 1) * pageSize + 1;
  const end = Math.min(total, start + shownCount - 1);
  return `แสดง ${start}–${end} จาก ${total} คน`;
}

/** ยืนยันการกด Enter เลือกผู้ใช้ใน AdminUserPicker ได้เฉพาะเมื่อผลลัพธ์ตรงกับคำค้นปัจจุบันและไม่ได้กำลังโหลด */
export function canCommitPickerSelection(state: {
  loading: boolean;
  query: string;
  fetchedQuery: string | null;
  optionsCount: number;
  activeIndex: number;
}): boolean {
  if (state.loading) return false;
  if (state.fetchedQuery === null || state.fetchedQuery !== state.query.trim()) return false;
  return state.activeIndex >= 0 && state.activeIndex < state.optionsCount;
}
