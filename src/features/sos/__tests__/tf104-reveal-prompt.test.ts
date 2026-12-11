import { afterEach, describe, expect, it, vi } from "vitest";
import { arrivedAtConfirmation, revealPrompt } from "../reveal-prompt";

/**
 * TF-104: กล่อง "ได้รับความช่วยเหลือแล้วหรือยัง?" เลื่อนจอมาหาผู้แจ้งเฉพาะตอนสถานะเพิ่งเปลี่ยน
 * (ภาพรวมบนเบราว์เซอร์จริงอยู่ใน e2e/tf104-confirm-prompt-scroll.spec.ts)
 */
describe("TF-104 arrivedAtConfirmation", () => {
  it("เปลี่ยนจากสถานะอื่นเป็นรอยืนยัน = เลื่อน", () => {
    expect(arrivedAtConfirmation("ON_SITE", "AWAITING_CONFIRMATION")).toBe(true);
    expect(arrivedAtConfirmation("EN_ROUTE", "AWAITING_CONFIRMATION")).toBe(true);
  });

  it("เปิดหน้ามาก็รอยืนยันอยู่แล้ว (ยังไม่เคยเห็นสถานะ) = ไม่เลื่อน", () => {
    expect(arrivedAtConfirmation(null, "AWAITING_CONFIRMATION")).toBe(false);
    expect(arrivedAtConfirmation(undefined, "AWAITING_CONFIRMATION")).toBe(false);
  });

  it("ดึงข้อมูลรอบถัดไปแล้วยังรอยืนยัน หรือเปลี่ยนเป็นสถานะอื่น = ไม่เลื่อน", () => {
    expect(arrivedAtConfirmation("AWAITING_CONFIRMATION", "AWAITING_CONFIRMATION")).toBe(false);
    expect(arrivedAtConfirmation("AWAITING_CONFIRMATION", "RESOLVED")).toBe(false);
    expect(arrivedAtConfirmation("NEW", "ACCEPTED")).toBe(false);
  });
});

describe("TF-104 revealPrompt", () => {
  afterEach(() => vi.unstubAllGlobals());

  function setup(reduceMotion: boolean, headerHeight: number | null) {
    vi.stubGlobal("window", {
      matchMedia: (query: string) => ({ matches: reduceMotion && query.includes("reduce") }),
    });
    vi.stubGlobal("document", {
      querySelector: () =>
        headerHeight == null ? null : { getBoundingClientRect: () => ({ height: headerHeight }) },
    });
    const attrs = new Map<string, string>();
    const heading = {
      hasAttribute: (name: string) => attrs.has(name),
      setAttribute: (name: string, value: string) => attrs.set(name, value),
      focus: vi.fn(),
    };
    const element = {
      style: { scrollMarginTop: "" },
      scrollIntoView: vi.fn(),
      querySelector: () => heading,
    };
    revealPrompt(element as unknown as HTMLElement);
    return { element, heading, attrs };
  }

  it("เลื่อนแบบนุ่ม เผื่อที่ให้แถบบนสุด และย้ายโฟกัสไปหัวข้อโดยไม่กระชากจอ", () => {
    const { element, heading, attrs } = setup(false, 100);
    expect(element.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
    expect(element.style.scrollMarginTop).toBe("108px");
    expect(attrs.get("tabindex")).toBe("-1");
    expect(heading.focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("เครื่องตั้งลดการเคลื่อนไหว = กระโดดทันที", () => {
    const { element } = setup(true, null);
    expect(element.scrollIntoView).toHaveBeenCalledWith({ behavior: "auto", block: "start" });
    expect(element.style.scrollMarginTop).toBe("8px");
  });
});
