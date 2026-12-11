"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { userRoleLabel } from "@/lib/domain/roles";
import type { AdminUser } from "./useAdminManage";
import { ADMIN_USER_PICKER_LIMIT, canCommitPickerSelection } from "./user-list-query";

type PickerResponse = {
  users: AdminUser[];
  total: number;
};

/**
 * TF-99: ตัวเลือกผู้ใช้แบบค้นหาในตัวสำหรับแต่งตั้งหัวหน้าหน่วย (/admin/units)
 * - ใช้รูปแบบ ARIA combobox + listbox เดียวกับ UnitPicker (ไม่ล้นจอ 360px, รองรับคีย์บอร์ด ↑↓/Enter/Esc)
 * - ค้นหาผู้ใช้ที่ใช้งานอยู่ (ACTIVE) ผ่าน GET /api/admin/users แยกจากรายการผู้ใช้แบบแบ่งหน้าใน /admin
 */
export function AdminUserPicker({
  label,
  placeholder,
  value,
  onChange,
  disabled = false,
  testId,
}: {
  label: string;
  placeholder: string;
  value: AdminUser | null;
  onChange: (user: AdminUser) => void;
  disabled?: boolean;
  testId?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [fetchedQuery, setFetchedQuery] = useState<string | null>(null);
  const [options, setOptions] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const requestSeq = useRef(0);

  const optionId = (index: number) => `${id}-option-${index}`;
  const isStale = loading || fetchedQuery !== query.trim();

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const seq = ++requestSeq.current;
    const trimmed = query.trim();
    const delay = trimmed.length === 0 ? 0 : 150;

    const timer = setTimeout(() => {
      setLoading(true);
      setLoadError(false);
      const params = new URLSearchParams({
        status: "ACTIVE",
        limit: String(ADMIN_USER_PICKER_LIMIT),
      });
      if (trimmed) params.set("q", trimmed);

      fetch(`/api/admin/users?${params.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) throw new Error("load failed");
          return (await res.json()) as PickerResponse;
        })
        .then((json) => {
          if (seq !== requestSeq.current) return;
          setOptions(json.users);
          setTotal(json.total);
          setFetchedQuery(trimmed);
          setActiveIndex(0);
        })
        .catch(() => {
          if (controller.signal.aborted || seq !== requestSeq.current) return;
          setLoadError(true);
        })
        .finally(() => {
          if (seq === requestSeq.current) setLoading(false);
        });
    }, delay);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  function close(restoreFocus: boolean) {
    setOpen(false);
    setQuery("");
    setFetchedQuery(null);
    if (restoreFocus) buttonRef.current?.focus();
  }

  function choose(user: AdminUser) {
    onChange(user);
    close(true);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const last = options.length - 1;
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (
        canCommitPickerSelection({
          loading,
          query,
          fetchedQuery,
          optionsCount: options.length,
          activeIndex,
        })
      ) {
        choose(options[activeIndex]);
      }
      return;
    }
    if (isStale || last < 0) return;
    const next =
      event.key === "ArrowDown"
        ? Math.min(last, activeIndex + 1)
        : event.key === "ArrowUp"
          ? Math.max(0, activeIndex - 1)
          : event.key === "Home" && event.ctrlKey
            ? 0
            : event.key === "End" && event.ctrlKey
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    setActiveIndex(next);
    document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span id={`${id}-label`} className="text-base font-medium">
        {label}
      </span>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={`${id}-label ${id}-value`}
        data-testid={testId}
        onClick={() => (open ? close(false) : (setOpen(true), setActiveIndex(0)))}
        className="border-border-strong bg-bg-surface flex min-h-12 w-full min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-left text-base disabled:opacity-50"
      >
        <span id={`${id}-value`} className="min-w-0 flex-1 break-words">
          {value ? (
            <>
              {value.display_name}{" "}
              <span className="text-text-secondary text-sm">· {userRoleLabel[value.role]}</span>
            </>
          ) : (
            <span className="text-text-secondary">{placeholder}</span>
          )}
        </span>
        <span aria-hidden="true" className="text-text-secondary shrink-0">
          {open ? "▴" : "▾"}
        </span>
      </button>

      {open && (
        <div className="bg-bg-surface border-border-default flex flex-col gap-2 rounded-xl border p-2 shadow-md">
          <input
            autoFocus
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls={`${id}-listbox`}
            aria-autocomplete="list"
            aria-activedescendant={
              !isStale && options[activeIndex] ? optionId(activeIndex) : undefined
            }
            aria-label={`ค้นหา${label}`}
            placeholder="พิมพ์ชื่อผู้ใช้เพื่อค้นหา"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onKeyDown}
            className="border-border-strong min-h-12 w-full min-w-0 rounded-lg border bg-white px-3 text-base"
          />
          <div
            id={`${id}-listbox`}
            role="listbox"
            aria-labelledby={`${id}-label`}
            className="max-h-[50vh] overflow-y-auto overscroll-contain"
          >
            {loadError ? (
              <p className="p-3 text-sm text-red-700" role="alert">
                โหลดรายชื่อไม่สำเร็จ กรุณาลองใหม่
              </p>
            ) : isStale ? (
              <p className="text-text-secondary p-3 text-sm" role="status">
                กำลังค้นหา…
              </p>
            ) : options.length === 0 ? (
              <p className="text-text-secondary p-3 text-sm" role="status">
                ไม่พบผู้ใช้ที่ใช้งานอยู่
              </p>
            ) : (
              <>
                {options.map((option, index) => (
                  <div
                    key={option.id}
                    id={optionId(index)}
                    role="option"
                    aria-selected={option.id === value?.id}
                    onPointerMove={() => setActiveIndex(index)}
                    onClick={() => choose(option)}
                    className={`flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-x-2 gap-y-0.5 rounded-lg px-3 py-2 break-words ${
                      index === activeIndex ? "bg-primary-50 outline-primary-600 outline-2" : ""
                    } ${option.id === value?.id ? "font-semibold" : ""}`}
                  >
                    <span className="min-w-0 max-w-full break-words">{option.display_name}</span>
                    <span className="text-text-secondary shrink-0 text-sm">
                      {userRoleLabel[option.role]}
                    </span>
                  </div>
                ))}
                {total > options.length && (
                  <p className="text-text-secondary px-3 py-2 text-sm">
                    แสดง {options.length} จาก {total} คน — พิมพ์ชื่อเพื่อค้นหาเพิ่ม
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
