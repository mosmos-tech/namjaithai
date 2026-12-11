import type { Metadata } from "next";
import { Suspense } from "react";
import { SignedInShell } from "@/features/auth/components/SignedInShell";
import { AdminUnitManagement } from "@/features/admin/AdminUnitManagement";
import { UnitInvitePanel } from "@/features/auth/components/UnitInvitePanel";

export const metadata: Metadata = {
  title: "สร้างและค้นหาหน่วยกู้ภัย — น้ำใจไทย SOS",
  robots: { index: false },
};

// TF-100: หน้าจัดการหน่วยของแอดมิน (สิทธิ์ ADMIN ตาม prefix /admin ใน roles.ts)
// ย้ายกล่องหน่วยและฟอร์มสร้างลิงก์สมัครออกจาก /admin ที่ยาวเกินไป
export default function Page() {
  return (
    <Suspense fallback={<p className="p-8 text-center">กำลังโหลด…</p>}>
      <SignedInShell
        pathname="/admin/units"
        title="สร้างและค้นหาหน่วยกู้ภัย"
        denied={Promise.resolve(false)}
      >
        <AdminUnitManagement />
        <UnitInvitePanel />
      </SignedInShell>
    </Suspense>
  );
}
