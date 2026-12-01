/**
 * A4's Done-when list, headless:
 *  - each character is exactly 5 units on the wire, and decodes right
 *  - 4 operators share one line in turn, and each message arrives whole
 *  - drift between the distributors scrambles the output in a way you can see
 * plus: the adapter round-trips text through the real code; auto-carry picks
 * up mid-message; a chord counts only if held through the cadence; the
 * corrector holds a fast distributor in step; the mission completes; and the
 * checks of src/stations/conformance.test.ts, for this station.
 */
import { describe, expect, it } from 'vitest';
import { baudotChord, decodeBaudot, encodeBaudot } from '../../codes';
import { STEPS } from '../../contracts/thread';
import { days, ms, sec, type Time } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { station as metaOf } from '../catalog';
import { cadenceSegment, NOMINAL_RPM, SECTOR_COLORS, SEGMENTS, TRAFFIC, UNITS, unitsOf } from './common';
import station from './index';
import { printedForm, YOUR_TELEGRAM } from './missions';
import { STEP_LIMIT, type BaudotModel } from './model';

const TEXT = 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG 1877';

function mount(message: string, params: Record<string, unknown> = {}, thread?: ThreadStore) {
  const b = mountHeadless(station, { message, params, thread });
  return { ...b, m: b.model as BaudotModel };
}

/** Run until `pred`, at most `limit` of sim time. */
function runUntil(b: ReturnType<typeof mount>, pred: () => boolean, limit: Time) {
  return b.sim.runUntilTrue(pred, { maxTime: b.sim.now + limit, maxEvents: 3_000_000 });
}

describe('A4 · each character is exactly 5 units on the wire, and decodes right', () => {
  it('your clerk sends a pangram: one chord a turn, five units each, printed right at Bordeaux', { timeout: 20_000 }, () => {
    const b = mount(TEXT, { others: 0 });
    b.m.adapter.carry!();
    expect(runUntil(b, () => b.m.delivery.phase === 'printing' || b.m.delivery.phase === 'gumming', sec(60))).toBe(true);
    b.sim.runFor(sec(2));
    expect(b.message.received).toBe(decodeBaudot(encodeBaudot(TEXT)));
    // the chords that went out are the code library's five-unit codes, one for one
    expect(b.m.forms[0].codes).toEqual(encodeBaudot(TEXT).map((u) => u.code));

    // on the wire: every character mark spans exactly five unit marks, each one segment long
    const line = b.wire.tracks.find((t) => t.def.id === 'line')!;
    const chars = line.marks.filter((mk) => mk.layer === 1 && mk.color === SECTOR_COLORS[0]);
    const unitsMarks = line.marks.filter((mk) => mk.layer === 0 && mk.color === SECTOR_COLORS[0]);
    expect(chars.length).toBe(encodeBaudot(TEXT).length);
    const seg = (60e6 / NOMINAL_RPM) / SEGMENTS;
    for (const c of chars) {
      const inside = unitsMarks.filter((u) => u.t0 >= c.t0 - 1 && u.t1 <= c.t1 + 1);
      expect(inside.map((u) => u.text)).toEqual(['I', 'II', 'III', 'IV', 'V']);
      for (const u of inside) expect(u.t1 - u.t0).toBeCloseTo(seg, 0);
      expect(c.t1 - c.t0).toBeCloseTo(5 * seg, 0);
    }
  });

  it('each unit is a current of one sign or the other: +15 mA for a key down, −15 mA at rest', () => {
    const b = mount('E', { others: 0 });
    b.m.adapter.carry!();
    const seen: { unit: number; mA: number }[] = [];
    const off = b.m.line.on(() => {
      // read the current a moment into each unit
      b.sim.after(ms(2), () => seen.push({ unit: b.m.line.value, mA: b.m.lineCurrent.value * 1000 }));
    });
    runUntil(b, () => b.m.forms[0].finishedAt !== null, sec(5));
    off();
    const plus = seen.filter((s) => s.unit > 0);
    const minus = seen.filter((s) => s.unit < 0);
    expect(plus.length).toBeGreaterThan(0);
    for (const s of plus) expect(s.mA).toBeCloseTo(15, 0);
    for (const s of minus) expect(s.mA).toBeCloseTo(-15, 0);
    // 'E' is key II alone: 01000
    expect(baudotChord('E')!.keys).toEqual(['II']);
    expect(b.m.forms[0].codes).toEqual(['01000']);
  });
});

describe('A4 · 4 operators share one line in turn, and each message arrives whole', () => {
  it('four clerks send at once; each sector gets its own slot every turn; every telegram prints whole', { timeout: 20_000 }, () => {
    const b = mount(YOUR_TELEGRAM);
    b.m.adapter.carry!();
    expect(runUntil(b, () => b.m.firstRound.every((x) => x !== null), sec(90))).toBe(true);
    b.sim.runFor(sec(2));
    const r = b.m.firstRound.map((x) => x!);
    // they overlapped: all four were sending at the same time, on one wire
    const latestStart = Math.max(...r.map((x) => x.start));
    const earliestEnd = Math.min(...r.map((x) => x.end));
    expect(latestStart).toBeLessThan(earliestEnd);
    // in the same minute
    expect(Math.max(...r.map((x) => x.end)) - Math.min(...r.map((x) => x.start))).toBeLessThan(60e6);
    // each prints whole on its own printer
    expect(b.message.received).toBe(printedForm(YOUR_TELEGRAM));
    for (let s = 1; s < 4; s++) expect(b.m.receivers[s].printed.startsWith(printedForm(TRAFFIC[s - 1][0]))).toBe(true);
    expect(b.m.garbled).toBe(0);
    expect(b.m.misrouted).toBe(0);

    // in turn: in one turn of the Paper sheet, segments 1–20 belong to clerks 1, 2, 3, 4, five each, then correction
    const rows = b.paper.rows;
    const busyTurn = rows.find((row) => row.cells.seg === '1' && rows.some((q) => q.cells.turn === row.cells.turn && q.cells.who === 'clerk 4' && q.cells.sent === '+'));
    expect(busyTurn).toBeDefined();
    const turnRows = rows.filter((q) => q.cells.turn === busyTurn!.cells.turn).sort((x, y) => +x.cells.seg - +y.cells.seg);
    expect(turnRows.map((q) => q.cells.who)).toEqual([
      ...Array(5).fill('clerk 1'),
      ...Array(5).fill('clerk 2'),
      ...Array(5).fill('clerk 3'),
      ...Array(5).fill('clerk 4'),
      'spare',
      'spare',
      'correction',
      'correction',
    ]);
    // and each unit worked the matching magnet of the matching printer
    for (const q of turnRows.slice(0, 20)) {
      const s = Math.floor((+q.cells.seg - 1) / UNITS) + 1;
      expect(q.cells.lands.startsWith(`printer ${s} · ${q.cells.key}`)).toBe(true);
    }
  });

  it('one clerk alone uses one sector; the others stay silent (keys at rest, nothing printed)', () => {
    const b = mount('SOS', { others: 0 });
    b.m.adapter.carry!();
    runUntil(b, () => b.m.forms[0].finishedAt !== null, sec(10));
    b.sim.runFor(sec(2));
    expect(b.m.receivers[0].printed).toBe('SOS');
    for (let s = 1; s < 4; s++) expect(b.m.receivers[s].printed).toBe('');
  });
});

describe('A4 · drift between the distributors scrambles the output in a way you can see', () => {
  it('with the corrector working, a fast Bordeaux (181 against 180) stays in step for three minutes', { timeout: 20_000 }, () => {
    const b = mount('', { others: 0, rest: false });
    let worst = 0;
    for (let i = 0; i < 180; i++) {
      b.sim.runFor(sec(1));
      worst = Math.max(worst, Math.abs(b.m.lead()));
    }
    expect(worst).toBeLessThan(STEP_LIMIT);
    // about once in two turns (Hodge and D'Rozario)
    const turns = (180 * NOMINAL_RPM) / 60;
    expect(b.m.corrections / turns).toBeGreaterThan(0.4);
    expect(b.m.corrections / turns).toBeLessThan(0.6);
  });

  it('a slow Bordeaux (179) cannot be corrected: it slips behind, and every printer garbles', { timeout: 20_000 }, () => {
    const b = mount(YOUR_TELEGRAM, { farOffset: -1 });
    b.m.adapter.carry!();
    b.sim.runFor(sec(5));
    expect(b.m.lead()).toBeLessThan(-STEP_LIMIT);
    b.sim.runFor(sec(25));
    expect(b.m.garbled).toBeGreaterThan(20);
    expect(b.m.misrouted).toBeGreaterThan(20);
    for (let s = 1; s < 4; s++) expect(b.m.receivers[s].printed.startsWith(printedForm(TRAFFIC[s - 1][0]))).toBe(false);
    expect(b.message.received).not.toBe(printedForm(YOUR_TELEGRAM));
    // you can see it: the Wire lens marks what arrived wrong in red, and the strips carry wrong letters
    const relay = b.wire.tracks.find((t) => t.def.id === 'relay')!;
    expect(relay.marks.some((mk) => mk.color === '#ff5a5a')).toBe(true);
    expect(b.m.receivers.some((r) => r.tape.some((p) => !p.ok))).toBe(true);
  });

  it('with the corrector off (a loose roller), a fast Bordeaux runs ahead and garbles too, then comes round', { timeout: 20_000 }, () => {
    const b = mount(YOUR_TELEGRAM, { correction: false });
    b.m.adapter.carry!();
    b.sim.runFor(sec(10));
    expect(b.m.lead()).toBeGreaterThan(1);
    expect(b.m.garbled).toBeGreaterThan(10);
    // a whole turn ahead is in step again: 24 units at 1/180 of a turn a turn is about a minute
    const t0 = b.sim.now;
    runUntil(b, () => Math.abs(b.m.lead()) < 0.2, sec(70));
    expect((b.sim.now - t0) / 1e6).toBeGreaterThan(40);
  });

  it('the drift of the mission: once the governor sags below Paris, the units slide onto other printers', () => {
    const b = mount(YOUR_TELEGRAM);
    b.m.drift(6);
    b.m.adapter.carry!();
    runUntil(b, () => b.m.garbledSinceDrift >= 6, sec(60));
    expect(b.m.garbledSinceDrift).toBeGreaterThanOrEqual(6);
    expect(b.m.bordeaux.rpm).toBeLessThan(NOMINAL_RPM);
  });
});

describe('A4 · the cadence and your hands', () => {
  it('each keyboard’s cadence beats once a turn, two segments before its sector', () => {
    const b = mount('', { others: 0 });
    const beats: number[] = [];
    b.m.keyboards[1].beat.on(() => beats.push(b.m.paris.position().segment));
    b.sim.runFor(sec(2));
    expect(beats.length).toBe(6);
    for (const seg of beats) expect(seg).toBe(cadenceSegment(1));
    expect(cadenceSegment(0)).toBe(SEGMENTS - 2);
  });

  it('a chord held through the beat is sent; one struck and let go between beats is lost', () => {
    const b = mount('AB', { others: 0 });
    const beatAfter = (t: Time) => b.m.paris.timeOf(b.m.paris.nextAngleOf(cadenceSegment(0), 0, b.m.paris.angle(t)));
    // 'A' = key I: strike 50 ms before the beat, lift 60 ms after
    const beat1 = beatAfter(b.sim.now + ms(100));
    b.sim.at(beat1 - ms(50), () => b.m.press(0, true));
    b.sim.at(beat1 + ms(60), () => b.m.press(0, false));
    // 'B' = keys III IV: struck and released between the sweep and the next beat
    const beat2 = beatAfter(beat1 + ms(5));
    b.sim.at(beat2 - ms(150), () => (b.m.press(2, true), b.m.press(3, true)));
    b.sim.at(beat2 - ms(100), () => (b.m.press(2, false), b.m.press(3, false)));
    b.sim.runFor(sec(3));
    expect(b.m.receivers[0].printed).toBe('A');
    expect(b.message.sent).toBe(1);
    expect(b.m.forms[0].codes).toEqual([unitsOf(1)]);
  });

  it('the keys latch: let go of the chord after the beat and the brushes still find it down', () => {
    const b = mount('Y', { others: 0 });
    const beat = b.m.paris.timeOf(b.m.paris.nextAngleOf(cadenceSegment(0), 0, b.m.paris.angle(b.sim.now + ms(100))));
    // 'Y' = key III alone; let go 5 ms after the beat, before the brush reaches key III (four segments later)
    b.sim.at(beat - ms(30), () => b.m.press(2, true));
    b.sim.at(beat + ms(5), () => b.m.press(2, false));
    b.sim.runFor(sec(2));
    expect(b.m.receivers[0].printed).toBe('Y');
  });
});

describe('A4 · the shared message', () => {
  it('the adapter is honest and round-trips text through Baudot’s code', () => {
    const b = mount('Meet me at noon.');
    const a = b.m.adapter;
    for (const s of STEPS) expect(['machine', 'person', 'none']).toContain(a.does[s]);
    expect(a.does.encode).toBe('person');
    expect(a.does.decode).toBe('machine');
    expect(a.does.route).toBe('machine');
    expect(a.does.deliver).toBe('person');
    const once = a.decode(a.encode('Meet me at noon.'));
    expect(once).toBe('MEET ME AT NOON .');
    expect(a.decode(a.encode(once))).toBe(once);
  });

  it('auto-carry picks up mid-message on the same thread, and the far end gets one message', () => {
    const thread = new ThreadStore(null);
    const first = mount('WHAT HATH GOD WROUGHT', { others: 0 }, thread);
    first.m.adapter.carry!({ maxChars: 5 });
    runUntil(first, () => first.message.sent >= 5, sec(10));
    first.sim.runFor(sec(1));
    expect(first.message.sent).toBe(5);
    // the fifth character is the space: a letter blank, which prints one
    expect(first.message.received).toBe('WHAT ');
    first.dispose();
    const second = mount(undefined as unknown as string, { others: 0 }, thread);
    expect(second.courier.peek()).toBe('H');
    second.m.adapter.carry!();
    runUntil(second, () => second.message.sent >= 21, sec(20));
    second.sim.runFor(sec(1));
    expect(second.message.received.replace(/\s+/g, ' ')).toBe('WHAT HATH GOD WROUGHT');
    expect(second.message.trail.filter((t) => t.station === 'a4' && t.step === 'encode').length).toBe(2);
  });

  it('the telegram is gummed onto a form and delivered by a messenger boy', () => {
    const b = mount('SOS', { others: 0 });
    b.m.adapter.carry!();
    runUntil(b, () => b.m.delivery.phase === 'delivered', sec(1800));
    expect(b.m.delivery.phase).toBe('delivered');
    const steps = new Set(b.message.trail.filter((t) => t.station === 'a4').map((t) => t.step));
    for (const s of ['encode', 'send', 'carry', 'route', 'hold', 'decode', 'deliver', 'understand']) expect(steps.has(s as never)).toBe(true);
  });
});

describe('A4 · the mission', () => {
  it('four clerks in the same minute, then the drift: it completes, and the wall has numbers', { timeout: 20_000 }, () => {
    const thread = new ThreadStore(null);
    const b = mountHeadless(station, { thread });
    const run = b.mission('four-clerks');
    const m = b.model as BaudotModel;
    expect(b.message.text).toBe(YOUR_TELEGRAM);
    m.adapter.carry!();
    b.sim.runUntilTrue(() => (run.check(), run.state.complete), { maxTime: sec(300), maxEvents: 3_000_000 });
    expect(run.state.goals).toEqual([true, true, true, true]);
    const wall = run.wallText('');
    expect(wall).toMatch(/\d+ letters down one wire/);
    expect(wall).toMatch(/letters printed wrong/);
  });
});

describe('A4 · conformance (mirrors src/stations/conformance.test.ts)', () => {
  it('is the station its folder says, with sources, a mission that points somewhere real', () => {
    expect(station.id).toBe('a4');
    expect(metaOf('a4')).toBeDefined();
    expect(station.then.sources.length).toBeGreaterThan(0);
    expect(station.then.simplifications.length).toBeGreaterThan(0);
    for (const mi of station.missions ?? []) {
      expect(metaOf(mi.next)).toBeDefined();
      expect(mi.goals.length).toBeGreaterThan(0);
    }
    expect(Object.keys(station.versions ?? {})).toEqual([]);
  });

  it('auto-carry moves the message with the real machine and leaves a trail', () => {
    const thread = new ThreadStore(null);
    const b = mountHeadless(station, { thread, message: 'SOS' });
    const msg = b.message;
    b.model.adapter.carry!({ maxChars: 3 });
    b.sim.runUntilTrue(() => msg.sent > 0 || msg.received.length > 0, { maxTime: days(60), maxEvents: 2_000_000 });
    expect(msg.sent + msg.received.length).toBeGreaterThan(0);
    expect(msg.trail.some((t) => t.station === 'a4')).toBe(true);
    b.dispose();
  });

  it('stays light when idle: no Paper rows, and after 30 s it stops stepping the brushes', () => {
    const b = mount('', { others: 0 });
    b.sim.runFor(sec(60));
    expect(b.paper.rows.length).toBe(0);
    expect(b.m.resting).toBe(true);
    const events = b.sim.eventsRun;
    b.sim.runFor(days(1));
    expect(b.sim.eventsRun - events).toBe(0);
    // the brushes still turn, in step
    expect(b.m.paris.position().turn).toBeGreaterThan(86400 * 3 - 1);
    expect(Math.abs(b.m.lead())).toBeLessThan(STEP_LIMIT);
  });

  it('wakes in step when something is sent, and the telegram goes through', { timeout: 20_000 }, () => {
    const b = mount('SOS', { others: 0 });
    b.sim.runFor(sec(60));
    expect(b.m.resting).toBe(true);
    b.m.adapter.carry!();
    expect(b.m.resting).toBe(false);
    runUntil(b, () => b.m.forms[0].finishedAt !== null, sec(10));
    b.sim.runFor(sec(2));
    expect(b.m.receivers[0].printed).toBe('SOS');
    expect(b.m.bordeaux.rpm).toBe(NOMINAL_RPM + 1);
  });
});
