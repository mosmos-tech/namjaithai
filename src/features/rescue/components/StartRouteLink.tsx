"use client";

import { useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import { useHydrated } from "../../../lib/use-hydrated";
import {
  caseNavigationUrl,
  didRequestSharing,
  getStartRouteState,
  SHARING_WARNING_TEXT,
  START_ROUTE_FAILED_TEXT,
  startRoute,
  subscribeStartRoute,
} from "../start-route";
import { useLocationSharing } from "./LocationSharingProvider";

/**
 * TF-76 ปุ่มเดียวตอน ACCEPTED: "เริ่มเดินทางและนำทาง"
 * เป็นลิงก์ <a> จริง — เบราว์เซอร์เปิดแผนที่จากการกดโดยตรง (ไม่โดน popup blocker บนมือถือ)
 * ใน onClick เดียวกัน (ไม่ preventDefault ไม่ await): ยิงคำขอ EN_ROUTE แบบ keepalive + เปิดโหมดปฏิบัติงาน
 * goToMyTasks (หน้ารายละเอียดเคส): แท็บเดิมไปงานของฉัน เพราะ TF-28 แชร์ตำแหน่งได้เฉพาะ /rescue/map และ /rescue/my-tasks
 */
export function StartRouteLink({
  caseId,
  version,
  lat,
  lng,
  className,
  goToMyTasks = false,
}: {
  caseId: string;
  version: number;
  lat: number;
  lng: number;
  className: string;
  goToMyTasks?: boolean;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const sharing = useLocationSharing();
  const state = useSyncExternalStore(
    subscribeStartRoute,
    () => getStartRouteState(caseId),
    () => null,
  );

  if (!hydrated) {
    return (
      <button type="button" disabled className={`${className} opacity-50`}>
        กำลังโหลด...
      </button>
    );
  }

  function onClick() {
    startRoute({
      caseId,
      version,
      fetchImpl: fetch,
      startSharing: sharing && !sharing.status.active ? sharing.start : null,
      onDone: () => router.refresh(),
    });
    if (goToMyTasks) router.push("/rescue/my-tasks");
  }

  return (
    <>
      <a
        href={caseNavigationUrl(lat, lng)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onClick}
        aria-busy={state === "SENDING"}
        className={className}
      >
        เริ่มเดินทางและนำทาง
      </a>
      {state === "FAILED" && (
        <p role="alert" className="font-semibold text-red-700">
          {START_ROUTE_FAILED_TEXT}
        </p>
      )}
    </>
  );
}

/**
 * เบราว์เซอร์ไม่ให้ตำแหน่ง: ยังไปต่อได้ แค่เตือนสั้นๆ ที่การ์ดของเคสที่สั่งเปิดโหมด
 * แยกจากปุ่มเพราะเริ่มเดินทางสำเร็จแล้วการ์ดเป็น EN_ROUTE (ปุ่มหายไป) แต่คำเตือนยังต้องอยู่
 */
export function SharingWarning({ caseId }: { caseId: string }) {
  const sharing = useLocationSharing();
  useSyncExternalStore(
    subscribeStartRoute,
    () => didRequestSharing(caseId),
    () => false,
  );
  if (!sharing?.status.error || !didRequestSharing(caseId)) return null;
  return (
    <p role="status" className="font-semibold text-amber-900">
      {SHARING_WARNING_TEXT}
    </p>
  );
}
