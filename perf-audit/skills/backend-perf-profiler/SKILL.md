---
name: backend-perf-profiler
description: Run a backend service under realistic load and profile it live to prove where CPU goes, whether memory leaks across requests, and at what concurrency it falls over — then trace hotspots back to source and produce a ranked report. Use whenever the user wants to profile, load-test, or benchmark a backend (Node/NestJS, Go, Python, JVM), or reports a service that "slows down under load", "leaks memory", "gets OOM-killed", "maxes CPU", "has slow endpoints", or "falls over with many users" — even if they don't name this skill. Also use to confirm a suspected perf fix actually holds under load, and as the live-confirmation arm for backend findings from /perf-audit.
---

# Backend Perf Profiler

Turns a backend from "seems fine" or "seems slow" into numbers: throughput, tail latency,
CPU flamegraphs, and a request-over-request memory trend, all under load you control. Static
review finds suspects (an N+1, an unbounded query, a blocked event loop). Only load + a
profiler proves which one actually dominates, and only a memory trend across a load run tells
a leak from normal churn.

The discipline mirrors on-device mobile profiling: **numbers over vibes, a series over a
single sample.** One high RSS reading during load means nothing — RSS legitimately rises while
work is in flight. A leak is RSS that keeps climbing across repeated identical load and does
**not** fall back after the load stops. Always correlate every sample with what load was
running when you took it.

## Step 0 — scope the ask

Get, before running anything:
1. **Which service, and how it runs** — the start command, the port, and a health/ready
   endpoint. Run `scripts/detect_service.sh` from the repo root; it sniffs language/framework
   (Node/Nest, Go, Python, JVM), the likely start command, and whether a built artifact exists.
2. **Which endpoints matter** — the hot path to load. Ask if unclear; loading `/health` proves
   nothing. Prefer the endpoints a real audit flagged (list/search/detail, anything
   unauthenticated or high-QPS). You may need a valid auth token / seed data — ask for it.
3. **What you're chasing** — "why is p99 bad", "does it leak over an hour", "how many
   concurrent users before it tips" are different runs. Calibrate.

**Never load-test a shared/staging/production environment without explicit confirmation.**
Default to a local instance the user controls. A load test is an outbound, state-changing,
potentially disruptive action — treat it like one.

## Step 1 — start the service in a profile-friendly mode (ask first)

Starting a server and generating load changes system state — tell the user the command and get
a go-ahead the first time. Run the server as a backgrounded/long-lived process and read its
log file rather than blocking on it.

- **Node / NestJS** — profile the **built** app, not `ts-node` dev mode (transpile overhead
  muddies the numbers). Options in increasing depth:
  - CPU profile: `node --prof dist/main.js` → `--prof-process isolate-*.log` for a hotspot
    table; or `clinic flame -- node dist/main.js` / `0x dist/main.js` for a flamegraph.
  - Event-loop lag + RSS live: `clinic doctor -- node dist/main.js` (best single "is the loop
    blocked / is it leaking" view), or the built-in `perf_hooks.monitorEventLoopDelay()`.
  - Heap: `node --inspect dist/main.js`, then Chrome DevTools → Memory → two heap snapshots
    around a load run, diff retained size.
- **Go** — import `net/http/pprof`, then `go tool pprof http://localhost:PORT/debug/pprof/profile`
  (CPU) and `.../heap` (allocations/leaks); `go tool pprof -http=:8081 <profile>` for the flame.
- **Python** — `py-spy record -o profile.svg --pid <pid>` (no code change, sampling flamegraph);
  `py-spy dump` for a stuck-process stack; `tracemalloc` or `memray` for allocation/leak.
- **JVM** — `async-profiler` (`asprof -e cpu -d 30 -f flame.html <pid>`) or JFR
  (`-XX:StartFlightRecording`); heap via `jmap`/`jcmd GC.heap_info` sampled over the run.

Match the tool to what's installed; `scripts/detect_service.sh` reports what's available. If
nothing profiler-grade is present, you can still get a lot from load + process sampling
(Steps 2–3) — say so rather than silently doing less.

## Step 2 — baseline before load

Note the **pid** and take a baseline with `scripts/sample_process.sh <pid>` (RSS, CPU%,
threads, open FDs) while the service is idle. Every later number is meaningless without it.
If the service exposes pool/queue metrics (a `/metrics` Prometheus endpoint, a health check
with DB-pool stats), record those too — pool-wait time is the single best "falling over under
load" signal.

## Step 3 — apply load, stepped, and watch the trend

Use `scripts/loadtest.sh <url> <concurrency> <duration> [method] [body-file] [auth-header]`. It
prefers **k6** (then `autocannon` / `hey` / `ab`) and prints a compact metrics line: throughput
(req/s), p50/p90/p99 latency, error rate. With k6 it generates a `constant-vus` script with
pass/fail **thresholds** (`http_req_failed rate<0.01`, `http_req_duration p(99)<1000`) so a step
that breaches them is a visible failure — tune the thresholds per service. Install k6 if absent:
`brew install k6` (recommended) or `npm i -g autocannon` for the lighter fallback.

> **This script is a capacity *probe* — one endpoint, stepped VUs, "where does it tip".** When
> you need to author a realistic k6 **suite** to confirm a finding (multi-step journey, ramping/
> spike/soak profile), the companion **[grafana-k6-skills](https://github.com/kimdoubleb/grafana-k6-skills)**
> plugin (MIT) composes with this profiler — author the load model there, run the probe here.
> You only need a **small subset** of it for this job, not all eight skills:
> - `generating-api-load-tests` — author the HTTP test for the flagged endpoint. *(essential)*
> - `designing-test-scenarios` — pick the executor: ramping-vus for the stepped probe, a long
>   `constant-vus` soak to confirm a memory leak under load. *(essential)*
> - `generating-tests-from-openapi` — if the service ships an OpenAPI/Swagger spec (e.g. NestJS
>   `@nestjs/swagger`), autogenerate tests for the exact routes. *(optional, big time-saver)*
>
> Skip the rest for a perf-audit confirm: `analyzing-test-results` (this profiler already reads
> the trend), `generating-browser-tests` (that's the frontend arm), `generating-tests-from-code`
> (redundant with the OpenAPI path), `testing-resilience` (chaos, out of scope). Reach for
> `operating-k6-in-ci-cd` only when you wire the probe into CI as a gate.

Run it **stepped** — e.g. concurrency 10 → 50 → 100 → 250 → 500 — and after each step:
1. Record the loadtest line (throughput, p99, error rate).
2. Sample the process (`sample_process.sh <pid>`) — RSS, CPU%, FD count.
3. Sample pool/queue metrics if available.

Read the **trend across steps**, not any single step:
- **Throughput plateaus while latency climbs** → you found the saturation point; the resource
  that's maxed (CPU near 100% = compute-bound; CPU low but latency high = waiting on a pool /
  downstream / lock) tells you which class of fix.
- **p99 ≫ p50** → tail latency; usually GC pauses, pool contention, or an occasional slow query.
- **Errors appear at a concurrency step** → note the exact concurrency where it tips; that's
  the capacity number the user actually wants.
- **RSS keeps climbing step over step and doesn't recede after load stops** → candidate leak;
  go to Step 4's heap diff to confirm before calling it one.

Give the user a short status line each step ("100 conc: 4.2k rps, p99 210ms, RSS flat" /
"250 conc: throughput plateaued, CPU pegged, p99 blew to 1.8s"). Don't go silent and dump at
the end.

## Step 4 — capture the profile at the interesting point, then trace to source

Once you've found the load level where it's interesting (saturation, or steady state for a
leak hunt), capture the deep profile there:
- **CPU flamegraph while load runs** → the widest frames are where CPU actually goes. Read them:
  the hot frame is usually the app's own code or a named dependency. Grep it in the repo to see
  what it's doing (a JSON serialize of a huge payload, a sync bcrypt, a per-request regex
  compile, an ORM hydrating thousands of rows).
- **Heap diff for a leak** → snapshot, run a fixed number of identical requests, snapshot again,
  diff retained size. Growing retained objects that map to per-request data held by something
  long-lived (a module cache with no eviction, an emitter accumulating listeners, a closure in
  a registry) is a confirmed leak, not churn. A managed-heap climb that GC reclaims after load
  is churn — say so and move on.

A hotspot or an RSS climb is a **symptom**. Before writing "root cause", go one level down to
the file:line and the mechanism, exactly as the static taxonomy describes (N+1, unbounded
query, blocked loop, pool leak). Cross-reference `perf-audit`'s `references/backend.md`.

If you fix something mid-session, **re-run the same stepped load against the rebuilt service**
before calling it done. A fix not re-measured is a theory.

## Step 5 — the report

```
# Backend Profile Report — <service>

## Session summary
What was loaded, which endpoints, concurrency steps, duration, environment (local/…), tools used.

## Verdict
Capacity headline (e.g. "saturates ~250 concurrent, p99 crosses 1s there") + issue count.

## Findings (most impactful first)
- **What**: the measured symptom (throughput plateau / p99 tail / RSS climb / error onset)
- **Root cause**: traced to code — file:line, the mechanism (N+1, blocked loop, pool leak, GC)
- **Evidence**: the numbers + the flamegraph frame / heap-diff object that prove it
- **Severity**: falls-over-under-load / degrades-at-scale / minor
- **Fix**: concrete, scoped (a query change vs. a pooling/architecture change — say which)

## Metrics
Compact step table: concurrency → rps, p50, p99, error%, RSS. Baseline vs. peak. Don't dump raw.

## Not covered / follow-up
Endpoints/scenarios not loaded, longer soak not run, downstream deps stubbed vs. real — say so.
```

Keep it proportional. A service that holds up cleanly gets a short, honest "held up" report with
the capacity numbers — not a padded one.
