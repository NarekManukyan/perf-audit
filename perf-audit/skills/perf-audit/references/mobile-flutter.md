# Mobile failure taxonomy — Flutter / Dart (and cross-platform notes)

What makes a mobile app janky, hot, battery-hungry, or OOM-killed. Hunt these patterns by
reading widget trees, state code, disposal paths, and dependency usage. Each entry: the
smell, why it hurts, how to grep for it, the fix.

## A. Memory leaks (the OOM-kill and slow-death path)

The lethal insight (learned on-device, see the `mobile-perf-monitor` skill): **managed-heap
objects are reclaimed by GC; native/GPU handles are not.** A leak that shows up in Native
Heap / GL / EGL / graphics — not Dart heap — is almost always a native handle that some
`dispose()` never released. GC will never save you. On a phone, sustained growth ends in the
lowmemorykiller reaping the process — which the user experiences as "the app just closes."

1. **Controllers / subscriptions never disposed.** `AnimationController`,
   `ScrollController`, `TextEditingController`, `StreamSubscription`, `Timer`, `Ticker`,
   `FocusNode`, `PageController` created in a `State` but not cancelled/closed in `dispose()`.
   - Grep: `grep -n "Controller(\|StreamSubscription\|Timer(\|\.listen(" ` then check each
     class has a matching `dispose()` that tears it down.
   - **Dispose early-return trap:** a `dispose()` (or a `deactivate`/cleanup) that starts with
     a guard like `if (!_initialized) return;` leaks whenever that guard is true. Read
     disposal bodies for early returns before trusting them. This is a top real-world cause of
     intermittent leaks.

2. **Global / static registries that only grow.** Singletons holding a `List`/`Map` of
   listeners, cached widgets, or per-screen state that is added on push but never removed on
   pop. Grep for `static final` collections and check for a matching remove.

3. **Closures capturing `BuildContext` or large state** stored somewhere long-lived
   (a global bus, a provider, a static callback). The captured context pins the whole element
   subtree in memory.

4. **`Image` / decoded bitmap pressure.** Full-resolution images decoded for thumbnail-sized
   slots. Missing `cacheWidth`/`cacheHeight` on `Image.network`/`Image.asset`; no
   `ResizeImage`. An unbounded custom image cache, or `imageCache.maximumSizeBytes` cranked up.
   Decoded image bytes live in native graphics memory — this is a classic OOM driver.

5. **Native plugin dispose that no-ops on one platform.** A plugin's Dart `dispose()` that
   early-returns or silently does nothing on Android *or* iOS, or whose platform-channel
   method handler was never implemented on one side. Your own code calls the API correctly and
   still leaks. Suspect this when: managed heap is flat, a native category climbs, and your own
   disposal looks right. Confirming needs the live arm.

## B. Jank / dropped frames (the "junky" complaint)

The frame budget is ~16ms (60Hz) or ~8ms (120Hz). Anything on the UI isolate that overruns it
drops a frame. Sources:

6. **Work in `build()`.** `build` runs every frame it's dirty. Any of these inside it is a
   smell: sorting/filtering a list, JSON decode, regex compile, file/DB access, `MediaQuery`
   -driven heavy layout, creating new `Paint`/`TextPainter`/`Shader` objects, instantiating
   controllers. Grep build bodies for `.sort(\|.where(\|jsonDecode\|RegExp(\|compute` — heavy
   work belongs in `initState`, a memoized field, or an isolate.

7. **No `const` on static subtrees**, and rebuilding the whole tree when a leaf changed. A
   `setState` high in the tree re-runs `build` for everything below it. Look for large widgets
   with a single changing value that should be isolated (`ValueListenableBuilder`, a small
   `Consumer`, `RepaintBoundary`).

8. **Non-lazy long lists.** `Column`/`ListView(children: [...])` / `SingleChildScrollView`
   with a large or unbounded child list builds every item up front — memory *and* jank.
   Must be `ListView.builder`/`SliverList`. Grep: `ListView(` (constructor, not `.builder`)
   and `Column(` wrapping a `.map(...).toList()`.

9. **`Opacity`, `ClipRRect`, `ShaderMask`, big `BackdropFilter`/blur** on animated or scrolled
   subtrees force expensive offscreen compositing every frame. Prefer `AnimatedOpacity` only
   where needed, `borderRadius` on the decoration instead of `ClipRRect`, and avoid blur in
   scroll viewports.

10. **Synchronous heavy compute on the UI isolate.** Parsing large JSON, image processing,
    crypto, big loops — must go to `compute()`/an isolate. A jank spike that lines up with a
    network response landing is usually the decode, not the network.

11. **Rebuild storms from bad state scoping.** A provider/BLoC/`ChangeNotifier` that notifies
    on every keystroke or scroll pixel, driving rebuilds of expensive widgets. Over-broad
    `context.watch`, `Provider.of(listen:true)` high in the tree, or an `AnimationController`
    whose listener calls `setState` on a large widget.

## C. CPU / battery drain

12. **Timers / animations that never stop.** An `AnimationController.repeat()` or periodic
    `Timer` running while off-screen or backgrounded — pins the CPU/GPU and drains battery.
    Check for pause on `AppLifecycleState.paused` / route deactivation.

13. **Polling instead of events.** A `Timer.periodic` hitting the network or reading sensors
    at a tight interval. Location/`accelerometer`/`sensors` streams left subscribed after the
    screen is gone.

14. **Rebuild-driven recomputation.** Expensive derived values recomputed every rebuild
    instead of memoized. Same grep as build-body work, but weighted for CPU rather than frame
    time.

## D. Startup, size, and OS-kill resilience

15. **Heavy synchronous work before first frame** (`main()` / first `build`) — big I/O, plugin
    init, precache — delays time-to-interactive and risks an ANR-adjacent stall.

16. **No state restoration.** App gets backgrounded, the OS kills it to reclaim memory
    (expected behavior), and on relaunch the user loses their place / in-progress work. Not a
    leak — a resilience gap. Check for `RestorationMixin` / persisted nav state on flows where
    it matters.

17. **Uncaught async errors** in streams/futures with no `onError`, crashing the app on a
    transient failure. Grep `.listen(` without `onError:`, and unguarded `await` on fallible
    calls in `initState`.

## E. Thermal / sustained power (the "phone gets hot / battery melts" complaint)

Heat is not a distinct bug — it is **sustained power draw**: CPU + GPU + radio held high for
minutes. A device gets hot when *something never idles*. Static review cannot measure watts, so
every entry here is a **suspect** to confirm with the energy arm; but these are the patterns
that keep the SoC busy. On a media/feed app, heat almost always comes from the render pipeline
and the network staying maxed while the user just scrolls. Hunt:

18. **Nothing ever reaches idle.** The single most common heat cause. Find every widget/loop
    that redraws or recomputes *continuously* even when the content is visually static:
    - Always-running `AnimationController.repeat()`, shimmer/skeleton loaders left animating
      *behind* loaded content, looping Lottie/Rive, animated gradients/shaders, a `Ticker` or
      `AnimatedBuilder` driving the whole tree every frame.
    - A `setState`/notifier firing every player tick that rebuilds a large subtree (progress
      bars, elapsed-time labels, live counters) — at 120Hz this is up to 120 full rebuilds/sec.
    - `Timer.periodic` / `Stream.periodic` on a tight interval (polling, countdowns, "typing…").
    - Grep: `\.repeat(\|AnimatedBuilder\|Ticker\|Timer.periodic\|Stream.periodic\|addListener`.

19. **120Hz ProMotion amplifies everything.** On a ProMotion iPhone/Android, the frame budget
    is ~8ms and the GPU is asked to composite up to 120×/sec. Any per-frame overrender that was
    "fine at 60" now costs double the power. Heavy scenes should not force max refresh; check
    for continuous animation driving the whole feed at device-max frame rate.

20. **GPU overdraw & expensive compositing.** Every stacked opaque layer, drop shadow, gradient,
    `Opacity`, `ClipRRect`/`ClipPath`, `BackdropFilter`/blur, and offscreen-buffer effect on a
    scrolled/animated surface is GPU work paid every frame. Blur over video is the classic
    thermal trap. Missing `RepaintBoundary` around a moving subtree means the *whole* layer
    repaints. Overdraw is measured with the GPU/overdraw debug flags — flag the patterns, confirm
    with the tool.

21. **Video/media decode load.** Inherent, but tunable and often the top heat source on a feed:
    multiple `VideoPlayerController`s decoding at once (preload window too wide / no cap),
    decoding at full source resolution, no hardware-decoder path, controllers that keep decoding
    off-screen or after navigating away (see A/§4, C/§12, and the pause-on-background gaps).
    Two videos decoding simultaneously is roughly double the codec power.

22. **Image decode on the UI isolate, repeatedly.** Large images re-decoded on scroll (no
    `cacheWidth`, cache too small so constant evict+re-decode) burn CPU continuously during a
    fling. Ties to A/§4 — but here the cost is sustained CPU, not just a memory peak.

23. **Radio / network chatter.** The cellular & Wi-Fi radios are major heat sources when kept
    active. Look for: a WebSocket ping/heartbeat on a tight interval, analytics/telemetry firing
    per scroll or per impression (a batch that flushes every event individually), aggressive
    prefetch/pagination firing continuously, retry loops hammering a failing endpoint, location
    or sensor streams left subscribed. Chatty small requests keep the radio in high-power state
    far longer than batched ones.

24. **A background/foreground isolate spinning.** A `compute`/isolate or a background loop that
    never terminates, or a JS/native SDK (ads, live-video, analytics) polling in the background.
    Grep for long-lived isolates and third-party SDK init that starts its own timers.

Confirming heat is **energy profiling, not code reading**: on iOS use Xcode Instruments' Energy
Log + Time Profiler + Core Animation (FPS/overdraw) against a `--profile` build on the *physical*
device (a Simulator draws no real power and won't reproduce thermal); on Android use
`dumpsys batterystats` / Perfetto power rails + the GPU overdraw overlay. Flutter DevTools'
Performance (raster vs. UI thread) and CPU profiler tell you *which* of the above is the watt
hog. Never rank these suspects from source alone — measure, then attribute.

## React Native / native cross-checks (when applicable)

- **React Native:** the same leak logic applies to JS listeners (`addEventListener`,
  `NativeEventEmitter` subscriptions, `setInterval`) not removed on unmount; `FlatList` vs a
  `.map` over a big array; images without `resizeMode`/sizing; bridge-chatty per-frame calls.
- **Native Android:** `Activity`/`Context` leaked via a static field or a long-lived
  `Handler`; `Bitmap` not recycled; `Cursor`/`InputStream` not closed; a `BroadcastReceiver`
  registered but never unregistered.
- **Native iOS:** retain cycles (a closure capturing `self` strongly; delegate not `weak`);
  `Timer` retaining its target; images decoded at full size for small views.

## From static suspicion to proof

This file finds *suspects*. Memory and GPU claims that depend on runtime volume should be
tagged confidence: med/low and handed to the on-device arm — the bundled `mobile-perf-monitor`
skill builds a `--profile` build, samples native heap / GL / EGL / total PSS on a cadence,
correlates the climb with what the user did, and proves leak-vs-churn from a *series* of
samples. Name that as the confirm step for anything you can't settle from the source alone.
