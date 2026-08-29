# perf-audit

A team of specialist engineer agents that **statically audit** a codebase for the defects that
make apps janky, throttle CPU, leak memory, get OOM-killed, or fall over under concurrent load —
across **backend, frontend, and mobile**.

It reads code. It does not build or run anything. When a finding needs runtime proof, it points
you at the bundled live-monitoring arm.

## What it looks for

| Stack | The failures it hunts |
|-------|-----------------------|
| **Mobile** (Flutter, RN, native) | Jank / dropped frames, work in `build()`, non-lazy lists, undisposed controllers & subscriptions, native-vs-managed-heap leaks, dispose early-return traps, plugin platform-channel no-ops, OOM kills, battery drain, OS-kill resilience |
| **Frontend** (React/web) | Re-render storms, effect-cleanup leaks, main-thread blocking / poor INP, layout thrash, non-virtualized lists, bundle & load bloat |
| **Backend** (Node/Go/Python/JVM) | N+1 & unindexed queries, connection-pool exhaustion, unbounded concurrency/fan-out, event-loop blocking, unbounded input buffering, cross-request leaks, GC pressure, retry storms, DoS amplifiers |

## The team

`/perf-audit` assembles a stack-aware panel of subagents:

- **perf-architect** — structural causes (missing batch/cache/pagination boundaries, sync-in-async, unbounded-by-design growth)
- **perf-security** — availability / DoS (unbounded input, ReDoS, missing timeouts & rate limits, retry storms, amplification)
- **perf-core** — language-agnostic memory leaks, CPU hotspots, algorithmic complexity, resource lifecycles
- **perf-mobile / perf-frontend / perf-backend** — one per detected stack, using the matching failure taxonomy
- **perf-lead** — merges, dedupes, verifies the top findings, sets severity/priority, writes the ranked report

Only the specialists whose stack is present are spawned. Architect, security, core, and lead always run.

## Usage

```
/perf-audit                          # audit the current repo's hot surfaces (auto-detect stacks)
/perf-audit lib/features/cart        # audit a directory
/perf-audit --diff origin/main       # audit only what changed vs a base
/perf-audit --stack be --deep        # force the backend lens, wider/deeper pass
```

Output: a ranked report — P0→P3 findings with `file:line`, concrete impact, the trigger that
makes it manifest, and a scoped fix — plus cross-cutting themes and an explicit "not covered"
section.

## The live arms — profile, don't guess

Static review finds *suspects*. Claims that depend on runtime behavior or load — and leaks that
live in a dependency no code-read would surface — need measurement. The plugin bundles a
live-confirmation arm per stack, each following the same discipline: **numbers over vibes, a
series over a single sample.** `/perf-audit` names the matching one as the confirm step for
anything it can't settle from source.

| Arm | Stack | What it does |
|-----|-------|--------------|
| **`mobile-perf-monitor`** | Mobile | Builds a `--profile` build on a device, samples native heap / GL / EGL / PSS on a cadence, correlates climb with user actions, proves leak-vs-churn from a series. |
| **`backend-perf-profiler`** | Backend | Runs the service under **stepped load** (autocannon/k6/hey/ab), captures CPU flamegraphs (clinic/0x/pprof/py-spy/async-profiler) + RSS/CPU/FD and pool-wait trend, finds the saturation concurrency and the dominating hotspot, traces it to source. |
| **`frontend-perf-profiler`** | Frontend | Serves the **production** build, drives it in a real browser (Playwright + CDP), measures LCP/CLS/bundle and long-tasks/INP under CPU throttle, runs a heap-diff leak check across repeated mount→unmount cycles. |

Each is opt-in — invoke by name, or let `/perf-audit` offer it. They can also run standalone,
without a prior static pass, whenever you just want to profile something.

## Install (local marketplace)

From the directory that contains this plugin's parent (`perf-audit-plugin/`):

```bash
claude plugin marketplace add /Users/narekmanukyan/perf-audit-plugin
claude plugin install perf-audit@perf-tools
```

Then run `/perf-audit` in any project. Reload/rescan skills if the command doesn't appear yet.

## Layout

```
perf-audit/
  .claude-plugin/plugin.json
  commands/perf-audit.md          # the orchestrator
  agents/                         # the 7 specialist lenses
  skills/
    perf-audit/                   # shared severity model + per-stack taxonomies
      SKILL.md
      references/{severity,mobile-flutter,frontend-react,backend}.md
    mobile-perf-monitor/          # live arm — on-device memory/crash monitor
      SKILL.md, scripts/{detect_project,sample_memory,check_crashes}.sh
    backend-perf-profiler/        # live arm — load + CPU/heap profile
      SKILL.md, scripts/{detect_service,loadtest,sample_process}.sh
    frontend-perf-profiler/       # live arm — browser trace + heap-diff leak check
      SKILL.md, scripts/detect_frontend.sh, scripts/heap_leak_check.js
```

The `/perf-audit` panel is static by design. The three live arms are separate, opt-in — run one
to confirm a suspect, or standalone whenever you just want to profile.
