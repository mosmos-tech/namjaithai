import { onBehalfLocationBadge } from "@/lib/domain";

/** ป้ายเตือนเคสแจ้งแทน (TF-101D) — ปักหมุดเอง หรือ จุดกลางตำบล */
export function OnBehalfBadge({
  reportedOnBehalf,
  locationSource,
  compact = false,
}: {
  reportedOnBehalf: boolean | null | undefined;
  locationSource: string | null | undefined;
  compact?: boolean;
}) {
  const text = onBehalfLocationBadge(reportedOnBehalf, locationSource);
  if (!text) return null;
  return (
    <span
      data-testid="on-behalf-badge"
      data-location-source={locationSource ?? ""}
      className={
        compact
          ? "inline-flex w-fit rounded-full border border-indigo-300 bg-indigo-50 px-3 py-1 text-sm font-semibold text-indigo-800"
          : "block rounded-[12px] border border-indigo-300 bg-indigo-50 px-3 py-2 text-base font-semibold text-indigo-800"
      }
    >
      {text}
    </span>
  );
}
