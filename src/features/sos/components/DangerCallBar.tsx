"use client";

/* eslint-disable @next/next/no-img-element -- ไอคอน SVG เล็กจาก Figma */
import { dangerHotlineFor, type IncidentType } from "../../../lib/domain/incidents";
import { useI18n } from "../../../lib/i18n/I18nProvider";
import { format, pickText } from "../../../lib/i18n/locale";

/**
 * แถบโทรทันที (TF-55): ขึ้นค้างบนสุดทุกขั้นเมื่อผู้แจ้งติ๊กสัญญาณอันตราย
 * บอกให้โทรก่อน ไม่ต้องรอส่งฟอร์มเสร็จ — TF-112: เบอร์ตามประเภทเหตุจากทะเบียนเหตุ (ไฟไหม้ 199 · อื่นๆ 1669)
 */
export function DangerCallBar({ incidentType }: { incidentType?: IncidentType | null }) {
  const { t, locale } = useI18n();
  const hotline = dangerHotlineFor(incidentType);
  return (
    <div
      role="region"
      aria-label={format(t.wizard.dangerBarLabel, { number: hotline.number })}
      data-testid="danger-call-bar"
      className="sticky top-0 z-[60] flex flex-wrap items-center gap-3 bg-red-600 px-4 py-3 text-white lg:mb-4 lg:rounded-[14px] lg:px-6"
    >
      <img src="/brand/icon-alert-white.svg" alt="" className="size-6 shrink-0" />
      <p className="min-w-0 flex-1 text-base leading-snug font-semibold sm:text-lg">
        {format(t.wizard.dangerBarText, { callFirst: pickText(hotline.callFirst, locale) })}
      </p>
      <a
        href={`tel:${hotline.number}`}
        className="flex min-h-12 shrink-0 items-center gap-2 rounded-full bg-white px-5 font-mono text-lg font-bold text-red-600"
      >
        <img src="/brand/icon-phone-red.svg" alt="" className="size-5" />
        {format(t.wizard.dangerBarCall, { number: hotline.number })}
      </a>
    </div>
  );
}
