#!/usr/bin/env node
/**
 * Gate 1 (spec 7.4), checked in a real browser:
 *  1. an empty Bench opens from a Reading link, and Back returns to the same paragraph
 *  2. a test message moves through all ten steps with the dummy adapter (dev bench _test)
 *  3. a dummy mission completes in Learn mode
 * Exit code 0 when every check passes.
 */
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const root = resolve(import.meta.dirname, '..');
// Its own dependency cache: several agents take screenshots at once, and a shared
// cache being re-optimized under another server gives 504 'Outdated Optimize Dep'.
const cacheDir = resolve(root, 'node_modules/.vite-shots', String(process.pid));
const server = await createServer({ root, cacheDir, logLevel: 'error', server: { port: 0, hmr: false, watch: null } });
await server.listen();
const base = `http://localhost:${server.httpServer.address().port}/`;
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('GL Driver') && errors.push(m.text()));

  // 1. Reading link → Bench → Back
  await page.goto(base + '#/read');
  await page.evaluate(() => localStorage.clear());
  await page.goto(base + '#/read');
  await page.waitForSelector('a.bench-link');
  const link = page.locator('a.bench-link[href="#/bench/a4"]').first();
  await link.scrollIntoViewIfNeeded();
  const paraId = await link.evaluate((a) => a.closest('p').id);
  await link.click();
  await page.waitForSelector('.bench .five-strip', { timeout: 15000 });
  check('a Reading link opens its Bench', page.url().includes('#/bench/a4'));
  const title = await page.textContent('.bench-title');
  check('the Bench shows the station title from the spec', /Baudot/.test(title ?? ''), title ?? '');
  await page.goBack();
  await page.waitForSelector('article.reading');
  await page.waitForTimeout(400);
  const back = await page.evaluate((id) => {
    const el = document.getElementById(id);
    if (!el) return { ok: false, hash: location.hash };
    const r = el.getBoundingClientRect();
    return { ok: r.top >= 0 && r.bottom <= innerHeight, hash: location.hash };
  }, paraId);
  check('Back returns to the same paragraph', back.ok && back.hash.includes(paraId), back.hash);

  // 2. the dummy adapter carries a message through all ten steps
  await page.goto(base + '#/bench/_test');
  await page.waitForSelector('.hud-panel .btn.primary', { timeout: 15000 });
  await page.click('.seg-group.tb-speeds .seg:text-is("10×")');
  await page.click('.hud-panel .btn.primary');
  // wait on the condition itself: headless software rendering runs few frames a second
  const tenSteps = () => {
    const t = JSON.parse(localStorage.getItem('bench.thread.v1') ?? '{}');
    const orig = (t.messages ?? []).find((m) => m.trail?.some((e) => e.step === 'reply'));
    return orig ? [...new Set(orig.trail.map((e) => e.step))] : [];
  };
  await page.waitForFunction((fn) => new Function(`return (${fn})()`)().length === 10, tenSteps.toString(), { timeout: 30000 }).catch(() => null);
  const steps = await page.evaluate(tenSteps);
  check('a test message moves through all ten steps', steps.length === 10, steps.join(' → '));

  // 3. a dummy mission completes in Learn mode
  await page.evaluate(() => {
    localStorage.setItem('bench.mode', JSON.stringify('learn'));
    localStorage.removeItem('bench.thread.v1'); // a fresh message, so the mission starts from nothing
  });
  await page.goto(base + '#/bench/_test');
  await page.reload(); // the mode is read at startup
  await page.waitForSelector('.lm-card', { timeout: 15000 });
  await page.click('.seg-group.tb-speeds .seg:text-is("10×")');
  await page.keyboard.down('k');
  await page.waitForTimeout(400);
  await page.keyboard.up('k');
  await page.click('.hud-panel .btn.primary');
  await page.waitForSelector('.lm-wall', { timeout: 10000 }).catch(() => null);
  const wall = await page.$('.lm-wall');
  check('a dummy mission completes and shows its wall', !!wall);
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\nGate 1: ${failed} check(s) failed` : '\nGate 1: all checks pass');
process.exit(failed ? 1 : 0);
