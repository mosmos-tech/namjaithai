import {
  INCIDENT_REGISTRY,
  INCIDENT_TYPE_ORDER,
  IncidentType,
  type WaitingAdvice,
} from "@/lib/domain/incidents";
import type { Locale } from "@/lib/i18n/locale";
import { createPublicClient } from "@/lib/supabase/server";

export type AdviceSourceLink = {
  label: string;
  href: string | null;
};

type IncidentTypesQueryClient = {
  from: (table: "incident_types") => {
    select: (columns: "code") => {
      eq: (
        column: "content_approved",
        value: true,
      ) => {
        abortSignal: (
          signal: AbortSignal,
        ) => PromiseLike<{ data: { code: string }[] | null; error: unknown }>;
      };
    };
  };
};

const QUERY_TIMEOUT_MS = 5000;

const AGENCY_LABELS: readonly { hostSuffix: string; th: string; en: string }[] = [
  {
    hostSuffix: "disaster.go.th",
    th: "กรมป้องกันและบรรเทาสาธารณภัย (ปภ.)",
    en: "Department of Disaster Prevention and Mitigation (DDPM)",
  },
  {
    hostSuffix: "niems.go.th",
    th: "สถาบันการแพทย์ฉุกเฉินแห่งชาติ (สพฉ. 1669)",
    en: "National Institute for Emergency Medicine (NIEMS 1669)",
  },
  {
    hostSuffix: "ddc.moph.go.th",
    th: "กรมควบคุมโรค กระทรวงสาธารณสุข",
    en: "Department of Disease Control (DDC)",
  },
  {
    hostSuffix: "moph.go.th",
    th: "กระทรวงสาธารณสุข",
    en: "Ministry of Public Health",
  },
];

/**
 * กรองประเภทเหตุที่ผ่านการตรวจแล้ว (ไม่รวม FLOOD ซึ่งมีคู่มือเต็ม 3 ช่วงอยู่แล้ว)
 * เรียงตามลำดับทะเบียนเหตุ และตัดประเภทที่ยังไม่มี waitingAdvice ออก
 */
export function selectApprovedOtherIncidents(codes: readonly string[]): IncidentType[] {
  const approved = new Set(codes);
  return INCIDENT_TYPE_ORDER.filter(
    (type) =>
      type !== IncidentType.FLOOD &&
      approved.has(type) &&
      INCIDENT_REGISTRY[type].waitingAdvice.length > 0,
  );
}

/** รวมแหล่งที่มาของคำแนะนำ (ไม่ซ้ำ) และแปลงโดเมนทางการเป็นชื่อหน่วยงานตามภาษา */
export function formatAdviceSources(
  advice: readonly WaitingAdvice[],
  locale: Locale,
): AdviceSourceLink[] {
  const seen = new Set<string>();
  const sources: AdviceSourceLink[] = [];

  for (const item of advice) {
    const raw = item.source.trim();
    if (!raw) continue;

    let parsed: URL | null = null;
    try {
      const candidate = new URL(raw);
      if (candidate.protocol === "https:" || candidate.protocol === "http:") {
        parsed = candidate;
      }
    } catch {
      parsed = null;
    }

    const dedupeKey = parsed ? parsed.href : raw;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    if (!parsed) {
      sources.push({ label: raw, href: null });
      continue;
    }

    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const agency = AGENCY_LABELS.find(
      (entry) => host === entry.hostSuffix || host.endsWith(`.${entry.hostSuffix}`),
    );
    sources.push({
      label: agency ? agency[locale] : host,
      href: parsed.href,
    });
  }

  return sources;
}

/**
 * โหลดรหัสประเภทเหตุ (นอกจาก FLOOD) ที่ incident_types.content_approved = true ฝั่งเซิร์ฟเวอร์
 * หากอ่านฐานข้อมูลไม่สำเร็จ คืน [] เพื่อไม่แสดงเนื้อหาที่ยังไม่ผ่านการตรวจเด็ดขาด
 */
export async function loadApprovedOtherIncidents(
  client?: IncidentTypesQueryClient,
): Promise<IncidentType[]> {
  try {
    const db = client ?? (createPublicClient() as unknown as IncidentTypesQueryClient);
    const { data, error } = await db
      .from("incident_types")
      .select("code")
      .eq("content_approved", true)
      .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));
    if (error || !data) return [];
    return selectApprovedOtherIncidents(data.map((row) => row.code));
  } catch {
    return [];
  }
}
