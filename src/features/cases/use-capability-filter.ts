"use client";
import { useSyncExternalStore } from "react";
import {
  filterCasesByCapability,
  type IncidentType,
  type UnitCapability,
} from "@/lib/domain/incidents";
import {
  CAPABILITY_FILTER_STORAGE_KEY,
  readCapabilityFilterPreference,
  writeCapabilityFilterPreference,
} from "./capability-filter-preference";

// ค่าในหน้าที่เปิดอยู่ (ใช้ตอนเขียนเก็บในเครื่องไม่ได้) และคนที่ต้องวาดใหม่เมื่อค่าเปลี่ยน
let current: boolean | null = null;
const listeners = new Set<() => void>();

function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function getSnapshot(): boolean {
  current ??= readCapabilityFilterPreference(browserStorage());
  return current;
}

// เซิร์ฟเวอร์ไม่รู้ค่าในเครื่อง: วาดแบบปิดไว้ก่อน แล้วค่อยอ่านค่าจริงหลัง hydrate
const getServerSnapshot = () => false;

function subscribe(listener: () => void) {
  listeners.add(listener);
  // แท็บอื่นเปลี่ยนค่า → อ่านใหม่
  const onStorage = (event: StorageEvent) => {
    if (event.key !== CAPABILITY_FILTER_STORAGE_KEY) return;
    current = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function setPreference(enabled: boolean) {
  current = enabled;
  writeCapabilityFilterPreference(browserStorage(), enabled);
  listeners.forEach((listener) => listener());
}

/**
 * Presentation filter only. The API and RLS must still return all authorized cases.
 * TF-102: ปิดเป็นค่าเริ่มต้น และจำค่าที่เลือกไว้ในเครื่อง (รายการเคสกับแผนที่ใช้ค่าเดียวกัน)
 */
export function useCapabilityFilter<T extends { incident_type: IncidentType }>(
  cases: readonly T[],
  capabilities: readonly UnitCapability[],
) {
  const enabled = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const filtered = filterCasesByCapability(cases, capabilities, enabled);
  return {
    enabled,
    setEnabled: setPreference,
    cases: filtered,
    hiddenCount: cases.length - filtered.length,
  };
}
