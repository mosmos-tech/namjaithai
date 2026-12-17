import { describe, expect, it } from "vitest";
import { selectCaseBarDisplay, syncDeviceCases, type CaseBarEntry } from "../case-bar";
import { markDeviceCaseBystander, readDeviceCases, rememberDeviceCase } from "../device-cases";

function memoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => [...store.keys()][index] ?? null,
    removeItem: (key: string) => void store.delete(key),
    setItem: (key: string, value: string) => void store.set(key, value),
  };
}

const awaiting = (bystander?: true): CaseBarEntry => ({
  ref: {
    caseCode: "FL-2612-0001",
    trackingToken: "a".repeat(32),
    confirmationToken: "b".repeat(32),
    ...(bystander ? { bystander } : {}),
  },
  status: "AWAITING_CONFIRMATION",
});

// TF-111C: ผู้พบเห็นเหตุไม่มีปุ่มยืนยันปิดเคสในแถบเคสของเครื่อง (เซิร์ฟเวอร์ปฏิเสธ SOS52 ด้วย)
describe("TF-111C แถบเคส: ผู้พบเห็นเหตุ", () => {
  it("เคสผู้พบเห็นที่รอยืนยัน แสดงแบบติดตาม ไม่ใช่ปุ่มยืนยัน", () => {
    expect(selectCaseBarDisplay([awaiting()], "/")?.mode).toBe("confirm");
    expect(selectCaseBarDisplay([awaiting(true)], "/")?.mode).toBe("track");
  });

  it("sync จำธงผู้พบเห็นจาก reportedByBystander ของเซิร์ฟเวอร์ และคงไว้เมื่อสถานะเปลี่ยน", async () => {
    const storage = memoryStorage();
    rememberDeviceCase(storage, awaiting().ref);
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({ status: "AWAITING_CONFIRMATION", reportedByBystander: true }),
      )) as typeof fetch;
    const result = await syncDeviceCases({ storage, fetchImpl });
    expect(readDeviceCases(storage)[0]?.bystander).toBe(true);
    expect(readDeviceCases(storage)[0]?.confirmationToken).toBe("b".repeat(32));
    expect(selectCaseBarDisplay(result.entries, "/")?.mode).toBe("track");
  });

  it("เคสแจ้งเองไม่ถูกติดธง", async () => {
    const storage = memoryStorage();
    rememberDeviceCase(storage, awaiting().ref);
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({ status: "AWAITING_CONFIRMATION", reportedByBystander: false }),
      )) as typeof fetch;
    await syncDeviceCases({ storage, fetchImpl });
    expect(readDeviceCases(storage)[0]?.bystander).toBeUndefined();
  });

  it("markDeviceCaseBystander ไม่ทำอะไรถ้าไม่มีเคสนั้น", () => {
    const storage = memoryStorage();
    markDeviceCaseBystander(storage, "XX-0000", { silent: true });
    expect(readDeviceCases(storage)).toEqual([]);
  });
});
