import { describe, it, expect, vi } from "vitest";
import {
  handleCreateSosCase,
  extractClientIp,
  resolveIdempotencyKey,
  type SosCaseRpcClient,
  type CreateSosCaseRpcRow,
} from "../server/create-case";
import { smsCaseBody } from "../../sms/inbound";
import { parseSmsSos } from "../../../lib/domain/sms-sos";
import { Urgency, WaterLevel, Need, CaseStatus, IncidentType } from "../../../lib/domain";

const validPayload = {
  consent: true,
  healthConsent: true,
  dangerSigns: [],
  canSelfEvacuate: false,
  waterLevel: WaterLevel.WAIST_CHEST,
  lat: 13.7563,
  lng: 100.5018,
  accuracyM: 15,
  province: "กรุงเทพมหานคร",
  district: "พระนคร",
  subdistrict: "พระบรมมหาราชวัง",
  landmark: "บ้านไม้สองชั้น หน้าวัดพระแก้ว",
  adults: 2,
  elderly: 1,
  bedridden: 1,
  children: 0,
  pets: 1,
  needs: [Need.EVACUATION_BOAT, Need.MEDICINE],
  name: "สมชาย ใจดี",
  phone: "081-234-5678",
  lineId: "somchai_sos",
  notes: "น้ำขึ้นเร็วมาก ต้องการเรือด่วน",
};

function createInMemoryRpcMock() {
  const store = new Map<string, CreateSosCaseRpcRow>();
  let seq = 0;

  const rpc = vi.fn<SosCaseRpcClient["rpc"]>(async (_fn, args) => {
    const existing = store.get(args.p_idempotency_key);
    if (existing) {
      return {
        data: [{ ...existing, replayed: true }],
        error: null,
      };
    }

    seq += 1;
    const created: CreateSosCaseRpcRow = {
      case_id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
      case_code: `FL-2610-${String(seq).padStart(4, "0")}`,
      tracking_token: `tok_${String(seq).padStart(28, "0")}`,
      status: CaseStatus.NEW,
      created_at: "2026-10-29T13:00:00.000Z",
      replayed: false,
    };
    store.set(args.p_idempotency_key, created);

    return {
      data: [created],
      error: null,
    };
  });

  return { supabase: { rpc } satisfies SosCaseRpcClient, rpc, store };
}

describe("handleCreateSosCase (TF-12)", () => {
  it("เกณฑ์ข้อ 1: ส่งข้อมูลครบถ้วน ตอบ 201 พร้อมรหัสเคส (FL-YYMM-NNNN) และ trackingToken", async () => {
    const { supabase, rpc } = createInMemoryRpcMock();
    const headers = new Headers({
      "Idempotency-Key": "idem-key-001",
      "x-forwarded-for": "203.0.113.10, 10.0.0.1",
    });

    const result = await handleCreateSosCase({
      rawBody: validPayload,
      headers,
      supabase,
      now: new Date("2026-10-29T13:00:00.000Z"),
    });

    expect(result.status).toBe(201);
    if (result.status !== 201) throw new Error("Expected 201");

    expect(result.body.caseCode).toBe("FL-2610-0001");
    expect(result.body.trackingToken).toBe("tok_0000000000000000000000000001");
    expect(result.body.status).toBe(CaseStatus.NEW);
    expect(result.body.replayed).toBe(false);
    // TF-55: ระดับคำนวณที่เซิร์ฟเวอร์ (น้ำเอว–อก + ออกเองไม่ได้ = แดง) และไม่ส่งระดับ/คะแนนกลับไปให้ผู้แจ้ง
    expect(result.body).not.toHaveProperty("priorityScore");
    expect(result.body).not.toHaveProperty("urgency");
    expect(rpc.mock.calls[0]?.[1].p_payload.urgency).toBe(Urgency.RED);
    expect(rpc.mock.calls[0]?.[1].p_payload.triageReasons).toEqual(["WATER_CHEST_TRAPPED"]);
    // คะแนน: RED (10000) + WAIST_CHEST (2*5=10) + bedridden (1*5=5) + elderly (1*2=2) = 10017
    expect(rpc.mock.calls[0]?.[1].p_priority_score).toBe(10017);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0]?.[1].p_payload.phone).toBe("0812345678");
    expect(rpc.mock.calls[0]?.[1].p_client_ip).toBe("203.0.113.10");
  });

  it("เกณฑ์ข้อ 2: ส่งซ้ำด้วย Idempotency-Key เดิม ไม่เกิดเคสใหม่ และได้รหัสเคสเดิมกลับมา (status 200)", async () => {
    const { supabase, store } = createInMemoryRpcMock();
    const headers = new Headers({ "Idempotency-Key": "idem-duplicate-key" });

    const first = await handleCreateSosCase({
      rawBody: validPayload,
      headers,
      supabase,
    });
    const second = await handleCreateSosCase({
      rawBody: validPayload,
      headers,
      supabase,
    });

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    if (
      first.status !== 201 ||
      second.status !== 200 ||
      "supplemented" in first.body ||
      "supplemented" in second.body
    ) {
      throw new Error("Unexpected status");
    }

    expect(second.body.caseId).toBe(first.body.caseId);
    expect(second.body.caseCode).toBe(first.body.caseCode);
    expect(second.body.trackingToken).toBe(first.body.trackingToken);
    expect(second.body.replayed).toBe(true);
    expect(store.size).toBe(1);
  });

  it("เกณฑ์ข้อ 3: ข้อมูลไม่ครบ ตอบ 400 พร้อมระบุรายชื่อช่องที่ผิดใน fieldErrors และ fields", async () => {
    const { supabase, rpc } = createInMemoryRpcMock();

    const result = await handleCreateSosCase({
      rawBody: {
        canSelfEvacuate: false,
        // ขาด lat, lng, landmark, จำนวนคน, ชื่อ, เบอร์โทร (waterLevel ไม่บังคับ)
      },
      headers: new Headers({ "Idempotency-Key": "idem-invalid-001" }),
      supabase,
    });

    expect(result.status).toBe(400);
    if (result.status !== 400) throw new Error("Expected 400");

    // TF-113: จุดสังเกตไม่บังคับ (เปลี่ยนการออกแบบ): landmark ไม่อยู่ในรายการช่องที่ขาดแล้ว
    expect(result.body.fields).toEqual(expect.arrayContaining(["lat", "lng", "name", "phone"]));
    expect(result.body.fieldErrors.waterLevel).toBeUndefined();
    expect(result.body.fieldErrors.landmark).toBeUndefined();
    expect(result.body.fieldErrors.phone).toBeDefined();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("เกณฑ์ข้อ 3 (ต่อ): จำนวนคนรวมเป็น 0 หรือเลือก OTHER แต่ไม่ระบุรายละเอียด ตอบ 400 พร้อมบอกช่องที่ผิด", async () => {
    const { supabase } = createInMemoryRpcMock();

    const result = await handleCreateSosCase({
      rawBody: {
        ...validPayload,
        adults: 0,
        elderly: 0,
        bedridden: 0,
        children: 0,
        needs: [Need.OTHER],
        otherDetail: "   ",
        phone: "12345",
      },
      headers: new Headers(),
      supabase,
    });

    expect(result.status).toBe(400);
    if (result.status !== 400) throw new Error("Expected 400");

    expect(result.body.fieldErrors.adults).toContain("ต้องมีผู้ติดค้างอย่างน้อย 1 คน");
    expect(result.body.fieldErrors.otherDetail).toContain("กรุณาระบุรายละเอียดสิ่งที่ต้องการอื่นๆ");
    expect(result.body.fieldErrors.phone).toBeDefined();
  });

  it("ส่งหัว Idempotency-Key เป็นค่าว่าง ตอบ 400 พร้อมระบุช่อง Idempotency-Key", async () => {
    const { supabase } = createInMemoryRpcMock();

    const result = await handleCreateSosCase({
      rawBody: validPayload,
      headers: new Headers({ "Idempotency-Key": "   " }),
      supabase,
    });

    expect(result.status).toBe(400);
    if (result.status !== 400) throw new Error("Expected 400");
    expect(result.body.fields).toContain("Idempotency-Key");
  });

  it("ส่งถี่เกินกำหนด (SOS29) ตอบ 429 พร้อมหัว Retry-After", async () => {
    const supabase: SosCaseRpcClient = {
      rpc: vi.fn(async () => ({
        data: null,
        error: {
          code: "SOS29",
          message: "rate limit exceeded for phone",
          details: "phone",
          hint: "1800",
        },
      })),
    };

    const result = await handleCreateSosCase({
      rawBody: validPayload,
      headers: new Headers({ "Idempotency-Key": "idem-rate-limit" }),
      supabase,
    });

    expect(result.status).toBe(429);
    if (result.status !== 429) throw new Error("Expected 429");
    expect(result.headers["Retry-After"]).toBe("1800");
    expect(result.body.retryAfterSeconds).toBe(1800);
    expect(result.body.error).toContain("1669");
  });
});

describe("handleCreateSosCase — TF-88 ใช้คำตอบเฉพาะประเภทเหตุคำนวณระดับ", () => {
  async function send(body: Record<string, unknown>) {
    const { supabase, rpc } = createInMemoryRpcMock();
    const result = await handleCreateSosCase({
      rawBody: body,
      headers: new Headers({ "Idempotency-Key": `idem-tf88-${Math.random()}` }),
      supabase,
    });
    return { result, payload: rpc.mock.calls[0]?.[1].p_payload };
  }
  const { waterLevel: _w, ...nonFlood } = validPayload;
  void _w;
  // ออกเองได้ ไม่มีกลุ่มเปราะบาง ไม่ติ๊กสัญญาณอันตราย — ระดับมาจากคำตอบเฉพาะประเภทเหตุเท่านั้น
  const calm = { ...nonFlood, canSelfEvacuate: true, elderly: 0, bedridden: 0, pets: 0 };

  it("งูกัด ไม่มีอาการ: แดง INCIDENT_CRITICAL จาก hasBittenOrStung ใน sensitive", async () => {
    const { result, payload } = await send({
      ...calm,
      incidentType: IncidentType.ANIMAL,
      needs: [Need.ANIMAL_RESPONSE],
      details: { animalType: "SNAKE", isInsideHome: true, hasBittenOrStung: true },
    });
    expect(result.status).toBe(201);
    expect(payload?.urgency).toBe(Urgency.RED);
    expect(payload?.triageReasons).toEqual(["INCIDENT_CRITICAL"]);
    // ข้อมูลสุขภาพยังแยกไป sensitive เหมือนเดิม
    expect(payload?.details).not.toHaveProperty("hasBittenOrStung");
    expect(payload?.sensitive).toMatchObject({ hasBittenOrStung: true });
  });

  it("รถชน มีคนติดค้าง ไม่ติ๊กสัญญาณอันตราย: แดง", async () => {
    const { payload } = await send({
      ...calm,
      incidentType: IncidentType.ROAD_ACCIDENT,
      needs: [],
      details: { vehicleTypes: ["CAR"], isTrapped: true, injuredCount: 0 },
    });
    expect(payload?.urgency).toBe(Urgency.RED);
    expect(payload?.triageReasons).toEqual(["INCIDENT_CRITICAL"]);
  });

  it("SMS น้ำท่วม (ไม่มี details) ได้ระดับและเหตุผลเหมือนก่อน TF-88", async () => {
    const parsed = parseSmsSos("SOS FLOOD 13.75,100.50 P3 E1 WAIST_CHEST");
    if (!parsed.ok) throw new Error(parsed.reason);
    const { payload } = await send(smsCaseBody(parsed.data, "0812345678"));
    // ออกเองไม่ได้ (SMS ถือว่าติดอยู่) + น้ำเอว–อก = แดง WATER_CHEST_TRAPPED ตามตาราง TF-55
    expect(payload?.urgency).toBe(Urgency.RED);
    expect(payload?.triageReasons).toEqual(["WATER_CHEST_TRAPPED"]);
  });

  it("งูเข้าบ้าน ไม่มีใครถูกกัด ต้องการแค่ทีมจัดการสัตว์: เขียว", async () => {
    const { payload } = await send({
      ...calm,
      incidentType: IncidentType.ANIMAL,
      needs: [Need.ANIMAL_RESPONSE],
      details: { animalType: "SNAKE", isInsideHome: true, hasBittenOrStung: false },
    });
    expect(payload?.urgency).toBe(Urgency.GREEN);
    expect(payload?.triageReasons).toEqual(["ANIMAL_REMOVAL_ONLY"]);
  });
});

describe("extractClientIp & resolveIdempotencyKey helpers", () => {
  it("ดึง IP ตัวแรกจาก x-forwarded-for หรือถอยไปใช้ x-real-ip", () => {
    expect(extractClientIp(new Headers({ "x-forwarded-for": "198.51.100.7, 10.0.0.1" }))).toBe(
      "198.51.100.7",
    );
    expect(extractClientIp(new Headers({ "x-real-ip": "198.51.100.9" }))).toBe("198.51.100.9");
    expect(extractClientIp(new Headers())).toBeNull();
  });

  it("สร้าง UUID อัตโนมัติเมื่อไม่ได้ส่งหัว Idempotency-Key มา", () => {
    const res = resolveIdempotencyKey(new Headers());
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.key).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
    }
  });
});

describe("handleCreateSosCase — ระดับความเร่งด่วนคำนวณที่เซิร์ฟเวอร์ (TF-55)", () => {
  async function send(body: Record<string, unknown>) {
    const { supabase, rpc } = createInMemoryRpcMock();
    const result = await handleCreateSosCase({
      rawBody: body,
      headers: new Headers({ "Idempotency-Key": `idem-tf55-${Math.random()}` }),
      supabase,
    });
    return { result, payload: rpc.mock.calls[0]?.[1].p_payload };
  }

  it("เบราว์เซอร์ส่ง urgency มาเอง ถูกเมินทิ้ง ใช้ระดับที่ระบบคำนวณ", async () => {
    const { result, payload } = await send({
      ...validPayload,
      urgency: Urgency.GREEN,
      dangerSigns: ["UNCONSCIOUS"],
    });
    expect(result.status).toBe(201);
    expect(payload?.urgency).toBe(Urgency.RED);
    expect(payload?.triageReasons[0]).toBe("DANGER_SIGN");
  });

  it("คำตอบด้านสุขภาพไปอยู่ใน sensitive ไม่ปนกับข้อมูลเคส", async () => {
    const { payload } = await send({
      ...validPayload,
      dangerSigns: ["CHEST_PAIN"],
      hasInjured: true,
    });
    expect(payload?.sensitive).toEqual({ dangerSigns: ["CHEST_PAIN"], hasInjured: true });
    expect(payload).not.toHaveProperty("dangerSigns");
    expect(payload).not.toHaveProperty("hasInjured");
    expect(payload).not.toHaveProperty("hasDisabled");
  });

  it("ไม่มีคำตอบด้านสุขภาพที่เป็น 'ใช่' ไม่ส่ง sensitive", async () => {
    const { payload } = await send({ ...validPayload, dangerSigns: [] });
    expect(payload).not.toHaveProperty("sensitive");
  });

  it("ไม่ตอบเรื่องสัญญาณอันตรายหรือออกเองได้ไหม ตอบ 400", async () => {
    const { dangerSigns: _d, canSelfEvacuate: _c, ...rest } = validPayload;
    void _d;
    void _c;
    const { result } = await send(rest);
    expect(result.status).toBe(400);
    if (result.status !== 400) throw new Error("Expected 400");
    expect(result.body.fields).toEqual(expect.arrayContaining(["dangerSigns", "canSelfEvacuate"]));
  });

  it("TF-51: ส่ง details ไม่ตรงกับประเภทเหตุ ตอบ 400", async () => {
    // ส่ง vehicleType ของอุบัติเหตุทางถนนมาในเหตุน้ำท่วม
    const { result: floodMismatch } = await send({
      ...validPayload,
      incidentType: IncidentType.FLOOD,
      details: { vehicleType: "CAR" },
    });
    expect(floodMismatch.status).toBe(400);
    if (floodMismatch.status === 400) {
      expect(floodMismatch.body.fields).toContain("details");
    }

    // ส่ง waterLevel ของน้ำท่วมมาในอุบัติเหตุทางถนน
    const { result: roadMismatch } = await send({
      ...validPayload,
      incidentType: IncidentType.ROAD_ACCIDENT,
      waterLevel: undefined,
      details: { waterLevel: "ROOF" },
    });
    expect(roadMismatch.status).toBe(400);
    if (roadMismatch.status === 400) {
      expect(roadMismatch.body.fields).toContain("details");
    }
  });

  it("TF-51: ส่ง details ของ ROAD_ACCIDENT ครบถ้วน ตอบ 201 และแยกข้อมูลสุขภาพ (injuredCount) ไปอยู่ใน sensitive", async () => {
    const { waterLevel: _w, ...withoutWaterLevel } = validPayload;
    void _w;
    const { result, payload } = await send({
      ...withoutWaterLevel,
      incidentType: IncidentType.ROAD_ACCIDENT,
      needs: [Need.MEDICINE],
      details: {
        injuredCount: 3,
        vehicleType: "MOTORCYCLE",
        isTrapped: true,
      },
    });

    expect(result.status).toBe(201);
    expect(payload?.incidentType).toBe(IncidentType.ROAD_ACCIDENT);
    expect(payload?.details).toEqual({
      vehicleType: "MOTORCYCLE",
      isTrapped: true,
    });
    expect(payload?.details).not.toHaveProperty("injuredCount");
    expect(payload?.sensitive).toEqual({
      injuredCount: 3,
    });
  });

  it("TF-54: ส่ง details ของ ROAD_ACCIDENT แบบ multi-select vehicleTypes ตอบ 201 และแยก injuredCount ไป sensitive", async () => {
    const { waterLevel: _w, ...withoutWaterLevel } = validPayload;
    void _w;
    const { result, payload } = await send({
      ...withoutWaterLevel,
      incidentType: IncidentType.ROAD_ACCIDENT,
      needs: [Need.MEDICINE],
      details: {
        injuredCount: 2,
        vehicleTypes: ["CAR", "MOTORCYCLE"],
        isTrapped: true,
      },
    });

    expect(result.status).toBe(201);
    expect(payload?.incidentType).toBe(IncidentType.ROAD_ACCIDENT);
    expect(payload?.details).toEqual({
      vehicleTypes: ["CAR", "MOTORCYCLE"],
      isTrapped: true,
    });
    expect(payload?.details).not.toHaveProperty("injuredCount");
    expect(payload?.sensitive).toEqual({
      injuredCount: 2,
    });
  });
});
