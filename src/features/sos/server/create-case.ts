import { z } from "zod";
import {
  sosSchema,
  validateAndSplitIncidentDetails,
  priorityScore,
  computeTriage,
  accuracyForLocationSource,
  IncidentType,
  WaterLevel,
  duplicateResolutionSchema,
  duplicateOptionsFor,
  formatAdminDuplicateNotice,
  SMS_CONSENT_VERSION,
  ON_BEHALF_CONSENT_VERSION,
  BYSTANDER_CONSENT_VERSION,
  WEB_CONSENT_VERSION,
  type SosFormData,
  type CaseStatus,
  type TriageReason,
  type Urgency,
  type DuplicateAction,
  type DuplicateCandidateMatch,
  type DuplicateMatchReason,
  type IncidentDetailValue,
} from "../../../lib/domain";

// คำตอบด้านสุขภาพไม่ส่งตรงๆ แต่รวมไว้ใน sensitive → ฐานข้อมูลเก็บลง case_sensitive_details
type SensitiveAnswerKey = "dangerSigns" | "hasDisabled" | "hasInjured" | "atScene";

export type CreateSosCasePayload = Omit<SosFormData, SensitiveAnswerKey> & {
  // TF-55: ระดับคำนวณที่เซิร์ฟเวอร์ ไม่เชื่อค่าที่ส่งมาจากเบราว์เซอร์
  urgency: Urgency;
  triageReasons: TriageReason[];
  consentVersion: string;
  // TF-36: ไม่ส่งมา = ฟอร์มเว็บ · SMS = webhook รับ SMS (ฐานข้อมูลตั้งพิกัดเป็น "จาก SMS" เอง)
  channel?: "SMS";
  details?: Record<string, IncidentDetailValue>;
  sensitive?: {
    dangerSigns?: string[];
    // TF-101B: ผู้แจ้งแทนไม่ทราบสัญญาณอันตราย (ใช้คำนวณระดับซ้ำตอนผู้แจ้งแก้ข้อมูล)
    dangerSignsUnknown?: true;
    hasDisabled?: true;
    hasInjured?: true;
    [key: string]: string | number | boolean | string[] | undefined;
  };
  duplicateAction?: DuplicateAction;
  targetCaseId?: string;
  // TF-74: ส่งเฉพาะตอน "อัปเดตเคสเดิม" — ฐานข้อมูลใช้เทียบอย่างเดียว ไม่บันทึก
  deviceConfirmationTokens?: string[];
};

export interface CreateSosCaseRpcRow {
  case_id: string;
  // TF-74: null = รายงานเพิ่มเติมจากเครื่องอื่นของเบอร์เดิม (ไม่คืนรหัสเคส/ลิงก์ติดตาม)
  case_code: string | null;
  tracking_token: string | null;
  status: CaseStatus;
  created_at: string;
  replayed: boolean;
  updated_existing?: boolean;
  is_potential_duplicate?: boolean;
  duplicate_of_case_id?: string | null;
  duplicate_of_case_code?: string | null;
  duplicate_distance_m?: number | null;
}

export interface CreateSosCaseRpcError {
  code?: string;
  message: string;
  details?: string | null;
  hint?: string | null;
}

/**
 * อินเทอร์เฟซขั้นต่ำของ Supabase client ที่ใช้เรียก RPC create_sos_case
 * แยกไว้เพื่อให้ส่ง mock เข้ามาทดสอบด้วย Vitest ได้โดยไม่ต้องต่อฐานข้อมูลจริงใน unit test
 */
export interface SosCaseRpcClient {
  rpc(
    fn: "create_sos_case",
    args: {
      p_idempotency_key: string;
      p_payload: CreateSosCasePayload;
      p_priority_score: number;
      p_client_ip: string | null;
      p_reporter_user_id: string | null;
    },
  ): PromiseLike<{
    data: CreateSosCaseRpcRow[] | null;
    error: CreateSosCaseRpcError | null;
  }>;
}

export interface CreateSosCaseSuccessResponse {
  caseId: string;
  caseCode: string;
  trackingToken: string;
  status: CaseStatus;
  // ไม่ส่งระดับหรือคะแนนความเร่งด่วนกลับไปให้ผู้แจ้ง (TF-55)
  createdAt: string;
  replayed: boolean;
  updatedExisting?: boolean;
  isPotentialDuplicate?: boolean;
  duplicateOfCaseId?: string | null;
  duplicateOfCaseCode?: string | null;
  duplicateDistanceM?: number | null;
  adminDuplicateNotice?: string | null;
}

/** TF-74: เบอร์เดิมส่งจากเครื่องอื่น — บันทึกเป็นรายงานเพิ่มเติมให้ทีม ไม่มีรหัสเคส/ลิงก์ติดตาม */
export interface CreateSosCaseSupplementResponse {
  supplemented: true;
  caseId: string;
  replayed: boolean;
}

export interface CreateSosCaseValidationErrorResponse {
  code?: string;
  error: string;
  fieldErrors: Record<string, string[] | undefined>;
  formErrors: string[];
  fields: string[];
}

export interface CreateSosCaseDuplicatePromptResponse {
  code: "DUPLICATE_CANDIDATE";
  error: string;
  // TF-74: ฟอร์มเว็บได้แค่ว่าพบเคสที่อาจซ้ำแบบไหน + ทางเลือก ไม่มีรหัส/ข้อมูลใดๆ ของเคสเดิม
  matchReason: DuplicateMatchReason;
  options: Exclude<DuplicateAction, "ASK">[];
  // TF-36: เฉพาะช่องทาง SMS (ตอบรหัสเคสเดิมกลับไปยังเบอร์เดียวกัน) — /api/cases ไม่ส่งออกไป
  candidate?: DuplicateCandidateMatch;
}

export interface CreateSosCaseRateLimitErrorResponse {
  error: string;
  retryAfterSeconds: number;
}

export type CreateSosCaseResult =
  | {
      status: 200 | 201;
      body: CreateSosCaseSuccessResponse;
      headers?: Record<string, string>;
    }
  | {
      status: 200;
      body: CreateSosCaseSupplementResponse;
      headers?: Record<string, string>;
    }
  | {
      // 403 = TF-101B แจ้งแทนยังไม่เปิดใช้ (สวิตช์ปิด)
      status: 400 | 403;
      body: CreateSosCaseValidationErrorResponse;
      headers?: Record<string, string>;
    }
  | {
      status: 409;
      body: CreateSosCaseDuplicatePromptResponse;
      headers?: Record<string, string>;
    }
  | {
      status: 429;
      body: CreateSosCaseRateLimitErrorResponse;
      headers: Record<string, string>;
    }
  | {
      status: 500;
      body: { error: string };
      headers?: Record<string, string>;
    };

const MAX_IDEMPOTENCY_KEY_LENGTH = 128;

/**
 * ดึง IP ของผู้ส่งจาก HTTP headers (รองรับทั้ง Vercel / Reverse Proxy)
 */
export function extractClientIp(headers: Headers): string | null {
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp) return firstIp;
  }

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  return null;
}

/**
 * ดึงและตรวจค่า Idempotency-Key จาก HTTP Header (หรือสร้าง UUID อัตโนมัติถ้าไม่ได้ส่งหัวมา)
 * - ถ้าผู้ส่งระบุหัว Idempotency-Key มาเป็นค่าว่างเปล่า หรือยาวเกิน 128 ตัวอักษร จะตีกลับเป็นผิดพลาด
 */
export function resolveIdempotencyKey(
  headers: Headers,
): { ok: true; key: string } | { ok: false; message: string } {
  const rawHeader = headers.get("idempotency-key");

  if (rawHeader === null) {
    return { ok: true, key: crypto.randomUUID() };
  }

  const trimmed = rawHeader.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      message: "หัวข้อมูล Idempotency-Key ห้ามเป็นค่าว่าง",
    };
  }

  if (trimmed.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    return {
      ok: false,
      message: `หัวข้อมูล Idempotency-Key ต้องยาวไม่เกิน ${MAX_IDEMPOTENCY_KEY_LENGTH} ตัวอักษร`,
    };
  }

  return { ok: true, key: trimmed };
}

/**
 * ฟังก์ชันหลักสำหรับตรวจสอบข้อมูลฟอร์ม SOS คำนวณคะแนนความเร่งด่วน
 * ตรวจเคสซ้ำ (เบอร์เดียวกันหรือห่างไม่ถึง 50 ม. ภายใน 24 ชม.)
 * และเรียกฟังก์ชัน create_sos_case() ในฐานข้อมูลเพื่อบันทึกทุกตารางในครั้งเดียว
 */
export async function handleCreateSosCase(params: {
  rawBody: unknown;
  headers: Headers;
  supabase: SosCaseRpcClient;
  reporterUserId?: string | null;
  now?: Date;
  channel?: "WEB" | "SMS";
}): Promise<CreateSosCaseResult> {
  const {
    rawBody,
    headers,
    supabase,
    reporterUserId = null,
    now = new Date(),
    channel = "WEB",
  } = params;

  // 1. ตรวจว่าข้อมูลที่ส่งมาเป็น Object และผ่านกติกา sosSchema จาก src/lib/domain
  if (typeof rawBody !== "object" || rawBody === null || Array.isArray(rawBody)) {
    return {
      status: 400,
      body: {
        error: "รูปแบบข้อมูลไม่ถูกต้อง กรุณาส่งเป็น JSON Object",
        fieldErrors: {},
        formErrors: ["รูปแบบข้อมูลไม่ถูกต้อง กรุณาส่งเป็น JSON Object"],
        fields: [],
      },
    };
  }

  const parsed = sosSchema.safeParse(rawBody);
  if (!parsed.success) {
    const flattened = z.flattenError(parsed.error);
    const fields = Object.keys(flattened.fieldErrors);
    return {
      status: 400,
      body: {
        error: "ข้อมูลไม่ครบถ้วนหรือไม่ถูกต้อง",
        fieldErrors: flattened.fieldErrors,
        formErrors: flattened.formErrors,
        fields,
      },
    };
  }

  const dupResolution = duplicateResolutionSchema.safeParse(rawBody);
  if (!dupResolution.success) {
    const flattened = z.flattenError(dupResolution.error);
    const fields = Object.keys(flattened.fieldErrors);
    return {
      status: 400,
      body: {
        error: "ตัวเลือกจัดการเคสซ้ำไม่ถูกต้อง",
        fieldErrors: flattened.fieldErrors,
        formErrors: flattened.formErrors,
        fields,
      },
    };
  }

  // 2. ตรวจหัว Idempotency-Key สำหรับกันการกดส่งซ้ำหรือส่งซ้ำตอนเน็ตหลุด
  const idempotency = resolveIdempotencyKey(headers);
  if (!idempotency.ok) {
    return {
      status: 400,
      body: {
        error: idempotency.message,
        fieldErrors: {
          "Idempotency-Key": [idempotency.message],
        },
        formErrors: [],
        fields: ["Idempotency-Key"],
      },
    };
  }

  // 3. ตรวจ details เฉพาะประเภทเหตุด้วย Zod และแยกข้อมูลสุขภาพออกจาก cases.details (TF-51)
  const {
    dangerSigns,
    dangerSignsUnknown,
    hasDisabled,
    hasInjured,
    atScene: _atScene,
    ...answers
  } = parsed.data;
  void _atScene;
  const incidentType = answers.incidentType ?? IncidentType.FLOOD;
  const rawDetails = (rawBody as Record<string, unknown>).details;
  // TF-101B: "ไม่ทราบ" ไม่ใช่คำตอบใช่/ไม่ใช่ของคำถามประเภทเหตุ — ตรวจคำถามอื่นด้วยค่าที่เข้มที่สุด (ออกเองไม่ได้)
  // แล้วเก็บค่าจริง "UNKNOWN" ลง details ให้กู้ภัยเห็นว่าไม่ทราบ ไม่ใช่ตอบว่าออกไม่ได้
  const selfEvacuateUnknown = answers.canSelfEvacuate === "UNKNOWN";

  const detailsCheck = validateAndSplitIncidentDetails(incidentType, rawDetails, {
    waterLevel: answers.waterLevel,
    canSelfEvacuate: selfEvacuateUnknown ? false : answers.canSelfEvacuate === true,
    hasInjured,
  });
  if (!detailsCheck.ok) {
    return {
      status: 400,
      body: {
        error: detailsCheck.error,
        fieldErrors: detailsCheck.fieldErrors,
        formErrors: [detailsCheck.error],
        fields: detailsCheck.fields,
      },
    };
  }

  const effectiveWaterLevel =
    incidentType === IncidentType.FLOOD
      ? ((detailsCheck.publicDetails.waterLevel as WaterLevel | undefined) ?? answers.waterLevel)
      : undefined;
  if (selfEvacuateUnknown && "canSelfEvacuate" in detailsCheck.publicDetails) {
    detailsCheck.publicDetails.canSelfEvacuate = "UNKNOWN";
  }
  const effectiveCanSelfEvacuate = selfEvacuateUnknown
    ? false
    : typeof detailsCheck.publicDetails.canSelfEvacuate === "boolean"
      ? detailsCheck.publicDetails.canSelfEvacuate
      : answers.canSelfEvacuate === true;
  const effectiveHasInjured = Boolean(
    hasInjured ||
    detailsCheck.sensitiveDetails.hasInjured === true ||
    (typeof detailsCheck.sensitiveDetails.injuredCount === "number" &&
      detailsCheck.sensitiveDetails.injuredCount > 0) ||
    detailsCheck.sensitiveDetails.hasBittenOrStung === true,
  );

  // 4. คำนวณระดับความเร่งด่วนจากคำตอบด้วย computeTriage() (TF-55)
  const triage = computeTriage({
    incidentType,
    dangerSigns,
    waterLevel: effectiveWaterLevel,
    canSelfEvacuate: effectiveCanSelfEvacuate,
    elderly: answers.elderly,
    bedridden: answers.bedridden,
    children: answers.children,
    hasDisabled,
    hasInjured: effectiveHasInjured,
    needs: answers.needs,
    // TF-88: คำตอบเฉพาะประเภทเหตุ (รวมข้อมูลสุขภาพ) ใช้คำนวณอย่างเดียว ไม่ลง cases.details
    details: { ...detailsCheck.publicDetails, ...detailsCheck.sensitiveDetails },
    // TF-101B: แจ้งแทนตอบ "ไม่ทราบ" (sosSchema รับเฉพาะเมื่อมี onBehalf)
    unknownAnswers: {
      dangerSigns: dangerSignsUnknown === true,
      canSelfEvacuate: selfEvacuateUnknown,
    },
  });

  const sensitivePayload: NonNullable<CreateSosCasePayload["sensitive"]> = {
    ...(dangerSigns.length > 0 ? { dangerSigns } : {}),
    ...(dangerSignsUnknown ? { dangerSignsUnknown: true as const } : {}),
    ...(hasDisabled ? { hasDisabled: true as const } : {}),
    ...(hasInjured ? { hasInjured: true as const } : {}),
    ...detailsCheck.sensitiveDetails,
  };
  const hasSensitive = Object.keys(sensitivePayload).length > 0;

  const formData: CreateSosCasePayload = {
    ...answers,
    incidentType,
    waterLevel: effectiveWaterLevel,
    // TF-101B: เก็บ "UNKNOWN" ตามจริง (ระดับคิดเป็นออกเองไม่ได้แล้วด้านบน)
    canSelfEvacuate: selfEvacuateUnknown ? "UNKNOWN" : effectiveCanSelfEvacuate,
    accuracyM: accuracyForLocationSource(answers.locationSource, answers.accuracyM),
    // TF-36: คนพิมพ์ SMS เองไม่เคยเห็นหน้ายินยอมของฟอร์ม จึงบันทึกฉบับของช่องทาง SMS แยก
    // TF-101E: แจ้งแทนยินยอมเพิ่มเรื่องข้อมูลบุคคลที่สาม จึงบันทึกฉบับแยก
    consentVersion:
      channel === "SMS"
        ? SMS_CONSENT_VERSION
        : answers.onBehalf
          ? ON_BEHALF_CONSENT_VERSION
          : // TF-111: ผู้พบเห็นเหตุยินยอมฉบับแยก
            answers.bystander
            ? BYSTANDER_CONSENT_VERSION
            : WEB_CONSENT_VERSION,
    ...(channel === "SMS" ? { channel: "SMS" as const } : {}),
    urgency: triage.level,
    triageReasons: triage.reasons,
    ...(Object.keys(detailsCheck.publicDetails).length > 0
      ? { details: detailsCheck.publicDetails }
      : {}),
    ...(hasSensitive ? { sensitive: sensitivePayload } : {}),
    ...(dupResolution.data.duplicateAction
      ? { duplicateAction: dupResolution.data.duplicateAction }
      : {}),
    ...(dupResolution.data.targetCaseId ? { targetCaseId: dupResolution.data.targetCaseId } : {}),
    ...(dupResolution.data.duplicateAction === "UPDATE_EXISTING" &&
    dupResolution.data.deviceConfirmationTokens?.length
      ? { deviceConfirmationTokens: dupResolution.data.deviceConfirmationTokens }
      : {}),
  };

  // 4. คำนวณคะแนนจัดลำดับด้วยฟังก์ชันกลาง priorityScore() โดยใช้ระดับที่ระบบคำนวณ
  const score = priorityScore(
    {
      urgency: formData.urgency,
      incidentType: formData.incidentType ?? IncidentType.FLOOD,
      waterLevel: formData.waterLevel,
      bedridden: formData.bedridden,
      elderly: formData.elderly,
      children: formData.children,
      createdAt: now,
    },
    now,
  );

  const clientIp = extractClientIp(headers);

  // 5. เรียกฟังก์ชัน create_sos_case() ใน PostgreSQL เพื่อบันทึกทุกตารางใน transaction เดียว
  const { data, error } = await supabase.rpc("create_sos_case", {
    p_idempotency_key: idempotency.key,
    p_payload: formData,
    p_priority_score: score,
    p_client_ip: clientIp,
    p_reporter_user_id: reporterUserId,
  });

  if (error) {
    if (error.code === "SOS25") {
      return {
        status: 400,
        body: {
          error:
            "คำขอเดิมส่งถึงระบบแล้ว แต่ข้อมูลหรือรูปเปลี่ยนไป กรุณาติดตามเคสเดิมหรือโทร 1669 / 1784",
          fieldErrors: {},
          formErrors: [],
          fields: [],
        },
      };
    }
    // กรณีพบเคสเปิดอยู่จากเบอร์เดียวกัน หรือห่างไม่ถึง 50 ม. ภายใน 24 ชม. (รหัส SOS49 จาก TF-16)
    if (error.code === "SOS49" && error.details) {
      try {
        // TF-74: ฟอร์มเว็บได้แค่ matchReason · SMS ได้ข้อมูลเคสเดิมครบ (ฐานข้อมูลแยกตามช่องทาง)
        const detail = JSON.parse(error.details) as Partial<DuplicateCandidateMatch> & {
          matchReason: DuplicateMatchReason;
        };
        const matchReason = detail.matchReason;
        const promptMessage =
          matchReason === "NEARBY"
            ? "มีคนแจ้งเหตุใกล้คุณแล้ว ทีมกู้ภัยจะเห็นทั้งสองเคส"
            : "เบอร์โทรศัพท์นี้มีคำขอที่ยังเปิดอยู่ ต้องการอัปเดตเคสเดิม หรือสร้างเคสใหม่?";

        return {
          status: 409,
          body: {
            code: "DUPLICATE_CANDIDATE",
            error: promptMessage,
            matchReason,
            options: duplicateOptionsFor(matchReason),
            ...(detail.caseCode ? { candidate: detail as DuplicateCandidateMatch } : {}),
          },
        };
      } catch {
        // กรณีแปลง JSON ไม่ได้ ให้ตกไปตอบ 500 ด้านล่าง
      }
    }

    // TF-111: ผู้พบเห็นเหตุยังไม่เปิดใช้ (สวิตช์ REPORT_BYSTANDER ปิด)
    if (error.code === "SOS51") {
      return {
        status: 403,
        body: {
          code: "REPORT_BYSTANDER_DISABLED",
          error: "ยังแจ้งแบบผู้พบเห็นเหตุทางเว็บไม่ได้ กรุณาโทรสายด่วน 1669 / 199",
          fieldErrors: {},
          formErrors: [],
          fields: [],
        },
      };
    }

    // TF-101B/C: แจ้งแทนยังไม่เปิดใช้ (สวิตช์ REPORT_ON_BEHALF ปิด — TF-101A)
    if (error.code === "SOS50") {
      return {
        status: 403,
        body: {
          code: "REPORT_ON_BEHALF_DISABLED",
          error: "ยังแจ้งแทนคนอื่นทางเว็บไม่ได้ กรุณาโทรสายด่วน 1669 / 1784",
          fieldErrors: {},
          formErrors: [],
          fields: [],
        },
      };
    }

    // TF-74: เคสใกล้กันแต่คนละเบอร์เป็นของคนอื่น อัปเดตไม่ได้ (SOS48)
    if (error.code === "SOS48") {
      return {
        status: 400,
        body: {
          error: "อัปเดตเคสเดิมได้เฉพาะเบอร์โทรเดียวกับที่แจ้งไว้ กรุณาส่งเป็นคำขอใหม่",
          fieldErrors: {},
          formErrors: [],
          fields: [],
        },
      };
    }

    // กรณีส่งถี่เกินกำหนด (รหัส SOS29 จากฟังก์ชัน create_sos_case)
    if (error.code === "SOS29") {
      const retryAfterSeconds = Math.max(1, Number.parseInt(error.hint ?? "60", 10) || 60);
      const isPhoneLimit = error.details === "phone";
      return {
        status: 429,
        headers: {
          "Retry-After": String(retryAfterSeconds),
        },
        body: {
          error: isPhoneLimit
            ? "เบอร์โทรศัพท์นี้ส่งคำขอเกินจำนวนที่กำหนด (ไม่เกิน 5 ครั้งต่อชั่วโมง) กรุณารอสักครู่หรือโทรสายด่วน 1669 / 1784"
            : "เครือข่ายนี้ส่งคำขอเกินจำนวนที่กำหนด (ไม่เกิน 20 ครั้งต่อชั่วโมง) กรุณารอสักครู่หรือโทรสายด่วน 1669 / 1784",
          retryAfterSeconds,
        },
      };
    }

    return {
      status: 500,
      body: {
        error:
          "ไม่สามารถบันทึกคำขอความช่วยเหลือได้ในขณะนี้ กรุณาลองใหม่อีกครั้งหรือโทร 1669 / 1784",
      },
    };
  }

  const row = data?.[0];
  if (!row) {
    return {
      status: 500,
      body: {
        error: "ไม่ได้รับข้อมูลเคสกลับมาจากฐานข้อมูล",
      },
    };
  }

  // TF-74: เบอร์เดิมจากเครื่องอื่น = รายงานเพิ่มเติม ฐานข้อมูลไม่คืนรหัสเคส/ลิงก์ติดตาม
  if (!row.case_code || !row.tracking_token) {
    return {
      status: 200,
      body: { supplemented: true, caseId: row.case_id, replayed: row.replayed },
    };
  }

  const isPotentialDuplicate = Boolean(row.is_potential_duplicate);
  const duplicateOfCaseCode = row.duplicate_of_case_code ?? null;
  const duplicateDistanceM =
    typeof row.duplicate_distance_m === "number" ? row.duplicate_distance_m : null;

  return {
    status: row.replayed || row.updated_existing ? 200 : 201,
    body: {
      caseId: row.case_id,
      caseCode: row.case_code,
      trackingToken: row.tracking_token,
      status: row.status,
      createdAt: row.created_at,
      replayed: row.replayed,
      ...(row.updated_existing !== undefined ? { updatedExisting: row.updated_existing } : {}),
      ...(row.is_potential_duplicate !== undefined
        ? {
            isPotentialDuplicate,
            duplicateOfCaseId: row.duplicate_of_case_id ?? null,
            duplicateOfCaseCode,
            duplicateDistanceM,
            adminDuplicateNotice:
              isPotentialDuplicate && duplicateOfCaseCode
                ? formatAdminDuplicateNotice(duplicateOfCaseCode, duplicateDistanceM)
                : null,
          }
        : {}),
    },
  };
}
