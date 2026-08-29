#!/usr/bin/env bash
# Sniff what kind of mobile project the current directory is, and what build
# flavors/targets it exposes, so the skill doesn't have to guess build
# commands or get surprised by an `assembleProfile` failing because a flavor
# was required (this happened for real: a plain `flutter run --profile` built
# fine but produced no apk because the app has dev/staging/prod flavors and
# flutter needs `--flavor <x> -t lib/main_<x>.dart` to know which one).
#
# Usage: detect_project.sh
# Prints a short report to stdout; makes no changes.

set -uo pipefail

echo "== Project type =="
if [ -f pubspec.yaml ] && grep -q "^flutter" pubspec.yaml 2>/dev/null; then
  echo "Flutter"
  if [ -f .fvmrc ] || [ -d .fvm ]; then
    echo "FVM-pinned — use \`fvm flutter\`, not bare \`flutter\`."
  fi
  if grep -q "flavorDimensions" android/app/build.gradle* 2>/dev/null; then
    echo "Android product flavors detected:"
    grep -A1 'create("' android/app/build.gradle* 2>/dev/null | grep 'create(' | sed 's/.*create("\(.*\)").*/  - \1/'
    echo "Matching entry points:"
    ls lib/main_*.dart 2>/dev/null | sed 's/^/  - /'
    echo "NOTE: \`flutter run --profile\` alone may build but silently produce no apk if flavors exist. Use \`--flavor <name> -t lib/main_<name>.dart\`."
  fi
elif [ -f package.json ] && grep -q "react-native" package.json 2>/dev/null; then
  echo "React Native"
elif [ -f android/build.gradle ] || [ -f android/build.gradle.kts ]; then
  echo "Native Android"
elif [ -f *.xcodeproj/project.pbxproj ] 2>/dev/null || ls *.xcworkspace >/dev/null 2>&1; then
  echo "Native iOS"
else
  echo "Unrecognized — inspect manually (look for pubspec.yaml, package.json, build.gradle, *.xcodeproj)."
fi

echo
echo "== Connected devices =="
if command -v adb >/dev/null 2>&1; then
  echo "-- Android (adb) --"
  adb devices -l 2>/dev/null | tail -n +2 | grep -v '^$' || echo "  none"
fi
if command -v xcrun >/dev/null 2>&1; then
  echo "-- iOS Simulators (booted) --"
  BOOTED=$(xcrun simctl list devices booted 2>/dev/null | grep -v "^--\|^==" || true)
  [ -n "$BOOTED" ] && echo "$BOOTED" || echo "  none booted"
fi
