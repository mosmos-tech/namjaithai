"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { rememberSentCase, sentPageAvailability, type SentCase } from "../sent-case";
import { SentCaseCard } from "./SentCaseView";
import { saveOfflineSos } from "../offline-queue-core";
import { WaitingAdvice } from "./WaitingAdvice";
import { DuplicateCasePrompt } from "./DuplicateCasePrompt";
import {
  IncidentType,
  UNIVERSAL_DANGER_SIGNS,
  Need,
  trackPath,
  type DuplicateMatchReason,
  type LocatedArea,
  type WaterLevel,
} from "../../../lib/domain";
import { buildSosSmsLink } from "../../../lib/domain/sms-format";
import {
  SOS_SLOW_SUBMIT_NOTICE_MS,
  applyGpsPositionToDraft,
  applyIncidentTypeToDraft,
  applyLocatedAreaToDraft,
  applyManualPinToDraft,
  applyReportModeToDraft,
  saveSosDraft,
  clearSosDraft,
  submitSosDraft,
  validateStep1Draft,
  validateStep2Draft,
  validateStep3Draft,
  validateStep4Draft,
  validateStep5Draft,
  subscribeSosDraft,
  getSosDraftSnapshot,
  getSosDraftServerSnapshot,
  type ManualLocationSource,
  type ReportMode,
  type SelfEvacuateAnswer,
  type SosDraft,
  type SosDraftPhoto,
  type SosStepNumber,
  type Step1ValidationErrors,
  type Step2ValidationErrors,
  type Step3ValidationErrors,
  type Step4ValidationErrors,
  type Step5ValidationErrors,
  type DuplicateChoice,
} from "../draft-storage";
import { MAX_SOS_PHOTOS } from "../image-compression";
import { SosProgressBar, SosProgressSegments } from "./SosProgressBar";
import { SosStepperCard } from "./SosStepperCard";
import { SosTopBar } from "./SosTopBar";
import { DangerCallBar } from "./DangerCallBar";
import { useEnabledIncidentTypes } from "../enabled-incidents";
import { useReportBystanderFlag, useReportOnBehalfFlag } from "../report-on-behalf-flag";
import { loadStaticAdminAreas } from "../admin-areas-static";
import { useHydrated } from "../../../lib/use-hydrated";
import { HydrationPending } from "../../../components/public/HydrationPending";
import { Step1Incident } from "./Step1Incident";
import { Step2Details, type PeopleGroupKey } from "./Step2Details";
import { Step3Location } from "./Step3Location";
import { Step4Needs, getNeedOptionsForIncident } from "./Step4Needs";
import { Step5Contact } from "./Step5Contact";
import { useI18n } from "../../../lib/i18n/I18nProvider";
import { LanguageSwitch } from "../../../components/public/LanguageSwitch";
import { format, localePath } from "../../../lib/i18n/locale";

/**
 * โครงฟอร์มขอความช่วยเหลือ SOS 5 ขั้น (เรียงใหม่ใน TF-66):
 * ขั้นที่ 1: เกิดเหตุอะไร — ประเภทเหตุ (เฉพาะที่เปิดรับแจ้ง) + อยู่ที่จุดเกิดเหตุไหม (TF-50)
 * ขั้นที่ 2: รายละเอียดเหตุ — สัญญาณอันตราย ออกเองได้ไหม (TF-55) คำถามเฉพาะประเภท (TF-51) จำนวนคน (TF-11)
 * ขั้นที่ 3: ตำแหน่งที่เกิดเหตุ (TF-09)
 * ขั้นที่ 4: สิ่งที่ต้องการ (TF-11)
 * ขั้นที่ 5: ข้อมูลติดต่อและแนบรูป (TF-11)
 *
 * บันทึกร่างลง localStorage ทุกครั้งที่ผู้ใช้เลือกหรือเปลี่ยนขั้น
 *
 * หน้าตาตาม Figma: จอคอม (B1) การ์ดรายการขั้นซ้าย + การ์ดฟอร์มขวา,
 * มือถือ (MB1) แถบบนของฟอร์ม + แถบความคืบหน้า + ปุ่มถัดไปติดล่างจอ
 */
export function SosWizard() {
  const draft = useSyncExternalStore(
    subscribeSosDraft,
    getSosDraftSnapshot,
    getSosDraftServerSnapshot,
  );
  const enabledIncidents = useEnabledIncidentTypes();
  const reportOnBehalfFlag = useReportOnBehalfFlag();
  const isOnBehalf = reportOnBehalfFlag.enabled && draft.reportMode === "ON_BEHALF";
  // TF-111: ผู้พบเห็นเหตุ — สวิตช์แยก REPORT_BYSTANDER · ขั้น 1 แสดงการ์ดเลือกโหมดเมื่อเปิดสวิตช์ใดสวิตช์หนึ่ง
  const reportBystanderFlag = useReportBystanderFlag();
  const isBystander = reportBystanderFlag.enabled && draft.reportMode === "BYSTANDER";
  const reportModeCardsEnabled = reportOnBehalfFlag.enabled || reportBystanderFlag.enabled;
  // TF-68: ก่อน hydrate เสร็จ ปุ่มในฟอร์มกดแล้วการกดหายเงียบ จึงยังไม่แสดงฟอร์ม (แถบบนที่มีปุ่มโทร 1669 แสดงตลอด)
  const hydrated = useHydrated();
  const { t, locale } = useI18n();
  // ตรวจว่าประเภทที่เลือกยังเปิดรับแจ้งอยู่ เฉพาะเมื่อรู้รายการจริงแล้ว (ตอนออฟไลน์ให้เซิร์ฟเวอร์ตรวจตอนส่ง)
  const knownEnabledTypes =
    enabledIncidents.source === "network" || enabledIncidents.source === "cache"
      ? enabledIncidents.types
      : undefined;
  // ร่างที่เลือกประเภทไว้แล้ว (เช่น ?type= หรือร่างเก่า) แต่รายการสำรองไม่มี ให้ยังเห็นตัวที่เลือก
  const gridIncidents =
    knownEnabledTypes === undefined &&
    draft.incidentType &&
    !enabledIncidents.types.includes(draft.incidentType)
      ? { ...enabledIncidents, types: [...enabledIncidents.types, draft.incidentType] }
      : enabledIncidents;

  // สถานะตรวจข้อมูลขั้นที่ 1
  const [step1Attempted, setStep1Attempted] = useState(false);
  const [step1Errors, setStep1Errors] = useState<Step1ValidationErrors>({
    missingSummary: [],
  });

  // สถานะตรวจข้อมูลขั้นที่ 2
  const [step2Attempted, setStep2Attempted] = useState(false);
  const [step2Errors, setStep2Errors] = useState<Step2ValidationErrors>({
    missingSummary: [],
  });

  // สถานะตรวจข้อมูลขั้นที่ 3
  const [step3Attempted, setStep3Attempted] = useState(false);
  const [step3Errors, setStep3Errors] = useState<Step3ValidationErrors>({
    missingSummary: [],
  });

  // สถานะตรวจข้อมูลขั้นที่ 4
  const [step4Attempted, setStep4Attempted] = useState(false);
  const [retainedLegacyNeeds, setRetainedLegacyNeeds] = useState<Partial<Record<IncidentType, Need[]>>>({});
  const [step4Errors, setStep4Errors] = useState<Step4ValidationErrors>({
    missingSummary: [],
  });

  // สถานะตรวจข้อมูลขั้นที่ 5 และการส่งฟอร์ม
  const [step5Attempted, setStep5Attempted] = useState(false);
  const [step5Errors, setStep5Errors] = useState<Step5ValidationErrors>({
    missingSummary: [],
  });
  const isSubmittingRef = useRef(false);
  const slowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSlowSubmitting, setIsSlowSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccessMessage, setSubmitSuccessMessage] = useState<string | null>(null);
  const [submittedType, setSubmittedType] = useState<IncidentType | null>(null);
  const [hasSentDetails, setHasSentDetails] = useState(false);
  // TF-74: พบเคสที่อาจซ้ำ → ถามผู้แจ้ง แล้วส่งใหม่ด้วย idempotency key เดิมตามทางที่เลือก
  const [duplicatePrompt, setDuplicatePrompt] = useState<{
    matchReason: DuplicateMatchReason;
    options: DuplicateChoice[];
  } | null>(null);
  const [pendingDuplicateAction, setPendingDuplicateAction] = useState<DuplicateChoice | null>(
    null,
  );
  const router = useRouter();
  // TF-80: ส่งสำเร็จแล้วแต่เปิดหน้า /sos/sent ไม่ได้ (เน็ตหลุด) — แสดงรหัสเคสใหญ่บนหน้านี้แทน
  const [sentFallback, setSentFallback] = useState<SentCase | null>(null);

  async function openSentPage(sent: SentCase) {
    const path = localePath("/sos/sent", locale);
    const availability = await sentPageAvailability(path);
    if (availability === "network") router.replace(path);
    else if (availability === "cache") window.location.replace(path);
    else setSentFallback(sent);
  }
  const [restoredDraft, setRestoredDraft] = useState(false);

  useEffect(() => {
    let active = true;
    const restored = Boolean(getSosDraftSnapshot().updatedAt);
    void Promise.resolve().then(() => {
      if (active) setRestoredDraft(restored);
    });
    return () => {
      active = false;
    };
  }, []);

  // Only a fresh network response proves a saved incident has been disabled.
  useEffect(() => {
    if (enabledIncidents.source !== "network") return;
    const current = getSosDraftSnapshot();
    if (!current.incidentType || enabledIncidents.types.includes(current.incidentType)) return;
    const url = new URL(window.location.href);
    if (url.searchParams.has("type")) {
      url.searchParams.delete("type");
      window.history.replaceState(window.history.state, "", url);
    }
    saveSosDraft({
      ...current,
      currentStep: 1,
      incidentType: undefined,
      details: {},
      waterLevel: undefined,
      dangerSigns: current.dangerSigns?.filter((key) =>
        UNIVERSAL_DANGER_SIGNS.some((sign) => sign.key === key),
      ),
      hasInjured: false,
    });
  }, [enabledIncidents, draft.incidentType]);

  useEffect(() => {
    return () => {
      if (slowTimerRef.current !== null) {
        clearTimeout(slowTimerRef.current);
        slowTimerRef.current = null;
      }
    };
  }, []);

  // TF-101C: แปลงร่างเก่าที่มี atScene === false เป็น ON_BEHALF เมื่อสวิตช์เปิด และล้างโหมดแจ้งแทนเมื่อสวิตช์ปิดจากเครือข่าย
  useEffect(() => {
    const current = getSosDraftSnapshot();
    if (reportOnBehalfFlag.enabled) {
      if (current.atScene === false && current.reportMode === undefined) {
        saveSosDraft(applyReportModeToDraft(current, "ON_BEHALF"));
      }
    } else if (reportOnBehalfFlag.source === "network" && current.reportMode === "ON_BEHALF") {
      saveSosDraft({
        ...applyReportModeToDraft(current, "SELF"),
        reportMode: undefined,
        atScene: undefined,
        victimName: "",
        victimRelationship: "",
        victimPhone: "",
        currentStep: 1,
      });
    }
  }, [reportOnBehalfFlag.enabled, reportOnBehalfFlag.source, draft.atScene, draft.reportMode]);

  // TF-111: สวิตช์ผู้พบเห็นปิดจากเครือข่าย → ล้างโหมดผู้พบเห็นกลับไปเริ่มขั้นที่ 1 (แบบเดียวกับแจ้งแทน)
  useEffect(() => {
    const current = getSosDraftSnapshot();
    if (
      reportBystanderFlag.source === "network" &&
      !reportBystanderFlag.enabled &&
      current.reportMode === "BYSTANDER"
    ) {
      saveSosDraft({
        ...applyReportModeToDraft(current, "SELF"),
        reportMode: undefined,
        atScene: undefined,
        victimName: "",
        victimPhone: "",
        currentStep: 1,
      });
    }
  }, [reportBystanderFlag.enabled, reportBystanderFlag.source, draft.reportMode]);

  // TF-101C: โหลดไฟล์รายชื่อตำบลแบบ lazy เฉพาะเมื่อเลือกโหมดแจ้งแทน (ไม่โหลดตอนเปิดหน้าแรกหรือแจ้งให้ตัวเอง)
  useEffect(() => {
    if (!isOnBehalf) return;
    void loadStaticAdminAreas();
  }, [isOnBehalf]);

  function updateDraft(updater: (prev: SosDraft) => SosDraft): SosDraft {
    const latest = getSosDraftSnapshot();
    const next = updater(latest);
    saveSosDraft(next);
    return next;
  }

  // ── ขั้นที่ 1: เกิดเหตุอะไร ────────────────────────────────────────────────
  // TF-66: ย้อนกลับมาเปลี่ยนประเภทได้ — applyIncidentTypeToDraft ล้างคำตอบเฉพาะประเภทเดิม
  function handleChangeStep1(patch: { incidentType?: IncidentType; atScene?: boolean }) {
    setSubmitSuccessMessage(null);
    setSubmitError(null);
    const next = updateDraft((prev) => {
      const withType = patch.incidentType
        ? applyIncidentTypeToDraft(prev, patch.incidentType)
        : prev;
      return patch.atScene === undefined ? withType : { ...withType, atScene: patch.atScene };
    });
    if (step1Attempted) {
      setStep1Errors(
        validateStep1Draft(next, knownEnabledTypes, t.sos, {
          onBehalfEnabled: reportModeCardsEnabled,
        }).errors,
      );
    }
  }

  function handleSelectReportMode(mode: ReportMode) {
    setSubmitSuccessMessage(null);
    setSubmitError(null);
    const next = updateDraft((prev) => applyReportModeToDraft(prev, mode));
    if (step1Attempted) {
      setStep1Errors(
        validateStep1Draft(next, knownEnabledTypes, t.sos, {
          onBehalfEnabled: reportModeCardsEnabled,
        }).errors,
      );
    }
  }

  function handleStep1Next() {
    setStep1Attempted(true);
    const check = validateStep1Draft(draft, knownEnabledTypes, t.sos, {
      onBehalfEnabled: reportModeCardsEnabled,
    });
    setStep1Errors(check.errors);

    if (!check.valid) {
      return;
    }

    if (reportModeCardsEnabled) {
      // TF-111: ร่างเก่าที่ตอบ "ไม่ได้อยู่ที่จุดเกิดเหตุ" เป็นแจ้งแทนได้เฉพาะตอนเปิดสวิตช์แจ้งแทน
      const chosenMode: ReportMode =
        draft.reportMode ??
        (draft.atScene === false && reportOnBehalfFlag.enabled ? "ON_BEHALF" : "SELF");
      updateDraft((prev) => ({
        ...applyReportModeToDraft(prev, chosenMode),
        currentStep: 2,
      }));
      return;
    }

    updateDraft((prev) => ({
      ...prev,
      atScene: true,
      reportMode: "SELF",
      currentStep: 2,
    }));
  }

  // ── ขั้นที่ 2: รายละเอียดเหตุ ───────────────────────────────────────────────
  function handleChangeDanger(
    patch: Partial<Pick<SosDraft, "dangerSigns" | "dangerSignsUnknown" | "canSelfEvacuate">>,
  ) {
    setSubmitSuccessMessage(null);
    setSubmitError(null);
    const next = updateDraft((prev) => {
      const merged: SosDraft = { ...prev, ...patch };
      if (patch.dangerSigns !== undefined && patch.dangerSignsUnknown === undefined) {
        merged.dangerSignsUnknown = undefined;
      }
      if (patch.dangerSignsUnknown === true) {
        merged.dangerSigns = [];
      }
      if (patch.canSelfEvacuate !== undefined) {
        if (
          typeof patch.canSelfEvacuate === "boolean" &&
          (merged.incidentType ?? IncidentType.FLOOD) === IncidentType.FLOOD
        ) {
          merged.details = { ...merged.details, canSelfEvacuate: patch.canSelfEvacuate };
        } else if (patch.canSelfEvacuate === "UNKNOWN" && merged.details) {
          const restDetails = { ...merged.details };
          delete restDetails.canSelfEvacuate;
          merged.details = restDetails;
        }
      }
      return merged;
    });
    if (step2Attempted) {
      setStep2Errors(validateStep2Draft(next, t.sos).errors);
    }
  }

  // ── ขั้นที่ 2 (ต่อ): คำถามเฉพาะประเภทเหตุ + ผู้ติดค้าง ─────────────────────
  function handleChangeDetail(
    key: string,
    value: string | number | boolean | string[] | undefined,
  ) {
    const next = updateDraft((prev) => {
      const nextDetails = { ...(prev.details ?? {}) };
      if (value === undefined) {
        delete nextDetails[key];
      } else {
        nextDetails[key] = value;
      }

      const patch: Partial<SosDraft> = { details: nextDetails };
      if (key === "waterLevel") {
        patch.waterLevel = value as WaterLevel | undefined;
      } else if (key === "canSelfEvacuate" && typeof value === "boolean") {
        patch.canSelfEvacuate = value;
      } else if (key === "hasInjured" && typeof value === "boolean") {
        patch.hasInjured = value;
      }

      return {
        ...prev,
        ...patch,
      };
    });

    if (step2Attempted) {
      setStep2Errors(validateStep2Draft(next, t.sos).errors);
    }
  }

  function handleChangePeopleCount(group: PeopleGroupKey, nextValue: number) {
    const next = updateDraft((prev) => ({
      ...prev,
      [group]: nextValue,
    }));
    if (step2Attempted) {
      setStep2Errors(validateStep2Draft(next, t.sos).errors);
    }
  }

  function handleStep2Next() {
    setStep2Attempted(true);
    const check = validateStep2Draft(draft, t.sos);
    setStep2Errors(check.errors);

    if (!check.valid) {
      return;
    }

    updateDraft((prev) => ({
      ...prev,
      currentStep: 3,
    }));
  }

  // ── ขั้นที่ 3: พิกัดและที่อยู่ ──────────────────────────────────────────────
  function handleGpsPosition(coords: { latitude: number; longitude: number; accuracy?: number }) {
    const next = updateDraft((prev) => applyGpsPositionToDraft(prev, coords));
    if (step3Attempted) {
      setStep3Errors(validateStep3Draft(next, t.sos).errors);
    }
  }

  function handleManualPin(coords: { lat: number; lng: number }, source?: ManualLocationSource) {
    const next = updateDraft((prev) => applyManualPinToDraft(prev, coords, source));
    if (step3Attempted) {
      setStep3Errors(validateStep3Draft(next, t.sos).errors);
    }
  }

  function handleAutoFillArea(area: LocatedArea) {
    const next = updateDraft((prev) => applyLocatedAreaToDraft(prev, area));
    if (step3Attempted) {
      setStep3Errors(validateStep3Draft(next, t.sos).errors);
    }
  }

  function handleUpdateStep3Field(patch: Partial<SosDraft>) {
    const next = updateDraft((prev) => ({ ...prev, ...patch }));
    if (step3Attempted) {
      setStep3Errors(validateStep3Draft(next, t.sos).errors);
    }
  }

  function handleStep3Next() {
    setStep3Attempted(true);
    const check = validateStep3Draft(draft, t.sos);
    setStep3Errors(check.errors);

    if (!check.valid) {
      return;
    }

    updateDraft((prev) => ({
      ...prev,
      currentStep: 4,
    }));
  }

  // ── ขั้นที่ 4: สิ่งที่ต้องการ ──────────────────────────────────────────────
  function handleToggleNeed(need: Need) {
    const exists = draft.needs.includes(need);
    const incidentType = draft.incidentType ?? IncidentType.FLOOD;
    if (exists && !getNeedOptionsForIncident(incidentType).some((option) => option.value === need)) {
      setRetainedLegacyNeeds((previous) => ({
        ...previous,
        [incidentType]: Array.from(new Set([...(previous[incidentType] ?? []), need])),
      }));
    }
    const nextNeeds = exists ? draft.needs.filter((item) => item !== need) : [...draft.needs, need];

    const next = updateDraft((prev) => ({
      ...prev,
      needs: nextNeeds,
    }));

    if (step4Attempted) {
      setStep4Errors(validateStep4Draft(next, t.sos).errors);
    }
  }

  function handleChangeOtherDetail(otherDetail: string) {
    const next = updateDraft((prev) => ({
      ...prev,
      otherDetail,
    }));

    if (step4Attempted) {
      setStep4Errors(validateStep4Draft(next, t.sos).errors);
    }
  }

  function handleStep4Next() {
    setStep4Attempted(true);
    const check = validateStep4Draft(draft, t.sos);
    setStep4Errors(check.errors);

    if (!check.valid) {
      return;
    }

    updateDraft((prev) => ({
      ...prev,
      currentStep: 5,
    }));
  }

  // ── ขั้นที่ 5: ข้อมูลติดต่อและแนบรูป ───────────────────────────────────────
  function handleChangeContactField(field: "name" | "phone" | "lineId" | "notes", value: string) {
    setSubmitError(null);
    setSubmitSuccessMessage(null);
    // แก้ข้อมูลแล้ว (เช่น เปลี่ยนเบอร์) ให้ระบบตรวจเคสซ้ำใหม่ตอนกดส่ง
    setDuplicatePrompt(null);

    const next = updateDraft((prev) => ({
      ...prev,
      [field]: value,
    }));

    if (step5Attempted) {
      setStep5Errors(validateStep5Draft(next, t.sos).errors);
    }
  }

  function handleChangeVictimField(
    field: "victimName" | "victimRelationship" | "victimPhone",
    value: string,
  ) {
    setSubmitError(null);
    setSubmitSuccessMessage(null);
    setDuplicatePrompt(null);

    const next = updateDraft((prev) => ({
      ...prev,
      [field]: value,
    }));

    if (step5Attempted) {
      setStep5Errors(validateStep5Draft(next, t.sos).errors);
    }
  }

  function handleAddPhoto(photo: SosDraftPhoto) {
    setSubmitError(null);
    setSubmitSuccessMessage(null);

    const next = updateDraft((prev) => ({
      ...prev,
      photos: [...prev.photos, photo].slice(0, MAX_SOS_PHOTOS),
    }));

    if (step5Attempted) {
      setStep5Errors(validateStep5Draft(next, t.sos).errors);
    }
  }

  function handleRemovePhoto(photoId: string) {
    setSubmitError(null);
    setSubmitSuccessMessage(null);

    const next = updateDraft((prev) => ({
      ...prev,
      photos: prev.photos.filter((p) => p.id !== photoId),
    }));

    if (step5Attempted) {
      setStep5Errors(validateStep5Draft(next, t.sos).errors);
    }
  }

  async function handleStep5Submit(duplicateAction?: DuplicateChoice) {
    if (isSubmittingRef.current) {
      return;
    }
    if (duplicateAction) setPendingDuplicateAction(duplicateAction);
    else setDuplicatePrompt(null);

    setStep5Attempted(true);
    setSubmitError(null);
    setSubmitSuccessMessage(null);
    setIsSubmitting(true);
    setIsSlowSubmitting(false);
    if (slowTimerRef.current !== null) clearTimeout(slowTimerRef.current);
    slowTimerRef.current = setTimeout(() => {
      setIsSlowSubmitting(true);
    }, SOS_SLOW_SUBMIT_NOTICE_MS);

    try {
      const result = await submitSosDraft({
        text: t.sos,
        draft,
        inFlightRef: isSubmittingRef,
        duplicateAction,
      });

      if (result.status === "duplicate_in_flight") {
        return;
      }

      if (result.status === "duplicate_candidate") {
        setDuplicatePrompt({ matchReason: result.matchReason, options: result.options });
        return;
      }

      if (result.status === "invalid_step") {
        if (result.step === 5) {
          setStep5Errors(result.step5Errors);
          return;
        }
        if (result.step === 1) {
          setStep1Attempted(true);
          setStep1Errors(result.step1Errors);
          updateDraft((prev) => ({ ...prev, currentStep: 1 }));
          return;
        }
        if (result.step === 2) {
          setStep2Attempted(true);
          setStep2Errors(result.step2Errors);
          updateDraft((prev) => ({ ...prev, currentStep: 2 }));
          return;
        }
        if (result.step === 4) {
          setStep4Attempted(true);
          setStep4Errors(result.step4Errors);
          updateDraft((prev) => ({ ...prev, currentStep: 4 }));
          return;
        }
        if (result.step === 3) {
          setStep3Attempted(true);
          setStep3Errors(result.step3Errors);
          setSubmitError(result.error);
          return;
        }
      }

      if (
        result.status === "photo_pending" ||
        (result.status === "network_error" && result.requestBody)
      ) {
        if (result.status === "photo_pending") {
          rememberSentCase({
            caseCode: result.caseCode,
            trackingToken: result.trackingToken,
            confirmationToken: result.confirmationToken,
            phoneLast4: draft.phone.replace(/\D/g, "").slice(-4),
            incidentType: draft.incidentType ?? IncidentType.FLOOD,
          });
        }
        try {
          await saveOfflineSos(
            result.idempotencyKey,
            result.requestBody!,
            result.status === "photo_pending"
              ? {
                  caseCode: result.caseCode,
                  trackingToken: result.trackingToken,
                  confirmationToken: result.confirmationToken,
                }
              : undefined,
          );
          clearSosDraft();
          setRetainedLegacyNeeds({});
          window.dispatchEvent(
            new CustomEvent("sos-queued", { detail: { skipImmediateRetry: true } }),
          );
        } catch {
          setSubmitError(
            result.status === "photo_pending"
              ? format(t.wizard.photoPendingError, { code: result.caseCode })
              : t.wizard.offlineSaveFailed,
          );
        }
        return;
      }
      if (result.status === "api_error" || result.status === "network_error") {
        setSubmitError(result.error);
        return;
      }

      setDuplicatePrompt(null);

      // TF-74: อัปเดตเคสเดิมจากเครื่องที่ส่งเคสนั้น → ไปหน้าติดตามเคสนั้นต่อ
      if (result.status === "submitted" && result.updatedExisting && result.trackingToken) {
        router.push(localePath(trackPath(result.caseCode, result.trackingToken), locale));
        return;
      }

      if (result.status === "submitted" || result.status === "supplemented") {
        setRetainedLegacyNeeds({});
        const incidentType = draft.incidentType ?? IncidentType.FLOOD;
        setSubmittedType(incidentType);
        // TF-74: รายงานเพิ่มเติม (เครื่องอื่นของเบอร์เดิม) ไม่มีรหัสเคส/ลิงก์ติดตาม
        if (result.status === "submitted" && result.caseCode && result.trackingToken) {
          const sent: SentCase = {
            caseCode: result.caseCode,
            trackingToken: result.trackingToken,
            confirmationToken: result.confirmationToken,
            phoneLast4: draft.phone.replace(/\D/g, "").slice(-4),
            incidentType,
            ...(result.photoWarning ? { photoWarning: result.photoWarning } : {}),
          };
          rememberSentCase(sent);
          setHasSentDetails(true);
          // TF-80: พาไปหน้ารหัสเคสใหญ่ทันที (ไม่ต้องกดลิงก์เล็กเอง)
          void openSentPage(sent);
        } else setHasSentDetails(false);
        setStep1Attempted(false);
        setStep1Errors({ missingSummary: [] });
        setStep2Attempted(false);
        setStep2Errors({ missingSummary: [] });
        setStep3Attempted(false);
        setStep3Errors({ missingSummary: [] });
        setStep4Attempted(false);
        setStep4Errors({ missingSummary: [] });
        setStep5Attempted(false);
        setStep5Errors({ missingSummary: [] });
        setSubmitSuccessMessage(result.successMessage);
      }
    } finally {
      setPendingDuplicateAction(null);
      if (slowTimerRef.current !== null) {
        clearTimeout(slowTimerRef.current);
        slowTimerRef.current = null;
      }
      setIsSlowSubmitting(false);
      setIsSubmitting(false);
    }
  }

  function handleGoToStep(targetStep: SosStepNumber) {
    // ตรวจความครบถ้วนของขั้นก่อนหน้าเมื่อผู้ใช้กดข้ามไปขั้นถัดไป
    if (targetStep > 1) {
      const check1 = validateStep1Draft(draft, knownEnabledTypes, t.sos, {
        onBehalfEnabled: reportModeCardsEnabled,
      });
      if (!check1.valid) {
        setStep1Attempted(true);
        setStep1Errors(check1.errors);
        if (draft.currentStep !== 1) {
          updateDraft((prev) => ({ ...prev, currentStep: 1 }));
        }
        return;
      }
    }

    // ถ้าจะข้ามไปขั้นที่ 3–5 ต้องตอบรายละเอียดเหตุในขั้นที่ 2 ก่อน
    if (targetStep > 2) {
      const check2 = validateStep2Draft(draft, t.sos);
      if (!check2.valid) {
        setStep2Attempted(true);
        setStep2Errors(check2.errors);
        if (draft.currentStep !== 2) {
          updateDraft((prev) => ({ ...prev, currentStep: 2 }));
        }
        return;
      }
    }

    // ถ้าจะข้ามไปขั้นที่ 4–5 ต้องมีตำแหน่งในขั้นที่ 3 ก่อน
    if (targetStep > 3) {
      const check3 = validateStep3Draft(draft, t.sos);
      if (!check3.valid) {
        setStep3Attempted(true);
        setStep3Errors(check3.errors);
        if (draft.currentStep !== 3) {
          updateDraft((prev) => ({ ...prev, currentStep: 3 }));
        }
        return;
      }
    }

    if (targetStep > 4 && draft.currentStep === 4) {
      const check4 = validateStep4Draft(draft, t.sos);
      if (!check4.valid) {
        setStep4Attempted(true);
        setStep4Errors(check4.errors);
        return;
      }
    }

    updateDraft((prev) => {
      if (prev.currentStep === 1 && targetStep > 1 && reportModeCardsEnabled) {
        const chosenMode: ReportMode =
          prev.reportMode ??
          (prev.atScene === false && reportOnBehalfFlag.enabled ? "ON_BEHALF" : "SELF");
        return {
          ...applyReportModeToDraft(prev, chosenMode),
          currentStep: targetStep,
        };
      }
      return {
        ...prev,
        currentStep: targetStep,
      };
    });
  }

  const goToPrevStep =
    draft.currentStep > 1
      ? () => handleGoToStep((draft.currentStep - 1) as SosStepNumber)
      : undefined;

  if (sentFallback) return <SentCaseCard sent={sentFallback} />;

  return (
    <div className="lg:mx-auto lg:flex lg:max-w-[1200px] lg:items-start lg:gap-10 lg:px-10 lg:pt-14 lg:pb-24">
      <SosStepperCard
        currentStep={draft.currentStep}
        onSelectStep={handleGoToStep}
        disabled={!hydrated}
      />

      <div className="min-w-0 flex-1">
        {/* TF-55: ติ๊กสัญญาณอันตรายแล้วแถบโทรค้างบนสุดทุกขั้น */}
        {(draft.dangerSigns?.length ?? 0) > 0 && <DangerCallBar incidentType={draft.incidentType} />}
        <SosTopBar onBack={goToPrevStep} />
        <SosProgressSegments currentStep={draft.currentStep} />

        {/* การ์ดฟอร์ม: มือถือเต็มจอ จอคอมเป็นการ์ดขาวมีขอบ */}
        <div className="lg:border-border-default lg:bg-bg-surface flex flex-col gap-6 px-6 pt-7 pb-10 lg:gap-10 lg:rounded-[14px] lg:border lg:px-14 lg:py-12">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SosProgressBar currentStep={draft.currentStep} />
            {/* TF-63: ลิงก์ธรรมดา กดได้ก่อน hydrate */}
            <LanguageSwitch locale={locale} path="/request" label={t.common.languageSwitchLabel} />
          </div>
          {!hydrated && <HydrationPending emergencyHelp />}
          {hydrated && restoredDraft && draft.updatedAt && !submitSuccessMessage && (
            <div role="status" className="flex flex-wrap items-center gap-2 text-base">
              <span>{t.wizard.draftRestored}</span>
              <button
                type="button"
                className="font-semibold underline"
                onClick={() => {
                  clearSosDraft();
                  setRetainedLegacyNeeds({});
                  setRestoredDraft(false);
                }}
              >
                {t.wizard.startFresh}
              </button>
            </div>
          )}

          {/* กล่องแจ้งผลส่งคำขอสำเร็จ (แสดงหลังล้างร่างกลับเป็นขั้นที่ 1 แล้ว) */}
          {hydrated && submitSuccessMessage && draft.currentStep !== 5 && (
            <div
              role="status"
              data-testid="step5-submit-success"
              className="flex items-start gap-3 rounded-[12px] border border-green-700/30 bg-green-50 p-4 text-base text-green-700"
            >
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-heading font-bold">{t.wizard.successTitle}</p>
                <p className="mt-0.5">{submitSuccessMessage}</p>
                {hasSentDetails && (
                  <Link
                    href={localePath("/sos/sent", locale)}
                    className="mt-2 inline-flex min-h-12 items-center font-semibold underline"
                  >
                    {t.wizard.successTrackLink}
                  </Link>
                )}
              </div>
            </div>
          )}
          {submitSuccessMessage && submittedType && <WaitingAdvice incidentType={submittedType} />}

          {hydrated && draft.currentStep === 1 && (
            <Step1Incident
              incidentType={draft.incidentType}
              atScene={draft.atScene}
              reportOnBehalfEnabled={reportOnBehalfFlag.enabled}
              reportBystanderEnabled={reportBystanderFlag.enabled}
              reportMode={draft.reportMode}
              enabledIncidents={gridIncidents}
              errors={step1Errors}
              onSelectIncidentType={(incidentType) => handleChangeStep1({ incidentType })}
              onSelectAtScene={(atScene) => handleChangeStep1({ atScene })}
              onSelectReportMode={handleSelectReportMode}
              onNext={handleStep1Next}
            />
          )}

          {hydrated && draft.currentStep === 2 && (
            <Step2Details
              incidentType={draft.incidentType ?? IncidentType.FLOOD}
              // TF-111: ปุ่ม "ไม่ทราบ" ขึ้นทั้งแจ้งแทนและผู้พบเห็นเหตุ (กติกา TF-101B)
              isOnBehalf={isOnBehalf || isBystander}
              details={draft.details}
              dangerSigns={draft.dangerSigns}
              dangerSignsUnknown={draft.dangerSignsUnknown}
              waterLevel={draft.waterLevel}
              canSelfEvacuate={draft.canSelfEvacuate}
              adults={draft.adults}
              elderly={draft.elderly}
              bedridden={draft.bedridden}
              childrenCount={draft.children}
              pets={draft.pets}
              hasInjured={draft.hasInjured}
              errors={step2Errors}
              onChangeDangerSigns={(dangerSigns) =>
                handleChangeDanger({ dangerSigns, dangerSignsUnknown: undefined })
              }
              onSelectDangerSignsUnknown={() =>
                handleChangeDanger({ dangerSigns: [], dangerSignsUnknown: true })
              }
              onSelectCanSelfEvacuate={(canSelfEvacuate: SelfEvacuateAnswer) =>
                handleChangeDanger({ canSelfEvacuate })
              }
              onChangeDetail={handleChangeDetail}
              onChangeCount={handleChangePeopleCount}
              onToggleInjured={(hasInjured) => updateDraft((prev) => ({ ...prev, hasInjured }))}
              onPrev={() => handleGoToStep(1)}
              onNext={handleStep2Next}
            />
          )}

          {hydrated && draft.currentStep === 3 && (
            <Step3Location
              draft={draft}
              isOnBehalf={isOnBehalf}
              errors={step3Errors}
              onGpsPosition={handleGpsPosition}
              onManualPin={handleManualPin}
              onAutoFillArea={handleAutoFillArea}
              onUpdateField={handleUpdateStep3Field}
              onPrev={() => handleGoToStep(2)}
              onNext={handleStep3Next}
            />
          )}

          {hydrated && draft.currentStep === 4 && (
            <Step4Needs
              incidentType={draft.incidentType ?? IncidentType.FLOOD}
              needs={draft.needs}
              retainedLegacyNeeds={retainedLegacyNeeds[draft.incidentType ?? IncidentType.FLOOD]}
              otherDetail={draft.otherDetail}
              errors={step4Errors}
              onToggleNeed={handleToggleNeed}
              onChangeOtherDetail={handleChangeOtherDetail}
              onPrev={() => handleGoToStep(3)}
              onNext={handleStep4Next}
            />
          )}

          {hydrated &&
            draft.currentStep === 5 &&
            (() => {
              const slowSms = buildSosSmsLink(
                {
                  incidentType: draft.incidentType,
                  waterLevel: draft.waterLevel,
                  lat: draft.lat,
                  lng: draft.lng,
                  phone: draft.phone,
                  landmark: draft.landmark,
                  adults: draft.adults,
                  elderly: draft.elderly,
                  bedridden: draft.bedridden,
                  children: draft.children,
                },
                process.env.NEXT_PUBLIC_SMS_GATEWAY_NUMBER ?? "",
              );
              return (
                <Step5Contact
                  isOnBehalf={isOnBehalf}
                  isBystander={isBystander}
                  victimName={draft.victimName ?? ""}
                  victimRelationship={draft.victimRelationship ?? ""}
                  victimPhone={draft.victimPhone ?? ""}
                  thirdPartyConsent={draft.thirdPartyConsent ?? false}
                  name={draft.name}
                  phone={draft.phone}
                  lineId={draft.lineId}
                  notes={draft.notes}
                  photos={draft.photos}
                  consent={draft.consent}
                  healthConsent={draft.healthConsent}
                  onConsentChange={(field, value) => {
                    const next = updateDraft((prev) => ({ ...prev, [field]: value }));
                    if (step5Attempted) setStep5Errors(validateStep5Draft(next, t.sos).errors);
                  }}
                  errors={step5Errors}
                  isSubmitting={isSubmitting}
                  isSlowSubmitting={isSlowSubmitting}
                  slowSmsHref={slowSms.href}
                  slowSmsToSystem={slowSms.toSystem}
                  submitError={submitError}
                  submitSuccessMessage={submitSuccessMessage}
                  duplicatePrompt={
                    duplicatePrompt && (
                      <DuplicateCasePrompt
                        matchReason={duplicatePrompt.matchReason}
                        options={duplicatePrompt.options}
                        pendingAction={pendingDuplicateAction}
                        onSelectAction={(action) => void handleStep5Submit(action)}
                        onCancel={() => setDuplicatePrompt(null)}
                      />
                    )
                  }
                  onChangeField={handleChangeContactField}
                  onChangeVictimField={handleChangeVictimField}
                  onAddPhoto={handleAddPhoto}
                  onRemovePhoto={handleRemovePhoto}
                  onPrev={() => handleGoToStep(4)}
                  onSubmit={() => void handleStep5Submit()}
                />
              );
            })()}
        </div>
      </div>
    </div>
  );
}
