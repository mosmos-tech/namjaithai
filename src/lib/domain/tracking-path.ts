// TF-86: ไฟล์นี้ห้าม import zod — แถบเคสของฉันบนหน้าแรกโหลดไฟล์นี้
export function trackPath(caseCode: string, trackingToken: string): string {
  return `/track/${encodeURIComponent(caseCode)}?t=${trackingToken}`;
}
