#!/usr/bin/env bash
# Run a load test against one URL at a given concurrency for a fixed duration,
# using whichever tool is installed, and print ONE compact metrics line so a
# stepped-load loop can diff steps without re-parsing each tool's full output.
#
# Usage: loadtest.sh <url> <concurrency> <duration-sec> [method] [body-file] [auth-header]
#   auth-header example: "Authorization: Bearer <token>"
# Output: TOOL conc=<c> dur=<d>s rps=<x> p50=<x>ms p90=<x>ms p99=<x>ms non2xx=<n>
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

if command -v autocannon >/dev/null 2>&1; then
  ARGS=(-c "$CONC" -d "$DUR" -m "$METHOD" -j)
  [ -n "$AUTH" ] && ARGS+=(-H "$AUTH")
  [ -n "$BODY_FILE" ] && ARGS+=(-i "$BODY_FILE" -H "Content-Type: application/json")
  OUT=$(autocannon "${ARGS[@]}" "$URL" 2>/dev/null) || { echo "autocannon failed"; exit 1; }
  # Parse the JSON summary with node (always present if autocannon is).
  node -e '
    let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
      const j=JSON.parse(s);
      const rps=(j.requests&&j.requests.average)||0;
      const l=j.latency||{};
      const non2xx=(j.non2xx||0)+(j.errors||0);
      console.log(`rps=${Math.round(rps)} p50=${l.p50||l.p50_0||"?"}ms p90=${l.p90||"?"}ms p99=${l.p99||"?"}ms non2xx=${non2xx}`);
    });' <<<"$OUT" | while read -r line; do emit "autocannon" "$line"; done
  exit 0
fi

if command -v hey >/dev/null 2>&1; then
  ARGS=(-z "${DUR}s" -c "$CONC" -m "$METHOD")
  [ -n "$AUTH" ] && ARGS+=(-H "$AUTH")
  [ -n "$BODY_FILE" ] && ARGS+=(-D "$BODY_FILE" -H "Content-Type: application/json")
  OUT=$(hey "${ARGS[@]}" "$URL" 2>/dev/null)
  RPS=$(awk '/Requests\/sec/{print $2}' <<<"$OUT")
  P50=$(awk '/50%/{print $2*1000}' <<<"$OUT"); P90=$(awk '/90%/{print $2*1000}' <<<"$OUT"); P99=$(awk '/99%/{print $2*1000}' <<<"$OUT")
  NON2=$(awk '/\[2/{next}/responses|Status code/{c++}END{print c+0}' <<<"$OUT")
  emit "hey" "rps=${RPS:-?} p50=${P50:-?}ms p90=${P90:-?}ms p99=${P99:-?}ms non2xx=${NON2:-?}"
  exit 0
fi

if command -v k6 >/dev/null 2>&1; then
  echo "k6 present: write a short k6 script (stages/vus=$CONC, duration=${DUR}s) and run 'k6 run', then read its http_req_duration p(99) and http_reqs. This wrapper does inline autocannon/hey only."
  exit 2
fi

if command -v ab >/dev/null 2>&1; then
  N=$(( CONC * DUR * 20 ))  # rough request count for the window
  OUT=$(ab -c "$CONC" -t "$DUR" -n "$N" ${AUTH:+-H "$AUTH"} "$URL" 2>/dev/null)
  RPS=$(awk '/Requests per second/{print $4}' <<<"$OUT")
  P50=$(awk '/  50%/{print $2}' <<<"$OUT"); P99=$(awk '/  99%/{print $2}' <<<"$OUT")
  FAIL=$(awk '/Failed requests/{print $3}' <<<"$OUT")
  emit "ab" "rps=${RPS:-?} p50=${P50:-?}ms p90=? p99=${P99:-?}ms non2xx=${FAIL:-?}"
  exit 0
fi

echo "no load tool found (autocannon/hey/k6/ab). Install one: 'npm i -g autocannon' or 'brew install hey k6'."
exit 3
