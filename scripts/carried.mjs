#!/usr/bin/env node
/**
 * Carried parts (spec 1.3, Part 6: "every carried part is the same object
 * wherever it appears"). For every carried part in the registry, at the
 * station where it is born and every station it shows up at again: is it
 * tagged there, so the Inside lens shows its card? A tag counts if the
 * station's own code, or any part or system it imports (followed through
 * relative imports), calls `stage.tagPart(…, '<id>' …)`, or tags a model's
 * `partId` where that model says `partId = '<id>'`.
 *
 *   node scripts/carried.mjs            a table; exit 1 if a built station misses one
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');

// --- the carried parts ------------------------------------------------------------------------
const parts = new Map();
const grab = (text) => {
  const re = /id:\s*'([^']+)'[\s\S]*?bornAt:\s*'([^']*)'[\s\S]*?showsUpAt:\s*\[([^\]]*)\][\s\S]*?carried:\s*(true|false)/g;
  for (const m of text.matchAll(re)) {
    if (m[4] !== 'true' || m[1] === 'message' || parts.has(m[1])) continue;
    parts.set(m[1], { id: m[1], bornAt: m[2], showsUpAt: [...m[3].matchAll(/'([^']+)'/g)].map((x) => x[1]) });
  }
};
grab(readFileSync(join(src, 'parts/registry.ts'), 'utf8'));
for (const d of readdirSync(join(src, 'parts'))) {
  const f = join(src, 'parts', d, 'spec.ts');
  if (existsSync(f)) grab(readFileSync(f, 'utf8'));
}

// --- what a station reaches ---------------------------------------------------------------------
const cache = new Map();
const read = (f) => {
  if (!cache.has(f)) cache.set(f, readFileSync(f, 'utf8'));
  return cache.get(f);
};
function resolveImport(from, spec) {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(from), spec);
  for (const c of [base, `${base}.ts`, join(base, 'index.ts')]) if (existsSync(c) && statSync(c).isFile() && c.endsWith('.ts')) return c;
  return null;
}
function reach(dir) {
  const seen = new Set();
  const stack = readdirSync(dir)
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .map((f) => join(dir, f));
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    for (const m of read(f).matchAll(/(?:from\s+|import\(\s*)['"]([^'"]+)['"]/g)) {
      const r = resolveImport(f, m[1]);
      if (r && !r.endsWith('.test.ts') && !seen.has(r)) stack.push(r);
    }
  }
  return seen;
}
function taggedIn(files) {
  const ids = new Set();
  let viaPartId = false;
  const partIds = new Set();
  for (const f of files) {
    const t = read(f);
    for (const m of t.matchAll(/tagPart\(\s*[^,]+,\s*(?:[^,'"`]*\?\?\s*)?['"`]([\w-]+)['"`]/g)) ids.add(m[1]);
    if (/tagPart\(\s*[^,]+,\s*[\w.]+\.partId\b/.test(t)) viaPartId = true;
    for (const m of t.matchAll(/partId\s*=\s*['"`]([\w-]+)['"`]/g)) partIds.add(m[1]);
  }
  if (viaPartId) for (const id of partIds) ids.add(id);
  return ids;
}

// --- the table ------------------------------------------------------------------------------------
let missing = 0;
const rows = [];
for (const p of parts.values()) {
  const cells = [];
  for (const [i, s] of [p.bornAt, ...p.showsUpAt].entries()) {
    const dir = join(src, 'stations', s);
    const role = i === 0 ? 'born' : 'again';
    if (!existsSync(join(dir, 'index.ts'))) {
      cells.push(`${s}(${role}) ·`);
      continue;
    }
    const ok = taggedIn(reach(dir)).has(p.id);
    if (!ok) missing++;
    cells.push(`${s}(${role}) ${ok ? '✓' : '✗ NOT TAGGED'}`);
  }
  rows.push(`${p.id.padEnd(20)} ${cells.join('   ')}`);
}
console.log(rows.join('\n'));
console.log(`\n${parts.size} carried parts; ${missing ? `${missing} place(s) where a built station does not tag its carried part` : 'every built station tags the carried parts it should'} (· = not built yet)`);
process.exit(missing ? 1 : 0);
