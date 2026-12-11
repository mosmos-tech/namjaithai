"use client";
import { useState } from "react";
import { userRoleLabel, type UserStatus } from "@/lib/domain/roles";
import { INCIDENT_REGISTRY } from "@/lib/domain/incidents";
import { AdminManageStatus } from "./AdminManageStatus";
import {
  ADMIN_USER_FILTERS,
  ADMIN_USER_FILTER_LABELS,
  formatUserRangeLabel,
  shouldSearchAllRoles,
  type AdminUserFilter,
} from "./user-list-query";
import {
  adminButtonClass as buttonClass,
  adminCardClass as cardClass,
  adminInputClass as inputClass,
  useAdminManage,
} from "./useAdminManage";

const userStatusLabel: Record<UserStatus, string> = {
  ACTIVE: "ใช้งานอยู่",
  PENDING: "รอพิจารณา",
  SUSPENDED: "ถูกระงับ",
  REJECTED: "ไม่อนุมัติ",
};

const compactActionButtonClass =
  "font-heading bg-primary-600 inline-flex min-h-11 shrink-0 items-center justify-center rounded-full px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:text-base";

const pagerButtonClass =
  "border-border-strong inline-flex min-h-11 items-center justify-center rounded-full border bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50 sm:text-base";

// ห้องสั่งการ /admin: ผู้ใช้และสิทธิ์ (กรองบทบาท + แบ่งหน้า TF-99) + ประเภทเหตุที่เปิดรับ
// กล่องจัดการหน่วย (สร้างหน่วย หัวหน้า ความสามารถ พิกัด) ย้ายไป /admin/units แล้ว (TF-100)
export function AdminManagement() {
  const {
    data,
    query,
    setQuery,
    filter,
    setFilter,
    setPage,
    loadingUsers,
    busy,
    message,
    error,
    send,
  } = useAdminManage();
  const [search, setSearch] = useState("");
  if (!data)
    return (
      <p role={error ? "alert" : "status"} className="mt-6">
        {error || "กำลังโหลดข้อมูล…"}
      </p>
    );

  const totalPages = Math.max(1, Math.ceil(data.usersTotal / data.usersPageSize));
  const rangeLabel = formatUserRangeLabel(
    data.usersPage,
    data.usersPageSize,
    data.users.length,
    data.usersTotal,
  );
  const searchingAllRoles = shouldSearchAllRoles(filter, query);

  return (
    <div className="mt-6 grid gap-6">
      <AdminManageStatus message={message} error={error} />
      <section aria-labelledby="users-heading" className={cardClass}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 id="users-heading" className="font-heading text-xl font-bold">
            ผู้ใช้และสิทธิ์
          </h2>
          <p data-testid="users-range" className="text-text-secondary text-sm font-medium">
            {rangeLabel}
          </p>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
          <form
            className="flex min-w-0 flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setQuery(search.trim());
            }}
          >
            <label className="min-w-0 flex-1">
              <span className="sr-only">ค้นหาผู้ใช้</span>
              <input
                className={inputClass}
                placeholder="ค้นหาชื่อผู้ใช้"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <button className={buttonClass} disabled={loadingUsers || busy}>
              ค้นหา
            </button>
            {query && (
              <button
                type="button"
                className={pagerButtonClass}
                disabled={loadingUsers || busy}
                onClick={() => {
                  setSearch("");
                  setQuery("");
                }}
              >
                ล้าง
              </button>
            )}
          </form>

          <label className="flex min-w-0 flex-col gap-1 sm:w-56">
            <span className="sr-only">กรองตามบทบาท</span>
            <select
              aria-label="กรองตามบทบาท"
              className={inputClass}
              value={filter}
              disabled={loadingUsers || busy}
              onChange={(event) => setFilter(event.target.value as AdminUserFilter)}
            >
              {ADMIN_USER_FILTERS.map((key) => (
                <option key={key} value={key}>
                  {ADMIN_USER_FILTER_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
        </div>

        {searchingAllRoles && (
          <p className="text-text-secondary mt-2 text-sm">
            กำลังค้นหาจากผู้ใช้ทุกบทบาท
          </p>
        )}

        {data.users.length > 0 ? (
          <ul
            aria-label="รายการผู้ใช้"
            className="border-border-default divide-border-default mt-4 divide-y rounded-xl border bg-white"
          >
            {data.users.map((user) => (
              <li
                key={user.id}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5 sm:px-4"
              >
                <div className="min-w-0 flex-1">
                  <p className="leading-snug font-semibold break-words">{user.display_name}</p>
                  <p className="text-text-secondary text-sm leading-snug">
                    {userRoleLabel[user.role]} ·{" "}
                    <span className={user.status === "SUSPENDED" ? "font-medium text-red-700" : undefined}>
                      {userStatusLabel[user.status]}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  className={compactActionButtonClass}
                  disabled={busy || loadingUsers || user.id === data.currentUserId}
                  title={
                    user.id === data.currentUserId ? "ไม่สามารถระงับบัญชีของตัวเอง" : undefined
                  }
                  onClick={() =>
                    void send(
                      {
                        action: "user_status",
                        userId: user.id,
                        status: user.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE",
                      },
                      user.status === "ACTIVE" ? "ระงับผู้ใช้แล้ว" : "เปิดใช้งานผู้ใช้แล้ว",
                    )
                  }
                >
                  {user.status === "ACTIVE" ? "ระงับผู้ใช้" : "อนุมัติผู้ใช้"}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <ul aria-label="รายการผู้ใช้" className="sr-only" />
        )}

        {data.users.length === 0 && <p className="text-text-secondary mt-4">ไม่พบผู้ใช้</p>}

        {totalPages > 1 && (
          <nav
            aria-label="เปลี่ยนหน้าผู้ใช้"
            className="mt-4 flex flex-wrap items-center justify-between gap-2"
          >
            <button
              type="button"
              className={pagerButtonClass}
              disabled={loadingUsers || busy || data.usersPage <= 1}
              onClick={() => setPage(Math.max(1, data.usersPage - 1))}
            >
              ก่อนหน้า
            </button>
            <span className="text-text-secondary text-sm font-medium">
              หน้า {data.usersPage} / {totalPages}
            </span>
            <button
              type="button"
              className={pagerButtonClass}
              disabled={loadingUsers || busy || data.usersPage >= totalPages}
              onClick={() => setPage(Math.min(totalPages, data.usersPage + 1))}
            >
              ถัดไป
            </button>
          </nav>
        )}
      </section>
      <section aria-labelledby="incident-heading" className={cardClass}>
        <h2 id="incident-heading" className="font-heading text-xl font-bold">
          ประเภทเหตุที่เปิดรับ
        </h2>
        <ul className="mt-4 grid gap-3">
          {data.incidents.map((incident) => (
            <li
              key={incident.code}
              className="border-border-default flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
            >
              <span>
                {INCIDENT_REGISTRY[incident.code]?.label.th ?? incident.code} ·{" "}
                {incident.is_enabled ? "เปิด" : "ปิด"}
                {!incident.content_approved && !incident.is_enabled && " · รอเนื้อหาผ่านการตรวจ"}
              </span>
              <button
                type="button"
                disabled={busy || (!incident.content_approved && !incident.is_enabled)}
                className={buttonClass}
                onClick={() =>
                  void send(
                    { action: "incident_type", code: incident.code, enabled: !incident.is_enabled },
                    "เปลี่ยนสถานะประเภทเหตุแล้ว",
                  )
                }
              >
                {incident.is_enabled ? "ปิดรับ" : "เปิดรับ"}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
