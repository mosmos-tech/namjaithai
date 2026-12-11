import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import {
  RESCUE_ADMIN_TOPIC,
  RESCUE_CASE_CHANGED_EVENT,
  RESCUE_TEAM_LOCATION_CHANGED_EVENT,
  aggregateChannelStatuses,
  type RescueChannelStatus,
} from "@/lib/domain";

function mapChannelStatus(status: string): RescueChannelStatus | null {
  if (
    status === "SUBSCRIBED" ||
    status === "CHANNEL_ERROR" ||
    status === "TIMED_OUT" ||
    status === "CLOSED"
  ) {
    return status;
  }
  return null;
}

type TopicListener = {
  onChange: () => void;
  onTeamLocationChange?: () => void;
  onSystem?: (status: string, extension?: string) => void;
  onStatus: (status: RescueChannelStatus) => void;
};

type TopicEntry = {
  listeners: Set<TopicListener>;
  channel: RealtimeChannel | null;
  lastStatus: RescueChannelStatus | null;
  pendingRemoval: Promise<void> | null;
};

// เก็บสถานะช่องแบบ ref-counted ต่อ (SupabaseClient, topic) เพื่อแก้ปัญหา singleton client
// ที่อาจชนกับ channel เก่าซึ่งยัง removeChannel ไม่เสร็จตอนเปลี่ยนหน้า SPA / StrictMode remount
const poolByClient = new WeakMap<SupabaseClient, Map<string, TopicEntry>>();

function getEntry(client: SupabaseClient, topic: string): TopicEntry {
  let map = poolByClient.get(client);
  if (!map) {
    map = new Map();
    poolByClient.set(client, map);
  }
  let entry = map.get(topic);
  if (!entry) {
    entry = { listeners: new Set(), channel: null, lastStatus: null, pendingRemoval: null };
    map.set(topic, entry);
  }
  return entry;
}

function attachTopicChannel(client: SupabaseClient, topic: string, entry: TopicEntry) {
  if (entry.channel) return;
  const channel = client
    .channel(topic, { config: { private: true } })
    .on("broadcast", { event: RESCUE_CASE_CHANGED_EVENT }, () => {
      for (const listener of entry.listeners) listener.onChange();
    })
    // TF-97 / TF-105: ส่งต่อข้อความ system ให้ทุก consumer ที่ยัง active อยู่
    .on("system", {}, (payload: { status?: string; extension?: string }) => {
      const status = payload.status ?? "";
      for (const listener of entry.listeners) listener.onSystem?.(status, payload.extension);
    });

  if (topic === RESCUE_ADMIN_TOPIC || topic.startsWith("rescue:province:")) {
    channel.on("broadcast", { event: RESCUE_TEAM_LOCATION_CHANGED_EVENT }, () => {
      for (const listener of entry.listeners) listener.onTeamLocationChange?.();
    });
  }

  entry.channel = channel;
  channel.subscribe((next) => {
    // กัน callback ค้างจาก channel เก่าที่ถูก detach ไปแล้ว
    if (entry.channel !== channel) return;
    const mapped = mapChannelStatus(next);
    if (!mapped) return;
    entry.lastStatus = mapped;
    for (const listener of entry.listeners) listener.onStatus(mapped);
  });
}

function detachListener(client: SupabaseClient, topic: string, listener: TopicListener) {
  const map = poolByClient.get(client);
  const entry = map?.get(topic);
  if (!entry) return;
  entry.listeners.delete(listener);
  if (entry.listeners.size > 0 || !entry.channel) return;

  const channel = entry.channel;
  entry.channel = null;
  entry.lastStatus = null;
  const removal = Promise.resolve(client.removeChannel(channel))
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => {
      if (entry.pendingRemoval === removal) entry.pendingRemoval = null;
      if (entry.listeners.size === 0 && !entry.channel && !entry.pendingRemoval) {
        map?.delete(topic);
      }
    });
  entry.pendingRemoval = removal;
}

export function subscribeSharedBroadcastTopics(params: {
  client: SupabaseClient;
  topics: readonly string[];
  listenTeam: boolean;
  onStatus: (status: RescueChannelStatus) => void;
  onChange: () => void;
  onTeamLocationChange?: () => void;
  onSystem?: (status: string, extension?: string) => void;
}): { unsubscribe: () => void } {
  const { client, topics, listenTeam, onStatus, onChange, onTeamLocationChange, onSystem } = params;
  let disposed = false;
  const registered: { topic: string; listener: TopicListener }[] = [];

  if (topics.length === 0) {
    queueMicrotask(() => {
      if (!disposed) onStatus("CHANNEL_ERROR");
    });
    return {
      unsubscribe: () => {
        disposed = true;
      },
    };
  }

  const statuses: (RescueChannelStatus | null)[] = topics.map(() => null);

  const reportStatus = (idx: number, next: RescueChannelStatus) => {
    if (disposed) return;
    statuses[idx] = next;
    const aggregated = aggregateChannelStatuses(statuses);
    if (aggregated) onStatus(aggregated);
  };

  void (async () => {
    try {
      // ผูก JWT ปัจจุบันเข้า Realtime WebSocket ก่อน join private channel (RLS บน realtime.messages)
      await client.realtime.setAuth();
      if (disposed) return;

      await Promise.all(
        topics.map(async (topic, idx) => {
          const entry = getEntry(client, topic);
          // รอ removeChannel ของรอบก่อนหน้าจบก่อน (กันได้ channel สถานะ leaving ค้างแล้ว subscribe no-op)
          while (entry.pendingRemoval) {
            await entry.pendingRemoval;
            if (disposed) return;
          }
          if (disposed) return;

          const listener: TopicListener = {
            onChange: () => {
              if (!disposed) onChange();
            },
            onTeamLocationChange: listenTeam
              ? () => {
                  if (!disposed) onTeamLocationChange?.();
                }
              : undefined,
            onSystem: (status, extension) => {
              if (!disposed) onSystem?.(status, extension);
            },
            onStatus: (next) => reportStatus(idx, next),
          };

          entry.listeners.add(listener);
          registered.push({ topic, listener });

          if (entry.channel) {
            if (entry.lastStatus) reportStatus(idx, entry.lastStatus);
          } else {
            attachTopicChannel(client, topic, entry);
          }
        }),
      );
    } catch {
      if (!disposed) onStatus("CHANNEL_ERROR");
    }
  })();

  return {
    unsubscribe: () => {
      disposed = true;
      for (const { topic, listener } of registered.splice(0)) {
        detachListener(client, topic, listener);
      }
    },
  };
}
