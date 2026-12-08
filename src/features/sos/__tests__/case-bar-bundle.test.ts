import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * TF-86 กันลืม: แถบเคสของฉัน (TF-81) โหลดบนหน้าแรกตอนเครื่องมีเคส — คนที่เพิ่งส่ง SOS อยู่ในเหตุการณ์และเน็ตช้า
 * เดิม chunk นี้ราว 750 KB เพราะติด zod ทั้งชุด และข้อความหน้าจอผู้แจ้งทั้งฟอร์มมาด้วย
 * test นี้ไล่ import ทุกชั้นจาก DeviceConfirmationBanner แล้วห้ามเจอ zod และ reporter-text
 * (ขนาดจริงวัดใน e2e/pwa.spec.ts › วัดขนาดหน้าแรกเมื่อมีเคสในเครื่อง)
 */
const SRC = path.join(process.cwd(), "src");
const ENTRY = path.join(SRC, "features/sos/components/DeviceConfirmationBanner.tsx");
const EXTENSIONS = [".ts", ".tsx"];

const IMPORT_PATTERNS = [
  // ข้าม import type ... เพราะไม่มีผลตอนรัน
  /\bimport\s+(?!type\s)(?:[\w*$\s{},]+?\s+from\s+)?["']([^"']+)["']/g,
  /\bexport\s+(?!type\s)(?:\*|\{[^}]*\})\s*(?:as\s+\w+\s+)?from\s+["']([^"']+)["']/g,
  /\bimport\(\s*["']([^"']+)["']\s*\)/g,
];

function resolveImport(from: string, specifier: string): string | null {
  let target: string;
  if (specifier.startsWith("@/")) target = path.join(SRC, specifier.slice(2));
  else if (specifier.startsWith(".")) target = path.resolve(path.dirname(from), specifier);
  else return null;
  const candidates = [
    target,
    ...EXTENSIONS.map((ext) => target + ext),
    ...EXTENSIONS.map((ext) => path.join(target, "index" + ext)),
  ];
  return candidates.find((file) => existsSync(file) && statSync(file).isFile()) ?? null;
}

/** ไฟล์ใน src และแพ็กเกจที่แถบเคสโหลด (ไล่ทุกชั้น) */
function reachable(): { files: string[]; packages: string[] } {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const queue = [ENTRY];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const code = readFileSync(file, "utf8");
    for (const pattern of IMPORT_PATTERNS) {
      for (const match of code.matchAll(pattern)) {
        const specifier = match[1];
        const next = resolveImport(file, specifier);
        if (next) queue.push(next);
        else if (!specifier.startsWith(".") && !specifier.startsWith("@/")) packages.add(specifier);
      }
    }
  }
  return {
    files: [...seen].map((file) => path.relative(SRC, file).split(path.sep).join("/")).sort(),
    packages: [...packages].sort(),
  };
}

describe("TF-86 แถบเคสของฉันโหลดเฉพาะที่จำเป็น", () => {
  const { files, packages } = reachable();

  it("ไม่โหลด zod", () => {
    expect(packages.filter((name) => name === "zod" || name.startsWith("zod/"))).toEqual([]);
    expect(files).not.toContain("lib/domain/zod-locale.ts");
  });

  it("ไม่โหลดข้อความหน้าจอผู้แจ้งทั้งชุด (ใช้ case-bar-text.ts)", () => {
    expect(files).toContain("lib/i18n/case-bar-text.ts");
    expect(files).not.toContain("lib/i18n/reporter-text.ts");
    expect(files).not.toContain("lib/i18n/reporter-text.en.ts");
    expect(files).not.toContain("lib/i18n/I18nProvider.tsx");
  });

  it("ไล่ import ได้จริง (เจอไฟล์ที่แถบเคสใช้)", () => {
    expect(files).toEqual(
      expect.arrayContaining([
        "features/sos/case-bar.ts",
        "features/sos/device-cases.ts",
        "features/sos/components/ConfirmationActions.tsx",
        "lib/domain/case-status.ts",
        "lib/domain/tracking-path.ts",
      ]),
    );
  });
});
