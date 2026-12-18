import { reporterBadge } from "@/lib/domain";

/** ป้ายเคสที่ผู้พบเห็นเหตุแจ้ง (TF-111C) — แสดงคู่กับ OnBehalfBadge (สองแบบนี้ไม่เกิดพร้อมกัน) */
export function BystanderBadge({
  reportedByBystander,
  locationSource,
  compact = false,
}: {
  reportedByBystander: boolean | null | undefined;
  locationSource: string | null | undefined;
  compact?: boolean;
}) {
  if (!reportedByBystander) return null;
  const text = reporterBadge({ reportedByBystander, locationSource });
  if (!text) return null;
  return (
    <span
      data-testid="bystander-badge"
      data-location-source={locationSource ?? ""}
      className={
        compact
          ? "inline-flex w-fit rounded-full border border-teal-300 bg-teal-50 px-3 py-1 text-sm font-semibold text-teal-800"
          : "block rounded-[12px] border border-teal-300 bg-teal-50 px-3 py-2 text-base font-semibold text-teal-800"
      }
    >
      {text}
    </span>
  );
}
