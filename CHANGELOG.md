# Changelog

All notable changes to perf-audit are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

When someone reports a problem, ask for the version stamped at `.perf-audit/VERSION`
(or shown by the installer / `claude plugin` list) and compare it against the entries
below to tell whether the fix is already in their build.

## [Unreleased]

### Added
- README: version/changelog/license badges and an "Updating an installed copy" section
  (marketplace `claude plugin update` flow + npx re-run flow).

## [0.2.0] — 2026-08-29

### Added
- **Universal installer** (`bin/cli.js`, run via `npx github:NarekManukyan/perf-audit init`):
  auto-detects the host AI coding agent and installs the adapted toolkit.
- **Host auto-detection for 12 agents**: Claude Code, Cursor, Windsurf, GitHub Copilot,
  Codex/AGENTS.md (+ aliases Amp, OpenCode, Zed, Jules), Gemini CLI, Cline, Roo, Kilo, Junie,
  Continue, Aider. Falls back to `AGENTS.md` (the cross-tool standard) when nothing is detected.
- **k6 as the preferred backend load runner**: `loadtest.sh` now generates and runs a real k6
  script (`constant-vus` + pass/fail thresholds + compact `handleSummary` line), ahead of
  autocannon/hey/ab.
- **Self-contained k6 authoring guide** (`references/k6-authoring.md`): executor/scenario choice,
  thresholds as CI gates, parameterization, and OpenAPI-based request generation.
- **Thermal / sustained-power taxonomy (§E)** in the mobile reference, plus an iOS/Android energy
  -profiling path in `mobile-perf-monitor`.
- **Version stamping**: every install writes `.perf-audit/VERSION` and carries the version in its
  ruleset/instruction block, so a bug report can name the exact build.

### Changed
- Grep recipes flagged as portability-sensitive (ripgrep-vs-BSD-grep and shell-proxy traps),
  with a "never read a failed grep as clean" note.

## [0.1.0] — 2026-08-28

### Added
- Initial plugin: `/perf-audit` orchestrator command; 7 specialist agents (architecture, lead,
  security, perf-core, mobile, frontend, backend); a shared knowledge skill with the severity
  model, finding contract, and per-stack failure taxonomies.
- Three opt-in live-profiling arms: `mobile-perf-monitor` (memory + crash), `backend-perf-profiler`
  (load + CPU/heap), `frontend-perf-profiler` (browser trace + heap-diff leak check).
- Marketplace manifest for one-command Claude Code install.

[Unreleased]: https://github.com/NarekManukyan/perf-audit/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/NarekManukyan/perf-audit/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/NarekManukyan/perf-audit/releases/tag/v0.1.0
