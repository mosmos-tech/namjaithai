"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { UserRole, UserStatus } from "@/lib/domain/roles";
import type { IncidentType } from "@/lib/domain/incidents";
import { ADMIN_USER_PAGE_SIZE, type AdminUserFilter } from "./user-list-query";

// TF-100 / TF-99: ข้อมูลและการบันทึกของ /api/admin/manage ใช้ร่วมกันสองหน้า
// /admin (ผู้ใช้และสิทธิ์แบบแบ่งหน้า + ประเภทเหตุ) และ /admin/units (หน่วยกู้ภัย — ไม่ต้องโหลดรายการผู้ใช้)
export type AdminUser = { id: string; display_name: string; role: UserRole; status: UserStatus };
export type AdminUnit = {
  id: string;
  name: string;
  province: string;
  lead_user_id: string | null;
  is_active: boolean;
  source: "DEMO" | "OSM" | "ADMIN";
  location_lat: number | null;
  location_lng: number | null;
};
export type AdminManageData = {
  currentUserId: string;
  users: AdminUser[];
  usersTotal: number;
  usersPage: number;
  usersPageSize: number;
  units: AdminUnit[];
  capabilities: { unit_id: string; capability: string }[];
  incidents: { code: IncidentType; is_enabled: boolean; content_approved: boolean }[];
  provinces: { name_th: string }[];
};

export const adminInputClass =
  "border-border-strong min-h-12 w-full min-w-0 rounded-lg border bg-white px-3 text-base";
export const adminButtonClass =
  "font-heading bg-primary-600 inline-flex min-h-12 items-center justify-center rounded-full px-5 font-semibold text-white disabled:opacity-50";
export const adminCardClass = "border-border-default bg-bg-surface rounded-2xl border p-5 sm:p-6";

/** โหลดข้อมูลแอดมิน (รองรับค้นหา กรองบทบาท แบ่งหน้าผู้ใช้) และส่งคำสั่งบันทึก แล้วโหลดใหม่ */
export function useAdminManage(options?: { includeUsers?: boolean }) {
  const includeUsers = options?.includeUsers ?? true;
  const [data, setData] = useState<AdminManageData | null>(null);
  const [query, setQueryState] = useState("");
  const [filter, setFilterState] = useState<AdminUserFilter>("STAFF");
  const [page, setPageState] = useState(1);
  const [requestTick, setRequestTick] = useState(0);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const requestSeq = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const setQuery = useCallback((next: string) => {
    setQueryState(next);
    setPageState(1);
    setRequestTick((tick) => tick + 1);
  }, []);

  const setFilter = useCallback((next: AdminUserFilter) => {
    setFilterState(next);
    setPageState(1);
    setRequestTick((tick) => tick + 1);
  }, []);

  // บังคับยิงโหลดซ้ำได้แม้เลขหน้าเท่าเดิม (เช่น กด "ถัดไป" ซ้ำหลังเน็ตหลุด/500)
  const setPage = useCallback((next: number) => {
    setPageState(Math.max(1, next));
    setRequestTick((tick) => tick + 1);
  }, []);

  const refresh = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeq.current;
    setLoadingUsers(true);
    try {
      const params = new URLSearchParams();
      if (includeUsers) {
        if (query) params.set("q", query);
        params.set("filter", filter);
        params.set("page", String(page));
        params.set("pageSize", String(ADMIN_USER_PAGE_SIZE));
      } else {
        params.set("includeUsers", "0");
      }
      const res = await fetch(`/api/admin/manage?${params.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) throw new Error("load failed");
      const json = (await res.json()) as AdminManageData;
      if (seq !== requestSeq.current) return;
      setData(json);
      setError("");
      if (includeUsers && json.usersPage !== page) setPageState(json.usersPage);
    } catch (caught) {
      if (controller.signal.aborted || seq !== requestSeq.current) return;
      throw caught;
    } finally {
      if (seq === requestSeq.current) setLoadingUsers(false);
    }
  }, [filter, includeUsers, page, query]);

  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    void Promise.resolve()
      .then(() => refreshRef.current())
      .catch(() => setError("โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่"));
    return () => {
      abortRef.current?.abort();
    };
  }, [filter, includeUsers, page, query, requestTick]);

  async function send(payload: Record<string, unknown>, success: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/admin/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("action failed");
      await refreshRef.current();
      setMessage(success);
      return true;
    } catch {
      setError("บันทึกไม่สำเร็จ กรุณาตรวจข้อมูลและลองอีกครั้ง");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return {
    data,
    query,
    setQuery,
    filter,
    setFilter,
    page,
    setPage,
    loadingUsers,
    busy,
    message,
    error,
    send,
  };
}
