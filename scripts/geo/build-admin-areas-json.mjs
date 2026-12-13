// TF-101C: สร้างไฟล์รายชื่อจังหวัด/อำเภอ/ตำบลแบบกะทัดรัดสำหรับฟอร์มแจ้งแทนตอนออฟไลน์
// อ่านตรงจาก supabase/seeds/thai_admin_areas.sql (ไม่ต้องโหลดไฟล์จากอินเทอร์เน็ต)
// รัน: node scripts/geo/build-admin-areas-json.mjs

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { gzipSync } from "node:zlib";

const SEED_PATH = "supabase/seeds/thai_admin_areas.sql";
const OUT_PATH = "public/geo/admin-areas.json";

const sql = readFileSync(SEED_PATH, "utf8");

/** @type {[number, string, string][]} */
const provinces = [];
/** @type {[number, number, string, string][]} */
const districts = [];
/** @type {[number, number, string, string][]} */
const subdistricts = [];

function unescapeSqlString(raw) {
  return raw.replaceAll("''", "'");
}

let section = "";
for (const line of sql.split(/\r?\n/)) {
  if (line.startsWith("insert into public.provinces ")) {
    section = "provinces";
    continue;
  }
  if (line.startsWith("insert into public.districts ")) {
    section = "districts";
    continue;
  }
  if (line.startsWith("insert into public.subdistricts ")) {
    section = "subdistricts";
    continue;
  }

  if (section === "provinces") {
    const match = line.match(/^\s*\((\d+),\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)',/);
    if (match) {
      provinces.push([Number(match[1]), unescapeSqlString(match[2]), unescapeSqlString(match[3])]);
    }
  } else if (section === "districts") {
    const match = line.match(/^\s*\((\d+),\s*(\d+),\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)',/);
    if (match) {
      districts.push([
        Number(match[1]),
        Number(match[2]),
        unescapeSqlString(match[3]),
        unescapeSqlString(match[4]),
      ]);
    }
  } else if (section === "subdistricts") {
    const match = line.match(
      /^\s*\((\d+),\s*(\d+),\s*\d+,\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)',/,
    );
    if (match) {
      subdistricts.push([
        Number(match[1]),
        Number(match[2]),
        unescapeSqlString(match[3]),
        unescapeSqlString(match[4]),
      ]);
    }
  }
}

provinces.sort((a, b) => a[1].localeCompare(b[1], "th"));
districts.sort((a, b) => a[1] - b[1] || a[2].localeCompare(b[2], "th"));
subdistricts.sort((a, b) => a[1] - b[1] || a[2].localeCompare(b[2], "th"));

if (provinces.length !== 77 || districts.length < 900 || subdistricts.length < 7000) {
  throw new Error(
    `Unexpected counts from ${SEED_PATH}: provinces=${provinces.length}, districts=${districts.length}, subdistricts=${subdistricts.length}`,
  );
}

const json = JSON.stringify({ p: provinces, d: districts, s: subdistricts });
mkdirSync(dirname(OUT_PATH), { recursive: true });
writeFileSync(OUT_PATH, json, "utf8");

const rawBytes = Buffer.byteLength(json, "utf8");
const gzipBytes = gzipSync(json).byteLength;
console.log(
  `Wrote ${OUT_PATH}: ${provinces.length} provinces, ${districts.length} districts, ${subdistricts.length} subdistricts (${(rawBytes / 1024).toFixed(1)} KB raw, ${(gzipBytes / 1024).toFixed(1)} KB gzip)`,
);
