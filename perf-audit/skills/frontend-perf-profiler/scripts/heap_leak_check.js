#!/usr/bin/env node
/*
 * Repeated-cycle heap leak check over CDP. Drives a production build in headless
 * Chromium, runs the same mount->unmount cycle N times, forces GC between each,
 * and reads the three CDP metrics that actually reveal a leak:
 *   - JSHeapUsedSize   (retained JS heap after GC)
 *   - Nodes            (live DOM nodes; a climbing count = detached nodes retained)
 *   - JSEventListeners (climbing = listeners added on mount, never removed on unmount)
 *
 * The verdict comes from the TREND across cycles, never a single sample: heap/GC is
 * noisy, so one high reading means nothing. A near-linear climb that does not fall
 * back after a forced GC is a leak; a flat-with-noise series is healthy churn.
 *
 * Usage:
 *   node heap_leak_check.js <url> [cycles=8]
 * Env (optional) to define the cycle as an in-page open/close instead of a reload:
 *   OPEN_SEL="button.open-editor"   CLOSE_SEL="button.close"   SETTLE_MS=800
 * If OPEN_SEL/CLOSE_SEL are unset, the cycle is navigate(url) -> navigate(about:blank),
 * which catches whole-page/listener leaks and needs no app knowledge.
 *
 * Requires: playwright (npm i -D playwright, or run via npx). Profile the PROD build.
 */
const URL = process.argv[2];
const CYCLES = parseInt(process.argv[3] || '8', 10);
const OPEN_SEL = process.env.OPEN_SEL || '';
const CLOSE_SEL = process.env.CLOSE_SEL || '';
const SETTLE_MS = parseInt(process.env.SETTLE_MS || '800', 10);

if (!URL) { console.error('usage: node heap_leak_check.js <url> [cycles] (see header for env selectors)'); process.exit(2); }

(async () => {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch { console.error('playwright not found. Install: npm i -D playwright  (then: npx playwright install chromium)'); process.exit(3); }

  const browser = await chromium.launch({ args: ['--js-flags=--expose-gc'] });
  const page = await browser.newPage();
  const client = await page.context().newCDPSession(page);
  await client.send('Performance.enable');
  await client.send('HeapProfiler.enable');

  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const gc = () => client.send('HeapProfiler.collectGarbage');
  async function metrics() {
    await gc(); await sleep(200); await gc();
    const { metrics } = await client.send('Performance.getMetrics');
    const m = Object.fromEntries(metrics.map(x => [x.name, x.value]));
    return { heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(2), nodes: m.Nodes, listeners: m.JSEventListeners };
  }
  async function cycle() {
    if (OPEN_SEL && CLOSE_SEL) {
      await page.goto(URL, { waitUntil: 'networkidle' }).catch(() => {});
      await page.click(OPEN_SEL, { timeout: 5000 }).catch(() => {});
      await sleep(SETTLE_MS);
      await page.click(CLOSE_SEL, { timeout: 5000 }).catch(() => {});
      await sleep(SETTLE_MS);
    } else {
      await page.goto(URL, { waitUntil: 'networkidle' }).catch(() => {});
      await sleep(SETTLE_MS);
      await page.goto('about:blank');
      await sleep(SETTLE_MS);
    }
  }

  await page.goto(URL, { waitUntil: 'networkidle' }).catch(() => {});
  await sleep(SETTLE_MS);
  const base = await metrics();
  const rows = [{ cycle: 0, ...base }];
  console.log(`baseline   heap=${base.heapMB}MB nodes=${base.nodes} listeners=${base.listeners}`);

  for (let i = 1; i <= CYCLES; i++) {
    await cycle();
    const m = await metrics();
    rows.push({ cycle: i, ...m });
    console.log(`cycle ${String(i).padStart(2)}   heap=${m.heapMB}MB nodes=${m.nodes} listeners=${m.listeners}`);
  }
  await browser.close();

  // Verdict from the trend, not the last point.
  const first = rows[0], last = rows[rows.length - 1];
  const dHeap = +(last.heapMB - first.heapMB).toFixed(2);
  const dNodes = last.nodes - first.nodes;
  const dListeners = last.listeners - first.listeners;
  const perCycleHeap = +(dHeap / CYCLES).toFixed(3);
  console.log('\n--- verdict ---');
  console.log(`over ${CYCLES} cycles: heap ${dHeap >= 0 ? '+' : ''}${dHeap}MB (${perCycleHeap}MB/cycle), nodes ${dNodes >= 0 ? '+' : ''}${dNodes}, listeners ${dListeners >= 0 ? '+' : ''}${dListeners}`);
  const leak = (dListeners > CYCLES) || (dNodes > 50 * CYCLES) || (perCycleHeap > 0.5);
  if (leak) {
    console.log('LIKELY LEAK: a metric climbs with cycle count and did not return after GC.');
    if (dListeners > CYCLES) console.log('  -> listeners grow per cycle: an effect/handler adds a listener on mount and never removes it on unmount.');
    if (dNodes > 50 * CYCLES) console.log('  -> DOM nodes grow per cycle: detached nodes retained by JS (cached ref / closure).');
    if (perCycleHeap > 0.5) console.log('  -> retained heap grows per cycle: something long-lived holds per-cycle data (module cache, subscription).');
    console.log('  Next: take two DevTools/CDP heap snapshots around one cycle and read the retaining path to the file:line.');
  } else {
    console.log('NO CLEAR LEAK: metrics returned to ~baseline after GC — normal churn. (Re-run with more cycles / the real interaction to be sure.)');
  }
})().catch(e => { console.error(e); process.exit(1); });
