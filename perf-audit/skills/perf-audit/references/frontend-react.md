# Frontend failure taxonomy — React / web

What makes a web app sluggish, memory-bloated, or unresponsive. Hunt in components, hooks,
effects, event wiring, and the build config. Same finding contract as the rest of the panel.

## A. Re-render storms (the "typing lags / scroll stutters" complaint)

The web equivalent of Flutter rebuild storms. Every unnecessary render is main-thread work.

1. **New object / array / function identity each render passed as props or deps.** Inline
   `style={{...}}`, `data={[...]}`, `onClick={() => ...}`, `options={{...}}` create a fresh
   reference every render, defeating `React.memo` and retriggering child effects/renders.
   - Grep: `={{` and `={() =>` inside JSX passed to memoized or heavy children.
   - Fix: `useMemo`/`useCallback`, hoist constants out of the component, or stable prop objects.

2. **Context value not memoized.** A `<Provider value={{ ... }}>` with an inline object
   re-renders *every consumer* on every parent render. Wrap the value in `useMemo`.

3. **State placed too high.** A single fast-changing value (input text, hover, scroll
   position) held in a root/near-root component re-renders a large subtree. Push state down, or
   isolate it (a small dedicated component, a ref, or an external store with selectors).

4. **Missing keys / index keys on dynamic lists.** `key={index}` on a reorderable/filterable
   list forces remount churn and subtle state bugs. Use stable ids.

5. **Selectors that return new references.** Redux/Zustand selectors returning `state.items
   .filter(...)` / a new object each call, so the component re-renders on every store change.
   Use memoized selectors (`reselect`) or shallow-equality selection.

## B. Memory leaks (the "tab gets slower the longer it's open" complaint)

6. **Effect subscriptions without cleanup.** `useEffect` that adds an `addEventListener`,
   `setInterval`/`setTimeout`, `IntersectionObserver`/`ResizeObserver`/`MutationObserver`,
   WebSocket, or store subscription and returns no cleanup function.
   - Grep: `addEventListener\|setInterval\|new .*Observer\|\.subscribe(` then check the effect
     returns a teardown. Missing cleanup = a listener per mount, accumulating forever.

7. **State updates after unmount** on a resolved promise / async callback — leaks the closure
   and warns/errors. Guard with an `ignore` flag or `AbortController`.

8. **Detached DOM retained by JS.** Caching DOM nodes in a module-level `Map`/array, or a
   closure holding a ref to a removed node. Grows the heap invisibly.

9. **Unbounded client caches.** A module-level `Map`/object memo keyed by user input
   (search terms, ids) that never evicts — grows for the life of the tab.

10. **Large data kept in state after it's needed** — full API payloads held in a store when
    only a projection is rendered; images/blobs/object URLs (`URL.createObjectURL`) not
    revoked.

## C. Main-thread blocking & layout thrash (INP / responsiveness)

11. **Synchronous heavy work in a handler or render.** Sorting/filtering/`JSON.parse` of a
    large array on every keystroke or render; a big synchronous loop in a click handler. Blocks
    input; tanks INP. Debounce, memoize, virtualize, or move to a Web Worker.

12. **Layout thrash (forced synchronous reflow).** Reading layout (`offsetWidth`,
    `getBoundingClientRect`, `scrollHeight`) and writing style in the same loop, repeatedly.
    Batch reads then writes, or use `ResizeObserver`.

13. **Non-virtualized long lists / tables.** Rendering thousands of rows to the DOM. Use
    `react-window`/`react-virtualized`/TanStack Virtual. DOM node count is itself a memory and
    layout cost.

14. **Unthrottled high-frequency handlers.** `scroll`, `mousemove`, `resize`, `input` doing
    real work every event with no throttle/`requestAnimationFrame` coalescing.

## D. Bundle & load cost (the "slow first load" complaint)

15. **No code splitting.** Everything in one chunk; heavy routes/rare modals loaded up front.
    Look for a lack of `React.lazy`/dynamic `import()` on route boundaries and heavy deps
    (charting, editors, PDF, maps).

16. **Heavy dependency for a light job.** `moment` for one date format, `lodash` (whole)
    for one function, a full icon set imported as a namespace. Check `import` styles and
    `package.json` for known-heavy libs; prefer per-function imports / lighter alternatives.

17. **Unoptimized images / no lazy loading.** Full-size images without `loading="lazy"`,
    responsive `srcset`, or modern formats. Largest-contentful-paint killer.

18. **Barrel-file / namespace imports** (`import * as X`) that defeat tree-shaking and pull the
    whole module.

## How to hunt efficiently

- Start from the components that render most often or hold the most data (lists, tables,
  dashboards, editors, anything under a fast-changing context).
- For leaks, every `useEffect` with a subscription is a checkpoint — does it return cleanup?
- For re-renders, follow the props into any `React.memo`/`PureComponent` and check whether an
  unstable reference is silently defeating it.
- Build-cost findings are usually confidence: high from config alone; runtime findings
  (INP, actual leak growth) are med and should name the DevTools measurement that confirms
  them (Performance panel long tasks, Memory heap snapshots across a repeated action).
