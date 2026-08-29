---
name: perf-audit
description: Shared knowledge base for the perf-audit engineering panel — the severity model, the finding contract, the final report format, and the per-stack failure taxonomies (Flutter/mobile, React/web frontend, Node/Go/Python/JVM backend) used to find memory leaks, CPU overuse, jank, OOM kills, N+1 queries, and DoS-class resource exhaustion. The /perf-audit command and the specialist agents read from here. Invoke directly when you want the reference material without running the full panel.
---

# perf-audit — shared audit knowledge

This skill is the reference library the `/perf-audit` panel shares. It exists so every
specialist agent scores findings the same way and hunts with the same battle-tested checklists,
without duplicating that knowledge in each agent prompt.

## Read the right file for the job

- **`references/severity.md`** — the P0–P3 model, confidence tags, the per-finding JSON
  contract, and the final report format. **Every** agent reads this. Non-negotiable so the
  lead can merge without re-normalizing.
- **`references/mobile-flutter.md`** — jank, dropped frames, rebuild storms, native-vs-managed
  memory leaks, dispose early-return traps, plugin platform-channel no-ops, OOM/battery/OS-kill
  resilience. Flutter-first, with React Native and native Android/iOS cross-checks.
- **`references/frontend-react.md`** — re-render storms, effect-cleanup leaks, main-thread
  blocking / INP, layout thrash, list virtualization, bundle and load cost.
- **`references/backend.md`** — N+1 and unindexed queries, pool exhaustion, unbounded
  concurrency and fan-out, event-loop blocking, unbounded input buffering, cross-request leaks,
  GC pressure, retry storms, and DoS amplifiers. Covers Node, Go, Python, and JVM.

## The method (all lenses)

1. **Locate the hot path first.** The defects that matter live where code runs often or over
   large/user-controlled data: render/build methods, list and search endpoints, loops over
   collections, anything unauthenticated or high-frequency. Audit those before cold paths.
2. **Name a concrete trigger for every finding.** "Slow" is not a finding. "O(n²) over the
   user's cart, ~4s stall at 2000 items" is. No trigger ⇒ not a finding (or a P3).
3. **Distinguish churn from a leak / a spike from a hotspot.** Memory that rises and falls is
   healthy; memory that only rises is a leak. Cost that's fine ×1 can be an outage ×N — always
   multiply by concurrency for backend, by session length and device tier for mobile/web.
4. **Static finds suspects; runtime proves them.** Tag memory/GPU/load-dependent claims as
   confidence med/low and name the measurement that would confirm — and hand it to the matching
   bundled live arm:
   - **mobile** → **`mobile-perf-monitor`** (builds a profile build, samples native heap / GL /
     EGL / PSS on a cadence, proves leak-vs-churn from a series).
   - **backend** → **`backend-perf-profiler`** (stepped load, CPU flamegraph + RSS/pool-wait
     trend, finds the dominating hotspot and the saturation concurrency).
   - **frontend** → **`frontend-perf-profiler`** (prod build in a real browser, LCP/INP/long
     tasks under CPU throttle, heap-diff leak check across repeated cycles).

### Tooling note — grep portability (read before trusting a "nothing found")
The `grep`/`rg` recipes in the reference files are search *starting points*, not literal
commands, and shell search is booby-trapped on real machines:
- On some shells `rg` is a wrapper that falls through to BSD `grep`, where `--glob`/`-P` are
  unsupported and silently fail.
- A shell-level command proxy (e.g. RTK) can intercept `rg`/recursive `grep` and return an
  empty result for multi-path queries — a false "clean". If a search that should match returns
  nothing, re-run it a different way (`rtk proxy grep …`, or the raw binary) before believing it.
Prefer the **`Grep` tool** if you have it — it sidesteps both traps. Otherwise use portable
`grep -rnE --include='*.ext'` with quoted globs, and **never let a failed or intercepted grep
read as "nothing found"** — confirm a pattern's absence with a second method before reporting a
lens clean.

## The panel (what `/perf-audit` orchestrates)

Specialist lenses, each a subagent that reads the relevant reference plus the target code and
returns findings against the contract:

- **perf-architect** — structural causes: coupling that forces N+1, missing cache/pagination
  boundaries, unbounded growth designed in, sync-in-async, wrong data structures on hot paths.
- **perf-security** — resource-exhaustion / DoS: unbounded input, ReDoS, missing rate limits
  and timeouts, retry storms, amplification. (Security ∩ performance = availability.)
- **perf-core** — language-agnostic memory leaks, CPU hotspots, allocations in loops,
  algorithmic complexity, resource lifecycles.
- **perf-mobile / perf-frontend / perf-backend** — the platform specialists, one per detected
  stack, using the matching taxonomy file above.
- **perf-lead** — synthesizes: dedupes across lenses, sets severity/priority honestly, writes
  the final report, and calls out cross-cutting themes.

Run only the specialists whose stack is present. Always run architect, security, core, lead.
