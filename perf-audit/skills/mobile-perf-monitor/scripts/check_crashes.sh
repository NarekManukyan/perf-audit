#!/usr/bin/env bash
# Scan a logcat capture file for real crash/OOM/ANR signals tied to a specific
# package or pid, since a given line number. Filters out same-keyword noise
# from *other* apps/processes (e.g. another app's own ANR watchdog, or a
# WebView renderer sub-process crash that doesn't kill the main app) which
# would otherwise read as false positives if you just grep "FATAL|ANR" over
# the whole file.
#
# Usage: check_crashes.sh <logfile> <package-id> [since-line] [known-pid]
# known-pid (optional): also match bare "(<pid>)" occurrences for processes
# logcat doesn't always tag with the package name (e.g. lmkd, Zygote lines).
# Prints matching lines, or nothing if clean.

set -euo pipefail

LOGFILE="$1"
PACKAGE="$2"
SINCE_LINE="${3:-1}"
KNOWN_PID="${4:-}"

PATTERN="FATAL EXCEPTION|lowmemorykiller|Process.*died|has died|exited due to signal|Reclaim '${PACKAGE}'"

tail -n "+${SINCE_LINE}" "$LOGFILE" | grep -niE "$PATTERN" | grep -i -E "${PACKAGE}$( [ -n "$KNOWN_PID" ] && echo "|\\(${KNOWN_PID}\\)|${KNOWN_PID}\\)" )" || true
