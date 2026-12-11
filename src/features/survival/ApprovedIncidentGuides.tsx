import { connection } from "next/server";
import { INCIDENT_REGISTRY, type IncidentType } from "@/lib/domain/incidents";
import { pickText, type Locale } from "@/lib/i18n/locale";
import type { ReporterText } from "@/lib/i18n/reporter-text";
import { formatAdviceSources, loadApprovedOtherIncidents } from "./approved-incidents";

type SurvivalText = Pick<
  ReporterText["survival"],
  "otherIncidentsTitle" | "otherIncidentsSubtitle" | "sourceLabel"
>;

/**
 * แสดงคำแนะนำระหว่างรอทีมของประเภทเหตุอื่น (นอกจากน้ำท่วม) ที่ผ่านการตรวจแล้ว
 * ใช้ข้อความจาก INCIDENT_REGISTRY[code].waitingAdvice ตัวเดียวกับฟอร์ม SOS ไม่เขียนซ้ำ
 */
export function ApprovedIncidentGuidesList({
  incidents,
  locale,
  t,
}: {
  incidents: readonly IncidentType[];
  locale: Locale;
  t: SurvivalText;
}) {
  if (incidents.length === 0) return null;

  return (
    <section
      aria-labelledby="other-emergency-guides-heading"
      data-testid="survival-other-incidents"
      className="mt-10"
    >
      <div className="mb-4">
        <h2
          id="other-emergency-guides-heading"
          className="font-heading text-text-primary text-2xl font-bold"
        >
          {t.otherIncidentsTitle}
        </h2>
        <p className="text-text-secondary mt-1 text-sm">{t.otherIncidentsSubtitle}</p>
      </div>

      <div className="flex flex-col gap-3">
        {incidents.map((code) => {
          const incident = INCIDENT_REGISTRY[code];
          const sources = formatAdviceSources(incident.waitingAdvice, locale);
          return (
            <details
              key={code}
              data-testid={`survival-incident-${code}`}
              className="group border-border-default bg-bg-surface rounded-[14px] border"
            >
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 p-5 [&::-webkit-details-marker]:hidden">
                <h3 className="font-heading text-text-primary text-lg font-bold">
                  {pickText(incident.label, locale)}
                </h3>
                <svg
                  className="text-text-secondary h-5 w-5 shrink-0 opacity-70 transition-transform duration-200 group-open:rotate-180"
                  viewBox="0 0 20 20"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M5 7.5L10 12.5L15 7.5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </summary>

              <div className="px-5 pb-5">
                <ul className="text-text-primary list-disc space-y-2.5 pl-5 text-sm leading-relaxed">
                  {incident.waitingAdvice.map((item) => (
                    <li key={item.text.th} className="[text-wrap:pretty]">
                      {pickText(item.text, locale)}
                    </li>
                  ))}
                </ul>

                {sources.length > 0 && (
                  <p className="border-border-default/60 text-text-secondary mt-4 border-t pt-3 text-xs break-words">
                    <span className="font-semibold">{t.sourceLabel}: </span>
                    {sources.map((src, index) => (
                      <span key={src.href ?? src.label}>
                        {index > 0 ? " · " : null}
                        {src.href ? (
                          <a
                            href={src.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary-700 underline underline-offset-2"
                          >
                            {src.label}
                          </a>
                        ) : (
                          src.label
                        )}
                      </span>
                    ))}
                  </p>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}

/**
 * TF-94: โหลดประเภทเหตุที่ผ่านการตรวจเนื้อหา (content_approved = true) ฝั่งเซิร์ฟเวอร์ภายใต้ <Suspense>
 * เรียก connection() เพื่อไม่ให้ next build (cacheComponents) ต้องต่อ DB และได้ค่าล่าสุดเสมอ
 */
export async function ApprovedIncidentGuides({
  locale,
  t,
}: {
  locale: Locale;
  t: SurvivalText;
}) {
  await connection();
  const approved = await loadApprovedOtherIncidents();
  return <ApprovedIncidentGuidesList incidents={approved} locale={locale} t={t} />;
}
