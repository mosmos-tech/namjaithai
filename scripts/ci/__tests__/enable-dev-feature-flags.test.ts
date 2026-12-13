import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * TF-101E: สคริปต์เปิดสวิตช์ของ dev/uat ต้องรันเฉพาะ project namjaithai-dev (allow-list)
 * ใช้ curl ปลอมใน PATH จดว่าถูกเรียกไหม — ไม่ยิง API จริง
 */
const SCRIPT = path.resolve(__dirname, "../enable-dev-feature-flags.sh");
const DEV_REF = "nsetseehwiabwqtsmjvv";
const TOKEN = "sbp_secret_token_should_never_be_printed";
let bin: string;

beforeEach(() => {
  bin = mkdtempSync(path.join(tmpdir(), "tf101e-curl-"));
  writeFileSync(
    path.join(bin, "curl"),
    `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > "${bin}/curl-args"\n`,
  );
  chmodSync(path.join(bin, "curl"), 0o755);
});
afterEach(() => rmSync(bin, { recursive: true, force: true }));

function run(env: Record<string, string>) {
  const result = spawnSync("bash", [SCRIPT], {
    cwd: path.resolve(__dirname, "../../.."),
    // ไม่ส่ง process.env ต่อ — กันตัวแปรจริงในเครื่องปนเข้ามา (มีแค่ PATH + ค่าที่ test ตั้ง)
    env: { PATH: `${bin}:${process.env.PATH}`, ...env } as unknown as NodeJS.ProcessEnv,
    encoding: "utf8",
  });
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
    curlCalled: existsSync(path.join(bin, "curl-args")),
  };
}

describe("TF-101E enable-dev-feature-flags.sh", () => {
  it("project ref ไม่ใช่ namjaithai-dev → exit 1 ไม่เรียก API", () => {
    const result = run({
      DEV_SUPABASE_PROJECT_REF: DEV_REF,
      SUPABASE_PROJECT_REF: "productionref00000000",
      SUPABASE_ACCESS_TOKEN: TOKEN,
    });
    expect(result.status).toBe(1);
    expect(result.curlCalled).toBe(false);
  });

  it("ตั้ง vars ผิดเป็น ref อื่น (แม้ตรงกับ project ที่ deploy) → exit 1 ไม่เรียก API", () => {
    const result = run({
      DEV_SUPABASE_PROJECT_REF: "productionref00000000",
      SUPABASE_PROJECT_REF: "productionref00000000",
      SUPABASE_ACCESS_TOKEN: TOKEN,
    });
    expect(result.status).toBe(1);
    expect(result.curlCalled).toBe(false);
  });

  it("ไม่มีตัวแปร allow-list → exit 1 ไม่เรียก API", () => {
    const result = run({ SUPABASE_PROJECT_REF: DEV_REF, SUPABASE_ACCESS_TOKEN: TOKEN });
    expect(result.status).toBe(1);
    expect(result.curlCalled).toBe(false);
  });

  it("namjaithai-dev → เรียก Management API ของ project นั้นด้วยไฟล์ SQL และไม่พิมพ์ token", () => {
    const result = run({
      DEV_SUPABASE_PROJECT_REF: DEV_REF,
      SUPABASE_PROJECT_REF: DEV_REF,
      SUPABASE_ACCESS_TOKEN: TOKEN,
    });
    expect(result.status).toBe(0);
    expect(result.output).not.toContain(TOKEN);
    const args = readFileSync(path.join(bin, "curl-args"), "utf8");
    expect(args).toContain(`https://api.supabase.com/v1/projects/${DEV_REF}/database/query`);
    expect(args).toContain("REPORT_ON_BEHALF");
  });

  it("ไฟล์ SQL มีแค่ update feature_flags แบบรันซ้ำได้", () => {
    const sql = readFileSync(
      path.resolve(__dirname, "../../../supabase/env/dev-feature-flags.sql"),
      "utf8",
    )
      .split("\n")
      .filter((line) => !line.trim().startsWith("--") && line.trim() !== "")
      .join(" ");
    expect(sql).toMatch(/^update public\.feature_flags /);
    expect(sql).toContain("is_enabled is distinct from true");
    expect(sql.split(";").filter((s) => s.trim()).length).toBe(1);
  });
});
