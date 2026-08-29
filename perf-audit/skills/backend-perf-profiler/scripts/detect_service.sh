#!/usr/bin/env bash
# Sniff what kind of backend service the current directory is, its likely start
# command, and which profiling/load tools are installed — so the profiler skill
# doesn't guess. Prints a short report to stdout; makes no changes.
#
# Usage: detect_service.sh
set -uo pipefail

echo "== Service type =="
LANG_GUESS="unknown"
START_GUESS="(unknown — ask the user)"

if [ -f package.json ]; then
  LANG_GUESS="node"
  if grep -qiE '"@nestjs/core"' package.json; then LANG_GUESS="node/nestjs"; fi
  echo "node project: $(grep -m1 '"name"' package.json | sed 's/[",]//g' | awk '{print $2}')"
  # Prefer a built entrypoint; profiling should run the compiled app, not ts-node.
  if [ -f dist/main.js ]; then
    START_GUESS="node --prof dist/main.js   (built entrypoint found)"
  elif grep -qE '"start:prod"' package.json; then
    START_GUESS="npm run build && node --prof dist/main.js   (build first: no dist/ yet)"
  elif [ -f dist/index.js ]; then
    START_GUESS="node --prof dist/index.js"
  else
    START_GUESS="npm run build then node --prof <built entrypoint>   (avoid ts-node for profiling)"
  fi
elif [ -f go.mod ]; then
  LANG_GUESS="go"
  echo "go module: $(head -1 go.mod | awk '{print $2}')"
  START_GUESS="go build -o app . && ./app   (import net/http/pprof for profiles)"
elif [ -f pyproject.toml ] || [ -f requirements.txt ] || [ -f manage.py ]; then
  LANG_GUESS="python"
  if [ -f manage.py ]; then echo "django project"; START_GUESS="gunicorn/uvicorn the app (not runserver) for realistic profiling";
  elif grep -rqiE 'fastapi|uvicorn' requirements.txt pyproject.toml 2>/dev/null; then echo "fastapi/uvicorn"; START_GUESS="uvicorn app:app --workers N";
  else echo "python service"; START_GUESS="(project-specific — ask)"; fi
elif [ -f pom.xml ] || [ -f build.gradle ] || [ -f build.gradle.kts ]; then
  LANG_GUESS="jvm"
  echo "jvm project (maven/gradle)"
  START_GUESS="build the jar, then java -XX:StartFlightRecording -jar <app>.jar"
else
  echo "no recognized backend manifest in this directory"
fi

echo
echo "Language guess:   $LANG_GUESS"
echo "Start (profile):  $START_GUESS"

echo
echo "== Profiling tools available =="
for t in clinic 0x autocannon k6 hey bombardier ab py-spy memray asprof jcmd jmap go; do
  if command -v "$t" >/dev/null 2>&1; then printf '  %-12s yes\n' "$t"; else printf '  %-12s no\n' "$t"; fi
done

echo
echo "== Notes =="
echo "  - Profile the BUILT app, not a dev/ts-node/runserver process (dev overhead skews numbers)."
echo "  - If no load tool is installed, install one (autocannon: npm i -g autocannon; k6/hey via brew)."
echo "  - Never load-test staging/production without explicit user confirmation."
