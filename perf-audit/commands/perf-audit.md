---
description: Run the performance & reliability engineering panel over a codebase (or a diff) to find memory leaks, CPU overuse, jank, OOM kills, N+1 queries, and DoS-class resource exhaustion. Assembles a stack-aware team of specialist agents and produces a ranked report.
argument-hint: "[path or glob] [--diff [base]] [--stack be|fe|mobile] [--deep]"
---

You are orchestrating the **perf-audit panel** — a team of specialist engineer agents that
statically audit code for the defects that make apps janky, throttle CPU, leak memory, get
OOM-killed, or fall over under load. Run it end to end and produce one ranked report.

User arguments: `$ARGUMENTS`

## Step 0 — read the shared model
Read `${CLAUDE_PLUGIN_ROOT}/skills/perf-audit/references/severity.md` so you know the severity
rubric, the per-finding JSON contract, and the final report format the panel uses.

## Step 1 — resolve scope
Parse the arguments:
- **A path or glob** → audit that directory/file set.
- **`--diff [base]`** → audit only what changed vs `base` (default `origin/HEAD` or `main`).
  Get the file list with `git diff --name-only <base>...HEAD` (and use the diff, not whole
  files, as the focus). If the `code-review-graph` MCP is available, prefer its
  `detect_changes` / `get_review_context` for token-efficient, impact-scored scoping.
- **No path** → default to the current repo, but do **not** blindly audit everything. Identify
  the hot surfaces (route handlers / screens / stores / data layer) and audit those; say so.
- **`--stack be|fe|mobile`** → force which specialist(s) run. Otherwise auto-detect (Step 2).
- **`--deep`** → give each specialist a wider net and higher reasoning effort; without it, keep
  the pass fast and focused on the hot paths.

If the scope is genuinely ambiguous (huge monorepo, no clear target), ask the user one focused
question before spawning the panel — don't burn a full fan-out on the wrong directory.

## Step 2 — detect stacks
Determine which platforms are present so you only spawn the specialists that apply:
- **Mobile** — `pubspec.yaml` (Flutter), `android/`+`ios/` with RN (`react-native` in
  `package.json`), or a native `*.xcodeproj`/`build.gradle` app.
- **Frontend (web)** — `react`/`vue`/`svelte`/`next` in `package.json`, a web `src/` with
  components.
- **Backend** — `go.mod`, `requirements.txt`/`pyproject.toml`, `pom.xml`/`build.gradle` (server),
  or a Node server (`express`/`fastify`/`nest`/`koa`). Note the language(s).

Report the detected stacks and the scope to the user in one line before proceeding.

## Step 3 — assemble and run the panel (parallel)
Spawn the specialists as subagents **in parallel** (one message, multiple Task calls). Each
gets: the scope (paths / diff / file list), the detected stack(s), and the `--deep` flag.

Always spawn:
- `perf-architect` — structural causes.
- `perf-security` — resource-exhaustion / DoS.
- `perf-core` — language-agnostic leaks, CPU, complexity.

Spawn per detected stack:
- `perf-mobile` if a mobile stack is present.
- `perf-frontend` if a web frontend is present.
- `perf-backend` if a backend is present (tell it the language).

Each specialist reads its own reference file and returns a JSON array of findings against the
contract. Keep each agent's context small — hand it paths and the diff, not a dump of whole
files it can read itself.

(If the Task tool / subagents are unavailable in this environment, run the lenses yourself
sequentially in this session using the same reference files — same output, less parallelism.)

## Step 4 — synthesize
Spawn `perf-lead` with **all** the collected findings to merge, dedupe, verify the top-severity
ones against the code, set severity/priority, extract cross-cutting themes, and write the final
report in the `severity.md` format. (On a small scope you may do the lead's job inline.)

## Step 5 — deliver
Print the report. Then:
- If there are **P0/P1 findings and the user asked for a verdict**, give a plain ship/hold call.
- If any finding is confidence med/low (it depends on runtime volume/load the static pass can't
  see), remind the user of the matching **live-confirmation arm** and offer to run it:
  - **mobile** suspects → the bundled **`mobile-perf-monitor`** skill (builds a profile build,
    samples native heap / GL / EGL / PSS on-device, proves leak-vs-churn from a series).
  - **backend** suspects → the bundled **`backend-perf-profiler`** skill (runs the service under
    stepped load, captures CPU flamegraphs + RSS/pool trend, proves which hotspot dominates and
    at what concurrency it tips).
  - **frontend** suspects → the bundled **`frontend-perf-profiler`** skill (serves the prod
    build, drives it in a real browser, measures LCP/INP/long-tasks and runs a heap-diff leak
    check across repeated cycles).
- Offer (don't auto-do) to open the top findings as fix tasks, or to render the report as a
  shareable HTML artifact.

Do not modify code, build, or run the app in this command — this is a static audit. Fixes and
live profiling are separate, opt-in follow-ups.
