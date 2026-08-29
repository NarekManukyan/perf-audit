---
name: mobile-perf-monitor
description: Build and run a mobile app (Flutter, React Native, or native Android/iOS) on a connected device or simulator, then live-monitor it for memory leaks, crashes, ANRs, dropped frames, and other performance junk while the user exercises the app — then produce a ranked, source-traced issue report. Use this whenever the user reports an app "crashing", "freezing", "getting killed", "using too much memory", "getting slow over time", "heating up the phone", "getting hot", "throttling", "draining battery", or asks to "profile", "monitor", "watch for leaks", or "check performance"/"energy"/"thermals" on a real device or simulator — even if they don't name this skill directly. Also trigger when the user wants to verify a suspected memory/perf/thermal fix actually holds up under real usage, not just a static code review. For heat/battery specifically, see the energy-profiling step (thermal is a physical-device measurement, not a code read).
---

# Mobile Perf Monitor

Live-monitors a mobile app on a real device (or simulator) while the user drives it by
hand, and turns raw memory/crash telemetry into a source-traced report. Static code
review can spot suspicious patterns, but on-device monitoring is the only way to prove
whether something actually leaks, and it's the only way to catch bugs living in a
transitive native dependency that no amount of reading your own Dart/JS/Swift/Kotlin
would surface — a real memory leak that crashed this exact kind of app came from a
platform-channel handler nobody ever wrote in a third-party plugin, not from any of the
app's own code. Reading the code wouldn't have found that. Watching the process would,
and did.

The core discipline: **numbers over vibes.** Don't declare "it's fixed" from a single
low reading, and don't declare "it's leaking" from a single high one — memory legitimately
rises while a screen loads and falls back once it's done. The only way to tell a leak
from normal churn is a **series** of samples correlated with what the user was doing when
each one was taken.

## Step 0 — scope the ask

Before doing anything, get:
1. **Which app / which directory.** If ambiguous, ask.
2. **Which device.** If multiple are connected, ask which one (or offer to use whichever
   is already awake — see Step 2).
3. **How long / what to focus on.** "Just check it doesn't crash" is a different job than
   "find out why it gets slow after 20 minutes." Calibrate effort to what's actually asked.

Run `scripts/detect_project.sh` from the project root to identify the framework, build
flavors, and what's currently connected. Read its output before assuming build commands —
it exists specifically because a flavor-less `flutter run --profile` can build "successfully"
and then silently produce no installable apk, which wastes several minutes of build time
before you find out.

## Step 1 — build and run (ask first)

Building and installing an app is not a read-only action — treat it like any other action
that changes device/system state: **tell the user what you're about to run and how large the
build artifact is, especially the first time.** After that, subsequent rebuilds of the same
app in the same session don't need to be re-confirmed.

- **Flutter**: `fvm flutter run -d <device> --profile [--flavor <x> -t lib/main_<x>.dart]`
  Use `--profile`, not `--debug` — debug builds have their own overhead that muddies memory
  readings, and not `--release` — release strips some of the diagnostics you want. Run this
  with a backgroundable/async tool call (it's a long-lived process) and read its output file
  rather than blocking on it.
- **React Native**: `npx react-native run-android` / `run-ios`, or whatever the project's own
  README specifies — check for one before guessing.
- **Native Android**: `./gradlew installDebug` or the project's documented run task, then
  launch via `adb shell am start -n <package>/<activity>`.
- **Native iOS / simulator**: use the iOS Simulator tooling if available in this session
  (build, then `attach` the live panel so the user can watch) — otherwise `xcrun simctl
  install`/`launch`.

A cold build can take several minutes, especially the first one after a dependency or
native-code change (Gradle/Kotlin/CocoaPods cache warmup). Don't panic-retry a build that's
just slow — check the build tool's own process is still active (e.g. `ps aux | grep -i
gradle` and look for real CPU usage) before assuming it's hung. Report progress to the user
in short updates rather than going silent for minutes at a time.

## Step 2 — start capturing telemetry before anything else happens

Start these **before** asking the user to interact, so nothing that happens gets missed:

- **Logcat (Android)**: `adb -s <device> logcat -c` to clear stale history, then
  `adb -s <device> logcat -v time > <scratchpad>/logcat.log` as a backgrounded process.
  Don't try to pre-filter logcat's own `-s <tag>` flags — malformed filter specs fail
  silently and you end up "monitoring" an empty stream without any error. Capture everything
  unfiltered to a file and grep it afterward with `scripts/check_crashes.sh` instead.
- **iOS**: `xcrun simctl spawn booted log stream --predicate 'process == "<AppName>"'`
  backgrounded to a file, or watch Xcode's device console output if available.
- Note the **pid** and take one **baseline memory sample** immediately after launch, before
  the user has touched anything. Every later sample is meaningless without this reference
  point.

## Step 3 — hand off to the user, then poll in a loop

Tell the user the app is ready and ask them to start exercising it — be specific about what
kind of interaction matters for the complaint at hand (e.g. "switch between levels a bunch,"
"leave it running in the background for a while," "do the thing that crashed it before").

Then repeatedly, on a cadence of roughly 90–180 seconds while there's activity to watch:

1. Run `scripts/sample_memory.sh <device> <package>` (Android) and record the line. On iOS,
   pull the equivalent numbers via Instruments/simctl if available, or ask the user to
   watch Xcode's memory gauge and report roughly what they're seeing.
2. Run `scripts/check_crashes.sh <logfile> <package> <since-line> [<pid>]` and report anything
   it finds immediately — don't wait for the next scheduled check.
3. Confirm the process is still alive (`adb shell pidof <package>`) — a *different* pid than
   last time, with no earlier crash line to explain it, still means it died and relaunched
   (or was reinstalled); say so rather than silently treating the new pid as continuous.
4. Compare the new sample against the running history, not just the last one. Track a
   **running peak** for each metric (native heap, GPU/EGL/GL mtrack, TOTAL PSS). One sample
   above the previous single reading is not news — a sample above the *peak so far*, especially
   several in a row, is the actual signal. A number that goes up while a screen loads and back
   down once it's idle is healthy; a number that keeps setting new highs across multiple
   distinct user actions, never returning toward baseline, is a leak.
5. Give the user a short status line each check ("still climbing, now past the earlier peak"
   / "flat, looks healthy" / "crash!") — don't stay silent for the whole session and dump
   everything at the end. If nothing changed and the user's gone quiet, it's fine to space
   checks out further (5–10 min) rather than polling a session nobody's driving.

Use whatever this host's async/scheduling mechanism is for the repeated checks (e.g. a
wakeup/loop tool) rather than a blocking shell loop — the user needs to be able to talk to
you between checks, tell you what they just did, or tell you they're done.

## Step 4 — when something is found, trace it, don't just report the symptom

A number that goes up is a symptom, not a diagnosis. Before writing anything in the final
report as a "root cause," go one level deeper:

- **Crash with a stack trace** → read it. The offending frame is usually the app's own code
  or a named plugin — grep that plugin/file in the project (or its `.pub-cache` /
  `node_modules` / `Pods` copy) to see what it's actually doing wrong.
- **Memory climbs, no crash trace** → correlate the climb with what the user said they were
  doing, then look at what that action allocates. For a component/screen-based app, check
  whether leaving that screen actually calls its dispose/cleanup path, and whether that
  cleanup path is *complete* — a guard that skips cleanup under some condition (e.g. "only
  dispose if fully initialized") is a classic source of exactly this kind of intermittent
  leak, so read disposal logic for early returns before concluding the framework itself is
  broken.
- **Cleanup code looks correct but the resource still isn't freed** → the bug may be one
  layer down, in a native plugin the app depends on. Check whether the plugin's advertised
  cleanup method actually round-trips to native code for every platform it claims to support
  — a Dart/JS-side dispose function that early-returns or silently no-ops for one specific
  platform, or whose corresponding native method handler was simply never implemented, is
  exactly the kind of bug static review of your *own* code will never catch, because your
  own code is calling the API correctly. This is worth checking even (especially) when your
  own code looks right and the fix still doesn't hold on-device.
- Whenever you're not sure whether a resource is a native/GPU handle (texture, EGL surface,
  file descriptor, native buffer) versus a JS/Dart/managed-heap object: managed-heap memory
  usually shows up in the language's own heap counter (Dalvik/Java heap, JS heap) and gets
  reclaimed by GC; native/GPU handles show up in other categories (Native Heap, GL/EGL mtrack,
  RSS/mmap rows) and are **not** touched by garbage collection — they only ever get freed by
  an explicit dispose call actually reaching native code. If a category outside the managed
  heap keeps growing while the managed heap looks fine, the leak is almost certainly a native
  handle that isn't being released, and it's worth checking whether the disposal path for that
  handle actually reaches native code on this specific platform.

If you find and fix something mid-session, **re-run the same monitoring loop against the
patched build** before calling it done. A plausible fix that hasn't been watched live is
still just a theory.

## Step 4b — heat / battery ("the phone gets hot after a few minutes")

Thermal is a different measurement from memory, and the memory scripts above won't reveal it —
heat is **sustained power draw** (CPU + GPU + radio) over minutes, so you profile energy, not
heap. Run this when the complaint is warmth, throttling, or battery burn.

- **Profile the physical device, not a Simulator/emulator** — a Simulator draws no real power
  and cannot reproduce thermal. Build `--profile` on the actual phone.
- **iOS (e.g. iPhone Pro):** Xcode **Instruments** is the tool.
  - *Energy Log* — the overall energy-impact gauge and which subsystem (CPU / GPU / Network /
    Location) dominates. This alone usually names the culprit class.
  - *Time Profiler* — the CPU flamegraph while the user drives the app; the widest frames are
    the sustained-CPU hog (a per-tick rebuild, image decode on the UI thread, a busy isolate).
  - *Core Animation / Animation Hitches* — FPS and GPU commit time; on a 120Hz ProMotion device
    check whether the app is compositing at max refresh with heavy overdraw.
- **Android:** Perfetto **power rails** + `dumpsys batterystats` for per-subsystem energy, and
  the **GPU overdraw** debug overlay (Developer Options) for compositing cost.
- **Both, alongside Flutter DevTools → Performance:** split **UI thread vs. raster thread** time.
  Raster-bound = GPU/overdraw/shader problem; UI-bound = Dart CPU (rebuild storm, decode, logic).
  The CPU profiler tab attributes the UI-thread cost to a method.
- **Correlate with actions, on a series.** Heat ramps — take readings across the 5-minute
  window while the user does the thing that heats it (scroll the video feed, keep a track
  playing), and note when energy-impact goes and stays high. A one-second sample proves nothing;
  a sustained-high plateau tied to an action is the signal.

Trace the dominant subsystem to code exactly as §E of the static taxonomy lays out: continuous
animation/rebuild, GPU overdraw/blur, simultaneous or off-screen video decode, radio chatter
(WebSocket heartbeat, per-scroll analytics, prefetch), or a spinning isolate. Then re-measure on
the fixed build — energy impact dropping and staying down is the proof, not "it feels cooler."

## Step 5 — the report

Once the user says they're done, a crash happens and confirms the pattern, or you've gathered
enough to be confident either way, produce a report with this structure:

```
# Perf Monitor Report — <app name>

## Session summary
What was tested, for how long, on what device/OS version, what the user was doing.

## Verdict
One or two sentences: healthy, or [N] issues found, ranked by severity.

## Issues found
For each (most severe first):
- **What**: the symptom (e.g. "GPU memory climbs unbounded across level switches")
- **Root cause**: traced to the actual code/plugin, with file:line where applicable
- **Evidence**: the specific readings/log lines that prove it (not just "it seemed high")
- **Severity**: crash-causing / degrades-over-time / cosmetic
- **Suggested fix**: concrete, scoped — a one-line config change vs. "needs a fork" are very
  different asks, say which this is

## Metrics observed
Brief before/after or trend table if useful — don't dump every raw sample, just the ones
that tell the story (baseline, peak, and where it settled).

## Not covered / worth a follow-up
Anything you didn't get to test (e.g. "didn't reproduce the background-kill scenario,"
"iOS not tested, Android only") — silence here reads as "fully covered," so say so explicitly
if it wasn't.
```

Keep the report proportional to what was actually found — a clean bill of health is a short
report, not a padded one.
