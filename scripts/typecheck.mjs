#!/usr/bin/env node
/**
 * Typecheck the whole project, but report (and fail on) only the errors in the
 * paths you name, so another agent's half-written file doesn't hide yours.
 *
 *   node scripts/typecheck.mjs src/stations/m4 src/parts/abacus
 *   node scripts/typecheck.mjs            (everything)
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..').replace(/^[a-z]:/, (d) => d.toUpperCase());
const scopes = process.argv.slice(2).map((p) => p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/$/, ''));
const r = spawnSync(process.execPath, [resolve(root, 'node_modules/typescript/bin/tsc'), '--noEmit', '-p', '.'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;

// tsc prints "path(line,col): error TS…" then indented continuation lines
const errors = [];
let cur = null;
for (const line of out.split(/\r?\n/)) {
  const m = /^(\S.*?)\(\d+,\d+\): error /.exec(line);
  if (m) {
    cur = { file: m[1].replace(/\\/g, '/'), lines: [line] };
    errors.push(cur);
  } else if (cur && line.startsWith(' ')) cur.lines.push(line);
  else cur = null;
}
const mine = scopes.length ? errors.filter((e) => scopes.some((s) => e.file === s || e.file.startsWith(s + '/'))) : errors;
const others = errors.length - mine.length;
for (const e of mine) console.log(e.lines.join('\n'));
const files = new Set(mine.map((e) => e.file)).size;
console.log(
  mine.length
    ? `\n${mine.length} error(s) in ${files} file(s)${scopes.length ? ' in your paths' : ''}.`
    : `No type errors${scopes.length ? ' in ' + scopes.join(', ') : ''}.`,
  others ? `(${others} more elsewhere, in files you didn't name.)` : '',
);
process.exit(mine.length ? 1 : 0);
