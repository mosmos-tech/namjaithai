"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildRescueBroadcastTopics,
  canUseRealtime,
  isRealtimeEnabled,
  type UserRole,
} from "@/lib/domain";
import { createClient } from "@/lib/supabase/client";
import { subscribeSharedBroadcastTopics } from "./broadcast-channel-pool";
import {
  createRescueLiveSyncController,
  type RescueLiveStatus,
  type RescueLiveSyncController,
} from "./live-sync";

export type UseRescueCasesLiveOptions = {
  role: UserRole | null | undefined;
  /** TF-107: จังหวัดของหน่วยที่สังกัด สำหรับสมัคร Private Broadcast รายจังหวัด */
  provinces?: readonly string[];
  /** TF-107: รหัสหน่วยที่สังกัด สำหรับรับสัญญาณเคสที่ถืออยู่/ส่งต่อข้ามจังหวัด (TF-59) */
  unitIds?: readonly string[];
  enabled?: boolean;
  supabase?: SupabaseClient;
  onRefresh: () => Promise<boolean | void> | boolean | void;
  realtimeEnabled?: boolean;
  catchUpOnFirstSubscribe?: boolean;
  /**
   * TF-28 / TF-107: ฟังสัญญาณตำแหน่งทีม (team_location_changed) ในช่องจังหวัด/แอดมินเดียวกัน
   * ไม่เปิดช่องใหม่ — เรียกเมื่อมีคนในจังหวัดอัปเดต/หยุดแชร์ ให้หน้าเว็บดึงทั้งชุดใหม่ผ่าน RPC
   */
  onTeamLocationsChange?: () => void;
};

/**
 * React hook สำหรับซิงค์ข้อมูลเคสฝั่งกู้ภัย/แอดมินแบบเรียลไทม์ (TF-27 / TF-107)
 * - TF-107: ใช้ Private Broadcast แยกช่องตามจังหวัด/หน่วย/แอดมิน (ตรวจ RLS ครั้งเดียวตอนเชื่อมต่อบน realtime.messages)
 *   ผ่าน shared ref-counted channel pool เพื่อให้ SPA navigation / remount / concurrent mount ปลอดภัยบน singleton client
 * - ถ้า Realtime หลุด/timeout/โควตาเต็ม จะสลับไป poll ทุก 15 วินาที และ catch-up ทันทีเมื่อกลับมา SUBSCRIBED
 * - TF-97: ระหว่าง SUBSCRIBED ดึงตามสำรองทุก 60 วิ และเมื่อได้ข้อความ system "error"
 * - TF-105: ส่งต่อข้อความ system ให้ controller คงกลไก catch-up ครบเหมือนเดิม
 */
export function useRescueCasesLive({
  role,
  provinces,
  unitIds,
  enabled = true,
  supabase: providedClient,
  onRefresh,
  realtimeEnabled = isRealtimeEnabled(),
  catchUpOnFirstSubscribe = false,
  onTeamLocationsChange,
}: UseRescueCasesLiveOptions): RescueLiveStatus & { notifyManualSync: () => void } {
  const allowed = canUseRealtime(role);
  const active = enabled && allowed;
  const controllerRef = useRef<RescueLiveSyncController | null>(null);
  const onRefreshRef = useRef(onRefresh);
  const onTeamRef = useRef(onTeamLocationsChange);
  const listenTeam = onTeamLocationsChange !== undefined;

  const topics = useMemo(
    () => buildRescueBroadcastTopics({ role, provinces, unitIds }),
    [role, provinces, unitIds],
  );
  const topicsKey = JSON.stringify(topics);

  const [status, setStatus] = useState<RescueLiveStatus>(() => ({
    mode: !allowed ? "off" : realtimeEnabled ? "connecting" : "polling",
    reason: !allowed ? "unauthorized" : realtimeEnabled ? null : "disabled",
    lastSyncedAt: null,
  }));

  useEffect(() => {
    onRefreshRef.current = onRefresh;
    onTeamRef.current = onTeamLocationsChange;
  }, [onRefresh, onTeamLocationsChange]);

  useEffect(() => {
    if (!active) {
      return;
    }

    const activeTopics = JSON.parse(topicsKey) as string[];
    const client = providedClient ?? createClient();
    const controller = createRescueLiveSyncController({
      role,
      realtimeEnabled,
      catchUpOnFirstSubscribe,
      isHidden: () => (typeof document !== "undefined" ? document.hidden : false),
      onRefresh: () => onRefreshRef.current(),
      onStatusChange: (next) => setStatus(next),
      subscribeChannel: (handlers) =>
        subscribeSharedBroadcastTopics({
          client,
          topics: activeTopics,
          listenTeam,
          onStatus: handlers.onStatus,
          onChange: handlers.onChange,
          onTeamLocationChange: () => onTeamRef.current?.(),
          onSystem: handlers.onSystem,
        }),
    });

    controllerRef.current = controller;
    controller.start();

    const onVisibility = () => controller.handleVisibilityChange(document.hidden);
    const onOffline = () => controller.handleOffline();
    const onOnline = () => controller.handleOnline();

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [
    active,
    catchUpOnFirstSubscribe,
    listenTeam,
    providedClient,
    realtimeEnabled,
    role,
    topicsKey,
  ]);

  const notifyManualSync = useCallback(() => {
    controllerRef.current?.notifyManualSync();
  }, []);

  if (!allowed) {
    return {
      mode: "off",
      reason: "unauthorized",
      lastSyncedAt: null,
      notifyManualSync,
    };
  }

  return {
    ...status,
    notifyManualSync,
  };
}
