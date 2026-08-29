---
name: Bug report
about: Something in perf-audit is wrong or a finding looks off
title: ""
labels: bug
---

**Version** (required — so we can tell if it's already fixed)
Paste the contents of `.perf-audit/VERSION` in your project, or the version shown by the
installer / `claude plugin` list. e.g. `perf-audit 0.2.0`

**Host / agent**
Claude Code, Cursor, Windsurf, Codex/AGENTS.md, Copilot, Gemini, … and how you installed
(`npx github:NarekManukyan/perf-audit init`, marketplace, manual).

**What happened**
What the plugin/agent did, and what you expected instead. If it's about a *finding*, paste the
finding and the file:line it points at.

**Stack under audit**
Backend (Node/Go/Python/JVM) / Frontend (React/…) / Mobile (Flutter/RN/native), and anything
relevant (framework, size).

**Repro**
The command or prompt you ran, and — if you can — a minimal snippet that triggers it.
