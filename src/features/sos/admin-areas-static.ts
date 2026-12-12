import type { AdminArea } from "../../lib/domain";

/**
 * TF-101C: โหลดรายชื่อจังหวัด/อำเภอ/ตำบลจากไฟล์ static (/geo/admin-areas.json) แบบ lazy
 * - โหลดเฉพาะตอนผู้ใช้เลือกโหมดแจ้งแทน (ไม่หนักหน้าแรกและไม่กระทบโหมดแจ้งเอง)
 * - ไฟล์ถูก service worker แคชไว้ใน PUBLIC_ASSETS จึงเปิดใช้งานได้ตอนออฟไลน์
 */
export const STATIC_ADMIN_AREAS_URL = "/geo/admin-areas.json";

export interface StaticAdminAreasData {
  /** [code, nameTh, nameEn] */
  p: [number, string, string][];
  /** [code, provinceCode, nameTh, nameEn] */
  d: [number, number, string, string][];
  /** [code, districtCode, nameTh, nameEn] */
  s: [number, number, string, string][];
}

export interface StaticAdminAreasIndex {
  provinces: AdminArea[];
  districtsByProvince: Map<number, AdminArea[]>;
  subdistrictsByDistrict: Map<number, AdminArea[]>;
}

let cachedPromise: Promise<StaticAdminAreasIndex | null> | null = null;

export function buildStaticAdminAreasIndex(data: StaticAdminAreasData): StaticAdminAreasIndex {
  const provinces: AdminArea[] = data.p.map(([code, nameTh, nameEn]) => ({
    code,
    nameTh,
    nameEn,
  }));
  const districtsByProvince = new Map<number, AdminArea[]>();
  for (const [code, provinceCode, nameTh, nameEn] of data.d) {
    const list = districtsByProvince.get(provinceCode) ?? [];
    list.push({ code, nameTh, nameEn });
    districtsByProvince.set(provinceCode, list);
  }
  const subdistrictsByDistrict = new Map<number, AdminArea[]>();
  for (const [code, districtCode, nameTh, nameEn] of data.s) {
    const list = subdistrictsByDistrict.get(districtCode) ?? [];
    list.push({ code, nameTh, nameEn });
    subdistrictsByDistrict.set(districtCode, list);
  }
  return { provinces, districtsByProvince, subdistrictsByDistrict };
}

export function loadStaticAdminAreas(
  fetchImpl: typeof fetch = fetch,
): Promise<StaticAdminAreasIndex | null> {
  if (!cachedPromise) {
    cachedPromise = fetchImpl(STATIC_ADMIN_AREAS_URL)
      .then((res) => (res.ok ? (res.json() as Promise<StaticAdminAreasData>) : null))
      .then((data) => {
        if (!data || !Array.isArray(data.p) || !Array.isArray(data.d) || !Array.isArray(data.s)) {
          cachedPromise = null;
          return null;
        }
        return buildStaticAdminAreasIndex(data);
      })
      .catch(() => {
        cachedPromise = null;
        return null;
      });
  }
  return cachedPromise;
}

/** ใช้ล้างแคชใน unit test */
export function resetStaticAdminAreasCacheForTest() {
  cachedPromise = null;
}
