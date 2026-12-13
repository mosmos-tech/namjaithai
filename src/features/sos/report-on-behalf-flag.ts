"use client";

import { useEffect, useState } from "react";
import { createClient } from "../../lib/supabase/client";

/**
 * TF-101C: สวิตช์ feature_flags.REPORT_ON_BEHALF สำหรับเปิด/ปิดตัวเลือก "แจ้งแทนคนอื่น" ในขั้นที่ 1
 * - โหลดจากฐานข้อมูลทุกครั้งที่เปิดฟอร์ม และจำค่าล่าสุดไว้ในเครื่องสำหรับตอนออฟไลน์
 * - Fail-closed: ค่าเริ่มต้นคือ false (ปิด) จนกว่าจะอ่านได้ true และเซิร์ฟเวอร์ตรวจซ้ำใน create_sos_case เสมอ
 */
export const REPORT_ON_BEHALF_FLAG_STORAGE_KEY = "namjaithai-flag-report-on-behalf";

export type ReportOnBehalfFlagState = {
  enabled: boolean;
  source: "loading" | "network" | "cache" | "fallback";
};

export function readCachedReportOnBehalfFlag(
  storage: Pick<Storage, "getItem"> | undefined,
): boolean | null {
  try {
    const raw = storage?.getItem(REPORT_ON_BEHALF_FLAG_STORAGE_KEY);
    if (raw === "true") return true;
    if (raw === "false") return false;
    return null;
  } catch {
    return null;
  }
}

export function useReportOnBehalfFlag(): ReportOnBehalfFlagState {
  const [state, setState] = useState<ReportOnBehalfFlagState>({
    enabled: false,
    source: "loading",
  });

  useEffect(() => {
    let active = true;
    const cached = readCachedReportOnBehalfFlag(window.localStorage);
    void Promise.resolve().then(() => {
      if (active && cached !== null) {
        setState({ enabled: cached, source: "cache" });
      }
    });

    void (async () => {
      try {
        if (!navigator.onLine) throw new Error("offline");
        const { data, error } = await createClient()
          .from("feature_flags")
          .select("is_enabled")
          .eq("key", "REPORT_ON_BEHALF")
          .limit(1)
          .abortSignal(AbortSignal.timeout(5000));
        if (error) throw error;
        const enabled = data?.[0]?.is_enabled === true;
        try {
          window.localStorage.setItem(REPORT_ON_BEHALF_FLAG_STORAGE_KEY, String(enabled));
        } catch {
          // เก็บในเครื่องไม่ได้ ใช้ค่ารอบนี้ไปก่อน
        }
        if (active) setState({ enabled, source: "network" });
      } catch {
        if (active && cached === null) {
          setState({ enabled: false, source: "fallback" });
        }
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  return state;
}
