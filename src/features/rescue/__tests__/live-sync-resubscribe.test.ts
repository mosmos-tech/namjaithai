import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UserRole } from "@/lib/domain";
import { createRescueLiveSyncController, type SubscribeChannelHandlers } from "../live-sync";

/**
 * TF-105: Realtime เริ่มตัวอ่านการเปลี่ยนแปลงจากฐานข้อมูลใหม่เอง (rebalancing ทุก ~10 นาทีในเครื่อง)
 * event ช่วง 3–5 วินาทีนั้นหายเงียบ channel ยัง SUBSCRIBED — สัญญาณเดียวคือ system
 * {"extension":"postgres_changes","status":"ok","message":"Subscribed to PostgreSQL"} มาซ้ำ
 */
function setup(options?: { hidden?: { value: boolean } }) {
  let handlers: SubscribeChannelHandlers | null = null;
  const onRefresh = vi.fn(async () => true);
  const hidden = options?.hidden ?? { value: false };
  const controller = createRescueLiveSyncController({
    role: UserRole.RESCUER,
    realtimeEnabled: true,
    subscribeChannel: (h) => {
      handlers = h;
      return { unsubscribe: () => undefined };
    },
    onRefresh,
    isHidden: () => hidden.value,
    pollIntervalMs: 15_000,
    debounceMs: 250,
    connectTimeoutMs: 15_000,
  });
  const on = () => {
    if (!handlers) throw new Error("Channel not subscribed");
    return handlers;
  };
  return {
    controller,
    onRefresh,
    hidden,
    status: (s: "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED") => on().onStatus(s),
    postgresReady: () => on().onSystem?.("ok", "postgres_changes"),
    system: (status: string, extension?: string) => on().onSystem?.(status, extension),
  };
}

describe("TF-105 Realtime เริ่มอ่านฐานข้อมูลใหม่ (system ok ซ้ำ)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("ok ครั้งแรกหลัง subscribe ไม่ดึง · ครั้งที่ 2 ขึ้นไปดึงทันทีทุกครั้ง", async () => {
    const ctx = setup();
    ctx.controller.start();
    ctx.status("SUBSCRIBED");
    ctx.postgresReady();
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.onRefresh).not.toHaveBeenCalled();

    // ~10 นาทีต่อมา Realtime เริ่มอ่านใหม่
    await vi.advanceTimersByTimeAsync(30_000);
    ctx.postgresReady();
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.onRefresh).toHaveBeenCalledTimes(1);

    // รอบถัดไปก็ดึงอีก (ไม่ติดตัวกัน 15 วิ ของ system error)
    await vi.advanceTimersByTimeAsync(5_000);
    ctx.postgresReady();
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.onRefresh).toHaveBeenCalledTimes(2);
    ctx.controller.dispose();
  });

  it("ok แรกมาก่อน SUBSCRIBED ก็ยังนับเป็นครั้งแรก", async () => {
    const ctx = setup();
    ctx.controller.start();
    ctx.postgresReady();
    ctx.status("SUBSCRIBED");
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.onRefresh).not.toHaveBeenCalled();
    ctx.postgresReady();
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.onRefresh).toHaveBeenCalledTimes(1);
    ctx.controller.dispose();
  });

  it("system error ดึงไปแล้วไม่กี่วินาที ok ที่ตามมายังดึงได้ (ข้อมูลช่วงที่หายครบหลัง ok)", async () => {
    const ctx = setup();
    ctx.controller.start();
    ctx.status("SUBSCRIBED");
    ctx.postgresReady();
    ctx.system("error", "postgres_changes");
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.onRefresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4_000);
    ctx.postgresReady();
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.onRefresh).toHaveBeenCalledTimes(2);
    ctx.controller.dispose();
  });

  it("หลุดแล้วต่อใหม่: catch-up จาก SUBSCRIBED ครั้งเดียว ok แรกของรอบใหม่ไม่ดึงซ้ำ", async () => {
    const ctx = setup();
    ctx.controller.start();
    ctx.status("SUBSCRIBED");
    ctx.postgresReady();
    ctx.status("CLOSED");
    ctx.status("SUBSCRIBED");
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.onRefresh).toHaveBeenCalledTimes(1);
    ctx.postgresReady();
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.onRefresh).toHaveBeenCalledTimes(1);
    ctx.controller.dispose();
  });

  it("ok ที่ไม่ใช่ของ postgres_changes ไม่นับ", async () => {
    const ctx = setup();
    ctx.controller.start();
    ctx.status("SUBSCRIBED");
    ctx.postgresReady();
    ctx.system("ok");
    ctx.system("ok", "broadcast");
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.onRefresh).not.toHaveBeenCalled();
    ctx.controller.dispose();
  });

  it("แท็บซ่อนอยู่ไม่ดึง แล้ว catch-up ตอนกลับมาเปิดแท็บ", async () => {
    const ctx = setup();
    ctx.controller.start();
    ctx.status("SUBSCRIBED");
    ctx.postgresReady();
    ctx.hidden.value = true;
    ctx.controller.handleVisibilityChange(true);
    ctx.postgresReady();
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.onRefresh).not.toHaveBeenCalled();
    ctx.hidden.value = false;
    ctx.controller.handleVisibilityChange(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.onRefresh).toHaveBeenCalledTimes(1);
    ctx.controller.dispose();
  });

  it("หลัง dispose ไม่ดึง", async () => {
    const ctx = setup();
    ctx.controller.start();
    ctx.status("SUBSCRIBED");
    ctx.postgresReady();
    ctx.controller.dispose();
    ctx.postgresReady();
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.onRefresh).not.toHaveBeenCalled();
  });
});
