import { describe, expect, it, vi } from "vitest";
import { INCIDENT_REGISTRY, INCIDENT_TYPE_ORDER, IncidentType } from "@/lib/domain/incidents";
import {
  formatAdviceSources,
  loadApprovedOtherIncidents,
  selectApprovedOtherIncidents,
} from "../approved-incidents";

describe("selectApprovedOtherIncidents (TF-94)", () => {
  it("คืนลิสต์ว่างเมื่อผ่านเฉพาะ FLOOD (น้ำท่วมมีคู่มือเต็มอยู่แล้ว)", () => {
    expect(selectApprovedOtherIncidents([IncidentType.FLOOD])).toEqual([]);
  });

  it("เรียงตาม INCIDENT_TYPE_ORDER และตัดรหัสที่ไม่รู้จักหรือซ้ำออก", () => {
    const result = selectApprovedOtherIncidents([
      "UNKNOWN_CODE",
      IncidentType.ANIMAL,
      IncidentType.FLOOD,
      IncidentType.FIRE,
      IncidentType.ANIMAL,
      IncidentType.COLLAPSE,
    ]);
    expect(result).toEqual([IncidentType.FIRE, IncidentType.COLLAPSE, IncidentType.ANIMAL]);
  });

  it("ทุกประเภทที่ไม่ใช่ FLOOD มี waitingAdvice ทั้ง TH/EN และแหล่งที่มา", () => {
    const nonFlood = INCIDENT_TYPE_ORDER.filter((code) => code !== IncidentType.FLOOD);
    expect(selectApprovedOtherIncidents(nonFlood)).toEqual(nonFlood);
    for (const code of nonFlood) {
      const advice = INCIDENT_REGISTRY[code].waitingAdvice;
      expect(advice.length).toBeGreaterThan(0);
      for (const item of advice) {
        expect(item.text.th.trim().length).toBeGreaterThan(0);
        expect(item.text.en.trim().length).toBeGreaterThan(0);
        expect(item.source.trim().length).toBeGreaterThan(0);
      }
    }
  });
});

describe("formatAdviceSources (TF-94)", () => {
  it("รวมแหล่งที่มาซ้ำเป็นรายการเดียว และแปลชื่อหน่วยงานตามภาษา", () => {
    const fireAdvice = INCIDENT_REGISTRY[IncidentType.FIRE].waitingAdvice;
    const thSources = formatAdviceSources(fireAdvice, "th");
    const enSources = formatAdviceSources(fireAdvice, "en");

    expect(thSources).toHaveLength(1);
    expect(thSources[0].href).toBe("https://www.disaster.go.th/apiv1/clickdownload/download/1606");
    expect(thSources[0].label).toContain("ปภ.");

    expect(enSources).toHaveLength(1);
    expect(enSources[0].href).toBe(thSources[0].href);
    expect(enSources[0].label).toContain("DDPM");
    expect(enSources[0].label).not.toMatch(/[\u0E00-\u0E7F]/);
  });

  it("ทุกประเภทเหตุในทะเบียนมีแหล่งที่มาแบบไม่มีอักษรไทยในโหมด EN และเป็นลิงก์ https", () => {
    for (const code of INCIDENT_TYPE_ORDER) {
      if (code === IncidentType.FLOOD) continue;
      const enSources = formatAdviceSources(INCIDENT_REGISTRY[code].waitingAdvice, "en");
      expect(enSources.length).toBeGreaterThan(0);
      for (const src of enSources) {
        expect(src.href).toMatch(/^https:\/\//);
        expect(src.label).not.toMatch(/[\u0E00-\u0E7F]/);
      }
    }
  });

  it("ไม่สร้าง href ให้ข้อความที่ไม่ใช่ http/https และตัด URL ที่เหมือนกันหลัง normalize ออก", () => {
    const result = formatAdviceSources(
      [
        { text: { th: "ก", en: "a" }, source: "javascript:alert(1)" },
        { text: { th: "ข", en: "b" }, source: "https://example.org" },
        { text: { th: "ค", en: "c" }, source: "https://example.org/" },
      ],
      "en",
    );
    expect(result).toEqual([
      { label: "javascript:alert(1)", href: null },
      { label: "example.org", href: "https://example.org/" },
    ]);
  });
});

describe("loadApprovedOtherIncidents (TF-94)", () => {
  it("อ่านเฉพาะแถวที่ content_approved = true พร้อม abortSignal timeout และกรอง FLOOD ออก", async () => {
    const abortSignal = vi.fn().mockResolvedValue({
      data: [{ code: "FLOOD" }, { code: "COLLAPSE" }, { code: "FIRE" }],
      error: null,
    });
    const eq = vi.fn().mockReturnValue({ abortSignal });
    const select = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ select });

    const codes = await loadApprovedOtherIncidents({ from });
    expect(from).toHaveBeenCalledWith("incident_types");
    expect(select).toHaveBeenCalledWith("code");
    expect(eq).toHaveBeenCalledWith("content_approved", true);
    expect(abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(codes).toEqual([IncidentType.FIRE, IncidentType.COLLAPSE]);
  });

  it("เมื่อฐานข้อมูล error หรือโยนข้อยกเว้น คืน [] เพื่อไม่แสดงเนื้อหาที่ยังไม่ผ่านการตรวจ", async () => {
    const errorClient = {
      from: () => ({
        select: () => ({
          eq: () => ({
            abortSignal: async () => ({ data: null, error: { message: "boom" } }),
          }),
        }),
      }),
    };
    expect(await loadApprovedOtherIncidents(errorClient)).toEqual([]);

    const throwingClient = {
      from: () => ({
        select: () => ({
          eq: () => ({
            abortSignal: async () => {
              throw new Error("offline");
            },
          }),
        }),
      }),
    };
    expect(await loadApprovedOtherIncidents(throwingClient)).toEqual([]);
  });
});
