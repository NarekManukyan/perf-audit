#!/usr/bin/env bash
# One-shot Android memory sample for a package, printed as a single compact
# line so a polling loop can diff it against the previous sample without
# re-parsing the full `dumpsys meminfo` table each time.
#
# Usage: sample_memory.sh <device-serial> <package-id>
# Output (space-separated): pid native_heap_kb egl_mtrack_kb gl_mtrack_kb graphics_kb total_pss_kb total_swap_pss_kb
# Any field is "-" if that row wasn't present in the dump (e.g. no GL mtrack on a device/app that isn't using GPU textures).

set -euo pipefail

DEVICE="$1"
PACKAGE="$2"

PID=$(adb -s "$DEVICE" shell pidof "$PACKAGE" 2>/dev/null | tr -d '\r' || true)
PID="${PID:--}"

DUMP=$(adb -s "$DEVICE" shell dumpsys meminfo "$PACKAGE" 2>/dev/null || true)

extract() {
  # $1 = row label as it appears at the start of the dumpsys line
  echo "$DUMP" | { grep -E "^\s*$1\s" || true; } | head -1 | awk '{print $2}' | tr -d '\r'
}
extract_summary() {
  # $1 = App Summary label (e.g. "Graphics:", "TOTAL PSS:")
  echo "$DUMP" | { grep -E "^\s*$1" || true; } | head -1 | awk -v f="$2" '{print $f}' | tr -d '\r'
}

NATIVE=$(extract "Native Heap")
EGL=$(extract "EGL mtrack")
GL=$(extract "GL mtrack")
GRAPHICS=$(extract_summary "Graphics:" 2)
TOTAL_PSS=$(extract_summary "TOTAL PSS:" 3)
TOTAL_SWAP=$(extract_summary "TOTAL PSS:" 10)

echo "${PID} ${NATIVE:--} ${EGL:--} ${GL:--} ${GRAPHICS:--} ${TOTAL_PSS:--} ${TOTAL_SWAP:--}"
