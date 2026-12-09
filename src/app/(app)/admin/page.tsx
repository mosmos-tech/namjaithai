import Link from "next/link";
import type { Metadata } from "next";
import { Suspense } from "react";
import { SignedInShell } from "@/features/auth/components/SignedInShell";
import { AdminManagement } from "@/features/admin/AdminManagement";
import { UnitInvitePanel } from "@/features/auth/components/UnitInvitePanel";
import { LineDeliveryNotice } from "@/features/notifications/components/LineDeliveryNotice";
import { LeadConfirmationQueue } from "@/features/notifications/components/LeadConfirmationQueue";
import { PerformanceReviewQueue } from "@/features/unit-stats/components/PerformanceReviewQueue";
import { AdminStats } from "@/features/admin/stats/AdminStats";

export const metadata: Metadata = { title: "ห้องสั่งการ — น้ำใจไทย SOS", robots: { index: false } };

export default function Page({ searchParams }: PageProps<"/admin">) {
  return (
    <Suspense fallback={<p className="p-8 text-center">กำลังโหลด…</p>}>
      <SignedInShell
        pathname="/admin"
        title="ห้องสั่งการ"
        denied={searchParams.then((p) => p.denied === "1")}
      >
        <AdminStats searchParams={searchParams} />
        {/* TF-91: ทางลัดไปผลงานหน่วย ต่อจากสถิติ (เดิมเป็นลิงก์เล็กใต้คิวตรวจผลงานที่ยาวตามจำนวนเคส) */}
        <section
          aria-labelledby="unit-dashboard-shortcut-heading"
          className="flex flex-col gap-3 rounded-[14px] border p-4"
        >
          <h2 id="unit-dashboard-shortcut-heading" className="font-heading text-xl font-semibold">
            ผลงานหน่วย
          </h2>
          <p className="text-text-secondary">ดูตัวเลขสรุปและกราฟช่วยสำเร็จรายเดือนของแต่ละหน่วย</p>
          <Link
            href="/unit/dashboard"
            className="bg-primary-600 inline-flex min-h-12 items-center justify-center self-start rounded-full px-6 font-semibold text-white"
          >
            ดูผลงานหน่วย
          </Link>
        </section>
        <LineDeliveryNotice />
        <LeadConfirmationQueue />
        <PerformanceReviewQueue />
        <AdminManagement />
        <UnitInvitePanel />
      </SignedInShell>
    </Suspense>
  );
}
