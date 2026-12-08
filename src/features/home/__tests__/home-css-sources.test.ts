import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * TF-85 กันลืม: หน้าแรก (Pages Router) ใช้ src/pages/home.css ที่สแกน class เฉพาะไฟล์ในรายการ @source
 * ไฟล์ไหนที่หน้าแรกโหลด (ไล่ import ทุกชั้น รวม import() ที่โหลดทีหลัง) แต่ไม่อยู่ในรายการ = สไตล์หายเงียบๆ
 * test นี้ไล่ import จริงจากทุกไฟล์ใน src/pages แล้วเทียบกับ @source ต้องตรงกันพอดี (ไม่ขาด ไม่เกิน)
 */
const ROOT = process.cwd();
const SRC = path.join(ROOT, "src");
const PAGES = path.join(SRC, "pages");
const HOME_CSS = path.join(PAGES, "home.css");
const EXTENSIONS = [".ts", ".tsx", ".js", ".mjs", ".jsx"];

const IMPORT_PATTERNS = [
  // import X from "a" · import { a, type B } from "a" · import "a" (ข้าม import type ... เพราะไม่มีผลตอนรัน)
  /\bimport\s+(?!type\s)(?:[\w*$\s{},]+?\s+from\s+)?["']([^"']+)["']/g,
  // export { a } from "a" · export * from "a"
  /\bexport\s+(?!type\s)(?:\*|\{[^}]*\})\s*(?:as\s+\w+\s+)?from\s+["']([^"']+)["']/g,
  // import("a") — คอมโพเนนต์ที่โหลดทีหลัง (เช่น จอ SOS ออฟไลน์ แถบเคสของฉัน)
  /\bimport\(\s*["']([^"']+)["']\s*\)/g,
];

function resolveImport(from: string, specifier: string): string | null {
  let target: string;
  if (specifier.startsWith("@/")) target = path.join(SRC, specifier.slice(2));
  else if (specifier.startsWith(".")) target = path.resolve(path.dirname(from), specifier);
  else return null; // แพ็กเกจใน node_modules ไม่มี class ของเรา
  const candidates = [
    target,
    ...EXTENSIONS.map((ext) => target + ext),
    ...EXTENSIONS.map((ext) => path.join(target, "index" + ext)),
  ];
  // import โฟลเดอร์ ("@/lib/domain") ต้องได้ไฟล์ index ไม่ใช่ตัวโฟลเดอร์
  const found = candidates.find((file) => existsSync(file) && statSync(file).isFile());
  return found && EXTENSIONS.includes(path.extname(found)) ? found : null;
}

/** ทุกไฟล์ใน src ที่หน้าแรกโหลดได้ ไล่ import ลึกทุกชั้น */
function reachableFromPages(): Set<string> {
  const entries = readdirSync(PAGES)
    .filter((name) => EXTENSIONS.includes(path.extname(name)))
    .map((name) => path.join(PAGES, name));
  const seen = new Set<string>();
  const queue = [...entries];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const code = readFileSync(file, "utf8");
    for (const pattern of IMPORT_PATTERNS) {
      for (const match of code.matchAll(pattern)) {
        const next = resolveImport(file, match[1]);
        if (next && !seen.has(next)) queue.push(next);
      }
    }
  }
  return seen;
}

function sourceLine(file: string): string {
  const relative = path.relative(PAGES, file).split(path.sep).join("/");
  return `@source "${relative.startsWith(".") ? relative : `./${relative}`}";`;
}

describe("TF-85 home.css สแกน class ครบทุกไฟล์ที่หน้าแรกโหลด", () => {
  const listed = [...readFileSync(HOME_CSS, "utf8").matchAll(/^@source\s+"[^"]+";$/gm)].map(
    (match) => match[0],
  );
  const expected = [...reachableFromPages()].map(sourceLine).sort();

  it("ไล่ import ได้ลึกกว่าชั้นเดียว รวม import() ที่โหลดทีหลัง", () => {
    // ตัวอย่างไฟล์ที่ _app/index ไม่ได้ import ตรงๆ แต่หน้าแรกโหลดจริง
    expect(expected).toContain('@source "../features/sos/components/OfflineSosSupport.tsx";');
    expect(expected).toContain(
      '@source "../features/sos/components/DeviceConfirmationBanner.tsx";',
    );
    expect(expected).toContain('@source "../features/home/SituationBoard.tsx";');
  });

  it("รายการ @source ตรงกับไฟล์ที่หน้าแรกโหลดพอดี", () => {
    const missing = expected.filter((line) => !listed.includes(line));
    const extra = listed.filter((line) => !expected.includes(line));
    expect(
      { missing, extra },
      "แก้ src/pages/home.css: เพิ่มบรรทัดใน missing / ลบบรรทัดใน extra",
    ).toEqual({ missing: [], extra: [] });
    expect(listed).toEqual([...listed].sort());
  });
});
