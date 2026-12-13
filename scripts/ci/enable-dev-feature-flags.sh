#!/usr/bin/env bash
# TF-101E: เปิดสวิตช์ฟีเจอร์ของ dev/uat (supabase/env/dev-feature-flags.sql) ผ่าน Supabase Management API
# - รันใน Deploy DB เฉพาะ environment dev (workflow เช็ก vars.DEV_SUPABASE_PROJECT_REF แล้ว)
# - เช็ก project ref ซ้ำอีกชั้น: ต้องตรงกับ DEV_SUPABASE_PROJECT_REF (allow-list) ไม่ตรง = exit 1 ไม่รัน SQL
# - ห้าม echo/log token (ไม่ใช้ set -x · curl ไม่พิมพ์ header)
set -euo pipefail

SQL_FILE="${SQL_FILE:-supabase/env/dev-feature-flags.sql}"
# project ref ของ namjaithai-dev (ไม่ใช่ความลับ — อยู่ใน URL และ docs/environments.md) กันตั้ง vars ผิด environment
DEV_PROJECT_REF_ALLOWED="nsetseehwiabwqtsmjvv"

if [ -z "${DEV_SUPABASE_PROJECT_REF:-}" ] || [ -z "${SUPABASE_PROJECT_REF:-}" ]; then
  echo "::error::ไม่มี DEV_SUPABASE_PROJECT_REF หรือ SUPABASE_PROJECT_REF — ไม่รัน SQL"
  exit 1
fi
if [ "$DEV_SUPABASE_PROJECT_REF" != "$DEV_PROJECT_REF_ALLOWED" ] ||
  [ "$SUPABASE_PROJECT_REF" != "$DEV_PROJECT_REF_ALLOWED" ]; then
  echo "::error::project ref ไม่ตรงกับ namjaithai-dev (allow-list) — ไม่รัน SQL"
  exit 1
fi
if [ -z "${SUPABASE_ACCESS_TOKEN:-}" ]; then
  echo "::error::ไม่มี SUPABASE_ACCESS_TOKEN — ไม่รัน SQL"
  exit 1
fi

body="$(jq -Rs '{query: .}' "$SQL_FILE")"
curl --fail-with-body --silent --show-error \
  --request POST "https://api.supabase.com/v1/projects/${SUPABASE_PROJECT_REF}/database/query" \
  --header "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN}" \
  --header "Content-Type: application/json" \
  --data "$body" > /dev/null
echo "เปิดสวิตช์ฟีเจอร์ของ dev/uat แล้ว ($SQL_FILE)"
