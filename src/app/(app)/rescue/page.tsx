import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SignedInShell } from "@/features/auth/components/SignedInShell";
import { requireAccess } from "@/features/auth/server/require-role";
import { RescueMap } from "@/features/rescue/components/RescueMap";
import {
  getMyUnitCapabilities,
  getMyUnitProvinces,
} from "@/features/rescue/server/my-unit-capabilities";

export const metadata: Metadata = {
  title: "แผนที่กู้ภัย — น้ำใจไทย SOS",
  robots: { index: false },
};

// TF-22: แผนที่กู้ภัย
export default function Page({ searchParams }: PageProps<"/rescue">) {
  return (
    <Suspense fallback={<p className="text-text-secondary p-8 text-center text-lg">กำลังโหลด…</p>}>
      <SignedInShell
        pathname="/rescue"
        title="แผนที่กู้ภัย"
        wide
        denied={searchParams.then((p) => p.denied === "1")}
      >
        <Link
          href="/rescue/my-tasks"
          className="text-primary-700 inline-flex min-h-12 items-center font-semibold underline"
        >
          งานของฉัน
        </Link>
        <RescueMapWithCapabilities />
      </SignedInShell>
    </Suspense>
  );
}

async function RescueMapWithCapabilities() {
  const user = await requireAccess("/rescue");
  const [capabilities, unitProvinces] = await Promise.all([
    getMyUnitCapabilities(user.id),
    getMyUnitProvinces(user.id),
  ]);
  return (
    <RescueMap capabilities={capabilities} unitProvinces={unitProvinces} userRole={user.role} />
  );
}
