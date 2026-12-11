import { describe, expect, it } from "vitest";
import {
  CAPABILITY_FILTER_STORAGE_KEY,
  readCapabilityFilterPreference,
  writeCapabilityFilterPreference,
} from "../capability-filter-preference";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

const throwing = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
};

describe("TF-102 จำค่าตัวกรองความสามารถในเครื่อง", () => {
  it("ยังไม่เคยเลือก = ปิด (ไม่ซ่อนเคสใด)", () => {
    expect(readCapabilityFilterPreference(memoryStorage())).toBe(false);
    expect(readCapabilityFilterPreference(null)).toBe(false);
  });

  it("เปิดแล้วจำไว้ ปิดแล้วจำว่าปิด", () => {
    const storage = memoryStorage();
    writeCapabilityFilterPreference(storage, true);
    expect(storage.data.get(CAPABILITY_FILTER_STORAGE_KEY)).toBe("on");
    expect(readCapabilityFilterPreference(storage)).toBe(true);
    writeCapabilityFilterPreference(storage, false);
    expect(readCapabilityFilterPreference(storage)).toBe(false);
  });

  it("ค่าแปลกปลอมถือว่าปิด", () => {
    expect(
      readCapabilityFilterPreference(memoryStorage({ [CAPABILITY_FILTER_STORAGE_KEY]: "true" })),
    ).toBe(false);
  });

  it("เครื่องที่อ่าน/เขียนที่เก็บข้อมูลไม่ได้ (โหมดส่วนตัว) ไม่พัง และใช้ค่าปิด", () => {
    expect(readCapabilityFilterPreference(throwing)).toBe(false);
    expect(() => writeCapabilityFilterPreference(throwing, true)).not.toThrow();
  });
});
