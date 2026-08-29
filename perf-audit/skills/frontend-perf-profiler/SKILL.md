---
name: frontend-perf-profiler
description: Build and serve a web frontend's production bundle, drive it in a real browser, and profile it live to prove where the main thread blocks, whether the heap leaks across navigations, how big the bundle really is, and what the load/interaction metrics (LCP, INP, CLS, long tasks) actually are — then trace each problem to source and produce a ranked report. Use whenever the user wants to profile, benchmark, or Lighthouse a web app, or reports a UI that's "slow", "laggy on typing/scroll", "janky", "slow to load", "gets slower the longer it's open", or "leaks memory" — even if they don't name this skill. Also use to confirm a suspected fix, and as the live-confirmation arm for frontend findings from /perf-audit.
---

# Frontend Perf Profiler

Turns "the app feels slow" into numbers a browser measured: Largest Contentful Paint, a Total
Blocking Time / long-task list that stands in for INP, bundle sizes by chunk, and a heap trend
across a repeated navigation. Static review finds suspects (a re-render storm, an effect with
no cleanup, a heavy bundle). Only driving the real, **production** build in a browser proves
which one the user actually feels, and only a heap diff across repeated identical actions tells
a leak from normal allocation.

Same discipline as the other live arms: **numbers over vibes, a series over a single sample.**
Heap size fluctuates as the GC runs — one snapshot proves nothing. A leak is retained heap (or
detached-DOM-node count) that climbs across several identical mount→unmount cycles and does not
come back down after a forced GC.

## Step 0 — scope the ask

Get:
1. **Which app, and how it builds/serves.** Run `scripts/detect_frontend.sh` from the repo root
   — it identifies the framework (Next / Vite / CRA / Angular / other), the build and serve
   commands, and whether a bundle analyzer is available.
2. **Which page/flow is slow.** "The dashboard is laggy after a while", "typing in the editor
   stutters", "the list page takes forever to load" are different runs. Get the exact URL/route
   and the exact interaction. Loading the home page proves nothing about the editor.
3. **What you're chasing** — load cost (LCP/bundle), interaction cost (INP/long tasks), or a
   leak (heap over time). Calibrate the run to that.

## Step 1 — build and serve the PRODUCTION bundle (ask first)

**Never profile the dev server.** Dev builds ship unminified code, source maps, HMR runtime,
and no tree-shaking — every number is wrong. Build the prod bundle and serve that.

Building/serving is a state-changing action — tell the user the commands and get a go-ahead the
first time. Serve as a backgrounded process; read its log rather than blocking.

- **Next.js**: `next build && next start -p <port>` (reads the real prod server) — note the
  per-route JS sizes Next prints at the end of `build`, they're a free bundle report.
- **Vite / CRA / Angular**: `vite build && vite preview` / `serve -s build` / `ng build` then
  serve `dist/`.
- Capture the **build output** — most bundlers print chunk sizes; that's Step 3's data for free.

Drive the served app with the browser tooling available in this session (Playwright MCP is
preferred — it exposes tracing, CDP, and `browser_evaluate` for heap work; otherwise the
in-app/Chrome browser tools). Use a consistent viewport and, for interaction metrics, throttle
CPU (4–6×) to model a mid-range device — an unthrottled desktop hides the jank a phone feels.

## Step 2 — load metrics (LCP / CLS / bundle)

Navigate to the target route on a cold load and capture:
- **LCP, CLS, TTFB** — via a Lighthouse run (`scripts/lighthouse.sh <url>` if Lighthouse is
  installed) or by injecting a `PerformanceObserver` for `largest-contentful-paint` /
  `layout-shift` through the browser's evaluate tool.
- **Transferred JS / total bytes and the biggest chunks** — from the build output, or
  `scripts/bundle_report.sh`, or the browser Network list. Tie a heavy chunk to the dependency
  or route that pulls it (the static `references/frontend-react.md` section D lists the usual
  culprits: whole `lodash`/`moment`, namespace icon imports, an un-split heavy route).

## Step 3 — interaction metrics (the "laggy" complaint)

Start a Performance trace (Playwright `tracing`/CDP `Tracing`, or record via the browser), then
perform the exact suspect interaction several times (type into the field, scroll the list, open
the modal). Stop the trace and read:
- **Long tasks (>50ms)** on the main thread — each one is a frame the user waited through. The
  task's attribution (the function at the top of its stack) is your hotspot; grep it in source.
- **INP proxy** — the worst interaction-to-next-paint you observed; anything >200ms is felt.
- **Forced reflow / layout thrash** warnings in the trace — a read-then-write-in-a-loop pattern.
- **Excessive scripting time** during a render that shouldn't be expensive → a re-render storm;
  confirm with React DevTools Profiler (which components re-rendered and why) if available.

## Step 4 — leak check (the "slower the longer it's open" complaint)

The rigorous version, because heap is noisy:
1. Navigate to the flow, settle, force GC, take a baseline heap snapshot
   (`scripts/heap_leak_check.js` drives this over CDP `HeapProfiler`, or use DevTools Memory).
2. Perform the suspect **mount→unmount cycle** N times (enter the screen and leave it, open and
   close the modal, run the search and clear it) — at least 5–10 identical cycles.
3. Force GC, take another snapshot, diff.
4. **Verdict from the series:** retained heap that climbs roughly linearly with cycle count, or
   a detached-DOM-node count that grows and never returns, is a confirmed leak. Retained heap
   that returns to baseline after GC is normal churn — say so and move on.

Trace a confirmed leak to its retainer: the snapshot's retaining path points at what holds the
memory — a listener added in a `useEffect` with no cleanup, a growing module-level `Map`, a
subscription not torn down. Cross-reference `references/frontend-react.md` section B.

If you fix something mid-session, **re-run the same measurement on the rebuilt bundle** before
calling it done.

## Step 5 — the report

```
# Frontend Profile Report — <app>

## Session summary
What was profiled: route(s), interaction(s), prod build, browser + CPU throttle, tools used.

## Verdict
Headline (e.g. "LCP 4.1s from a 900KB unsplit vendor chunk; editor keystrokes cost 180ms tasks").

## Findings (most impactful first)
- **What**: the measured symptom (LCP Xs / long task Yms on interaction Z / heap +Nmb over 10 cycles)
- **Root cause**: traced to code — component/file:line, mechanism (re-render storm, no cleanup, heavy chunk)
- **Evidence**: the numbers + the trace frame / heap retainer / chunk name that prove it
- **Severity**: blocks-interaction / degrades-over-session / load-cost / minor
- **Fix**: concrete (memoize X, split route Y, add cleanup to effect Z, swap heavy dep) — say the size of the change

## Metrics
LCP / CLS / TTFB, bundle by chunk, worst long-task, heap baseline→after. Compact, not raw dumps.

## Not covered / follow-up
Routes/interactions not tested, real-device vs. throttled-desktop, network throttle not applied — say so.
```

Keep it proportional. A fast, tight app gets a short report with the good numbers, not padding.
