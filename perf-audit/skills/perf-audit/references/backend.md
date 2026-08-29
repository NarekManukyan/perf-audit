# Backend failure taxonomy — Node / Go / Python / JVM

What makes a backend fall over when many users hit it at once, burn CPU, leak memory, or get
OOM-killed by the orchestrator. Hunt in handlers, data-access code, concurrency primitives,
and resource lifecycles. Same finding contract as the rest of the panel.

The organizing question for every handler on the hot path: **what does this do × N concurrent
requests?** A cost that's fine once is an outage at 500×.

## A. Database — the number-one backend perf defect

1. **N+1 queries.** A query returns a list, then the code loops and queries once per row.
   Kills a list/detail endpoint the moment the list grows.
   - Grep: a DB call inside a `for`/`map`/`forEach`/list comprehension over a prior result.
   - ORMs: lazy relations accessed in a loop (Django `.foo` on each obj without
     `select_related`/`prefetch_related`; ActiveRecord without `includes`; Sequelize/TypeORM
     without eager `include`/`relations`; JPA lazy fields in a loop → the classic Hibernate
     N+1). Fix: eager-load / join / batch (`IN (...)`, dataloader).

2. **Missing pagination / unbounded result sets.** `SELECT *` with no `LIMIT` on a table
   that grows. Fine at 100 rows, an OOM at 10M. Any list endpoint without a bounded page size
   is a P1 waiting to happen.

3. **Missing indexes on filtered/joined/sorted columns.** A `WHERE`/`ORDER BY`/`JOIN` on an
   unindexed column is a full scan that gets linearly worse with row count and starves the DB
   CPU under concurrency. Flag columns filtered in hot queries with no supporting index.

4. **Queries inside a request that should be cached or precomputed** — the same reference/config
   query run on every request with no memoization; aggregate counts computed live over large
   tables per request.

5. **Transactions held open across slow work** (network calls, external APIs) — holds row
   locks and a pooled connection for the whole duration, throttling everyone else.

## B. Connection & resource pools (the "falls over under load" path)

6. **Pool exhaustion.** More concurrent in-flight work than the DB/HTTP pool has connections,
   with callers that block waiting. Symptoms in code: a small/default pool size, long-running
   queries, or a leaked connection (acquired, never released on an error path). Under
   concurrency this manifests as timeouts and cascading stalls, not a crash — easy to miss.
   - Check every "acquire" (DB conn, pool client, file handle, lock) has a `finally`/`defer`/
     context-manager release that runs on **every** path including exceptions.

7. **Unbounded concurrency / fan-out.** `Promise.all(items.map(fetch))` over an unbounded
   list, an unbounded goroutine-per-item, a thread-per-request model with no cap — a burst of
   input opens thousands of sockets/threads at once and exhausts FDs, memory, or the downstream.
   Use a bounded pool / worker limit / semaphore.

8. **No timeouts on outbound calls.** An HTTP/DB/RPC call with no timeout means one slow
   dependency ties up a worker indefinitely; enough of them and the whole service is wedged.
   Every outbound call on the hot path needs a timeout + a concurrency bound.

9. **No backpressure on streams/queues.** Reading from a fast producer (Kafka, a socket, a
   file) faster than it can be processed, buffering the backlog in memory → unbounded growth →
   OOM. Check for bounded buffers / pause-resume / ack-based flow control.

## C. CPU under concurrency

10. **Blocking the event loop (Node) / the async runtime.** Synchronous CPU work — `JSON`
    parse/stringify of large payloads, `crypto` (sync `pbkdf2`/`bcrypt`), `zlib` sync, a big
    loop, sync `fs` — on the main thread stalls *every* concurrent request, not just the one.
    - Grep Node for `Sync(` fs/crypto/zlib calls in request paths, and heavy work not offloaded
      to a worker thread. Python async: any blocking call (`requests`, sync DB driver, heavy
      CPU) inside an `async def` without `run_in_executor` blocks the loop the same way.

11. **O(n²) / O(n·m) on request-controlled input.** Nested loops over a user-sized collection
    (dedup by scanning, join in code instead of a set/map, repeated `.includes`/`in list`
    lookups). At 2k items this is millions of ops per request × concurrency.

12. **Regex catastrophic backtracking (ReDoS).** A regex with nested/overlapping quantifiers
    (`(a+)+`, `(.*)*`, `(\w+\s?)+`) run against user input can hang a CPU for seconds — a DoS
    vector *and* a CPU sink. Flag user-facing regexes with those shapes.

13. **Serialization overhead on hot paths** — serializing/deserializing large objects per
    request, deep-cloning big structures, logging full payloads at info level in a tight loop.

## D. Memory growth & OOM (the "container gets killed" path)

14. **Buffering unbounded input into memory.** Reading an entire request body / uploaded file
    / DB result / external response into a string or array before processing, with no size
    cap. A large or malicious payload OOMs the process. Stream it; cap it.

15. **Leaks that accumulate across requests:**
    - Module-level/global `Map`/array/cache that only ever grows (no TTL, no max size). A cache
      without eviction is a memory leak with good PR.
    - Event emitters accumulating listeners (`emitter.on` per request, never `off`) — Node's
      "possible EventEmitter memory leak" is this.
    - Closures/timers capturing per-request state kept alive by a long-lived registry.
    - JVM: `static` collections that grow; `ThreadLocal`s not cleared on pooled threads;
      classloader/`ThreadLocal` leaks; unbounded caches without `WeakReference`/eviction.

16. **GC pressure (JVM / Go / Node).** Allocation storms in hot loops (boxing, string
    concatenation in loops, new buffers per iteration) drive frequent GC pauses that eat CPU
    and add latency tails. Reuse buffers, preallocate, avoid per-item allocation on hot paths.

## E. Resilience / cascading failure

17. **Retry without backoff or budget.** A failing dependency + immediate uniform retries =
    a self-inflicted thundering herd that keeps the dependency down. Need exponential backoff,
    jitter, and a retry cap / circuit breaker.

18. **No rate limiting on expensive endpoints.** An unauthenticated or cheap-to-call endpoint
    that does expensive work (report generation, search, export) with no rate limit is a DoS
    amplifier.

19. **Work done synchronously in the request that belongs in a queue** — sending email,
    generating a PDF, calling three third-party APIs inline — ties up a worker and multiplies
    tail latency. Offload to a background job.

## How to hunt efficiently

- Start at the route table / handler layer and follow the hot endpoints (lists, search,
  auth, anything unauthenticated or high-QPS) down into their data access.
- For every DB access ask: is it in a loop? is it bounded? is it indexed? is the connection
  released on every path?
- For every outbound call ask: timeout? concurrency bound? retry policy?
- For every module-level mutable structure ask: what bounds its size?
- Most backend findings are confidence: high (the mechanism is in the code); load-dependent
  ones (does the pool actually exhaust at our real concurrency?) are med — name the load test
  or the production metric (p99 latency, pool wait time, RSS trend, GC time) that confirms.

Language notes: Node — event loop is the shared resource, protect it. Go — goroutine leaks and
unbounded fan-out; check every goroutine has a termination path and every channel a bounded
size. Python — the GIL means CPU work doesn't parallelize across threads; blocking calls in
async code stall the loop. JVM — heap/GC and `static`/`ThreadLocal` leaks on pooled threads.
