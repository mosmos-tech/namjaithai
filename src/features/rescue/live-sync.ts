import {
  RESCUE_POLL_INTERVAL_MS,
  RESCUE_REALTIME_CONNECT_TIMEOUT_MS,
  RESCUE_REALTIME_DEBOUNCE_MS,
  RESCUE_REALTIME_SAFETY_REFRESH_MS,
  RESCUE_REALTIME_SYSTEM_ERROR_REFRESH_GAP_MS,
  canUseRealtime,
  type UserRole,
} from "@/lib/domain";

export type LiveSyncMode = "off" | "connecting" | "realtime" | "polling";
export type LiveSyncReason =
  "unauthorized" | "disabled" | "error" | "timeout" | "closed" | "offline" | null;

export type RealtimeChannelStatus = "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED";

export type RescueLiveStatus = {
  mode: LiveSyncMode;
  reason: LiveSyncReason;
  lastSyncedAt: number | null;
};

export type SubscribeChannelHandlers = {
  onStatus: (status: RealtimeChannelStatus) => void;
  onChange: () => void;
  /** TF-97: ข้อความ system จาก Realtime ("ok" / "error") · TF-105: extension บอกว่ามาจาก postgres_changes ไหม */
  onSystem?: (status: string, extension?: string) => void;
};

export type ChannelSubscription = {
  unsubscribe: () => void;
};

export type RescueLiveSyncOptions = {
  role: UserRole | null | undefined;
  realtimeEnabled?: boolean;
  catchUpOnFirstSubscribe?: boolean;
  subscribeChannel: (handlers: SubscribeChannelHandlers) => ChannelSubscription;
  onRefresh: () => Promise<boolean | void> | boolean | void;
  onStatusChange?: (status: RescueLiveStatus) => void;
  isHidden?: () => boolean;
  pollIntervalMs?: number;
  debounceMs?: number;
  connectTimeoutMs?: number;
  safetyRefreshMs?: number;
  systemErrorRefreshGapMs?: number;
};

export type RescueLiveSyncController = {
  start: () => void;
  dispose: () => void;
  getStatus: () => RescueLiveStatus;
  handleStatus: (status: RealtimeChannelStatus) => void;
  handleChange: () => void;
  handleSystem: (status: string, extension?: string) => void;
  handleVisibilityChange: (hidden: boolean) => void;
  handleOffline: () => void;
  handleOnline: () => void;
  notifyManualSync: () => void;
};

/**
 * ตัวคุมวงจรชีวิตการอัปเดตข้อมูลเคสฝั่งกู้ภัย/แอดมิน (TF-27)
 * แยก logic บริสุทธิ์ออกมาเพื่อทดสอบได้ครบทุกเงื่อนไขด้วย Vitest fake timers:
 * 1. กั้นสิทธิ์เด็ดขาด: USER / null ไม่เคยเรียก subscribeChannel หรือเริ่ม timer เลย
 * 2. เมื่อ Realtime หลุด/timeout/error/โควตาเต็ม สลับไป poll ทุก 15 วิ (ไม่ถูกรีเซ็ตโดย error ซ้ำจาก reconnect)
 * 3. เมื่อกลับมา SUBSCRIBED หลังเคยหลุด → catch-up รีเฟรชทันทีเพื่อไม่ให้เคสตกหล่น และปิด poll สำรอง
 * 4. หยุด poll ชั่วคราวเมื่อแท็บถูกซ่อน แล้ว catch-up ทันทีเมื่อกลับมาเปิดแท็บ
 * 5. TF-97: โหมด realtime ดึงตามสำรองทุก 60 วิ (นับใหม่ทุกครั้งที่ดึงเสร็จ เช่นหลังได้ event) กัน event หายเงียบ
 *    และข้อความ system "error" จาก Realtime ดึงตามทันที (ไม่เกิน 1 ครั้งต่อ 15 วิ)
 * 6. TF-105: Realtime เริ่มตัวอ่านการเปลี่ยนแปลงจากฐานข้อมูลใหม่เอง (rebalancing) แล้ว event ช่วงนั้นหายเงียบ
 *    channel ยัง SUBSCRIBED สัญญาณเดียวคือ system "Subscribed to PostgreSQL" (postgres_changes + ok) มาซ้ำ
 *    ครั้งแรกหลัง subscribe คือปกติ ครั้งที่ 2 ขึ้นไปดึงตามทันที (ไม่ใช้ตัวกัน 15 วิ ของ error: ครั้งนี้คือรอบที่ข้อมูลครบแล้ว)
 */
export function createRescueLiveSyncController(
  options: RescueLiveSyncOptions,
): RescueLiveSyncController {
  const {
    role,
    realtimeEnabled = true,
    catchUpOnFirstSubscribe = false,
    subscribeChannel,
    onRefresh,
    onStatusChange,
    isHidden = () => false,
    pollIntervalMs = RESCUE_POLL_INTERVAL_MS,
    debounceMs = RESCUE_REALTIME_DEBOUNCE_MS,
    connectTimeoutMs = RESCUE_REALTIME_CONNECT_TIMEOUT_MS,
    safetyRefreshMs = RESCUE_REALTIME_SAFETY_REFRESH_MS,
    systemErrorRefreshGapMs = RESCUE_REALTIME_SYSTEM_ERROR_REFRESH_GAP_MS,
  } = options;

  let status: RescueLiveStatus = { mode: "off", reason: null, lastSyncedAt: null };
  let disposed = false;
  let started = false;
  let needsCatchUp = false;
  let firstSubscription = true;
  let wasHiddenWhileRealtime = false;
  let inFlight = false;
  let rerunQueued = false;

  let subscription: ChannelSubscription | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingTrailingChange = false;
  let connectTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  let safetyTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSystemRefreshAt: number | null = null;
  // TF-105: นับ system ok ของ postgres_changes ใน channel รอบนี้ (เริ่มนับใหม่เมื่อหลุด/เปิด channel ใหม่)
  let postgresReadyCount = 0;

  function emit(next: RescueLiveStatus) {
    if (
      status.mode === next.mode &&
      status.reason === next.reason &&
      status.lastSyncedAt === next.lastSyncedAt
    ) {
      return;
    }
    status = next;
    onStatusChange?.(status);
  }

  function setMode(mode: LiveSyncMode, reason: LiveSyncReason) {
    emit({ ...status, mode, reason });
  }

  function clearConnectTimeout() {
    if (connectTimeoutTimer !== null) {
      clearTimeout(connectTimeoutTimer);
      connectTimeoutTimer = null;
    }
  }

  function clearDebounce() {
    pendingTrailingChange = false;
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  }

  function stopSafetyRefresh() {
    if (safetyTimer !== null) {
      clearTimeout(safetyTimer);
      safetyTimer = null;
    }
  }

  /** TF-97: (เริ่ม/นับใหม่) รอบดึงตามสำรอง — เฉพาะโหมด realtime ที่แท็บเปิดอยู่ */
  function restartSafetyRefresh() {
    stopSafetyRefresh();
    if (disposed || status.mode !== "realtime" || isHidden() || safetyRefreshMs <= 0) return;
    safetyTimer = setTimeout(() => {
      safetyTimer = null;
      void triggerRefresh();
    }, safetyRefreshMs);
  }

  function stopPolling() {
    if (pollTimer !== null) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  async function triggerRefresh(): Promise<void> {
    if (disposed) return;
    if (inFlight) {
      rerunQueued = true;
      return;
    }
    inFlight = true;
    pendingTrailingChange = false;
    try {
      const result = await onRefresh();
      if (!disposed && result !== false) {
        emit({ ...status, lastSyncedAt: Date.now() });
      }
    } catch {
      // ปล่อยให้รอบถัดไปลองใหม่โดยไม่ทำลายวงจร poll
    } finally {
      inFlight = false;
      if (rerunQueued && !disposed) {
        rerunQueued = false;
        await triggerRefresh();
      } else {
        // ดึงเสร็จแล้ว (จาก event / catch-up / รอบสำรอง) → นับรอบสำรองใหม่ ไม่ดึงซ้ำถี่
        restartSafetyRefresh();
      }
    }
  }

  function schedulePollIfNeeded() {
    if (disposed || status.mode !== "polling" || isHidden() || pollTimer !== null) return;
    pollTimer = setTimeout(async () => {
      pollTimer = null;
      await triggerRefresh();
      schedulePollIfNeeded();
    }, pollIntervalMs);
  }

  function enterPolling(reason: Exclude<LiveSyncReason, "unauthorized" | null>) {
    clearConnectTimeout();
    stopSafetyRefresh();
    setMode("polling", reason);
    // ไม่ล้าง pollTimer ถ้ากำลังนับถอยหลังอยู่แล้ว (กัน Phoenix error ซ้ำแล้วดันรอบ 15 วิออกไปเรื่อยๆ)
    schedulePollIfNeeded();
  }

  function runImmediatePollingCycle() {
    stopPolling();
    void triggerRefresh().then(() => {
      schedulePollIfNeeded();
    });
  }

  function handleStatus(nextStatus: RealtimeChannelStatus) {
    if (disposed || !started) return;

    if (nextStatus === "SUBSCRIBED") {
      clearConnectTimeout();
      stopPolling();
      const shouldCatchUp = needsCatchUp || (firstSubscription && catchUpOnFirstSubscribe);
      firstSubscription = false;
      needsCatchUp = false;
      setMode("realtime", null);
      if (shouldCatchUp) {
        void triggerRefresh();
      } else {
        restartSafetyRefresh();
      }
      return;
    }

    needsCatchUp = true;
    postgresReadyCount = 0;
    if (nextStatus === "TIMED_OUT") {
      enterPolling("timeout");
    } else if (nextStatus === "CLOSED") {
      enterPolling("closed");
    } else {
      enterPolling("error");
    }
  }

  function startCooldown() {
    if (debounceMs <= 0) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      if (disposed || !started) {
        pendingTrailingChange = false;
        return;
      }
      if (pendingTrailingChange) {
        pendingTrailingChange = false;
        startCooldown();
        void triggerRefresh();
      }
    }, debounceMs);
  }

  function handleChange() {
    if (disposed || !started || !canUseRealtime(role)) return;
    // leading-edge + cooldown: รอบแรกดึงทันทีโดยไม่ต้องรอ 250ms และรวม event ที่ตามมาติดๆ กัน
    if (debounceTimer !== null) {
      pendingTrailingChange = true;
      return;
    }
    startCooldown();
    void triggerRefresh();
  }

  function handleSystem(systemStatus: string, extension?: string) {
    if (disposed || !started) return;
    if (systemStatus === "ok" && extension === "postgres_changes") {
      postgresReadyCount += 1;
      // ok แรกมาก่อนหรือหลัง SUBSCRIBED ก็ได้ จึงนับแทนการดูลำดับ
      // แท็บซ่อนอยู่: ไม่ดึงตอนนี้ กลับมาเปิดแท็บจะ catch-up ให้เองอยู่แล้ว
      if (postgresReadyCount >= 2 && status.mode === "realtime" && !isHidden()) {
        void triggerRefresh();
      }
      return;
    }
    if (status.mode !== "realtime" || systemStatus !== "error") return;
    const now = Date.now();
    if (lastSystemRefreshAt !== null && now - lastSystemRefreshAt < systemErrorRefreshGapMs) return;
    lastSystemRefreshAt = now;
    void triggerRefresh();
  }

  function handleVisibilityChange(hidden: boolean) {
    if (disposed || !started) return;
    if (hidden) {
      stopPolling();
      stopSafetyRefresh();
      if (status.mode === "realtime") {
        wasHiddenWhileRealtime = true;
      }
      return;
    }

    if (status.mode === "polling") {
      runImmediatePollingCycle();
      return;
    }

    if (status.mode === "realtime" && wasHiddenWhileRealtime) {
      wasHiddenWhileRealtime = false;
      void triggerRefresh();
    } else {
      restartSafetyRefresh();
    }
  }

  function handleOffline() {
    if (disposed || !started || !canUseRealtime(role)) return;
    if (!realtimeEnabled) {
      setMode("polling", "disabled");
      return;
    }
    needsCatchUp = true;
    enterPolling("offline");
  }

  function handleOnline() {
    if (disposed || !started || !canUseRealtime(role)) return;
    if (status.mode === "polling") {
      if (realtimeEnabled) needsCatchUp = true;
      runImmediatePollingCycle();
    }
  }

  function notifyManualSync() {
    if (disposed) return;
    emit({ ...status, lastSyncedAt: Date.now() });
    if (status.mode === "polling" && !isHidden()) {
      stopPolling();
      schedulePollIfNeeded();
    }
  }

  function start() {
    if (started || disposed) return;
    started = true;

    if (!canUseRealtime(role)) {
      setMode("off", "unauthorized");
      return;
    }

    if (!realtimeEnabled) {
      enterPolling("disabled");
      return;
    }

    setMode("connecting", null);

    connectTimeoutTimer = setTimeout(() => {
      connectTimeoutTimer = null;
      if (disposed || status.mode === "realtime") return;
      needsCatchUp = true;
      setMode("polling", "timeout");
      runImmediatePollingCycle();
    }, connectTimeoutMs);

    try {
      subscription = subscribeChannel({
        onStatus: handleStatus,
        onChange: handleChange,
        onSystem: handleSystem,
      });
    } catch {
      needsCatchUp = true;
      enterPolling("error");
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    clearConnectTimeout();
    clearDebounce();
    stopPolling();
    stopSafetyRefresh();
    try {
      subscription?.unsubscribe();
    } catch {
      // ignore cleanup errors
    }
    subscription = null;
  }

  return {
    start,
    dispose,
    getStatus: () => status,
    handleStatus,
    handleChange,
    handleSystem,
    handleVisibilityChange,
    handleOffline,
    handleOnline,
    notifyManualSync,
  };
}
