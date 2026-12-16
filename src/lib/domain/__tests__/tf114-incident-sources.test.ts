import { describe, expect, it } from "vitest";
import { INCIDENT_REGISTRY, IncidentType, UNIVERSAL_DANGER_SIGNS } from "../incidents";

/**
 * TF-114: แหล่งอ้างอิงในทะเบียนเหตุ — ทุก source เป็น https และไม่มีลิงก์ที่เช็กแล้วว่าใช้ไม่ได้/ไม่เหมาะ
 * (คู่มือ สพฉ. 410634 ตอบ 404 · หน้าเทศบาลตำบลบ้านเดื่อเปลี่ยนเป็นหน้า กทม.)
 */
const DDC = "https://www.ddc.moph.go.th/uploads/publish/1666520250113085031.pdf";
const CBD = "https://tcep.or.th/sites/default/files/dispatch_final_.pdf";

function allSources(): { where: string; source: string | undefined }[] {
  return Object.values(IncidentType).flatMap((type) => {
    const def = INCIDENT_REGISTRY[type];
    return [
      ...def.dangerSigns.map((s) => ({ where: `${type} sign ${s.key}`, source: s.source })),
      ...def.waitingAdvice.map((a, i) => ({ where: `${type} advice ${i}`, source: a.source })),
      // ข้อที่ยังไม่มีแหล่ง (รอผู้ตรวจ TF-73) ไม่มี source — ไม่ต้องเช็ก
      ...(def.dangerHotline.source
        ? [{ where: `${type} hotline`, source: def.dangerHotline.source }]
        : []),
    ];
  });
}

describe("TF-114 แหล่งอ้างอิงในทะเบียนเหตุ", () => {
  it("ทุก source เป็น https และ parse เป็น URL ได้", () => {
    for (const { where, source } of allSources()) {
      expect(source, where).toMatch(/^https:\/\//);
      expect(() => new URL(source!), where).not.toThrow();
    }
  });

  it("ไม่มีลิงก์คู่มือ สพฉ. ที่ 404 และหน้าเทศบาลตำบลบ้านเดื่อเหลืออยู่", () => {
    for (const { where, source } of allSources()) {
      expect(source, where).not.toContain("410634_20250717133908");
      expect(source, where).not.toContain("tumbonbanduea.go.th");
    }
  });

  it("สัญญาณอันตรายรวม: หมดสติ/หายใจผิดปกติ = กรมควบคุมโรค · เลือดออกมาก/เจ็บหน้าอก = CBD กพฉ.", () => {
    const source = (key: string) => UNIVERSAL_DANGER_SIGNS.find((s) => s.key === key)?.source;
    expect(source("UNCONSCIOUS")).toBe(DDC);
    expect(source("ABNORMAL_BREATHING")).toBe(DDC);
    expect(source("SEVERE_BLEEDING")).toBe(CBD);
    expect(source("CHEST_PAIN")).toBe(CBD);
  });

  it("MEDICAL และ OTHER ใช้เอกสารกรมควบคุมโรค · ไฟไหม้ 199 อ้างหน้า กทม.", () => {
    for (const type of [IncidentType.MEDICAL, IncidentType.OTHER]) {
      const def = INCIDENT_REGISTRY[type];
      for (const item of [
        ...def.waitingAdvice,
        ...def.dangerSigns.slice(UNIVERSAL_DANGER_SIGNS.length),
      ]) {
        expect(item.source, type).toBe(DDC);
      }
    }
    expect(INCIDENT_REGISTRY.FIRE.dangerHotline).toMatchObject({
      number: "199",
      source: "https://gov.bangkok.go.th/",
    });
  });
});
