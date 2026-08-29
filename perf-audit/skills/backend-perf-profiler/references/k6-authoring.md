# Authoring k6 load tests to confirm a backend finding

`scripts/loadtest.sh` is a **capacity probe** — one endpoint, stepped VUs, "where does it tip".
When a finding needs a *realistic* test to confirm it (a multi-step user journey, a specific
load shape, a soak to expose a leak), author a purpose-built k6 script. This guide covers the
three things that job actually needs: the right **scenario/executor**, **thresholds** as pass/
fail gates, and — when a spec exists — **generating requests from OpenAPI**. Self-contained; no
external tooling beyond k6 itself (`brew install k6`).

Only ever run these against an instance the user controls and has agreed to load.

## Anatomy of a k6 script

```js
import http from 'k6/http';
import { check, sleep, group } from 'k6';

export const options = {
  scenarios: { /* one or more named load shapes — see below */ },
  thresholds: { /* pass/fail gates — see below */ },
  summaryTrendStats: ['avg', 'p(50)', 'p(90)', 'p(95)', 'p(99)'],
};

export default function () {
  // one iteration = one virtual user's unit of work (often one request, or a short journey)
}
```

Run: `k6 run script.js` (add `--quiet` to drop the progress bar). k6 exits non-zero if any
threshold fails — that is what makes it a CI gate.

## Choose the executor to match the finding you're confirming

The executor is the whole game — it decides the *shape* of the load. Pick by what you're
proving:

| Confirming… | Executor | Why |
|-------------|----------|-----|
| **Where it saturates** (throughput plateau, p99 knee) | `ramping-vus` | Step VUs up in stages; watch the stage where throughput stops rising and latency climbs. This is the stepped probe as a script. |
| **A memory leak / degradation under load** | `constant-vus`, long `duration` (a **soak**, 30–60 min+) | Hold steady load; a healthy service is flat, a leaker's RSS climbs across the soak and never recedes. |
| **A throughput SLO** ("must serve 2000 req/s at p99<300ms") | `ramping-arrival-rate` / `constant-arrival-rate` | Open model — you fix the *request rate*, k6 adds VUs to sustain it. Reveals whether the service can keep up, not just how fast one VU goes. |
| **A spike / burst** (autoscaling, cold pools) | `ramping-arrival-rate` with a sharp ramp | Sudden jump in arrival rate exposes pool-warmup stalls and thundering-herd effects. |

Closed model (`*-vus`) answers "how does it behave with N concurrent users"; open model
(`*-arrival-rate`) answers "can it sustain R requests/second". For most audit confirms you want
`ramping-vus` (find the knee) or a `constant-vus` soak (find the leak).

```js
scenarios: {
  find_the_knee: {
    executor: 'ramping-vus',
    startVUs: 0,
    stages: [
      { duration: '1m', target: 50 },
      { duration: '1m', target: 100 },
      { duration: '1m', target: 250 },
      { duration: '1m', target: 500 },
      { duration: '30s', target: 0 },
    ],
  },
}
```

## Thresholds — the pass/fail gates

Thresholds turn a test into a verdict and a CI gate (breach ⇒ non-zero exit). Set them from the
SLO you're defending, and **tag per endpoint** so one slow route doesn't hide behind a fast one.

```js
thresholds: {
  http_req_failed: ['rate<0.01'],                    // <1% errors overall
  http_req_duration: ['p(95)<300', 'p(99)<1000'],    // latency budget
  'http_req_duration{endpoint:search}': ['p(99)<1500'], // per-endpoint (needs a tag, below)
}
```

## Parameterization, auth, realistic shape

- **Env vars** for anything environment-specific: `const BASE = __ENV.BASE_URL;` → run with
  `BASE_URL=... k6 run`. Never hardcode a token in the script.
- **Test data** without re-reading per iteration: load once into a `SharedArray`.
  ```js
  import { SharedArray } from 'k6/data';
  const ids = new SharedArray('ids', () => JSON.parse(open('./ids.json')));
  ```
- **Auth**: build the header once per iteration from an env var; for login-per-VU flows, do the
  auth in `setup()` and pass the token via the returned data.
- **Think time**: `sleep(1)` between steps of a journey so you model a user, not a tight loop
  (a tight loop overstates load and understates realistic latency).
- **Tag & group** so per-endpoint metrics exist:
  ```js
  group('search', () => {
    http.get(`${BASE}/search?q=shoes`, { tags: { endpoint: 'search' } });
  });
  ```

## Generating requests from an OpenAPI / Swagger spec

If the service exposes an OpenAPI spec (e.g. a NestJS app with `@nestjs/swagger` serves one at
`/api-json` or `/swagger-json`), you can build the request set deterministically instead of by
hand — no code generator required:

1. Fetch the spec JSON (`GET /api-json`).
2. For each `paths[path][method]`: form the URL, substitute path params with example/enum
   values from the parameter schema, add required query params from their examples, and for
   POST/PUT bodies use the `requestBody` schema's `example` (or synthesize a minimal valid body
   from the schema's required fields).
3. Emit one `http.request(method, url, body, { tags: { endpoint: operationId } })` per
   operation, tagged by `operationId`, wrapped in a `group`.
4. Focus the generated script on the **operations the audit flagged** (the hot/unauthenticated/
   unindexed routes) rather than blasting every endpoint equally — the goal is to confirm a
   specific finding, not to fuzz the whole API.

Keep the generated script in the repo so the load model is reviewable and re-runnable, and so a
CI job can run it with thresholds as the gate.

## Read the result, then trace to code

k6's summary gives you `http_reqs` (rate = throughput), `http_req_duration` (p50/p95/p99),
`http_req_failed` (error rate), and `iteration_duration`. Read them **alongside** server-side
`scripts/sample_process.sh` samples (RSS/CPU/FD) and any pool-wait metric:

- Throughput flat + latency up + CPU ~100% → compute-bound (a hot function; profile it).
- Throughput flat + latency up + CPU low → waiting on a pool / downstream / lock (the pool-wait
  metric confirms which).
- Errors appear at a VU stage → that stage's concurrency is your capacity ceiling.
- RSS climbs across a soak and never recedes → the leak the static pass suspected; confirm with
  a heap snapshot / profiler and trace to the retaining structure.

A number is a symptom; finish by tracing it to the `file:line` and mechanism from
`../../perf-audit/references/backend.md`.
