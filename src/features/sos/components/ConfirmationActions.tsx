"use client";
import { useRef, useState } from "react";
import { forgetDeviceCase, updateDeviceCaseStatus } from "../device-cases";
import { CaseStatus } from "@/lib/domain/case-status";
import { useCaseBarText } from "./case-bar-locale";
import { useRevealOnce } from "../reveal-prompt";
export function ConfirmationActions({
  caseCode,
  token,
  onChanged,
  reveal = false,
  onRevealed,
}: {
  caseCode: string;
  token?: string;
  onChanged: () => void;
  /** TF-104: สถานะเพิ่งเปลี่ยนเป็นรอยืนยันขณะเปิดหน้าอยู่ → เลื่อนจอมาที่กล่องนี้ 1 ครั้ง */
  reveal?: boolean;
  onRevealed?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  useRevealOnce(sectionRef, reveal, onRevealed);
  const { t } = useCaseBarText();
  const [error, setError] = useState("");
  async function respond(decision: "CONFIRM" | "NOT_RECEIVED") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/track/${encodeURIComponent(caseCode)}/confirmation`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { "X-Confirmation-Token": token } : {}),
        },
        body: JSON.stringify({ decision }),
      });
      if (!response.ok)
        throw new Error(response.status === 409 ? t.confirm.stale : t.confirm.failed);
      if (decision === "CONFIRM") {
        try {
          forgetDeviceCase(window.localStorage, caseCode);
        } catch {
          /* storage can be unavailable */
        }
      } else if (decision === "NOT_RECEIVED") {
        try {
          updateDeviceCaseStatus(window.localStorage, caseCode, CaseStatus.NEW);
        } catch {
          /* storage can be unavailable */
        }
      }
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : t.confirm.failed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      ref={sectionRef}
      data-testid="confirm-prompt"
      className="rounded-[14px] border-2 border-amber-500 bg-amber-50 p-5"
      aria-label={t.confirm.regionLabel}
    >
      <h2 className="font-heading text-xl font-bold focus:outline-none">{t.confirm.heading}</h2>
      <p className="mt-2">{t.confirm.body}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          disabled={busy}
          onClick={() => void respond("CONFIRM")}
          className="min-h-12 rounded-full bg-green-700 px-6 font-bold text-white disabled:opacity-50"
        >
          {t.confirm.received}
        </button>
        <button
          disabled={busy}
          onClick={() => void respond("NOT_RECEIVED")}
          className="min-h-12 rounded-full border border-slate-600 bg-white px-6 font-bold disabled:opacity-50"
        >
          {t.confirm.notReceived}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
