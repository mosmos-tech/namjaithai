"use client";

import Link from "next/link";
import { useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { Camera, Trash2, ShieldCheck, Loader2, CheckCircle2 } from "lucide-react";
import {
  compressImageForSos,
  formatFileSizeKb,
  MAX_PHOTO_BYTES,
  MAX_SOS_PHOTOS,
} from "../image-compression";
import type { SosDraftPhoto, Step5ValidationErrors } from "../draft-storage";
import { useI18n } from "../../../lib/i18n/I18nProvider";
import { format } from "../../../lib/i18n/locale";

interface Step5ContactProps {
  isOnBehalf?: boolean;
  /** TF-111: ผู้พบเห็นเหตุ — ชื่อ/เบอร์ผู้ประสบภัยไม่บังคับ ไม่มีความสัมพันธ์ ต้องยินยอมบุคคลที่สาม */
  isBystander?: boolean;
  victimName?: string;
  victimRelationship?: string;
  victimPhone?: string;
  thirdPartyConsent?: boolean;
  name: string;
  phone: string;
  lineId: string;
  notes: string;
  photos: SosDraftPhoto[];
  consent: boolean;
  healthConsent: boolean;
  onConsentChange: (field: "consent" | "healthConsent" | "thirdPartyConsent", value: boolean) => void;
  errors: Step5ValidationErrors;
  isSubmitting?: boolean;
  isSlowSubmitting?: boolean;
  slowSmsHref?: string;
  slowSmsToSystem?: boolean;
  submitError?: string | null;
  submitSuccessMessage?: string | null;
  /** TF-74: กล่องถามเมื่อพบเคสที่อาจซ้ำ (DuplicateCasePrompt) แสดงใต้ข้อความแจ้งผล */
  duplicatePrompt?: ReactNode;
  onChangeField: (field: "name" | "phone" | "lineId" | "notes", value: string) => void;
  onChangeVictimField?: (
    field: "victimName" | "victimRelationship" | "victimPhone",
    value: string,
  ) => void;
  onAddPhoto: (photo: SosDraftPhoto) => void;
  onRemovePhoto: (photoId: string) => void;
  onPrev: () => void;
  onSubmit: () => void;
}

/**
 * ฟอร์มขอความช่วยเหลือ SOS ขั้นที่ 5: ข้อมูลติดต่อผู้แจ้ง และแนบรูปไม่เกิน 3 รูป
 * - ชื่อ (บังคับ)
 * - เบอร์โทรศัพท์ (บังคับ ตรวจรูปแบบเบอร์ไทย 06x–09x หรือ 02x–05x)
 * - LINE ID (ไม่บังคับ)
 * - รายละเอียดเพิ่มเติม (ไม่บังคับ ไม่เกิน 500 ตัวอักษร)
 * - แนบรูปถ่ายไม่เกิน 3 รูป โดยบีบอัดให้เหลือไม่เกิน 500 KB ต่อรูปก่อนอัปโหลด
 */
export function Step5Contact({
  isOnBehalf = false,
  isBystander = false,
  victimName = "",
  victimRelationship = "",
  victimPhone = "",
  thirdPartyConsent = false,
  name,
  phone,
  lineId,
  notes,
  photos,
  consent,
  healthConsent,
  onConsentChange,
  errors,
  isSubmitting = false,
  isSlowSubmitting = false,
  slowSmsHref = "sms:",
  slowSmsToSystem = false,
  submitError = null,
  submitSuccessMessage = null,
  duplicatePrompt = null,
  onChangeField,
  onChangeVictimField,
  onAddPhoto,
  onRemovePhoto,
  onPrev,
  onSubmit,
}: Step5ContactProps) {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const remainingSlots = Math.max(0, MAX_SOS_PHOTOS - photos.length);

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) return;

    setPhotoError(null);

    const files = Array.from(fileList);
    if (photos.length + files.length > MAX_SOS_PHOTOS) {
      setPhotoError(
        format(t.step5.photosTooMany, { max: MAX_SOS_PHOTOS, remaining: remainingSlots }),
      );
      event.target.value = "";
      return;
    }

    setIsCompressing(true);
    try {
      for (const file of files) {
        const compressed = await compressImageForSos(file, {
          maxBytes: MAX_PHOTO_BYTES,
        });

        onAddPhoto({
          id: compressed.id,
          name: compressed.name,
          mimeType: compressed.mimeType,
          originalBytes: compressed.originalBytes,
          compressedBytes: compressed.compressedBytes,
          width: compressed.width,
          height: compressed.height,
          dataUrl: compressed.dataUrl,
        });
      }
    } catch (err) {
      setPhotoError(
        err instanceof Error && t.sos.locale === "th" ? err.message : t.step5.compressFailed,
      );
    } finally {
      setIsCompressing(false);
      event.target.value = "";
    }
  }

  return (
    <div className="space-y-6">
      <section
        aria-labelledby="step5-contact-heading"
        className="border-border-default bg-bg-surface space-y-5 rounded-[14px] border p-5 sm:p-6"
      >
        <div>
          <h2
            id="step5-contact-heading"
            className="font-heading text-text-primary text-xl font-bold sm:text-[22px]"
          >
            {isOnBehalf
              ? t.step5.onBehalfHeading
              : isBystander
                ? t.step5.bystanderHeading
                : t.step5.heading}
          </h2>
          <p className="text-text-secondary mt-1 text-base">
            {isOnBehalf ? t.step5.onBehalfHint : isBystander ? t.step5.bystanderHint : t.step5.hint}
          </p>
        </div>

        {/* ป้ายแจ้งความเป็นส่วนตัวตาม CLAUDE.md */}
        <div className="border-primary-500/30 bg-bg-subtle text-text-primary flex items-start gap-3 rounded-[12px] border p-3.5 text-sm">
          <ShieldCheck className="text-primary-700 mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <p>
            <strong>{t.step5.privacyTitle}</strong> {t.step5.privacyBody}
          </p>
        </div>

        {/* TF-101C: ข้อมูลผู้ประสบภัย (แสดงเฉพาะโหมดแจ้งแทนคนอื่น) */}
        {isOnBehalf && (
          <div
            data-testid="on-behalf-victim-section"
            className="border-primary-500/30 bg-bg-subtle/40 space-y-4 rounded-[12px] border p-4"
          >
            <h3 className="font-heading text-text-primary text-lg font-bold">
              {t.step5.victimSectionTitle}
            </h3>

            <div>
              <label
                htmlFor="sos-victim-name"
                className="font-heading text-text-primary block text-base font-bold"
              >
                {t.step5.victimNameLabel} <span className="text-red-600">*</span>
              </label>
              <input
                id="sos-victim-name"
                data-testid="input-victim-name"
                type="text"
                maxLength={100}
                value={victimName}
                onChange={(e) => onChangeVictimField?.("victimName", e.target.value)}
                placeholder={t.step5.victimNamePlaceholder}
                className="border-border-strong bg-bg-surface text-text-primary placeholder:text-text-secondary/70 focus:border-primary-600 mt-1.5 h-12 min-h-[48px] w-full rounded-[10px] border px-4 text-base focus:outline-none"
              />
              {errors.victimName && (
                <p
                  role="alert"
                  data-testid="error-victim-name"
                  className="font-heading mt-1.5 text-sm font-semibold text-red-600 sm:text-base"
                >
                  • {errors.victimName}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="sos-victim-relationship"
                className="font-heading text-text-primary block text-base font-bold"
              >
                {t.step5.relationshipLabel} <span className="text-red-600">*</span>
              </label>
              <input
                id="sos-victim-relationship"
                data-testid="input-victim-relationship"
                type="text"
                maxLength={50}
                value={victimRelationship}
                onChange={(e) => onChangeVictimField?.("victimRelationship", e.target.value)}
                placeholder={t.step5.relationshipPlaceholder}
                className="border-border-strong bg-bg-surface text-text-primary placeholder:text-text-secondary/70 focus:border-primary-600 mt-1.5 h-12 min-h-[48px] w-full rounded-[10px] border px-4 text-base focus:outline-none"
              />
              {errors.victimRelationship && (
                <p
                  role="alert"
                  data-testid="error-victim-relationship"
                  className="font-heading mt-1.5 text-sm font-semibold text-red-600 sm:text-base"
                >
                  • {errors.victimRelationship}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="sos-victim-phone"
                className="font-heading text-text-primary block text-base font-bold"
              >
                {t.step5.victimPhoneLabel}{" "}
                <span className="text-text-secondary text-sm font-normal">{t.step5.optional}</span>
              </label>
              <p className="text-text-secondary mt-0.5 text-sm">{t.step5.victimPhoneHint}</p>
              <input
                id="sos-victim-phone"
                data-testid="input-victim-phone"
                type="tel"
                inputMode="tel"
                value={victimPhone}
                onChange={(e) => onChangeVictimField?.("victimPhone", e.target.value)}
                placeholder={t.step5.victimPhonePlaceholder}
                className="border-border-strong bg-bg-surface text-text-primary placeholder:text-text-secondary/70 focus:border-primary-600 mt-1.5 h-12 min-h-[48px] w-full rounded-[10px] border px-4 font-mono text-base placeholder:font-sans focus:outline-none"
              />
              {errors.victimPhone && (
                <p
                  role="alert"
                  data-testid="error-victim-phone"
                  className="font-heading mt-1.5 text-sm font-semibold text-red-600 sm:text-base"
                >
                  • {errors.victimPhone}
                </p>
              )}
            </div>
          </div>
        )}

        {/* TF-111: ผู้พบเห็นเหตุ — ข้อมูลผู้ประสบภัยกรอกเฉพาะที่รู้ (ไม่บังคับทั้งสองช่อง · ไม่มีความสัมพันธ์) */}
        {isBystander && (
          <div
            data-testid="bystander-victim-section"
            className="border-primary-500/30 bg-bg-subtle/40 space-y-4 rounded-[12px] border p-4"
          >
            <h3 className="font-heading text-text-primary text-lg font-bold">
              {t.step5.bystanderVictimSectionTitle}
            </h3>

            <div>
              <label
                htmlFor="sos-victim-name"
                className="font-heading text-text-primary block text-base font-bold"
              >
                {t.step5.victimNameLabel}{" "}
                <span className="text-text-secondary text-sm font-normal">{t.step5.optional}</span>
              </label>
              <input
                id="sos-victim-name"
                data-testid="input-victim-name"
                type="text"
                maxLength={100}
                value={victimName}
                onChange={(e) => onChangeVictimField?.("victimName", e.target.value)}
                placeholder={t.step5.victimNamePlaceholder}
                className="border-border-strong bg-bg-surface text-text-primary placeholder:text-text-secondary/70 focus:border-primary-600 mt-1.5 h-12 min-h-[48px] w-full rounded-[10px] border px-4 text-base focus:outline-none"
              />
              {errors.victimName && (
                <p
                  role="alert"
                  data-testid="error-victim-name"
                  className="font-heading mt-1.5 text-sm font-semibold text-red-600 sm:text-base"
                >
                  • {errors.victimName}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="sos-victim-phone"
                className="font-heading text-text-primary block text-base font-bold"
              >
                {t.step5.victimPhoneLabel}{" "}
                <span className="text-text-secondary text-sm font-normal">{t.step5.optional}</span>
              </label>
              <input
                id="sos-victim-phone"
                data-testid="input-victim-phone"
                type="tel"
                inputMode="tel"
                value={victimPhone}
                onChange={(e) => onChangeVictimField?.("victimPhone", e.target.value)}
                placeholder={t.step5.victimPhonePlaceholder}
                className="border-border-strong bg-bg-surface text-text-primary placeholder:text-text-secondary/70 focus:border-primary-600 mt-1.5 h-12 min-h-[48px] w-full rounded-[10px] border px-4 font-mono text-base placeholder:font-sans focus:outline-none"
              />
              {errors.victimPhone && (
                <p
                  role="alert"
                  data-testid="error-victim-phone"
                  className="font-heading mt-1.5 text-sm font-semibold text-red-600 sm:text-base"
                >
                  • {errors.victimPhone}
                </p>
              )}
            </div>
          </div>
        )}

        {(isOnBehalf || isBystander) && (
          <h3 className="font-heading text-text-primary text-lg font-bold">
            {t.step5.reporterSectionTitle}
          </h3>
        )}

        {/* 1. ชื่อผู้แจ้ง */}
        <div>
          <label
            htmlFor="sos-contact-name"
            className="font-heading text-text-primary block text-base font-bold"
          >
            {t.step5.nameLabel} <span className="text-red-600">*</span>
          </label>
          <input
            id="sos-contact-name"
            data-testid="input-contact-name"
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => onChangeField("name", e.target.value)}
            placeholder={t.step5.namePlaceholder}
            className="border-border-strong bg-bg-surface text-text-primary placeholder:text-text-secondary/70 focus:border-primary-600 mt-1.5 h-12 min-h-[48px] w-full rounded-[10px] border px-4 text-base focus:outline-none"
          />
          {errors.name && (
            <p
              role="alert"
              data-testid="error-contact-name"
              className="font-heading mt-1.5 text-sm font-semibold text-red-600 sm:text-base"
            >
              • {errors.name}
            </p>
          )}
        </div>

        {/* 2. เบอร์โทรศัพท์ไทย */}
        <div>
          <label
            htmlFor="sos-contact-phone"
            className="font-heading text-text-primary block text-base font-bold"
          >
            {t.step5.phoneLabel} <span className="text-red-600">*</span>
          </label>
          <p className="text-text-secondary mt-0.5 text-sm">{t.step5.phoneHint}</p>
          {/* TF-63: นักท่องเที่ยวที่ไม่มีเบอร์ไทยส่งฟอร์มไม่ได้ — ให้โทรสายด่วนทันที (ลิงก์ tel: ธรรมดา ไม่ต้องใช้ JS) */}
          {t.sos.locale === "en" && (
            <p
              data-testid="no-thai-phone-help"
              className="text-text-primary mt-1 text-base font-medium"
            >
              {t.step5.noThaiPhoneBefore}{" "}
              <a
                href="tel:1155"
                className="text-primary-700 inline-flex min-h-12 items-center font-semibold underline"
              >
                {t.step5.noThaiPhoneTouristPolice}
              </a>{" "}
              {t.step5.noThaiPhoneOr}{" "}
              <a
                href="tel:191"
                className="text-primary-700 inline-flex min-h-12 items-center font-semibold underline"
              >
                {t.step5.noThaiPhonePolice}
              </a>{" "}
              {t.step5.noThaiPhoneAfter}
            </p>
          )}
          <input
            id="sos-contact-phone"
            data-testid="input-contact-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => onChangeField("phone", e.target.value)}
            placeholder={t.step5.phonePlaceholder}
            className="border-border-strong bg-bg-surface text-text-primary placeholder:text-text-secondary/70 focus:border-primary-600 mt-1.5 h-12 min-h-[48px] w-full rounded-[10px] border px-4 font-mono text-base placeholder:font-sans focus:outline-none"
          />
          {errors.phone && (
            <p
              role="alert"
              data-testid="error-contact-phone"
              className="font-heading mt-1.5 text-sm font-semibold text-red-600 sm:text-base"
            >
              • {errors.phone}
            </p>
          )}
        </div>

        {/* 3. LINE ID */}
        <div>
          <label
            htmlFor="sos-contact-line-id"
            className="font-heading text-text-primary block text-base font-bold"
          >
            LINE ID{" "}
            <span className="text-text-secondary text-sm font-normal">{t.step5.optional}</span>
          </label>
          <input
            id="sos-contact-line-id"
            data-testid="input-contact-line-id"
            type="text"
            value={lineId}
            onChange={(e) => onChangeField("lineId", e.target.value)}
            placeholder={t.step5.lineIdPlaceholder}
            className="border-border-strong bg-bg-surface text-text-primary placeholder:text-text-secondary/70 focus:border-primary-600 mt-1.5 h-12 min-h-[48px] w-full rounded-[10px] border px-4 text-base focus:outline-none"
          />
        </div>

        {/* 4. รายละเอียดเพิ่มเติม */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="sos-contact-notes"
              className="font-heading text-text-primary text-base font-bold"
            >
              {t.step5.notesLabel}{" "}
              <span className="text-text-secondary text-sm font-normal">{t.step5.optional}</span>
            </label>
            <span className="text-text-secondary font-mono text-xs font-semibold">
              {format(t.step5.notesCount, { count: notes.length })}
            </span>
          </div>
          <textarea
            id="sos-contact-notes"
            data-testid="input-contact-notes"
            rows={3}
            maxLength={500}
            value={notes}
            onChange={(e) => onChangeField("notes", e.target.value.slice(0, 500))}
            placeholder={t.step5.notesPlaceholder}
            className="border-border-strong bg-bg-surface text-text-primary placeholder:text-text-secondary/70 focus:border-primary-600 mt-1.5 w-full rounded-[10px] border p-3 text-base focus:outline-none"
          />
          {errors.notes && (
            <p
              role="alert"
              data-testid="error-contact-notes"
              className="font-heading mt-1.5 text-sm font-semibold text-red-600"
            >
              • {errors.notes}
            </p>
          )}
        </div>

        {/* 5. แนบรูปถ่ายไม่เกิน 3 รูป (บีบอัดเหลือไม่เกิน 500 KB ก่อนอัปโหลด) */}
        <div className="border-border-default border-t pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-heading text-text-primary text-base font-bold">
                {t.step5.photosLabel}{" "}
                <span className="text-text-secondary text-sm font-normal">
                  {format(t.step5.photosLimit, { max: MAX_SOS_PHOTOS })}
                </span>
              </h3>
              <p className="text-text-secondary mt-0.5 text-sm">{t.step5.photosHint}</p>
            </div>
            <span
              data-testid="photo-count-badge"
              className="bg-bg-subtle text-primary-700 rounded-full px-3 py-1 font-mono text-xs font-bold"
            >
              {format(t.step5.photosCount, { count: photos.length, max: MAX_SOS_PHOTOS })}
            </span>
          </div>

          <input
            ref={fileInputRef}
            id="sos-photo-input"
            data-testid="input-sos-photos"
            type="file"
            accept="image/*"
            multiple
            disabled={remainingSlots === 0 || isCompressing}
            onChange={handleFileSelect}
            className="sr-only"
          />

          {remainingSlots > 0 && (
            <div className="mt-3">
              <button
                type="button"
                data-testid="add-photo-button"
                disabled={isCompressing}
                onClick={() => fileInputRef.current?.click()}
                className="border-primary-500 bg-primary-50/50 font-heading text-primary-700 hover:bg-primary-50 flex min-h-[56px] w-full items-center justify-center gap-2.5 rounded-[12px] border-2 border-dashed px-4 py-3 text-base font-semibold transition-colors disabled:opacity-60"
              >
                {isCompressing ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                    <span>{t.step5.compressing}</span>
                  </>
                ) : (
                  <>
                    <Camera className="h-5 w-5" aria-hidden="true" />
                    <span>{format(t.step5.pickPhoto, { remaining: remainingSlots })}</span>
                  </>
                )}
              </button>
            </div>
          )}

          {(photoError || errors.photos) && (
            <p
              role="alert"
              data-testid="error-contact-photos"
              className="font-heading mt-2 text-sm font-semibold text-red-600"
            >
              • {photoError || errors.photos}
            </p>
          )}

          {/* รายการรูปที่แนบและบีบอัดแล้ว */}
          {photos.length > 0 && (
            <ul className="mt-3 space-y-2.5" data-testid="attached-photos-list">
              {photos.map((photo) => (
                <li
                  key={photo.id}
                  data-testid={`attached-photo-${photo.id}`}
                  className="border-border-default bg-bg-page flex items-center justify-between gap-3 rounded-[12px] border p-2.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photo.dataUrl}
                      alt={photo.name}
                      className="border-border-default h-14 w-14 shrink-0 rounded-[8px] border object-cover"
                    />
                    <div className="min-w-0">
                      <p className="font-heading text-text-primary truncate text-sm font-bold">
                        {photo.name}
                      </p>
                      <p className="font-mono text-xs text-green-700">
                        {format(t.step5.compressedSize, {
                          size: formatFileSizeKb(photo.compressedBytes),
                          original: formatFileSizeKb(photo.originalBytes),
                        })}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid={`remove-photo-${photo.id}`}
                    aria-label={format(t.step5.removePhoto, { name: photo.name })}
                    onClick={() => onRemovePhoto(photo.id)}
                    className="border-border-strong bg-bg-surface flex h-12 min-h-[48px] w-12 min-w-[48px] shrink-0 items-center justify-center rounded-full border text-red-600 transition-colors hover:bg-red-50"
                  >
                    <Trash2 className="h-5 w-5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-border-default space-y-3 border-t pt-4">
          <label className="flex min-h-12 items-start gap-3 text-base">
            <input
              type="checkbox"
              className="mt-1 size-6 shrink-0"
              checked={consent}
              onChange={(e) => onConsentChange("consent", e.target.checked)}
            />
            <span>
              {t.step5.consentBefore}{" "}
              {/* TF-101E: ฝั่งอังกฤษมีนโยบายฉบับอังกฤษแล้ว */}
              <Link
                href={t.sos.locale === "en" ? "/en/privacy" : "/privacy"}
                className="text-primary-700 underline"
              >
                {t.step5.privacyPolicy}
              </Link>
            </span>
          </label>
          <label className="flex min-h-12 items-start gap-3 text-base">
            <input
              type="checkbox"
              className="mt-1 size-6 shrink-0"
              checked={healthConsent}
              onChange={(e) => onConsentChange("healthConsent", e.target.checked)}
            />
            <span>{t.step5.healthConsent}</span>
          </label>
          {/* TF-111: ผู้พบเห็นเหตุต้องยินยอมบุคคลที่สามเหมือนแจ้งแทน */}
          {(isOnBehalf || isBystander) && (
            <div>
              <label className="flex min-h-12 items-start gap-3 text-base">
                <input
                  type="checkbox"
                  data-testid="checkbox-third-party-consent"
                  className="mt-1 size-6 shrink-0"
                  checked={thirdPartyConsent}
                  onChange={(e) => onConsentChange("thirdPartyConsent", e.target.checked)}
                />
                <span>{t.step5.thirdPartyConsent}</span>
              </label>
              {errors.thirdPartyConsent && (
                <p
                  role="alert"
                  data-testid="error-third-party-consent"
                  className="font-heading mt-1 text-sm font-semibold text-red-600"
                >
                  • {errors.thirdPartyConsent}
                </p>
              )}
            </div>
          )}
        </div>

        {/* กล่องแจ้งเตือนรวมเมื่อกรอกข้อมูลขั้นที่ 5 ไม่ครบ */}
        {errors.missingSummary.length > 0 && (
          <div
            role="alert"
            data-testid="step5-missing-alert"
            className="rounded-[12px] border border-red-600/30 bg-red-50 p-4 text-base text-red-600"
          >
            <p className="font-heading font-bold">{t.step5.cannotSubmit}</p>
            <p className="mt-1 font-medium">
              {format(t.step5.mustFix, { items: errors.missingSummary.join(t.sos.listComma) })}
            </p>
          </div>
        )}

        {submitError && (
          <div
            role="alert"
            data-testid="step5-submit-error"
            className="rounded-[12px] border border-red-600/30 bg-red-50 p-4 text-base font-medium text-red-600"
          >
            {submitError}
          </div>
        )}

        {duplicatePrompt}

        {submitSuccessMessage && (
          <div
            role="status"
            data-testid="step5-submit-success"
            className="flex items-start gap-3 rounded-[12px] border border-green-700/30 bg-green-50 p-4 text-base text-green-700"
          >
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-heading font-bold">{t.step5.successTitle}</p>
              <p className="mt-0.5">{submitSuccessMessage}</p>
            </div>
          </div>
        )}
      </section>

      {/* ปุ่มช่วยเหลือด่วนระหว่างรอนานเกิน 5 วินาที (TF-69; TF-101C ซ่อน SMS ในโหมดแจ้งแทน) */}
      {isSubmitting && isSlowSubmitting && (
        <div
          role="status"
          aria-live="polite"
          data-testid="step5-slow-submit-fallback"
          className="rounded-[12px] border-2 border-amber-600 bg-amber-50 p-4 text-base text-amber-950"
        >
          <p className="font-heading font-bold">
            {isOnBehalf ? t.step5.slowTitleOnBehalf : t.step5.slowTitle}
          </p>
          <div
            className={`mt-3 grid grid-cols-1 gap-2 ${isOnBehalf ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}
          >
            <a
              href="tel:1669"
              data-testid="step5-slow-call-1669"
              className="flex min-h-[48px] items-center justify-center rounded-xl bg-red-600 px-4 py-3 text-center text-base font-bold text-white transition-colors hover:bg-red-700"
            >
              {t.common.call1669}
            </a>
            <a
              href="tel:1784"
              data-testid="step5-slow-call-1784"
              className="flex min-h-[48px] items-center justify-center rounded-xl bg-red-700 px-4 py-3 text-center text-base font-bold text-white transition-colors hover:bg-red-800"
            >
              {t.step5.call1784}
            </a>
            {!isOnBehalf && (
              <a
                href={slowSmsHref}
                data-testid="step5-slow-sms"
                className="flex min-h-[48px] items-center justify-center rounded-xl border-2 border-amber-700 bg-white px-4 py-3 text-center text-base font-bold text-amber-950 transition-colors hover:bg-amber-100"
              >
                {t.step5.sendBySms}
              </a>
            )}
          </div>
          {!isOnBehalf && (
            <p className="mt-2 text-xs text-amber-900">
              {slowSmsToSystem ? t.step5.smsToSystemHint : t.step5.smsToContactHint}
            </p>
          )}
        </div>
      )}

      {/* ปุ่มย้อนกลับ / ส่งคำขอความช่วยเหลือ */}
      <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-between">
        <button
          type="button"
          data-testid="step5-prev-button"
          disabled={isSubmitting}
          onClick={onPrev}
          className="border-border-strong bg-bg-surface font-heading text-text-primary hover:bg-bg-subtle flex h-14 min-h-[48px] w-full items-center justify-center rounded-full border px-6 text-[19px] font-semibold transition-colors disabled:opacity-50 sm:w-auto sm:min-w-[160px]"
        >
          {t.step5.prev}
        </button>

        <button
          type="button"
          data-testid="step5-submit-button"
          disabled={isSubmitting || isCompressing}
          onClick={onSubmit}
          className="font-heading text-text-on-primary flex h-14 min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-red-600 px-8 text-[19px] font-bold shadow-sm transition-colors hover:bg-red-600/90 active:bg-red-600 disabled:opacity-60 sm:w-auto sm:min-w-[260px]"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              <span>{t.step5.submitting}</span>
            </>
          ) : (
            <span>{t.step5.submit}</span>
          )}
        </button>
      </div>
    </div>
  );
}
