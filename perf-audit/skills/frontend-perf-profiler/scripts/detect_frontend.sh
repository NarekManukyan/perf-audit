#!/usr/bin/env bash
# Sniff a web frontend's framework, its production build + serve commands, and
# which profiling tools are available — so the profiler skill measures the prod
# bundle, never the dev server. Prints a short report; makes no changes.
#
# Usage: detect_frontend.sh
set -uo pipefail

if [ ! -f package.json ]; then
  echo "no package.json here — not a JS frontend root, or wrong directory."
  exit 0
fi

echo "== Frontend type =="
has() { grep -qiE "\"$1\"" package.json; }

FW="unknown"; BUILD="npm run build"; SERVE="(serve the build output — framework-specific)"
if has '@angular/core'; then
  FW="angular"; BUILD="ng build --configuration production"; SERVE="npx serve dist/*/browser  (or the emitted dist path)"
elif has 'next'; then
  FW="next.js"; BUILD="next build"; SERVE="next start -p <port>   (real prod server; note per-route JS sizes printed by build)"
elif has 'nuxt'; then
  FW="nuxt"; BUILD="nuxt build"; SERVE="node .output/server/index.mjs"
elif has 'vite'; then
  FW="vite"; BUILD="vite build"; SERVE="vite preview --port <port>"
elif has 'react-scripts'; then
  FW="create-react-app"; BUILD="npm run build"; SERVE="npx serve -s build"
elif has 'react'; then
  FW="react (custom bundler)"; BUILD="npm run build"; SERVE="serve the emitted build dir"
elif has 'vue'; then
  FW="vue"; BUILD="npm run build"; SERVE="npx serve dist"
elif has 'svelte'; then
  FW="svelte/kit"; BUILD="npm run build"; SERVE="node build  (adapter-node) or preview"
fi

echo "framework:  $FW"
echo "build:      $BUILD"
echo "serve:      $SERVE"

echo
echo "== Heavy-dep quick check (common bundle bloat) =="
for dep in moment lodash '@mui/icons-material' 'react-icons' chart.js three pdfjs-dist monaco-editor; do
  if grep -qE "\"$dep\"" package.json; then echo "  present: $dep  (check it's imported per-function / lazy, not whole/namespace)"; fi
done

echo
echo "== Profiling tools available =="
for t in lighthouse serve npx source-map-explorer webpack-bundle-analyzer vite-bundle-visualizer; do
  if command -v "$t" >/dev/null 2>&1; then printf '  %-24s yes\n' "$t"; else printf '  %-24s no (npx may still work)\n' "$t"; fi
done

echo
echo "== Notes =="
echo "  - Profile the PRODUCTION build only. The dev server's numbers are all wrong (no minify/tree-shake, HMR runtime)."
echo "  - Drive with Playwright MCP (tracing + CDP heap) if available; throttle CPU 4-6x to model a mid-range device."
echo "  - Bundle sizes: Next prints them at end of 'build'; otherwise source-map-explorer / your bundler's analyzer."
