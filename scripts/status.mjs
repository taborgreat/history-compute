#!/usr/bin/env node
/**
 * The state of the build, station by station: built or not, the conformance
 * check, and the station's own Done-when tests. For the lead and for Tabor.
 *
 *   node scripts/status.mjs           all stations
 *   node scripts/status.mjs --built   only built ones
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..').replace(/^[a-z]:/, (d) => d.toUpperCase()); // see scripts/test.mjs
const onlyBuilt = process.argv.includes('--built');
mkdirSync(resolve(root, 'shots'), { recursive: true });
const out = resolve(root, 'shots', 'vitest-status.json');

try {
  execFileSync(process.execPath, [resolve(root, 'node_modules/vitest/vitest.mjs'), 'run', 'src/stations', '--reporter=json', `--outputFile=${out}`], {
    cwd: root,
    stdio: 'ignore',
  });
} catch {
  /* failing tests still write the report */
}
if (!existsSync(out)) {
  console.error('vitest did not write a report');
  process.exit(1);
}
const report = JSON.parse(readFileSync(out, 'utf8'));

// station list in Learn (Reading) order, from the Reading's links
const reading = readFileSync(resolve(root, 'history-of-computing.md'), 'utf8');
const order = [];
for (const m of reading.matchAll(/\(bench:([a-z0-9]+)(?:@v\d+)?\)/g)) if (!order.includes(m[1])) order.push(m[1]);

const rows = new Map(order.map((id) => [id, { id, built: existsSync(resolve(root, 'src/stations', id, 'index.ts')), conf: [0, 0], own: [0, 0], fails: [] }]));
for (const file of report.testResults ?? []) {
  const rel = file.name.replace(/\\/g, '/');
  const ownId = /src\/stations\/([^/]+)\//.exec(rel)?.[1];
  for (const t of file.assertionResults ?? []) {
    if (t.status !== 'passed' && t.status !== 'failed') continue; // skipped checks (side stations) count neither way
    const ok = t.status === 'passed';
    let id = null;
    let kind = 'own';
    if (rel.endsWith('conformance.test.ts')) {
      id = t.ancestorTitles?.[1] ?? null;
      kind = 'conf';
    } else if (rel.endsWith('e2e-message.test.ts')) {
      continue;
    } else id = ownId;
    const row = id && rows.get(id);
    if (!row) continue;
    row[kind][ok ? 0 : 1]++;
    if (!ok) row.fails.push(`${kind === 'conf' ? 'conformance: ' : ''}${t.title}`);
  }
}

const e2e = (report.testResults ?? []).find((f) => f.name.replace(/\\/g, '/').endsWith('e2e-message.test.ts'));
const e2eTest = e2e?.assertionResults?.[0];

let built = 0;
let green = 0;
const pad = (s, n) => String(s).padEnd(n);
console.log(`${pad('station', 8)} ${pad('built', 6)} ${pad('conformance', 12)} ${pad('Done-when tests', 16)} problems`);
for (const r of rows.values()) {
  if (r.built) built++;
  const confOk = r.conf[1] === 0 && r.conf[0] > 0;
  const ownOk = r.own[1] === 0 && r.own[0] > 0;
  if (r.built && confOk && ownOk) green++;
  if (onlyBuilt && !r.built) continue;
  const conf = r.built ? (r.conf[0] + r.conf[1] ? `${confOk ? 'pass' : 'FAIL'} ${r.conf[0]}/${r.conf[0] + r.conf[1]}` : '—') : '';
  const own = r.built ? (r.own[0] + r.own[1] ? `${ownOk ? 'pass' : 'FAIL'} ${r.own[0]}/${r.own[0] + r.own[1]}` : 'none yet') : '';
  console.log(`${pad(r.id, 8)} ${pad(r.built ? 'yes' : '·', 6)} ${pad(conf, 12)} ${pad(own, 16)} ${r.fails.slice(0, 2).join('; ')}`);
}
console.log(`\n${built} of ${rows.size} stations built; ${green} built with conformance and their own tests all passing.`);
if (e2eTest) console.log(`End-to-end message: ${e2eTest.status === 'passed' ? 'pass' : 'FAIL'} — ${e2eTest.title}`);
