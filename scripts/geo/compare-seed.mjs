// เทียบไฟล์ seed จังหวัด/อำเภอ/ตำบล 2 ไฟล์ (TF-93) — รันมือ ไม่อยู่ใน build/CI
// ใช้ตอนอัปเกรด mapshaper หรือแก้ build-seed.mjs: สร้าง seed ใหม่ไว้ที่อื่นแล้วเทียบกับของเดิม
//   node scripts/geo/compare-seed.mjs supabase/seeds/thai_admin_areas.sql <seed ใหม่>.sql
//
// วัดระยะ "จุดหักมุมของไฟล์หนึ่ง ไปหาเส้นขอบที่ใกล้ที่สุดของอีกไฟล์" ทั้งสองทาง (Hausdorff)
// ห้ามวัดจุดไปหาจุด: ถ้าไฟล์หนึ่งตัดจุดกลางเส้นตรงยาวทิ้ง ระยะจะออกมาเป็นกิโลทั้งที่เส้นแทบทับกัน
// (PR #104 / TF-87 รายงาน 2.4 กม. เพราะวัดแบบนั้น ค่าที่ถูกคือ 195 ม. — ดู docs/geo-seed.md)
//
// ผ่านเมื่อ: จำนวนแถวและรหัสตรงกัน, ตำบลเหมือนเดิมทุกแถว, จังหวัด/อำเภอต่างกันไม่เกิน 200 ม.
// ไม่ผ่าน → exit code 1

import { readFileSync } from "node:fs";

// เท่ากับ AREA_TOLERANCE_M ใน build-seed.mjs (ความคลาดที่ยอมให้เส้นขอบอำเภอ/จังหวัด)
const AREA_LIMIT_M = 200;

const [fileA, fileB] = process.argv.slice(2);
if (!fileA || !fileB) {
  console.error("ใช้: node scripts/geo/compare-seed.mjs <seed เดิม>.sql <seed ใหม่>.sql");
  process.exit(2);
}

// แถว INSERT ที่ build-seed.mjs เขียน: "  (รหัส, ..., ST_GeomFromGeoJSON('{...}')...)"
function load(file) {
  const tables = {};
  let table = null;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const insert = line.match(/^insert into public\.(\w+)/);
    if (insert) table = tables[insert[1]] ??= {};
    const row = line.match(/^\s*\((\d+), .*ST_GeomFromGeoJSON\('(.+?)'\)/);
    if (row) table[row[1]] = row[2];
  }
  return tables;
}

const rings = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates).flat(1);
// แปลงองศาเป็นเมตรแบบระนาบรอบจุดนั้น พอสำหรับระยะไม่กี่กิโลเมตร
const toMeters = ([lng, lat]) => [lng * 111320 * Math.cos((lat * Math.PI) / 180), lat * 110540];

function segments(g) {
  const list = [];
  for (const ring of rings(g))
    for (let i = 1; i < ring.length; i++) list.push([toMeters(ring[i - 1]), toMeters(ring[i])]);
  return list;
}

function pointToSegment([px, py], [[ax, ay], [bx, by]]) {
  const dx = bx - ax;
  const dy = by - ay;
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

// จุดหักมุมของ a ที่อยู่ไกลจากเส้นขอบของ b ที่สุด (เมตร)
function directed(a, b) {
  const lines = segments(b);
  let worst = 0;
  for (const ring of rings(a))
    for (const vertex of ring) {
      const point = toMeters(vertex);
      let best = Infinity;
      for (const line of lines) {
        best = Math.min(best, pointToSegment(point, line));
        if (best < 1e-6) break;
      }
      worst = Math.max(worst, best);
    }
  return worst;
}

const A = load(fileA);
const B = load(fileB);
let ok = true;
for (const table of ["provinces", "districts", "subdistricts"]) {
  const a = A[table] ?? {};
  const b = B[table] ?? {};
  const missing = Object.keys(a).filter((code) => !(code in b));
  const extra = Object.keys(b).filter((code) => !(code in a));
  const changed = [];
  for (const code of Object.keys(a)) {
    if (!(code in b) || a[code] === b[code]) continue;
    const ga = JSON.parse(a[code]);
    const gb = JSON.parse(b[code]);
    changed.push({ code, meters: Math.round(Math.max(directed(ga, gb), directed(gb, ga))) });
  }
  changed.sort((x, y) => y.meters - x.meters);
  const limit = table === "subdistricts" ? 0 : AREA_LIMIT_M;
  const over = changed.filter((row) => table === "subdistricts" || row.meters > limit);
  const pass = !missing.length && !extra.length && !over.length;
  ok &&= pass;

  console.log(
    `${pass ? "ผ่าน" : "ไม่ผ่าน"} ${table}: ${Object.keys(a).length} → ${Object.keys(b).length} แถว, ` +
      `เปลี่ยน ${changed.length}, ต่างสูงสุด ${changed[0]?.meters ?? 0} ม. ` +
      `(เกณฑ์ ${table === "subdistricts" ? "ต้องเหมือนเดิมทุกแถว" : `≤ ${limit} ม.`})`,
  );
  if (missing.length) console.log(`  หายไป: ${missing.join(", ")}`);
  if (extra.length) console.log(`  เพิ่มมา: ${extra.join(", ")}`);
  for (const row of changed.slice(0, 10)) console.log(`  ${row.code}: ${row.meters} ม.`);
}
process.exit(ok ? 0 : 1);
