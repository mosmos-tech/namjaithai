import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  RESCUE_ADMIN_TOPIC,
  RESCUE_CASE_CHANGED_EVENT,
  RESCUE_TEAM_LOCATION_CHANGED_EVENT,
  type RescueChannelStatus,
} from "@/lib/domain";
import { subscribeSharedBroadcastTopics } from "../broadcast-channel-pool";

type BroadcastHandler = () => void;
type SystemHandler = (payload: { status?: string; extension?: string }) => void;

type FakeChannel = {
  topic: string;
  broadcastHandlers: Map<string, BroadcastHandler[]>;
  systemHandlers: SystemHandler[];
  statusCallback: ((status: string) => void) | null;
  subscribeCalls: number;
  removed: boolean;
  on: (type: string, filter: { event?: string }, cb: (...args: unknown[]) => void) => FakeChannel;
  subscribe: (cb: (status: string) => void) => FakeChannel;
  emitStatus: (status: RescueChannelStatus) => void;
  emitBroadcast: (event: string) => void;
  emitSystem: (status: string, extension?: string) => void;
};

function createFakeClient(options?: {
  setAuth?: () => Promise<void>;
  removeChannel?: (ch: FakeChannel) => Promise<void>;
}) {
  const createdChannels: FakeChannel[] = [];
  const activeByTopic = new Map<string, FakeChannel>();

  const client = {
    realtime: {
      setAuth: vi.fn(options?.setAuth ?? (async () => {})),
    },
    channel: vi.fn((topic: string) => {
      // จำลองพฤติกรรม singleton ของ SupabaseClient: ถ้า channel เก่ายังไม่ถูก remove เสร็จ จะคืนตัวเดิม
      const existing = activeByTopic.get(topic);
      if (existing) return existing;
      const ch: FakeChannel = {
        topic,
        broadcastHandlers: new Map(),
        systemHandlers: [],
        statusCallback: null,
        subscribeCalls: 0,
        removed: false,
        on(type, filter, cb) {
          if (type === "broadcast" && filter.event) {
            const list = ch.broadcastHandlers.get(filter.event) ?? [];
            list.push(cb as BroadcastHandler);
            ch.broadcastHandlers.set(filter.event, list);
          } else if (type === "system") {
            ch.systemHandlers.push(cb as SystemHandler);
          }
          return ch;
        },
        subscribe(cb) {
          ch.subscribeCalls += 1;
          ch.statusCallback = cb;
          return ch;
        },
        emitStatus(status) {
          ch.statusCallback?.(status);
        },
        emitBroadcast(event) {
          for (const fn of ch.broadcastHandlers.get(event) ?? []) fn();
        },
        emitSystem(status, extension) {
          for (const fn of ch.systemHandlers) fn({ status, extension });
        },
      };
      createdChannels.push(ch);
      activeByTopic.set(topic, ch);
      return ch;
    }),
    removeChannel: vi.fn(async (ch: FakeChannel) => {
      if (options?.removeChannel) {
        await options.removeChannel(ch);
      }
      ch.removed = true;
      if (activeByTopic.get(ch.topic) === ch) activeByTopic.delete(ch.topic);
    }),
  };

  return {
    client: client as unknown as SupabaseClient,
    raw: client,
    createdChannels,
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("TF-107 subscribeSharedBroadcastTopics", () => {
  it("รอ removeChannel ตัวเก่าเสร็จก่อนสร้าง channel ใหม่ (กัน race ตอนเปลี่ยนหน้า SPA)", async () => {
    let resolveRemove!: () => void;
    const removeDeferred = new Promise<void>((resolve) => {
      resolveRemove = resolve;
    });
    const { client, raw, createdChannels } = createFakeClient({
      removeChannel: () => removeDeferred,
    });

    const firstStatuses: RescueChannelStatus[] = [];
    const sub1 = subscribeSharedBroadcastTopics({
      client,
      topics: ["rescue:province:พังงา"],
      listenTeam: true,
      onStatus: (s) => firstStatuses.push(s),
      onChange: vi.fn(),
    });
    await flush();
    expect(createdChannels).toHaveLength(1);
    createdChannels[0].emitStatus("SUBSCRIBED");
    expect(firstStatuses).toEqual(["SUBSCRIBED"]);

    // Unmount ตัวแรก → เริ่ม removeChannel แบบ async ที่ยังไม่เสร็จ
    sub1.unsubscribe();
    expect(raw.removeChannel).toHaveBeenCalledTimes(1);

    // Mount ตัวที่สองทันทีด้วย topic เดิมบน singleton client เดียวกัน
    const secondStatuses: RescueChannelStatus[] = [];
    const onChange2 = vi.fn();
    const sub2 = subscribeSharedBroadcastTopics({
      client,
      topics: ["rescue:province:พังงา"],
      listenTeam: true,
      onStatus: (s) => secondStatuses.push(s),
      onChange: onChange2,
    });
    await flush();
    // ห้ามเรียก client.channel ซ้ำระหว่างที่ removeChannel เดิมยังไม่จบ
    expect(createdChannels).toHaveLength(1);

    // เมื่อ removeChannel ตัวแรกจบแล้ว ตัวที่สองต้องสร้าง channel ใหม่และ SUBSCRIBED ได้
    resolveRemove();
    await flush();
    expect(createdChannels).toHaveLength(2);
    expect(createdChannels[1].removed).toBe(false);
    createdChannels[1].emitStatus("SUBSCRIBED");
    expect(secondStatuses).toEqual(["SUBSCRIBED"]);

    createdChannels[1].emitBroadcast(RESCUE_CASE_CHANGED_EVENT);
    expect(onChange2).toHaveBeenCalledTimes(1);
    sub2.unsubscribe();
  });

  it("แชร์ channel เดียวกันเมื่อมี 2 consumer พร้อมกัน และไม่ยิง callback หลังตัวแรก unmount", async () => {
    const { client, raw, createdChannels } = createFakeClient();
    const onChange1 = vi.fn();
    const onTeam1 = vi.fn();
    const onChange2 = vi.fn();
    const onTeam2 = vi.fn();
    const statuses2: RescueChannelStatus[] = [];

    const sub1 = subscribeSharedBroadcastTopics({
      client,
      topics: ["rescue:province:พังงา", "rescue:unit:u1"],
      listenTeam: true,
      onStatus: vi.fn(),
      onChange: onChange1,
      onTeamLocationChange: onTeam1,
    });
    await flush();
    expect(createdChannels).toHaveLength(2);
    createdChannels[0].emitStatus("SUBSCRIBED");
    createdChannels[1].emitStatus("SUBSCRIBED");

    // Consumer 2 mount ซ้อนบน topic เดียวกัน → ใช้ channel เดิมและได้ SUBSCRIBED ทันที
    const sub2 = subscribeSharedBroadcastTopics({
      client,
      topics: ["rescue:province:พังงา"],
      listenTeam: true,
      onStatus: (s) => statuses2.push(s),
      onChange: onChange2,
      onTeamLocationChange: onTeam2,
    });
    await flush();
    expect(createdChannels).toHaveLength(2);
    expect(statuses2).toEqual(["SUBSCRIBED"]);

    // Unmount consumer 1 → ต้องลบเฉพาะ unit:u1 (ref=0) แต่คง province:พังงา ไว้ให้ consumer 2
    sub1.unsubscribe();
    await flush();
    expect(raw.removeChannel).toHaveBeenCalledTimes(1);
    expect(createdChannels[1].removed).toBe(true);
    expect(createdChannels[0].removed).toBe(false);

    // Event บน province:พังงา ต้องไม่ยิงไปที่ consumer 1 ที่ unmount แล้ว แต่ต้องถึง consumer 2
    createdChannels[0].emitBroadcast(RESCUE_CASE_CHANGED_EVENT);
    createdChannels[0].emitBroadcast(RESCUE_TEAM_LOCATION_CHANGED_EVENT);
    expect(onChange1).not.toHaveBeenCalled();
    expect(onTeam1).not.toHaveBeenCalled();
    expect(onChange2).toHaveBeenCalledTimes(1);
    expect(onTeam2).toHaveBeenCalledTimes(1);

    // Unmount consumer 2 → removeChannel ตัวสุดท้าย
    sub2.unsubscribe();
    await flush();
    expect(raw.removeChannel).toHaveBeenCalledTimes(2);
    expect(createdChannels[0].removed).toBe(true);
  });

  it("ถ้า unmount ระหว่างรอ setAuth() ห้ามเปิด channel ค้าง", async () => {
    let resolveAuth!: () => void;
    const { client, createdChannels } = createFakeClient({
      setAuth: () => new Promise<void>((resolve) => (resolveAuth = resolve)),
    });
    const sub = subscribeSharedBroadcastTopics({
      client,
      topics: [RESCUE_ADMIN_TOPIC],
      listenTeam: false,
      onStatus: vi.fn(),
      onChange: vi.fn(),
    });
    sub.unsubscribe();
    resolveAuth();
    await flush();
    expect(createdChannels).toHaveLength(0);
  });

  it("topics ว่างแจ้ง CHANNEL_ERROR ทันทีเพื่อสลับไป polling 15 วิ", async () => {
    const { client, createdChannels } = createFakeClient();
    const statuses: RescueChannelStatus[] = [];
    const sub = subscribeSharedBroadcastTopics({
      client,
      topics: [],
      listenTeam: false,
      onStatus: (s) => statuses.push(s),
      onChange: vi.fn(),
    });
    await flush();
    expect(statuses).toEqual(["CHANNEL_ERROR"]);
    expect(createdChannels).toHaveLength(0);
    sub.unsubscribe();
  });
});
