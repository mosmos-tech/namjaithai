/**
 * TF-107: สคริปต์วัดจำนวนข้อความ Realtime/วิ และ latency จริงบน Local Supabase
 * ที่กู้ภัย 50 / 100 / 200 จอ (ก่อนแก้ postgres_changes vs หลังแก้ Private Broadcast)
 *
 * รัน:
 *   node --disable-warning=ExperimentalWarning --env-file=.env.local scripts/dev/benchmark-realtime.ts --mode=postgres_changes
 *   node --disable-warning=ExperimentalWarning --env-file=.env.local scripts/dev/benchmark-realtime.ts --mode=broadcast
 */
import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import crypto from "node:crypto";

type Mode = "postgres_changes" | "broadcast";
type Scenario = "distributed5" | "single1";

type BenchResult = {
  mode: Mode;
  scenario: Scenario;
  screens: number;
  connected: number;
  eventsSent: number;
  durationSec: number;
  deliveredTotal: number;
  deliveredPerSec: number;
  supabaseBillablePerSec: number;
  rlsChecksPerEvent: number;
  p50Ms: number;
  p95Ms: number;
  systemErrors: number;
};

const PROVINCES = ["พังงา", "กระบี่", "สตูล", "ตรัง", "ระนอง"] as const;
const TARGET_PROVINCE = PROVINCES[0];
const EVENTS_PER_RUN = 5;
const EVENT_INTERVAL_MS = 1_000;
const JOIN_BATCH_SIZE = 25;

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SECRET_KEY = process.env.SUPABASE_SECRET_KEY!;

if (!SUPABASE_URL || !ANON_KEY || !SECRET_KEY) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY / SUPABASE_SECRET_KEY");
  process.exit(1);
}

function parseArgs(): { mode: Mode; counts: number[] } {
  const modeArg = process.argv.find((a) => a.startsWith("--mode="))?.split("=")[1];
  const mode: Mode = modeArg === "broadcast" ? "broadcast" : "postgres_changes";
  const countsArg = process.argv.find((a) => a.startsWith("--counts="))?.split("=")[1];
  const counts = countsArg
    ? countsArg.split(",").map((n) => Number.parseInt(n, 10)).filter((n) => n > 0)
    : [50, 100, 200];
  return { mode, counts };
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[idx]);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type RescuerFixture = {
  province: string;
  unitId: string;
  userId: string;
  authId: string;
  accessToken: string;
};

async function createFixtures(
  admin: SupabaseClient,
  tag: string,
  out: RescuerFixture[],
): Promise<void> {
  for (let i = 0; i < PROVINCES.length; i++) {
    const province = PROVINCES[i];
    const userId = crypto.randomUUID();
    const email = `tf107-${tag}-${i}@example.test`;
    const password = `${crypto.randomUUID()}!aA1`;
    const { data: authData, error: authErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (authErr) throw authErr;
    const authId = authData.user.id;
    const entry: RescuerFixture = {
      province,
      unitId: "",
      userId,
      authId,
      accessToken: "",
    };
    out.push(entry);

    const { error: uErr } = await admin.from("users").insert({
      id: userId,
      auth_user_id: authId,
      line_user_id: `UTF107${userId.replaceAll("-", "")}`,
      display_name: `TF107 กู้ภัย ${province} ${tag}`,
      role: "RESCUER",
      status: "ACTIVE",
    });
    if (uErr) throw uErr;

    const { data: unitRow, error: unitErr } = await admin
      .from("units")
      .insert({ name: `หน่วย TF107 ${province} ${tag}`, province, is_active: true })
      .select("id")
      .single();
    if (unitErr) throw unitErr;
    entry.unitId = unitRow.id as string;

    const { error: mErr } = await admin.from("unit_members").insert({
      unit_id: entry.unitId,
      user_id: userId,
      role_in_unit: "MEMBER",
      status: "APPROVED",
    });
    if (mErr) throw mErr;

    const authClient = createClient(SUPABASE_URL, ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: signInData, error: signInErr } = await authClient.auth.signInWithPassword({
      email,
      password,
    });
    if (signInErr || !signInData.session) throw signInErr ?? new Error("no session");
    entry.accessToken = signInData.session.access_token;
  }
}

async function runScenario(params: {
  admin: SupabaseClient;
  fixtures: RescuerFixture[];
  caseId: string;
  mode: Mode;
  scenario: Scenario;
  screens: number;
}): Promise<BenchResult> {
  const { admin, fixtures, caseId, mode, scenario, screens } = params;
  const clients: { client: SupabaseClient; channels: RealtimeChannel[] }[] = [];
  let connected = 0;
  let deliveredTotal = 0;
  let systemErrors = 0;
  let currentWriteAt = 0;
  const latencies: number[] = [];

  try {
    // เปิด WebSocket clients ทีละ batch เพื่อไม่ชน rate limit การ join (100 joins/วิ)
    for (let start = 0; start < screens; start += JOIN_BATCH_SIZE) {
      const end = Math.min(screens, start + JOIN_BATCH_SIZE);
      const batchPromises: Promise<void>[] = [];
      for (let i = start; i < end; i++) {
        const fixture =
          scenario === "single1" ? fixtures[0] : fixtures[i % fixtures.length];
        const client = createClient(SUPABASE_URL, ANON_KEY, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: { headers: { Authorization: `Bearer ${fixture.accessToken}` } },
        });
        client.realtime.setAuth(fixture.accessToken);

        const openPromise = new Promise<void>((resolve) => {
          const timeout = setTimeout(resolve, 10_000);
          const done = () => {
            clearTimeout(timeout);
            resolve();
          };
          const channels: RealtimeChannel[] = [];
          if (mode === "postgres_changes") {
            const ch = client
              .channel(`bench-pg-${scenario}-${screens}-${i}`, {
                config: { postgres_changes_options: { wait: true } } as Record<string, unknown>,
              })
              .on("postgres_changes", { event: "*", schema: "public", table: "cases" }, () => {
                deliveredTotal += 1;
                if (currentWriteAt > 0) latencies.push(Date.now() - currentWriteAt);
              })
              .on("system", {}, (payload: { status?: string }) => {
                if (payload.status === "error") systemErrors += 1;
              })
              .subscribe((status) => {
                if (status === "SUBSCRIBED") {
                  connected += 1;
                  done();
                } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
                  systemErrors += 1;
                  done();
                }
              });
            channels.push(ch);
          } else {
            const topic = `rescue:province:${fixture.province}`;
            const ch = client
              .channel(topic, { config: { private: true } })
              .on("broadcast", { event: "case_changed" }, () => {
                deliveredTotal += 1;
                if (currentWriteAt > 0) latencies.push(Date.now() - currentWriteAt);
              })
              .on("system", {}, (payload: { status?: string }) => {
                if (payload.status === "error") systemErrors += 1;
              })
              .subscribe((status) => {
                if (status === "SUBSCRIBED") {
                  connected += 1;
                  done();
                } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
                  systemErrors += 1;
                  done();
                }
              });
            channels.push(ch);
          }
          clients.push({ client, channels });
        });
        batchPromises.push(openPromise);
      }
      await Promise.all(batchPromises);
      if (end < screens) await sleep(350);
    }

    // พักให้ Realtime เสถียรก่อนยิง event
    await sleep(500);
    deliveredTotal = 0;
    latencies.length = 0;

    for (let e = 0; e < EVENTS_PER_RUN; e++) {
      currentWriteAt = Date.now();
      const { error: upErr } = await admin
        .from("cases")
        .update({ landmark: `TF107-bench-${mode}-${scenario}-${screens}-${e}-${Date.now()}` })
        .eq("id", caseId);
      if (upErr) throw upErr;
      await sleep(EVENT_INTERVAL_MS);
    }
    // รอเก็บ event ท้ายสุดอีกเล็กน้อย
    await sleep(400);
    const durationSec = (EVENTS_PER_RUN * EVENT_INTERVAL_MS) / 1000;
    const deliveredPerSec = Number((deliveredTotal / durationSec).toFixed(1));
    // Broadcast นับ +1 publish ต่อ event (Supabase billing/quota rule)
    const publishPerSec = mode === "broadcast" ? EVENTS_PER_RUN / durationSec : 0;
    const supabaseBillablePerSec = Number((deliveredPerSec + publishPerSec).toFixed(1));

    return {
      mode,
      scenario,
      screens,
      connected,
      eventsSent: EVENTS_PER_RUN,
      durationSec,
      deliveredTotal,
      deliveredPerSec,
      supabaseBillablePerSec,
      rlsChecksPerEvent: mode === "postgres_changes" ? connected : 0,
      p50Ms: percentile(latencies, 50),
      p95Ms: percentile(latencies, 95),
      systemErrors,
    };
  } finally {
    await Promise.all(
      clients.map(async ({ client }) => {
        try {
          await client.removeAllChannels();
        } catch {
          // ignore cleanup errors
        }
      }),
    );
    await sleep(300);
  }
}

async function main() {
  const { mode, counts } = parseArgs();
  const admin = createClient(SUPABASE_URL, SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const tag = crypto.randomUUID().slice(0, 8);
  const fixtures: RescuerFixture[] = [];
  let caseId = "";

  try {
    await createFixtures(admin, tag, fixtures);
    const { data: caseRow, error: cErr } = await admin
      .from("cases")
      .insert({
        case_code: `TF107-${tag}`,
        urgency: "YELLOW",
        lat: 8.7859,
        lng: 98.37592,
        landmark: `TF107 bench start ${tag}`,
        province: TARGET_PROVINCE,
        is_demo: false,
      })
      .select("id")
      .single();
    if (cErr) throw cErr;
    caseId = caseRow.id as string;

    const results: BenchResult[] = [];
    for (const scenario of ["distributed5", "single1"] as const) {
      for (const screens of counts) {
        const res = await runScenario({ admin, fixtures, caseId, mode, scenario, screens });
        results.push(res);
        console.log(
          `[${res.mode}] ${res.scenario.padEnd(12)} | screens=${String(res.screens).padStart(3)} (conn=${res.connected}) | delivered=${res.deliveredPerSec}/s | billable=${res.supabaseBillablePerSec}/s | rls/ev=${res.rlsChecksPerEvent} | p50=${res.p50Ms}ms p95=${res.p95Ms}ms | err=${res.systemErrors}`,
        );
      }
    }
    console.log("JSON_SUMMARY:" + JSON.stringify(results));
  } finally {
    if (caseId) {
      const { error: closeErr } = await admin.rpc("system_close_cases", {
        p_case_ids: [caseId],
        p_status: "CANCELLED",
        p_reason: "ล้างเคสทดสอบ benchmark TF-107",
      });
      if (closeErr) console.error("cleanup system_close_cases failed:", closeErr.message);
    }
    for (const f of fixtures) {
      if (f.unitId) {
        const { error } = await admin.from("units").delete().eq("id", f.unitId);
        if (error) console.error("cleanup unit failed:", error.message);
      }
      const { error: userDelErr } = await admin.from("users").delete().eq("id", f.userId);
      if (userDelErr) console.error("cleanup user failed:", userDelErr.message);
      const { error: authDelErr } = await admin.auth.admin.deleteUser(f.authId);
      if (authDelErr) console.error("cleanup auth user failed:", authDelErr.message);
    }
  }
}

void main();
