"use client";
import { useCallback, useEffect, useState } from "react";
import type { UserRole, UserStatus } from "@/lib/domain/roles";
import type { IncidentType } from "@/lib/domain/incidents";

// TF-100: ข้อมูลและการบันทึกของ /api/admin/manage ใช้ร่วมกันสองหน้า
// /admin (ผู้ใช้และสิทธิ์ + ประเภทเหตุ) และ /admin/units (หน่วยกู้ภัย) — API เดิม ไม่เปลี่ยน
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

/** โหลดข้อมูลแอดมิน (q = ค้นหาชื่อผู้ใช้) และส่งคำสั่งบันทึก แล้วโหลดใหม่ */
export function useAdminManage() {
  const [data, setData] = useState<AdminManageData | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    const res = await fetch(`/api/admin/manage?q=${encodeURIComponent(query)}`, {
      cache: "no-store",
    });
    if (!res.ok) throw new Error("load failed");
    setData((await res.json()) as AdminManageData);
  }, [query]);
  useEffect(() => {
    void Promise.resolve()
      .then(refresh)
      .catch(() => setError("โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่"));
  }, [refresh]);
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
      await refresh();
      setMessage(success);
      return true;
    } catch {
      setError("บันทึกไม่สำเร็จ กรุณาตรวจข้อมูลและลองอีกครั้ง");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { data, query, setQuery, busy, message, error, send };
}
