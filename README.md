# perf-audit

A Claude Code plugin: a **team of specialist engineer agents** that statically audits a
codebase for the defects that make apps janky, throttle CPU, leak memory, get OOM-killed, or
fall over under load — across **backend, frontend, and mobile** — then hands the runtime-only
questions to a matching **live profiler**.

Static review finds *suspects*. Profilers *prove* them. This plugin does both, and is honest
about which is which.

## What's in it

- **`/perf-audit`** — an orchestrator command that detects the stack(s), assembles a stack-aware
  panel of subagents, runs them in parallel, and returns one ranked report.
- **7 specialist agents** — architecture, lead, security (DoS/availability), performance-core,
  and per-platform mobile / frontend / backend.
- **A shared knowledge skill** — one severity model + a finding contract, plus deep failure
  taxonomies per stack (memory leaks, CPU, jank, OOM, **thermal/sustained-power**, N+1, pool
  exhaustion, DoS).
- **3 live-profiling arms** (opt-in skills, run standalone or as the confirm step):
  - `mobile-perf-monitor` — on-device memory/crash + **energy/thermal** profiling (iOS & Android).
  - `backend-perf-profiler` — stepped load (**k6**-preferred, pass/fail thresholds) + CPU
    flamegraph + RSS/pool-wait trend. For authoring realistic k6 suites, pairs with a couple of
    skills from [grafana-k6-skills](https://github.com/kimdoubleb/grafana-k6-skills)
    (`generating-api-load-tests`, `designing-test-scenarios`) — see the skill for the exact pick.
  - `frontend-perf-profiler` — prod-build browser trace + heap-diff leak check.

## What it looks for

| Stack | Failures it hunts |
|-------|-------------------|
| **Mobile** (Flutter, RN, native) | Jank, work in `build()`, non-lazy lists, undisposed controllers, native-vs-managed leaks, OOM, **battery/thermal** (always-on animations, 120Hz over-render, GPU overdraw, simultaneous video decode, radio chatter) |
| **Frontend** (React/web) | Re-render storms, effect-cleanup leaks, main-thread blocking / INP, layout thrash, non-virtualized lists, bundle bloat |
| **Backend** (Node/Go/Python/JVM) | N+1 & unindexed queries, pool exhaustion, unbounded concurrency/fan-out, event-loop blocking, unbounded input, cross-request leaks, GC pressure, retry storms, DoS amplifiers |

## Install

### Any agent — one command (auto-detect)

```bash
npx github:NarekManukyan/perf-audit init
```

Detects the AI coding agent in the current directory and installs the adapted toolkit:

| Host | What it installs |
|------|------------------|
| **Claude Code** | Full plugin → `.claude/{agents,commands,skills}/` (the `/perf-audit` panel) |
| **Cursor** | `.cursor/rules/perf-audit.mdc` guided ruleset + `.perf-audit/{references,profilers}/` |
| **Windsurf** | `.windsurf/rules/perf-audit.md` + `.perf-audit/{references,profilers}/` |
| **Generic** (AGENTS.md / Copilot) | An `AGENTS.md` section + `.perf-audit/{references,profilers}/` |

Force specific targets with `--host claude,cursor,windsurf,generic` (or `all`); preview with
`--dry-run`. On non-Claude hosts the multi-agent panel collapses to one ruleset the agent
follows sequentially, plus the profiler scripts (which run anywhere).

### Claude Code — native marketplace (shared / versioned)

```bash
claude plugin marketplace add NarekManukyan/perf-audit
claude plugin install perf-audit@perf-tools
```

Then in any project:

```bash
/perf-audit                       # audit the repo's hot surfaces (auto-detect stacks)
/perf-audit lib/features/cart     # audit a directory
/perf-audit --diff origin/main    # audit only what changed
/perf-audit --stack be --deep     # force a lens, wider/deeper pass
```

## The honest contract

No static tool detects *everything* — leaks that depend on runtime data, CPU/heat that is a
measurement, bugs inside native/transitive dependencies are undecidable from source. This
plugin is built as **two arms**: the widest practical suspect-net (the panel + taxonomies) that
*narrows*, feeding a live profiler that *measures* and settles which suspect actually bites.
Heat, in particular, is watts over time — the plugin flags the §E suspects and hands them to
the energy profiler; it does not pretend to rank watts from source.

## Other agents (Cursor, Windsurf, Copilot, …)

The knowledge (taxonomies, method) and the profiler scripts are portable, but the multi-agent
**panel** — parallel subagent orchestration — is a Claude Code capability. On single-agent
hosts the same content ships as one skill/ruleset the agent follows sequentially, plus the
scripts (which run anywhere). The `npx github:NarekManukyan/perf-audit init` installer above
does this adaptation automatically per host.

## Layout

```
perf-audit/
  .claude-plugin/plugin.json
  commands/perf-audit.md
  agents/                 # 7 specialist lenses
  skills/
    perf-audit/           # severity model + per-stack taxonomies
    mobile-perf-monitor/  # live arm — on-device memory/energy
    backend-perf-profiler/# live arm — load + CPU/heap
    frontend-perf-profiler/# live arm — browser trace + heap-diff
.claude-plugin/marketplace.json   # marketplace manifest (repo root)
```

## License

MIT © Narek Manukyan
