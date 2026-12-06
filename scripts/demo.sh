#!/usr/bin/env bash
# End-to-end Quorum demo: Postgres -> API -> worker -> CLI artifact.
# Requires Node 22+, pnpm 11, Docker, and a local Postgres compose stack.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

PORT="${PORT:-18080}"
DATABASE_URL="${DATABASE_URL:-postgres://quorum:quorum-local@localhost:5432/quorum}"
RUN_DIR="$ROOT/.quorum-demo"
mkdir -p "$RUN_DIR"

export DATABASE_URL
export PORT
export PUBLIC_BASE_URL="http://localhost:${PORT}"
export NODE_ENV=development
export ALLOW_DEV_AUTH=true
export QUORUM_BOOTSTRAP_SIGNUP_TOKEN="${QUORUM_BOOTSTRAP_SIGNUP_TOKEN:-devtoken}"
export LLM_ENABLED=false

if ! command -v pnpm >/dev/null; then echo "pnpm is required" >&2; exit 1; fi

if ! curl -fsS "http://localhost:${PORT}/healthz" >/dev/null 2>&1; then
  docker compose -f infra/docker-compose.yml up -d postgres >/dev/null
  pnpm migrate >/dev/null
  pnpm --filter @quorum/api start >"$RUN_DIR/api.log" 2>&1 &
  API_PID=$!
  pnpm --filter @quorum/worker start >"$RUN_DIR/worker.log" 2>&1 &
  WORKER_PID=$!
  cleanup() {
    kill "${API_PID:-}" "${WORKER_PID:-}" 2>/dev/null || true
    wait 2>/dev/null || true
  }
  trap cleanup EXIT
  for _ in $(seq 1 80); do
    if curl -fsS "http://localhost:${PORT}/readyz" >/dev/null 2>&1; then break; fi
    sleep 0.5
  done
  curl -fsS "http://localhost:${PORT}/readyz" >/dev/null
fi

SLUG="demo-$(date +%s)"
SIGNUP="$(curl -fsS -X POST "http://localhost:${PORT}/v1/signup" \
  -H 'content-type: application/json' \
  -d "{\"name\":\"Quorum Demo\",\"slug\":\"${SLUG}\",\"email\":\"demo@quorum.test\",\"token\":\"${QUORUM_BOOTSTRAP_SIGNUP_TOKEN}\"}")"
KEY="$(node -e 'const d=JSON.parse(process.argv[1]); process.stdout.write(d.apiKey.token)' "$SIGNUP")"

cat >"$RUN_DIR/change.diff" <<'DIFF'
diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -1,3 +1,4 @@
 export const config = {
+  apiKey: "sk_live_51H8QzR7mN2pL9vT4wX6yB3",
   retries: 3,
 };
DIFF

echo "Reviewing a diff that commits a secret..."
set +e
QUORUM_API_URL="http://localhost:${PORT}" QUORUM_API_KEY="$KEY" \
  pnpm exec tsx apps/cli/src/index.ts review --diff "$RUN_DIR/change.diff" --json \
  >"$RUN_DIR/artifact.json"
CODE=$?
set -e

echo "CLI exit code: $CODE (2 = block)"
echo "Artifact: $RUN_DIR/artifact.json"
node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); console.log(`verdict=${a.verdict} findings=${a.findings.length} degraded=${a.degraded.join(",")}`)' "$RUN_DIR/artifact.json"
exit 0
