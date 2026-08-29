#!/usr/bin/env node
/*
 * Bump the perf-audit version in all three manifests at once, so they never drift.
 *
 *   node scripts/bump.js <new-version>     e.g. node scripts/bump.js 0.3.0
 *
 * Updates: package.json, perf-audit/.claude-plugin/plugin.json,
 *          .claude-plugin/marketplace.json (metadata + plugin entry).
 * Then reminds you to update CHANGELOG.md, commit, tag v<version>, and push the tag.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const v = process.argv[2];
if (!v || !/^\d+\.\d+\.\d+([-+].+)?$/.test(v)) {
  console.error('usage: node scripts/bump.js <semver>   e.g. 0.3.0');
  process.exit(1);
}
const ROOT = path.join(__dirname, '..');

function edit(rel, fn) {
  const p = path.join(ROOT, rel);
  const j = JSON.parse(fs.readFileSync(p, 'utf8'));
  fn(j);
  fs.writeFileSync(p, JSON.stringify(j, null, 2) + '\n');
  console.log('updated', rel);
}

edit('package.json', (j) => { j.version = v; });
edit('perf-audit/.claude-plugin/plugin.json', (j) => { j.version = v; });
edit('.claude-plugin/marketplace.json', (j) => {
  if (j.metadata) j.metadata.version = v;
  if (Array.isArray(j.plugins)) j.plugins.forEach((p) => { if ('version' in p) p.version = v; });
});

console.log(`\nversion set to ${v} in all manifests.`);
console.log('next:');
console.log(`  1. add a [${v}] section to CHANGELOG.md`);
console.log('  2. git commit -am "release: v' + v + '"');
console.log(`  3. git tag v${v} && git push origin main --tags`);
console.log(`  4. gh release create v${v} --notes-from-tag  (or --notes "…")`);
