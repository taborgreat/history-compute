#!/usr/bin/env node
/**
 * Open every Bench the Reading links to, every version, in a real browser, and
 * check what spec Part 6 asks of each: it opens without page errors, it has a
 * 3D view, all six lenses are there (Use, Inside, Wire, Code, Paper, Then; Code
 * may say the machine isn't programmable), and the five changing things
 * (input, computing, medium, storage, output) are shown.
 *
 *   node scripts/smoke.mjs                 every station and version (a few minutes)
 *   node scripts/smoke.mjs a2 h9           only these stations
 *   node scripts/smoke.mjs --wait 2500     ms to let each Bench run (default 1800)
 *
 * Exit 1 if any Bench fails. Uses the same server and browser setup as shot.mjs.
 */
import { readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
let wait = 1800;
const only = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--wait') wait = Number(args[++i]);
  else only.push(args[i].toLowerCase());
}

const root = resolve(import.meta.dirname, '..');
const reading = readFileSync(resolve(root, 'history-of-computing.md'), 'utf8');
// the stations whose spec section has the five-things table (N, shown not simulated, has none)
const spec = readFileSync(resolve(root, 'history-of-computing-sim.md'), 'utf8');
const hasFive = new Set();
for (const m of spec.matchAll(/^#{3,4} ([A-Z0-9]+b?) ·[^\n]*\n([\s\S]*?)(?=^#{2,4} |\n---\n)/gm))
  if (/\|\s*Input\s*\|\s*Computing\s*\|/.test(m[2])) hasFive.add(m[1].toLowerCase());
const routes = [];
for (const m of reading.matchAll(/\]\(bench:([a-z0-9_]+)(?:@(v\d+))?\)/g)) {
  const r = m[2] ? `bench/${m[1]}@${m[2]}` : `bench/${m[1]}`;
  if (!routes.includes(r) && (!only.length || only.includes(m[1]))) routes.push(r);
}

const cacheDir = resolve(root, 'node_modules/.vite-shots', String(process.pid));
const server = await createServer({ root, cacheDir, logLevel: 'error', server: { port: 0, strictPort: false, hmr: false, watch: null } });
await server.listen();
const base = `http://localhost:${server.httpServer.address().port}/`;

let browser;
for (const channel of ['chrome', 'msedge']) {
  try {
    browser = await chromium.launch({ channel, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    break;
  } catch (e) {
    if (channel === 'msedge') throw e;
  }
}

const LENSES = ['Use', 'Inside', 'Wire', 'Code', 'Paper', 'Then'];
const FIVE = ['input', 'computing', 'medium', 'storage', 'output'];
const failures = [];
try {
  // warm up once (Vite may optimize dependencies and reload the first page)
  const warm = await browser.newPage();
  await warm.goto(`${base}#/read`, { waitUntil: 'networkidle' }).catch(() => {});
  await warm.waitForTimeout(1500);
  await warm.close();

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let problems = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('GL Driver')) problems.push(`console.error: ${m.text()}`);
  });
  await page.goto(`${base}#/read`, { waitUntil: 'networkidle' });
  let n = 0;
  for (const route of routes) {
    n++;
    problems = [];
    // navigate inside the app, the way a Reading link does (so every Bench is also torn down by the next)
    await page.evaluate((r) => (location.hash = `#/${r}`), route);
    // wait until this Bench is really up (its chunk loaded, its stage built), then let it run a while
    await page
      .waitForFunction(
        (r) => {
          const id = r.replace(/^bench\//, '').split('@')[0].toUpperCase();
          const title = document.querySelector('header, .topbar, body')?.textContent ?? '';
          return !!document.querySelector('.stage canvas') && title.includes(id);
        },
        route,
        { timeout: 30000 },
      )
      .catch(() => {});
    await page.waitForTimeout(wait);
    const check = await page.evaluate(
      ({ lenses, five }) => {
        const text = document.body.innerText;
        const lower = text.toLowerCase();
        return {
          canvas: !!document.querySelector('.stage canvas'),
          lensesMissing: lenses.filter((l) => !new RegExp(`(^|\\n|\\s)${l}(\\s|$)`).test(text)),
          fiveMissing: five.filter((f) => !lower.includes(f)),
        };
      },
      { lenses: LENSES, five: FIVE },
    );
    const bad = [...problems];
    if (!check.canvas) bad.push('no 3D view');
    if (check.lensesMissing.length) bad.push(`lenses missing: ${check.lensesMissing.join(', ')}`);
    const id = route.replace(/^bench\//, '').split('@')[0];
    if (check.fiveMissing.length && hasFive.has(id)) bad.push(`five things missing: ${check.fiveMissing.join(', ')}`);
    console.log(`${String(n).padStart(3)}/${routes.length} ${route.padEnd(18)} ${bad.length ? 'FAIL  ' + bad.join(' · ') : 'ok'}`);
    if (bad.length) failures.push({ route, bad });
  }
  await page.close();
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
console.log(`\n${routes.length - failures.length} of ${routes.length} Benches open cleanly with all six lenses and the five things`);
process.exit(failures.length ? 1 : 0);
