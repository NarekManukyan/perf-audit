#!/usr/bin/env node
/*
 * perf-audit installer.
 *
 *   npx github:NarekManukyan/perf-audit init [--host <list>] [--dry-run] [--force]
 *
 * Auto-detects the AI coding agent(s) present in the current directory and installs
 * the perf-audit toolkit adapted to each:
 *   - Claude Code            -> full plugin (agents + skills + /perf-audit command) into .claude/
 *   - Cursor / Windsurf      -> a single guided ruleset + reference taxonomies + profiler scripts
 *   - Generic (AGENTS.md,    -> an AGENTS.md section + reference taxonomies + profiler scripts
 *     Copilot instructions)
 *
 * The multi-agent panel is a Claude Code capability; on single-agent hosts the same
 * knowledge ships as one ruleset the agent follows sequentially, plus the scripts
 * (which run anywhere). No dependencies — Node built-ins only.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const PKG_ROOT = path.join(__dirname, '..');
const PLUGIN = path.join(PKG_ROOT, 'perf-audit');
const REFS = path.join(PLUGIN, 'skills', 'perf-audit', 'references');
const VERSION = readJSON(path.join(PKG_ROOT, 'package.json')).version || '0.0.0';

const ALL_HOSTS = ['claude', 'cursor', 'windsurf', 'generic'];
const MARKER = 'perf-audit:managed-block'; // idempotency marker for AGENTS.md edits

// ---------- utilities ----------
function readJSON(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return {}; } }
function log(msg) { process.stdout.write(msg + '\n'); }
const state = { dryRun: false, force: false, wrote: [] };

function ensureDir(dir) {
  if (state.dryRun) return;
  fs.mkdirSync(dir, { recursive: true });
}
function writeFile(dest, content, { exec = false } = {}) {
  state.wrote.push(dest);
  if (state.dryRun) return;
  ensureDir(path.dirname(dest));
  fs.writeFileSync(dest, content);
  if (exec) { try { fs.chmodSync(dest, 0o755); } catch { /* ignore */ } }
}
function copyFile(src, dest) {
  const isScript = /\.(sh|js)$/.test(src);
  writeFile(dest, fs.readFileSync(src), { exec: isScript });
}
function copyTree(srcDir, destDir) {
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, entry.name);
    const d = path.join(destDir, entry.name);
    if (entry.isDirectory()) copyTree(s, d);
    else copyFile(s, d);
  }
}

// ---------- host detection ----------
function detectHosts(cwd) {
  const found = [];
  if (fs.existsSync(path.join(cwd, '.claude'))) found.push('claude');
  if (fs.existsSync(path.join(cwd, '.cursor'))) found.push('cursor');
  if (fs.existsSync(path.join(cwd, '.windsurf'))) found.push('windsurf');
  if (
    fs.existsSync(path.join(cwd, 'AGENTS.md')) ||
    fs.existsSync(path.join(cwd, '.github', 'copilot-instructions.md'))
  ) found.push('generic');
  return found;
}

// ---------- shared portable knowledge ----------
// For every non-Claude host we drop the reference taxonomies + profiler assets under
// .perf-audit/, and write a host-native ruleset that operates the "panel of one".
function installPortableAssets(cwd) {
  const base = path.join(cwd, '.perf-audit');
  // reference taxonomies (single source of truth for the method)
  copyTree(REFS, path.join(base, 'references'));
  // profiler arms: SKILL + scripts
  for (const arm of ['mobile-perf-monitor', 'backend-perf-profiler', 'frontend-perf-profiler']) {
    const armSrc = path.join(PLUGIN, 'skills', arm);
    if (fs.existsSync(armSrc)) copyTree(armSrc, path.join(base, 'profilers', arm));
  }
  return base;
}

function rulesetBody() {
  return `# perf-audit — performance & reliability audit (panel of one)

You are running the perf-audit method: statically find the defects that make apps janky,
throttle CPU, leak memory, get OOM-killed, or fall over under load — then hand the
runtime-only questions to a profiler. Static review finds **suspects**; profilers **prove**
them. Be honest about which is which; never claim to rank memory/CPU/heat from source alone.

## When to apply
Any request to audit, review for performance, find leaks, explain jank/slowness/heat/OOM, or
harden an endpoint against load — for backend, frontend, or mobile code.

## How to run (play each lens in sequence, then synthesize)
1. **Read the model:** \`.perf-audit/references/severity.md\` — the P0–P3 rubric, the per-finding
   contract, and the report format. Obey it.
2. **Locate the hot path first** — render/build methods, list/search endpoints, loops over
   user-sized data, anything unauthenticated or high-frequency. Audit those before cold code.
3. **Read the matching taxonomy** for the stack(s) in scope and hunt each entry:
   - Mobile (Flutter/RN/native): \`.perf-audit/references/mobile-flutter.md\`
   - Frontend (React/web): \`.perf-audit/references/frontend-react.md\`
   - Backend (Node/Go/Python/JVM): \`.perf-audit/references/backend.md\`
4. **Run each lens over the code, one at a time**, keeping them distinct:
   *architecture* (missing batch/cache/pagination boundaries, sync-in-async),
   *security/availability* (unbounded input, ReDoS, missing timeouts/rate-limits, retry storms),
   *performance-core* (leaks, CPU hotspots, O(n²), resource lifecycles),
   *platform* (the stack taxonomy above).
5. **Name a concrete trigger for every finding** (concurrency ×N, long scroll, low-RAM device,
   10k rows). No trigger ⇒ not a finding, or a P3. One defect = one finding, with \`file:line\`.
6. **Synthesize** into the report format from severity.md: Scope → Verdict → Findings (P0
   first) → Blast-radius themes → Not-covered/next.

## Static finds suspects; profilers prove them
Tag memory/GPU/load/thermal claims as confidence med/low and name the measurement that would
confirm — then point at the matching arm under \`.perf-audit/profilers/\`:
- **mobile** → \`mobile-perf-monitor\` (on-device memory + energy/thermal; iOS Instruments /
  Android Perfetto; scripts in its \`scripts/\`).
- **backend** → \`backend-perf-profiler\` (stepped load + CPU flamegraph + RSS/pool-wait;
  \`scripts/detect_service.sh\`, \`loadtest.sh\`, \`sample_process.sh\`).
- **frontend** → \`frontend-perf-profiler\` (prod-build browser trace + heap-diff leak check;
  \`scripts/detect_frontend.sh\`, \`heap_leak_check.js\`).

Heat/battery is watts over time — flag the §E thermal suspects, never rank them from source;
the answer is an energy profile on a physical device.

## Tooling note
Search recipes in the taxonomies assume ripgrep; \`rg\` may be a wrapper that falls through to
BSD grep, or be intercepted by a shell proxy that returns empty. Prefer your editor's native
search; a failed/empty grep is NOT "nothing found" — confirm absence a second way.
`;
}

// ---------- per-host installers ----------
function installClaude(cwd) {
  // Full plugin, project-local, into .claude/ (agents, commands, skills).
  const dot = path.join(cwd, '.claude');
  copyTree(path.join(PLUGIN, 'agents'), path.join(dot, 'agents'));
  copyTree(path.join(PLUGIN, 'commands'), path.join(dot, 'commands'));
  copyTree(path.join(PLUGIN, 'skills'), path.join(dot, 'skills'));
  log('  claude    -> .claude/{agents,commands,skills}/  (full panel; /perf-audit available)');
  log('             tip: for a shared, versioned install instead, use the marketplace:');
  log('             claude plugin marketplace add NarekManukyan/perf-audit && claude plugin install perf-audit@perf-tools');
}

function installCursor(cwd) {
  installPortableAssets(cwd);
  const front =
    '---\n' +
    'description: perf-audit — performance & reliability audit method (memory, CPU, jank, OOM, thermal, N+1, DoS)\n' +
    'globs: ["**/*"]\n' +
    'alwaysApply: false\n' +
    '---\n\n';
  writeFile(path.join(cwd, '.cursor', 'rules', 'perf-audit.mdc'), front + rulesetBody());
  log('  cursor    -> .cursor/rules/perf-audit.mdc  +  .perf-audit/{references,profilers}/');
}

function installWindsurf(cwd) {
  installPortableAssets(cwd);
  const front =
    '---\n' +
    'trigger: model_decision\n' +
    'description: perf-audit — performance & reliability audit method (memory, CPU, jank, OOM, thermal, N+1, DoS)\n' +
    '---\n\n';
  writeFile(path.join(cwd, '.windsurf', 'rules', 'perf-audit.md'), front + rulesetBody());
  log('  windsurf  -> .windsurf/rules/perf-audit.md  +  .perf-audit/{references,profilers}/');
}

function installGeneric(cwd) {
  installPortableAssets(cwd);
  const agentsPath = path.join(cwd, 'AGENTS.md');
  const block =
    `<!-- ${MARKER}:start -->\n` +
    `## perf-audit (performance & reliability audits)\n\n` +
    `When asked to audit performance / find leaks / explain jank, slowness, heat, OOM, or harden\n` +
    `an endpoint against load, follow the method in \`.perf-audit/references/severity.md\` and the\n` +
    `matching stack taxonomy (\`mobile-flutter.md\` / \`frontend-react.md\` / \`backend.md\` in that\n` +
    `folder). Static review finds suspects; confirm memory/CPU/thermal/load claims with the\n` +
    `profiler scripts under \`.perf-audit/profilers/\`. See that folder for the full operating guide.\n` +
    `<!-- ${MARKER}:end -->\n`;

  let existing = '';
  if (fs.existsSync(agentsPath)) existing = fs.readFileSync(agentsPath, 'utf8');

  if (existing.includes(`${MARKER}:start`)) {
    if (!state.force) {
      log('  generic   -> AGENTS.md already has a perf-audit block (use --force to rewrite); assets refreshed');
      return;
    }
    const re = new RegExp(`<!-- ${MARKER}:start -->[\\s\\S]*?<!-- ${MARKER}:end -->\\n?`);
    writeFile(agentsPath, existing.replace(re, block));
  } else {
    const sep = existing && !existing.endsWith('\n\n') ? (existing.endsWith('\n') ? '\n' : '\n\n') : '';
    writeFile(agentsPath, existing + sep + block);
  }
  log('  generic   -> AGENTS.md (perf-audit section)  +  .perf-audit/{references,profilers}/');
}

const INSTALLERS = { claude: installClaude, cursor: installCursor, windsurf: installWindsurf, generic: installGeneric };

// ---------- cli ----------
function parseArgs(argv) {
  const out = { cmd: 'init', hosts: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === 'init' || a === 'help' || a === '--help' || a === '-h') out.cmd = a === 'init' ? 'init' : 'help';
    else if (a === '--version' || a === '-v') out.cmd = 'version';
    else if (a === '--dry-run') state.dryRun = true;
    else if (a === '--force') state.force = true;
    else if (a === '--host' || a === '--hosts') out.hosts = (argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean);
    else if (a.startsWith('--host=')) out.hosts = a.slice(7).split(',').map((s) => s.trim()).filter(Boolean);
  }
  return out;
}

function help() {
  log(`perf-audit installer v${VERSION}

Usage:
  npx github:NarekManukyan/perf-audit init [options]

Options:
  --host <list>   Comma-separated: claude,cursor,windsurf,generic (or "all").
                  Default: auto-detect what's present in this directory.
  --dry-run       Show what would be written, change nothing.
  --force         Overwrite an existing perf-audit block in AGENTS.md.
  -h, --help      This help.

Installs a performance & reliability audit toolkit adapted to your AI coding agent.
Claude Code gets the full multi-agent plugin; other hosts get a guided ruleset +
reference taxonomies + profiler scripts.`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.cmd === 'help') return help();
  if (args.cmd === 'version') return log(VERSION);

  const cwd = process.cwd();
  let hosts = args.hosts;
  if (hosts && hosts.includes('all')) hosts = ALL_HOSTS.slice();

  let autodetected = false;
  if (!hosts || hosts.length === 0) {
    hosts = detectHosts(cwd);
    autodetected = true;
    if (hosts.length === 0) {
      hosts = ['generic'];
      log('No agent detected (.claude/.cursor/.windsurf/AGENTS.md). Defaulting to generic (AGENTS.md).');
      log('Force specific hosts with:  --host claude,cursor,windsurf,generic\n');
    }
  }

  const invalid = hosts.filter((h) => !ALL_HOSTS.includes(h));
  if (invalid.length) { log(`Unknown host(s): ${invalid.join(', ')}. Valid: ${ALL_HOSTS.join(', ')}, all.`); process.exit(1); }

  log(`perf-audit v${VERSION} — installing into: ${cwd}`);
  log(`${autodetected ? 'Detected' : 'Selected'} host(s): ${hosts.join(', ')}${state.dryRun ? '  [dry-run]' : ''}\n`);

  for (const h of hosts) INSTALLERS[h](cwd);

  log(`\n${state.dryRun ? 'Would write' : 'Wrote'} ${state.wrote.length} file(s).`);
  if (!hosts.includes('claude')) {
    log('Restart / reindex your editor so it picks up the new rules.');
  }
  log('Docs: https://github.com/NarekManukyan/perf-audit');
}

try { main(); } catch (e) { log('perf-audit installer error: ' + (e && e.message ? e.message : e)); process.exit(1); }
