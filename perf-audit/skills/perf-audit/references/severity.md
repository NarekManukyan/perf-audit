# Severity model, finding contract, and report format

Every specialist agent in the panel uses this same rubric so the lead can merge findings
without re-normalizing them. Severity is about **production impact under realistic
conditions**, not how ugly the code is.

## Severity levels

| Level | Meaning | Examples |
|-------|---------|----------|
| **P0 — Critical** | Crashes, kills, or takes the system down. Data loss. A single motivated request or a normal day's traffic can trigger it. | OOM kill on a mid-range device; unbounded request body read into memory; event loop blocked so all requests stall; connection pool exhausted under normal concurrency; infinite retry storm. |
| **P1 — High** | Clearly user-visible or cost-visible degradation on the hot path. Grows unbounded over a session even if it doesn't crash *today*. | Sustained dropped frames on scroll; N+1 query on a list endpoint; memory that climbs across a session and never returns to baseline; O(n²) on user-controlled n; missing pagination on a growing table. |
| **P2 — Medium** | Real inefficiency that bites at scale or on weaker hardware, but tolerable now. | Rebuild/re-render wider than necessary; a redundant allocation in a warm loop; a query missing an index that's fast at current row counts; a cache that's never invalidated but also never grows dangerously. |
| **P3 — Low / NIT** | Minor, defensive, or style-adjacent. Worth noting, never worth blocking on. | A `const` that would save a trivial rebuild; a micro-optimization with no measured impact; a theoretically-unbounded structure that is bounded in practice by an upstream limit. |

Rules of thumb:
- If it can **kill the process or the box**, it is P0 — no matter how rare it looks, if the
  trigger is reachable from untrusted or high-volume input.
- "Unbounded" + "attacker- or user-controlled" ⇒ at least P1, usually P0.
- Do not inflate. A finding you can't tie to a concrete trigger and a concrete impact is a
  P3 or not a finding at all. False P1s cost the team trust faster than missed P2s.
- Do not deflate a genuine crash/leak to P2 because the fix is annoying. Severity is about
  impact, priority is about impact ÷ effort — report severity honestly and let the lead set
  priority.

## Confidence

Static review can't prove a leak the way a profiler can. Tag each finding:
- **high** — the defect is visible in the code and the mechanism is unambiguous.
- **med** — the pattern is present and dangerous, but whether it bites depends on runtime
  data/volume you can't see from the source.
- **low** — a suspicion worth a live check; state exactly what to measure to confirm.

Low/med findings that involve memory, GPU, or on-device behavior should name the live check
that would confirm them (the `mobile-perf-monitor` skill in this plugin is the on-device arm
for the mobile ones).

## Per-finding contract (what each agent returns)

Each finding is one object:

```json
{
  "id": "MEM-01",
  "severity": "P0|P1|P2|P3",
  "confidence": "high|med|low",
  "category": "memory-leak|cpu|jank|oom|n+1|concurrency|dos|bundle|io|allocation|algorithmic|other",
  "lens": "architecture|security|perf-core|mobile|frontend|backend",
  "file": "relative/path.ext",
  "line": 123,
  "title": "one line, specific",
  "problem": "what the code does that is wrong",
  "impact": "the concrete failure: OOM kill / 30fps scroll / pool exhaustion / etc.",
  "trigger": "the condition that makes it manifest: 500 concurrent users / long scroll / low-RAM device / 10k rows",
  "evidence": "the smallest quote or reasoning that proves it",
  "fix": "concrete change, scoped; note if it's a one-liner vs a refactor vs a dependency fork",
  "confirm": "optional: the runtime measurement that would upgrade confidence to high"
}
```

Rules for good findings:
- **file:line is mandatory.** A finding without a location is not actionable.
- **Trigger is mandatory.** "This is slow" is not a finding; "this is O(n²) and n is the
  user's cart size, so a 2000-item cart blocks the request for ~4s" is.
- One defect = one finding. Don't bundle five leaks into one entry; don't split one leak
  into five.
- Prefer a fix that's a diff-sized change. If the only real fix is architectural, say so
  plainly rather than proposing a band-aid that hides the symptom.

## Final report format (assembled by the lead)

```
# Perf & Reliability Audit — <target>

## Scope
What was audited (paths / diff / stacks detected), and — explicitly — what was NOT.

## Verdict
One or two sentences. Ship/hold call if asked, plus the count by severity.

## Findings
Grouped by severity (P0 first), each rendered from the contract above:
  ### [P0] <title>  ·  <file:line>  ·  <lens> · confidence: <x>
  **Problem** … **Impact** … **Trigger** … **Fix** …  (**Confirm live**: … if applicable)

## Blast radius / themes
Cross-cutting patterns the individual findings share (e.g. "no query is paginated",
"nothing that opens a stream disposes it") — often more valuable than any single finding.

## Not covered / recommended next
What the static pass can't settle and should be profiled live, with the exact tool/metric.
Silence here reads as "fully covered" — so say what wasn't.
```

Keep it proportional. A clean codebase gets a short report, not a padded one.
