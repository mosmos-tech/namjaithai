"use client";

import { useHydrated } from "@/lib/use-hydrated";

/** Controlled by the list or map, so the same preference can be turned off. */
export function CapabilityFilter({
  enabled,
  onChange,
}: {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  // TF-102: ค่าที่จำไว้ในเครื่องอ่านได้หลัง hydrate — ติ๊กก่อนนั้นการกดจะหาย จึงปิดไว้จนพร้อม
  const hydrated = useHydrated();
  return (
    <label className="flex min-h-12 items-center gap-3">
      <input
        type="checkbox"
        checked={enabled}
        disabled={!hydrated}
        onChange={(event) => onChange(event.target.checked)}
        className="accent-primary-600 size-6 shrink-0"
      />
      แสดงเฉพาะเหตุที่หน่วยช่วยได้
    </label>
  );
}

/** TF-102: ปุ่มเปิดเคสที่ตัวกรองความสามารถซ่อนไว้ ใช้ต่อท้ายข้อความ "ซ่อน N เคส" */
export function ShowAllCasesButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="border-primary-600 text-primary-600 bg-bg-surface hover:bg-bg-subtle min-h-12 rounded-full border px-5 text-base font-semibold"
    >
      แสดงทั้งหมด
    </button>
  );
}

/** TF-102: ล้างตัวกรองทุกตัวบนหน้า ขึ้นเฉพาะตอนมีตัวกรองเปิดอยู่ */
export function ClearFiltersButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="border-border-strong bg-bg-surface text-text-primary hover:bg-bg-subtle min-h-12 rounded-full border px-5 text-base font-semibold"
    >
      ล้างตัวกรอง
    </button>
  );
}
