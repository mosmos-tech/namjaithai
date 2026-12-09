import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * TF-86/TF-89: ไล่ import ทุกชั้นจากไฟล์ตั้งต้น — ใช้ใน test กันลืมว่า chunk ที่หน้าแรกโหลดทีหลัง
 * (แถบเคสของฉัน, คิว SOS ออฟไลน์) ไม่ดึง zod หรือข้อความหน้าจอทั้งชุดกลับมา
 */
const SRC = path.join(process.cwd(), "src");
const EXTENSIONS = [".ts", ".tsx", ".js"];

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

/** ไฟล์ใน src (path เทียบกับ src/) และแพ็กเกจที่ไฟล์ตั้งต้นโหลด (ไล่ทุกชั้น) */
export function reachable(...entries: string[]): { files: string[]; packages: string[] } {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const queue = entries.map((entry) => path.join(SRC, entry));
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
