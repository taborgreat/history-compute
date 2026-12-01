/**
 * M3's Done-when list, headless:
 *  - A copy can be checked against its original letter by letter
 *  - Copy time per page shows on screen (the model gives it; the HUD shows it)
 * plus: the pace; slips of the real kinds at the sourced rate; the scripts;
 * the courier; the library; auto-carry (also mid-message); the mission.
 */
import { describe, expect, it } from 'vitest';
import { travelTime } from '../../core/carry';
import { days, formatDuration, hours, minutes, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { compareLetters } from './copy';
import station from './index';
import { RULE_PROLOGUE } from './missions';
import { LIBRARY, type CopyModel } from './model';
import { decodeScript, encodeScript, foldText } from './script';

/** John 1:1–3 in Latin. */
const JOHN =
  'In principio erat verbum et verbum erat apud deum et deus erat verbum. Hoc erat in principio apud deum. Omnia per ipsum facta sunt et sine ipso factum est nihil quod factum est.';
/** Three lines of 34 letters or fewer, the first two ending alike (…deum, …deum): an eye-skip waiting to happen. */
const ALIKE = 'In principio erat verbum apud deum et verbum erat in principio deum omnia per ipsum facta sunt et sine ipso factum est nihil.';

function ending(s: string): string {
  return s.replace(/[^A-Za-z]/g, '').slice(-2).toLowerCase();
}

/** The index of the word that starts line L. */
function wordIndexAt(m: CopyModel, pos: number): number {
  let n = -1;
  for (let i = 0; i <= pos; i++) if ((i === 0 || m.exemplar[i - 1] === ' ') && m.exemplar[i] !== ' ') n++;
  return n;
}

describe('M3 · a copy can be checked against its original letter by letter', () => {
  it('a misread letter, a doubled word, a dropped word and a skipped line: the check finds each, letter by letter, and they are put right', () => {
    // find a line that ends like the line before it, to force an eye-skip there
    const probe = mountHeadless(station, { version: 'v2', message: ALIKE });
    expect(probe.model.lines[0].text.trim()).toBe('In principio erat uerbum apud deum');
    const L = probe.model.lines.findIndex((l, i) => i > 0 && ending(l.text) === ending(probe.model.lines[i - 1].text));
    expect(L, 'the text has two lines that end alike').toBeGreaterThan(0);
    const skipWord = wordIndexAt(probe.model, probe.model.lines[L].start);
    const slips = [
      { word: 1, kind: 'misread' },
      { word: 3, kind: 'doubled' },
      { word: skipWord, kind: 'skipped' },
      { word: skipWord + 4, kind: 'dropped' },
    ];
    const b = mountHeadless(station, { version: 'v2', message: ALIKE, params: { slips, slipsPer100Words: 0, check: true } });
    const m = b.model;
    // copy it, but stop before the corrector puts anything right
    while (m.phase === 'copying') {
      m.writeOne();
      b.sim.runFor(sec(10));
    }
    expect(m.phase).toBe('copied');
    const made = m.sheet.slips();
    expect(made.byKind).toEqual({ misread: 1, doubled: 1, skipped: 1, dropped: 1 });
    expect(m.copyText()).not.toBe(m.exemplar);
    // the skipped line is exactly the line between two that end alike
    const om = m.sheet.omissions.find((o) => o.slip === 'skipped')!;
    expect(om.text).toBe(m.lines[L].text);
    // the check, letter by letter
    expect(m.check()).toBe(true);
    b.sim.runUntilTrue(() => m.phase === 'checked', { maxTime: hours(2) });
    const found = m.found!;
    expect(found.map((d) => d.kind).sort()).toEqual(['del', 'del', 'ins', 'sub']);
    const sub = found.find((d) => d.kind === 'sub')!;
    expect(sub.want.length).toBe(1);
    expect(sub.got).not.toBe(sub.want);
    const ins = found.find((d) => d.kind === 'ins')!;
    expect(ins.got.trim()).toBe(m.exemplar.split(' ')[3]);
    expect(found.filter((d) => d.kind === 'del').map((d) => d.want.trim())).toContain(om.text.trim());
    // checking took the corrector's time, letter by letter
    expect(m.stats().checkTime!).toBeGreaterThan(sec(1.5) * Array.from(m.exemplar).filter((c) => c !== ' ').length * 0.9);
    // put right: the copy now reads letter for letter as the exemplar
    expect(m.correct()).toBe(true);
    b.sim.runUntilTrue(() => m.phase === 'corrected', { maxTime: hours(2) });
    expect(m.copyText()).toBe(m.exemplar);
    expect(m.sheet.slips().open).toBe(0);
    expect(compareLetters(m.exemplar, m.copyText())).toEqual([]);
  });

  it('the comparison itself: letter-level runs for a misread, an extra word and a missing one', () => {
    expect(compareLetters('et inclina aurem', 'et incltna aurem')).toEqual([{ kind: 'sub', a: 7, b: 7, want: 'i', got: 't' }]);
    const ins = compareLetters('ad te ergo nunc', 'ad te te ergo nunc');
    expect(ins.length).toBe(1);
    expect(ins[0].kind).toBe('ins');
    expect(ins[0].got.trim()).toBe('te');
    const del = compareLetters('a quo per inoboedientiae', 'a quo inoboedientiae');
    expect(del.length).toBe(1);
    expect(del[0].kind).toBe('del');
    expect(del[0].want.trim()).toBe('per');
    expect(compareLetters('same', 'same')).toEqual([]);
  });
});

describe('M3 · copy time per page shows on screen', () => {
  it('a full page is 30 lines of 34 letters at 750 letters an hour: 1 h 21 min, in the state and the stats', () => {
    const b = mountHeadless(station, { version: 'v2', message: 'x' });
    const s = b.model.stats();
    expect(s.perPage).toBe((30 * 34 * 3.6e9) / 750);
    expect(formatDuration(s.perPage)).toBe('1 h 21 min');
    expect(b.model.state()['copy time per page']).toBe('82 min');
    const v1 = mountHeadless(station, { version: 'v1', message: 'x' });
    expect(v1.model.stats().perPage).toBe((18 * 22 * 3 * 3.6e9) / 750);
  });

  it('copying takes the scribe’s time: about 4.8 seconds a letter', () => {
    const b = mountHeadless(station, { version: 'v2', message: 'Meet me at noon.', params: { slipsPer100Words: 0, check: false } });
    const m = b.model;
    m.hold(true);
    b.sim.runUntilTrue(() => m.phase === 'copied', { maxTime: hours(1) });
    expect(m.copyText()).toBe('Meet me at noon.');
    expect(m.stats().copyTime!).toBeCloseTo(16 * 4.8e6, -5);
  });
});

describe('M3 · slips at the sourced rate, of the real kinds', () => {
  it('at Royse’s highest rate (7.9 per 100 words), about that many slips over two thousand words; omissions most common', () => {
    const words = Array.from({ length: 2000 }, (_, i) => ['et', 'in', 'verbum', 'deum', 'erat', 'principio', 'apud', 'factum', 'est', 'nihil'][i % 10]).join(' ');
    const b = mountHeadless(station, { version: 'v2', message: words, params: { slipsPer100Words: 7.9, check: false }, seed: 7 });
    b.model.doAll();
    b.sim.runUntilTrue(() => b.model.phase !== 'copying', { maxTime: days(30), maxEvents: 3_000_000 });
    const s = b.model.sheet.slips();
    expect(s.made).toBeGreaterThan(120);
    expect(s.made).toBeLessThan(200);
    expect(s.byKind.dropped + s.byKind.skipped).toBeGreaterThan(s.byKind.doubled);
    expect(s.byKind.misread).toBeGreaterThan(20);
  });

  it('the most careful copyist (2.22 per 1,000 words) seldom slips over a page', () => {
    const b = mountHeadless(station, { version: 'v2', message: RULE_PROLOGUE, params: { check: false } });
    expect(b.model.config.slipsPer100Words).toBeCloseTo(0.222, 3);
    b.model.doAll();
    b.sim.runToIdle();
    expect(b.model.sheet.slips().made).toBeLessThanOrEqual(2);
  });
});

describe('M3 · the scripts', () => {
  it('v1: Roman book capitals, no J, U or W, the words run together on the page; the reader finds the words', () => {
    expect(foldText('Write back soon, Julia!', 'capitals').out).toBe('VVRITE BACK SOON IVLIA');
    const units = encodeScript('Meet me at noon.', 'capitals');
    expect(units.filter((u) => u.kind === 'gap').every((u) => u.code === '')).toBe(true);
    expect(decodeScript(units)).toBe('MEET ME AT NOON');
    expect(decodeScript(encodeScript('MEET ME AT NOON', 'capitals'))).toBe('MEET ME AT NOON');
    expect(foldText('In 1066', 'capitals').out).toBe('IN MLXVI');
  });

  it('v2: Carolingian minuscule: spaces, a point, no j or w, u for v', () => {
    expect(foldText('Write back soon, Julia!', 'minuscule').out).toBe('VVrite back soon, Iulia.');
    expect(foldText('vero regi', 'minuscule').out).toBe('uero regi');
    expect(decodeScript(encodeScript('Meet me at noon.', 'minuscule'))).toBe('Meet me at noon.');
  });
});

describe('M3 · the courier and the library', () => {
  it('auto-carry: copied, checked, folded, carried 40 km to St. Gall on foot, and read there as the exemplar', () => {
    const b = mountHeadless(station, { version: 'v2', message: 'Arrived safely. Write back soon.' });
    b.model.adapter.carry!();
    b.sim.runToIdle();
    const m = b.model;
    expect(m.journey!.arrivesAt - m.journey!.departsAt).toBe(travelTime(40, 'foot'));
    expect(m.readAtFarEnd).toBe('Arriued safely. VVrite back soon.');
    expect(b.message.received).toBe('Arriued safely. VVrite back soon.');
    const steps = b.message.trail.filter((t) => t.station === 'm3');
    for (const s of ['encode', 'send', 'carry', 'route', 'hold', 'deliver', 'decode', 'understand']) expect(steps.map((t) => t.step)).toContain(s);
    expect(steps.every((t) => t.by === 'person')).toBe(true);
  });

  it('v1 sends it unchecked: whatever slips the copyist made reach Ostia', () => {
    const b = mountHeadless(station, { version: 'v1', message: JOHN, params: { slipsPer100Words: 7.9 }, seed: 3 });
    b.model.adapter.carry!();
    b.sim.runToIdle();
    const m = b.model;
    expect(m.route.to).toBe('Ostia');
    expect(m.found).toBeNull();
    expect(m.readAtFarEnd).toBe(decodeScript(encodeScript(m.copyText(), 'capitals')));
    if (m.sheet.slips().made) expect(m.readAtFarEnd).not.toBe(decodeScript(encodeScript(m.exemplar, 'capitals')));
  });

  it('picks up mid-message and copies only what is left', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const a = mountHeadless(station, { version: 'v2', thread, params: { slipsPer100Words: 0 } });
    a.model.adapter.carry!({ maxChars: 9 });
    a.sim.runToIdle();
    expect(thread.current!.sent).toBe(9);
    expect(thread.current!.received).toBe('VVHAT HATH');
    const b = mountHeadless(station, { version: 'v2', thread, params: { slipsPer100Words: 0 } });
    expect(b.courier.peek()).toBe(' ');
    b.model.adapter.carry!();
    b.sim.runToIdle();
    expect(thread.current!.sent).toBe(21);
    expect(thread.current!.received).toBe('VVHAT HATH GOD VVROVGHT'); // capital U is written V
  });

  it('the library grows only as fast as hands copy: three monks, 0.84 leaves a day each, a 200-leaf volume every 79 days', () => {
    const b = mountHeadless(station, { version: 'v2', message: 'x' });
    const lib = b.model.library;
    const v0 = lib(0).volumes;
    expect(lib(0).daysPerVolume).toBeCloseTo(200 / (3 * 0.84), 6);
    expect(lib(days(78)).volumes).toBe(v0);
    expect(lib(days(80)).volumes).toBe(v0 + 1);
    expect(lib(days(365)).volumes).toBe(v0 + Math.floor((365 * 3 * 0.84) / 200));
    expect(LIBRARY.v1.leavesPerDay).toBeGreaterThan(LIBRARY.v2.leavesPerDay);
  });
});

describe('M3 · mission', () => {
  it('a page of the Rule for St. Gall: copied, checked letter by letter, sent at Terce, read there without an error', () => {
    const b = mountHeadless(station, { version: 'v2' });
    const run = b.mission('page');
    expect(b.message.text).toBe(RULE_PROLOGUE);
    expect(b.model.courierLeavesAt).toBe(hours(2));
    b.model.doAll();
    b.sim.runToIdle();
    run.check();
    expect(run.state.goals).toEqual([true, true, true, true]);
    expect(b.model.journey!.departsAt).toBe(hours(2)); // he left at nine, with it
    const wall = run.wallText('');
    expect(wall).toMatch(/Your page is \d+ letters/);
    expect(wall).toMatch(/every copy can drift/);
  });

  it('too slow, and the courier leaves without it', () => {
    const b = mountHeadless(station, { version: 'v2' });
    const run = b.mission('page');
    b.model.configure({ lettersPerHour: 150 });
    b.model.doAll();
    b.sim.runUntil(hours(3));
    expect(b.model.phase === 'left without it' || b.model.journey === null).toBe(true);
    b.sim.runToIdle();
    run.check();
    expect(run.state.wallHit).toBe(true);
    expect(run.state.complete).toBe(false);
    expect(run.wallText('')).toMatch(/without your page/);
    void minutes;
  });
});
