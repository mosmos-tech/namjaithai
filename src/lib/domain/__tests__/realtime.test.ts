import { describe, expect, it } from "vitest";
import { UserRole } from "../roles";
import {
  RESCUE_ADMIN_TOPIC,
  RESCUE_CASE_CHANGED_EVENT,
  RESCUE_POLL_INTERVAL_MS,
  RESCUE_REALTIME_DEBOUNCE_MS,
  RESCUE_TEAM_LOCATION_CHANGED_EVENT,
  aggregateChannelStatuses,
  buildRescueBroadcastTopics,
  canUseRealtime,
  isRealtimeEnabled,
  rescueProvinceTopic,
  rescueUnitTopic,
} from "../realtime";

describe("TF-27 realtime domain rules", () => {
  it("ใช้ค่าช่วงเวลา poll สำรอง 15 วินาที และ debounce ต่ำกว่าเกณฑ์ 3 วินาที", () => {
    expect(RESCUE_POLL_INTERVAL_MS).toBe(15_000);
    expect(RESCUE_REALTIME_DEBOUNCE_MS).toBeGreaterThan(0);
    expect(RESCUE_REALTIME_DEBOUNCE_MS).toBeLessThan(3_000);
  });

  it("canUseRealtime อนุญาตเฉพาะ RESCUER, UNIT_LEAD, ADMIN — ห้าม USER และผู้ไม่ล็อกอิน", () => {
    expect(canUseRealtime(UserRole.RESCUER)).toBe(true);
    expect(canUseRealtime(UserRole.UNIT_LEAD)).toBe(true);
    expect(canUseRealtime(UserRole.ADMIN)).toBe(true);

    expect(canUseRealtime(UserRole.USER)).toBe(false);
    expect(canUseRealtime(null)).toBe(false);
    expect(canUseRealtime(undefined)).toBe(false);
  });

  it("isRealtimeEnabled รองรับการปิด Realtime ทั้งระบบผ่าน env flag", () => {
    expect(isRealtimeEnabled(undefined)).toBe(true);
    expect(isRealtimeEnabled("")).toBe(true);
    expect(isRealtimeEnabled("true")).toBe(true);
    expect(isRealtimeEnabled("1")).toBe(true);

    expect(isRealtimeEnabled("false")).toBe(false);
    expect(isRealtimeEnabled(" FALSE ")).toBe(false);
    expect(isRealtimeEnabled("0")).toBe(false);
    expect(isRealtimeEnabled("off")).toBe(false);
    expect(isRealtimeEnabled("no")).toBe(false);
  });
});

describe("TF-107 broadcast topic builder and status aggregation", () => {
  it("ADMIN รับเฉพาะช่อง rescue:admin ช่องเดียวแม้ส่ง provinces/unitIds มาด้วย", () => {
    expect(
      buildRescueBroadcastTopics({
        role: UserRole.ADMIN,
        provinces: ["พังงา", "กระบี่"],
        unitIds: ["u1"],
      }),
    ).toEqual([RESCUE_ADMIN_TOPIC]);
    expect(RESCUE_CASE_CHANGED_EVENT).toBe("case_changed");
    expect(RESCUE_TEAM_LOCATION_CHANGED_EVENT).toBe("team_location_changed");
  });

  it("RESCUER และ UNIT_LEAD ได้ช่องจังหวัด + ช่องหน่วยแบบไม่ซ้ำและตัดค่าว่าง", () => {
    expect(
      buildRescueBroadcastTopics({
        role: UserRole.RESCUER,
        provinces: ["พังงา", "พังงา", " กระบี่ ", ""],
        unitIds: ["u2", "u1", "u1", "  "],
      }),
    ).toEqual([
      rescueProvinceTopic("กระบี่"),
      rescueProvinceTopic("พังงา"),
      rescueUnitTopic("u1"),
      rescueUnitTopic("u2"),
    ]);

    expect(
      buildRescueBroadcastTopics({
        role: UserRole.UNIT_LEAD,
        provinces: ["สตูล"],
        unitIds: [],
      }),
    ).toEqual(["rescue:province:สตูล"]);
  });

  it("USER / null / undefined หรือกู้ภัยที่ไม่มีหน่วยได้รายการว่าง", () => {
    expect(
      buildRescueBroadcastTopics({ role: UserRole.USER, provinces: ["สตูล"], unitIds: ["u1"] }),
    ).toEqual([]);
    expect(buildRescueBroadcastTopics({ role: null, provinces: ["สตูล"] })).toEqual([]);
    expect(buildRescueBroadcastTopics({ role: undefined, provinces: ["สตูล"] })).toEqual([]);
    expect(
      buildRescueBroadcastTopics({ role: UserRole.RESCUER, provinces: [], unitIds: [] }),
    ).toEqual([]);
  });

  it("aggregateChannelStatuses รวมสถานะหลายช่องอย่างถูกต้อง", () => {
    expect(aggregateChannelStatuses(["SUBSCRIBED", "SUBSCRIBED"])).toBe("SUBSCRIBED");
    expect(aggregateChannelStatuses(["SUBSCRIBED", null])).toBeNull();
    expect(aggregateChannelStatuses(["SUBSCRIBED", "CHANNEL_ERROR"])).toBe("CHANNEL_ERROR");
    expect(aggregateChannelStatuses(["TIMED_OUT", "SUBSCRIBED"])).toBe("TIMED_OUT");
    expect(aggregateChannelStatuses(["CLOSED", "SUBSCRIBED"])).toBe("CLOSED");
    expect(aggregateChannelStatuses([])).toBe("CHANNEL_ERROR");
  });
});
