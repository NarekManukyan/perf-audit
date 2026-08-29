#!/usr/bin/env bash
# Run a load test against one URL at a given concurrency for a fixed duration,
# using whichever tool is installed, and print ONE compact metrics line so a
# stepped-load loop can diff steps without re-parsing each tool's full output.
#
# Prefers k6 (scriptable, ramping VUs, pass/fail thresholds — best for realistic
# scenarios and CI), then autocannon, hey, bombardier, ab.
#
# Usage: loadtest.sh <url> <concurrency> <duration-sec> [method] [body-file] [auth-header]
#   auth-header example: "Authorization: Bearer <token>"
# Output: TOOL conc=<c> dur=<d>s rps=<x> p50=<x>ms p90=<x>ms p99=<x>ms non2xx=<n|rate>
#
# Safety: this generates real traffic. Only point it at an instance the user
# controls and has agreed to load. It does not confirm on its own.
set -uo pipefail

URL="${1:?url required}"
CONC="${2:?concurrency required}"
DUR="${3:?duration seconds required}"
METHOD="${4:-GET}"
BODY_FILE="${5:-}"
AUTH="${6:-}"

emit() { echo "$1 conc=$CONC dur=${DUR}s $2"; }

# ---------- k6 (preferred) ----------
if command -v k6 >/dev/null 2>&1; then
  SCRIPT="$(mktemp -t perfaudit_k6_XXXX).js"
  trap 'rm -f "$SCRIPT"' EXIT
  cat > "$SCRIPT" <<'K6'
import http from 'k6/http';
import { check } from 'k6';

const URL = __ENV.URL;
const METHOD = (__ENV.METHOD || 'GET').toUpperCase();
const BODY = __ENV.BODY_FILE ? open(__ENV.BODY_FILE) : null;

export const options = {
  scenarios: { load: { executor: 'constant-vus', vus: Number(__ENV.VUS), duration: __ENV.DURATION + 's' } },
  // Thresholds double as pass/fail gates in CI: <1% errors, p99 under 1s. Tune per service.
  thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(99)<1000'] },
  summaryTrendStats: ['avg', 'p(50)', 'p(90)', 'p(99)'],
};

function headers() {
  const h = { 'Content-Type': 'application/json' };
  if (__ENV.AUTH) { const i = __ENV.AUTH.indexOf(':'); if (i > 0) h[__ENV.AUTH.slice(0, i).trim()] = __ENV.AUTH.slice(i + 1).trim(); }
  return h;
}

export default function () {
  const params = { headers: headers() };
  const res = (METHOD === 'GET' || METHOD === 'DELETE')
    ? http.request(METHOD, URL, null, params)
    : http.request(METHOD, URL, BODY, params);
  check(res, { 'status 2xx': (r) => r.status >= 200 && r.status < 300 });
}

export function handleSummary(data) {
  const d = data.metrics.http_req_duration.values;
  const rps = data.metrics.http_reqs.values.rate;
  const fail = (data.metrics.http_req_failed.values.rate || 0) * 100;
  const r = (x) => (x == null ? '?' : Math.round(x));
  const line = `rps=${r(rps)} p50=${r(d['p(50)'])}ms p90=${r(d['p(90)'])}ms p99=${r(d['p(99)'])}ms fail=${fail.toFixed(2)}%`;
  return { stdout: line + '\n' };
}
K6
  OUT=$(URL="$URL" VUS="$CONC" DURATION="$DUR" METHOD="$METHOD" BODY_FILE="$BODY_FILE" AUTH="$AUTH" \
        k6 run --quiet "$SCRIPT" 2>/dev/null | tail -n 1)
  [ -n "$OUT" ] && emit "k6" "$OUT" || echo "k6 run produced no summary (check the URL is reachable and the service is up)"
  exit 0
fi

# ---------- autocannon ----------
if command -v autocannon >/dev/null 2>&1; then
  ARGS=(-c "$CONC" -d "$DUR" -m "$METHOD" -j)
  [ -n "$AUTH" ] && ARGS+=(-H "$AUTH")
  [ -n "$BODY_FILE" ] && ARGS+=(-i "$BODY_FILE" -H "Content-Type: application/json")
  OUT=$(autocannon "${ARGS[@]}" "$URL" 2>/dev/null) || { echo "autocannon failed"; exit 1; }
  node -e '
    let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
      const j=JSON.parse(s);
      const rps=(j.requests&&j.requests.average)||0;
      const l=j.latency||{};
      const non2xx=(j.non2xx||0)+(j.errors||0);
      console.log(`rps=${Math.round(rps)} p50=${l.p50||"?"}ms p90=${l.p90||"?"}ms p99=${l.p99||"?"}ms non2xx=${non2xx}`);
    });' <<<"$OUT" | while read -r line; do emit "autocannon" "$line"; done
  exit 0
fi

# ---------- hey ----------
if command -v hey >/dev/null 2>&1; then
  ARGS=(-z "${DUR}s" -c "$CONC" -m "$METHOD")
  [ -n "$AUTH" ] && ARGS+=(-H "$AUTH")
  [ -n "$BODY_FILE" ] && ARGS+=(-D "$BODY_FILE" -H "Content-Type: application/json")
  OUT=$(hey "${ARGS[@]}" "$URL" 2>/dev/null)
  RPS=$(awk '/Requests\/sec/{print $2}' <<<"$OUT")
  P50=$(awk '/50%/{print $2*1000}' <<<"$OUT"); P90=$(awk '/90%/{print $2*1000}' <<<"$OUT"); P99=$(awk '/99%/{print $2*1000}' <<<"$OUT")
  emit "hey" "rps=${RPS:-?} p50=${P50:-?}ms p90=${P90:-?}ms p99=${P99:-?}ms non2xx=?"
  exit 0
fi

# ---------- ab (last resort) ----------
if command -v ab >/dev/null 2>&1; then
  N=$(( CONC * DUR * 20 ))
  OUT=$(ab -c "$CONC" -t "$DUR" -n "$N" ${AUTH:+-H "$AUTH"} "$URL" 2>/dev/null)
  RPS=$(awk '/Requests per second/{print $4}' <<<"$OUT")
  P50=$(awk '/  50%/{print $2}' <<<"$OUT"); P99=$(awk '/  99%/{print $2}' <<<"$OUT")
  FAIL=$(awk '/Failed requests/{print $3}' <<<"$OUT")
  emit "ab" "rps=${RPS:-?} p50=${P50:-?}ms p90=? p99=${P99:-?}ms non2xx=${FAIL:-?}"
  exit 0
fi

echo "no load tool found. Install k6 (recommended: 'brew install k6') or autocannon ('npm i -g autocannon')."
exit 3
