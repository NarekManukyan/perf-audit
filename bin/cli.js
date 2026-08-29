#!/usr/bin/env node
/*
 * perf-audit installer.
 *
 *   npx github:NarekManukyan/perf-audit init [--host <list>] [--dry-run] [--force]
 *
 * Auto-detects the AI coding agent(s) present in the current directory and installs
 * the perf-audit toolkit adapted to each. Claude Code gets the full multi-agent plugin;
 * every other host gets a guided ruleset + reference taxonomies + profiler scripts (the
 * panel collapses to one sequential "panel of one"). No dependencies — Node built-ins only.
 *
 * Hosts (auto-detected by the files/dirs they use; force any with --host):
 *   claude    Claude Code            .claude/                         -> full plugin
 *   cursor    Cursor                 .cursor/                         -> .cursor/rules/*.mdc
 *   windsurf  Windsurf               .windsurf/                       -> .windsurf/rules/*.md
 *   copilot   GitHub Copilot         .github/copilot-instructions.md  -> managed block
 *   codex     Codex / AGENTS.md      AGENTS.md   (also Amp, OpenCode, Zed, Jules, Aider*) -> managed block
 *   gemini    Gemini CLI             GEMINI.md / .gemini/             -> managed block
 *   cline     Cline                  .clinerules (file or dir)        -> rule file or block
 *   roo       Roo Code               .roo/ / .roorules                -> .roo/rules/*.md or block
 *   kilo      Kilo Code              .kilocode/                       -> .kilocode/rules/*.md
 *   junie     JetBrains Junie        .junie/                          -> managed block
 *   continue  Continue               .continue/                       -> .continue/rules/*.md
 *   aider     Aider                  CONVENTIONS.md / .aider.conf.yml -> managed block
 * If nothing is detected, defaults to AGENTS.md (the cross-tool standard).
 */
'use strict';

const fs = require('fs');
const path = require('path');

const PKG_ROOT = path.join(__dirname, '..');
const PLUGIN = path.join(PKG_ROOT, 'perf-audit');
const REFS = path.join(PLUGIN, 'skills', 'perf-audit', 'references');
const VERSION = readJSON(path.join(PKG_ROOT, 'package.json')).version || '0.0.0';
const MARKER = 'perf-audit:managed-block';

// ---------- utilities ----------
function readJSON(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return {}; } }
function log(msg) { process.stdout.write(msg + '\n'); }
function exists(p) { try { return fs.existsSync(p); } catch { return false; } }
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }
const state = { dryRun: false, force: false, wrote: [] };

function ensureDir(dir) { if (!state.dryRun) fs.mkdirSync(dir, { recursive: true }); }
function writeFile(dest, content, { exec = false } = {}) {
  state.wrote.push(dest);
  if (state.dryRun) return;
  ensureDir(path.dirname(dest));
  fs.writeFileSync(dest, content);
  if (exec) { try { fs.chmodSync(dest, 0o755); } catch { /* ignore */ } }
}
function copyFile(src, dest) {
  writeFile(dest, fs.readFileSync(src), { exec: /\.(sh|js)$/.test(src) });
}
function copyTree(srcDir, destDir) {
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, entry.name);
    const d = path.join(destDir, entry.name);
    if (entry.isDirectory()) copyTree(s, d); else copyFile(s, d);
  }
}

// ---------- portable knowledge (everything but the full Claude plugin) ----------
function installPortableAssets(cwd) {
  const base = path.join(cwd, '.perf-audit');
  copyTree(REFS, path.join(base, 'references'));
  for (const arm of ['mobile-perf-monitor', 'backend-perf-profiler', 'frontend-perf-profiler']) {
    const armSrc = path.join(PLUGIN, 'skills', arm);
    if (exists(armSrc)) copyTree(armSrc, path.join(base, 'profilers', arm));
  }
}

// Stamp the installed version so a bug report can name the exact build (no phone-home).
function stampVersion(cwd, keys) {
  let when = '';
  try { when = new Date().toISOString(); } catch { /* ignore */ }
  const stamp =
    `perf-audit ${VERSION}\n` +
    `repo: https://github.com/NarekManukyan/perf-audit\n` +
    `hosts: ${keys.join(', ')}\n` +
    (when ? `installed: ${when}\n` : '');
  writeFile(path.join(cwd, '.perf-audit', 'VERSION'), stamp);
}

function rulesetBody() {
  return `<!-- perf-audit v${VERSION} — github.com/NarekManukyan/perf-audit (version stamped in .perf-audit/VERSION) -->
# perf-audit — performance & reliability audit (panel of one)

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
  Android Perfetto).
- **backend** → \`backend-perf-profiler\` (stepped load with k6/autocannon + CPU flamegraph +
  RSS/pool-wait; scripts in its \`scripts/\`).
- **frontend** → \`frontend-perf-profiler\` (prod-build browser trace + heap-diff leak check).

Heat/battery is watts over time — flag the §E thermal suspects, never rank them from source;
the answer is an energy profile on a physical device.

## Tooling note
Search recipes in the taxonomies assume ripgrep; \`rg\` may be a wrapper that falls through to
BSD grep, or be intercepted by a shell proxy that returns empty. Prefer your editor's native
search; a failed/empty grep is NOT "nothing found" — confirm absence a second way.
`;
}

// ---------- install strategies ----------
function installClaudePlugin(cwd) {
  const dot = path.join(cwd, '.claude');
  copyTree(path.join(PLUGIN, 'agents'), path.join(dot, 'agents'));
  copyTree(path.join(PLUGIN, 'commands'), path.join(dot, 'commands'));
  copyTree(path.join(PLUGIN, 'skills'), path.join(dot, 'skills'));
  log('  claude    -> .claude/{agents,commands,skills}/  (full panel; /perf-audit available)');
  log('             (shared/versioned alternative: claude plugin marketplace add NarekManukyan/perf-audit)');
}

// Write a standalone rule file (with optional frontmatter) into a rules dir.
function ruleFileStrategy(dir, filename, frontmatter, label) {
  return function (cwd) {
    installPortableAssets(cwd);
    writeFile(path.join(cwd, dir, filename), (frontmatter || '') + rulesetBody());
    log(`  ${label}  -> ${dir}/${filename}  +  .perf-audit/{references,profilers}/`);
  };
}

// Insert an idempotent managed block into an existing/instruction file.
function blockStrategy(relpath, label) {
  return function (cwd) {
    installPortableAssets(cwd);
    const target = path.join(cwd, relpath);
    const block =
      `<!-- ${MARKER}:start v${VERSION} -->\n` +
      `## perf-audit (performance & reliability audits)\n\n` +
      `When asked to audit performance / find leaks / explain jank, slowness, heat, OOM, or harden\n` +
      `an endpoint against load, follow \`.perf-audit/references/severity.md\` and the matching stack\n` +
      `taxonomy (\`mobile-flutter.md\` / \`frontend-react.md\` / \`backend.md\` in that folder). Static\n` +
      `review finds suspects; confirm memory/CPU/thermal/load claims with the profiler scripts under\n` +
      `\`.perf-audit/profilers/\`. See that folder for the full operating guide.\n` +
      `<!-- ${MARKER}:end -->\n`;

    let existing = '';
    if (exists(target)) existing = fs.readFileSync(target, 'utf8');

    if (existing.includes(`${MARKER}:start`)) {
      if (!state.force) { log(`  ${label}  -> ${relpath} already has a perf-audit block (use --force to rewrite); assets refreshed`); return; }
      const re = new RegExp(`<!-- ${MARKER}:start[^>]*-->[\\s\\S]*?<!-- ${MARKER}:end -->\\n?`);
      writeFile(target, existing.replace(re, block));
    } else {
      const sep = existing ? (existing.endsWith('\n\n') ? '' : existing.endsWith('\n') ? '\n' : '\n\n') : '';
      writeFile(target, existing + sep + block);
    }
    log(`  ${label}  -> ${relpath} (perf-audit section)  +  .perf-audit/{references,profilers}/`);
  };
}

// Cline: .clinerules may be a directory (rule files) or a single file (block).
function installCline(cwd) {
  const p = path.join(cwd, '.clinerules');
  if (isDir(p)) return ruleFileStrategy('.clinerules', 'perf-audit.md', '', 'cline   ')(cwd);
  return blockStrategy('.clinerules', 'cline   ')(cwd);
}
// Roo: .roo/rules dir preferred, else .roorules file.
function installRoo(cwd) {
  if (isDir(path.join(cwd, '.roo'))) return ruleFileStrategy('.roo/rules', 'perf-audit.md', '', 'roo     ')(cwd);
  return blockStrategy('.roorules', 'roo     ')(cwd);
}

const CURSOR_FRONT =
  '---\ndescription: perf-audit — performance & reliability audit method (memory, CPU, jank, OOM, thermal, N+1, DoS)\nglobs: ["**/*"]\nalwaysApply: false\n---\n\n';
const WINDSURF_FRONT =
  '---\ntrigger: model_decision\ndescription: perf-audit — performance & reliability audit method (memory, CPU, jank, OOM, thermal, N+1, DoS)\n---\n\n';

// ---------- host registry ----------
const HOSTS = [
  { key: 'claude',   aliases: [],                              label: 'claude  ', detect: (c) => exists(path.join(c, '.claude')),                          install: installClaudePlugin },
  { key: 'cursor',   aliases: [],                              label: 'cursor  ', detect: (c) => exists(path.join(c, '.cursor')),                           install: ruleFileStrategy('.cursor/rules', 'perf-audit.mdc', CURSOR_FRONT, 'cursor  ') },
  { key: 'windsurf', aliases: [],                              label: 'windsurf', detect: (c) => exists(path.join(c, '.windsurf')),                         install: ruleFileStrategy('.windsurf/rules', 'perf-audit.md', WINDSURF_FRONT, 'windsurf') },
  { key: 'copilot',  aliases: ['githubcopilot'],               label: 'copilot ', detect: (c) => exists(path.join(c, '.github', 'copilot-instructions.md')), install: blockStrategy('.github/copilot-instructions.md', 'copilot ') },
  { key: 'codex',    aliases: ['agents', 'amp', 'opencode', 'zed', 'jules'], label: 'codex   ', detect: (c) => exists(path.join(c, 'AGENTS.md')),           install: blockStrategy('AGENTS.md', 'codex   ') },
  { key: 'gemini',   aliases: ['geminicli'],                   label: 'gemini  ', detect: (c) => exists(path.join(c, 'GEMINI.md')) || exists(path.join(c, '.gemini')), install: blockStrategy('GEMINI.md', 'gemini  ') },
  { key: 'cline',    aliases: [],                              label: 'cline   ', detect: (c) => exists(path.join(c, '.clinerules')),                       install: installCline },
  { key: 'roo',      aliases: ['roocode'],                     label: 'roo     ', detect: (c) => exists(path.join(c, '.roo')) || exists(path.join(c, '.roorules')), install: installRoo },
  { key: 'kilo',     aliases: ['kilocode'],                    label: 'kilo    ', detect: (c) => exists(path.join(c, '.kilocode')),                         install: ruleFileStrategy('.kilocode/rules', 'perf-audit.md', '', 'kilo    ') },
  { key: 'junie',    aliases: [],                              label: 'junie   ', detect: (c) => exists(path.join(c, '.junie')),                            install: blockStrategy('.junie/guidelines.md', 'junie   ') },
  { key: 'continue', aliases: [],                              label: 'continue', detect: (c) => exists(path.join(c, '.continue')),                         install: ruleFileStrategy('.continue/rules', 'perf-audit.md', '', 'continue') },
  { key: 'aider',    aliases: [],                              label: 'aider   ', detect: (c) => exists(path.join(c, 'CONVENTIONS.md')) || exists(path.join(c, '.aider.conf.yml')), install: blockStrategy('CONVENTIONS.md', 'aider   ') },
];
const DEFAULT_HOST = 'codex'; // AGENTS.md — the cross-tool standard
const ALL_PRIMARY = ['claude', 'cursor', 'windsurf', 'codex']; // what `--host all` installs

function resolveKey(name) {
  const n = name.toLowerCase();
  const hit = HOSTS.find((h) => h.key === n || h.aliases.includes(n));
  return hit ? hit.key : null;
}
function hostByKey(k) { return HOSTS.find((h) => h.key === k); }

// ---------- cli ----------
function parseArgs(argv) {
  const out = { cmd: 'init', hosts: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === 'init') out.cmd = 'init';
    else if (a === 'help' || a === '--help' || a === '-h') out.cmd = 'help';
    else if (a === '--version' || a === '-v') out.cmd = 'version';
    else if (a === '--dry-run') state.dryRun = true;
    else if (a === '--force') state.force = true;
    else if (a === '--host' || a === '--hosts') out.hosts = splitList(argv[++i]);
    else if (a.startsWith('--host=')) out.hosts = splitList(a.slice(7));
  }
  return out;
}
function splitList(s) { return (s || '').split(',').map((x) => x.trim()).filter(Boolean); }

function help() {
  log(`perf-audit installer v${VERSION}

Usage:
  npx github:NarekManukyan/perf-audit init [options]

Options:
  --host <list>   Comma-separated host keys, or "all" (${ALL_PRIMARY.join(', ')}).
                  Keys: ${HOSTS.map((h) => h.key).join(', ')}.
                  Default: auto-detect what's present; fall back to AGENTS.md.
  --dry-run       Show what would be written, change nothing.
  --force         Rewrite an existing perf-audit block in an instruction file.
  -h, --help      This help.

Claude Code gets the full multi-agent plugin; every other host gets a guided ruleset +
reference taxonomies + profiler scripts under .perf-audit/.`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.cmd === 'help') return help();
  if (args.cmd === 'version') return log(VERSION);

  const cwd = process.cwd();
  let keys;
  let autodetected = false;

  if (args.hosts && args.hosts.length) {
    if (args.hosts.map((h) => h.toLowerCase()).includes('all')) {
      keys = ALL_PRIMARY.slice();
    } else {
      keys = [];
      const bad = [];
      for (const h of args.hosts) { const k = resolveKey(h); if (k) { if (!keys.includes(k)) keys.push(k); } else bad.push(h); }
      if (bad.length) { log(`Unknown host(s): ${bad.join(', ')}.\nValid: ${HOSTS.map((h) => h.key).join(', ')}, all.`); process.exit(1); }
    }
  } else {
    autodetected = true;
    keys = HOSTS.filter((h) => h.detect(cwd)).map((h) => h.key);
    if (keys.length === 0) {
      keys = [DEFAULT_HOST];
      log('No agent detected. Defaulting to AGENTS.md (the cross-tool standard — Codex, Amp, OpenCode, Zed, …).');
      log(`Force specific hosts with:  --host ${HOSTS.map((h) => h.key).join(',')}\n`);
    }
  }

  log(`perf-audit v${VERSION} — installing into: ${cwd}`);
  log(`${autodetected ? 'Detected' : 'Selected'} host(s): ${keys.join(', ')}${state.dryRun ? '  [dry-run]' : ''}\n`);
  for (const k of keys) hostByKey(k).install(cwd);
  stampVersion(cwd, keys);
  log(`\n${state.dryRun ? 'Would write' : 'Wrote'} ${state.wrote.length} file(s).  (perf-audit v${VERSION}, stamped in .perf-audit/VERSION)`);
  if (!keys.includes('claude')) log('Restart / reindex your editor so it picks up the new rules.');
  log('Docs: https://github.com/NarekManukyan/perf-audit');
}

try { main(); } catch (e) { log('perf-audit installer error: ' + (e && e.message ? e.message : e)); process.exit(1); }
