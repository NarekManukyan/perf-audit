#!/usr/bin/env bash
# One-shot resource sample for a server process, printed as a single compact
# line so a stepped-load loop can diff it against the previous sample. Works on
# macOS and Linux. RSS is the "is it leaking / is it about to be OOM-killed"
# number; watch it across load steps, not in isolation.
#
# Usage: sample_process.sh <pid>
# Output: pid=<p> rss_mb=<x> cpu_pct=<x> threads=<n> fds=<n|-> uptime=<hh:mm|->
set -uo pipefail

PID="${1:?pid required}"

if ! ps -p "$PID" >/dev/null 2>&1; then
  echo "pid=$PID DEAD (process not found — it may have crashed or been OOM-killed; check logs)"
  exit 0
fi

# rss (KB) and %cpu, portable across macOS/Linux ps.
read -r RSS_KB CPU <<<"$(ps -o rss=,pcpu= -p "$PID" 2>/dev/null | awk '{print $1, $2}')"
RSS_MB=$(awk "BEGIN{printf \"%.1f\", ${RSS_KB:-0}/1024}")

# thread count
if [ "$(uname)" = "Darwin" ]; then
  THREADS=$(ps -M -p "$PID" 2>/dev/null | grep -c . )
  THREADS=$(( THREADS > 0 ? THREADS - 1 : 0 ))
else
  THREADS=$(ps -o nlwp= -p "$PID" 2>/dev/null | tr -d ' ')
fi

# open file descriptors (sockets + files) — pool/FD exhaustion signal
if command -v lsof >/dev/null 2>&1; then
  FDS=$(lsof -p "$PID" 2>/dev/null | grep -c . )
else
  FDS="-"
fi

# elapsed time
UPTIME=$(ps -o etime= -p "$PID" 2>/dev/null | tr -d ' ')

echo "pid=$PID rss_mb=$RSS_MB cpu_pct=${CPU:-?} threads=${THREADS:-?} fds=${FDS} uptime=${UPTIME:--}"
