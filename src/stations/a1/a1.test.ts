/**
 * A1's Done-when list, headless:
 *  - a short message goes end to end through 5 towers and is decoded
 *  - fog at one tower stops everything beyond it
 * plus: the codebook and the signal geometry; every tower copies every signal
 * in order; daylight closes the line; the adapter round-trips text and
 * auto-carry picks up mid-message; the mission can be finished.
 */
import { describe, expect, it } from 'vitest';
import { days, hours, minutes, sec } from '../../core/time';
import { Semaphore, poseFor, sameDisplay, type Display } from '../../parts/semaphore/model';
import { CLOSED_H, CLOSED_V, SERVICE, SIGNAL_COUNT, allSignals, displayFor, formationFor, movementsFor, serviceSignal, signalNumber } from '../../parts/semaphore/signals';
import { Sim } from '../../core/sim';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { BOOK, DIVISION_1, decodeUnits, encodeDispatch, encodeUnits, lookUp } from './codebook';
import { FOG_TOWER, MISSION_DATE, MISSION_START, SHIP } from './missions';
import station from './index';

function line(message: string, params: Record<string, unknown> = {}) {
  return mountHeadless(station, { message, params });
}

/** The sequence of signals each tower completed (numbers, or service names). */
function completions(b: ReturnType<typeof line>): string[][] {
  return b.model.line.towers.map((t) => t.register.map((m) => (m.service ? m.service : String(m.number))));
}

describe('A1 · a short message goes end to end through 5 towers and is decoded', () => {
  it('five towers: SHIP ARRIVED from the codebook, copied by every tower, decoded at the far end, delivered', () => {
    const b = line(SHIP, { stations: 5 });
    expect(b.model.line.length).toBe(5);
    const d = b.model.send(true)!;
    b.sim.runUntilTrue(() => b.model.phase === 'delivered', { maxTime: hours(2) });
    expect(b.message.received).toBe('SHIP ARRIVED');
    expect(b.model.parisCopy).toBe('SHIP ARRIVED');
    // two book entries, a page and a line each, between the start and end signals
    expect(d.entries.map((e) => e.kind)).toEqual(['book', 'book']);
    expect(d.signals.length).toBe(6);
    const seqs = completions(b);
    for (const s of seqs) expect(s).toEqual(seqs[0]);
    expect(seqs[0][0]).toBe('activity');
    expect(seqs[0][seqs[0].length - 1]).toBe('end');
    // every step that happens here is on the trail, by the right hands
    const trail = b.message.trail.filter((t) => t.station === 'a1');
    const by = Object.fromEntries(trail.map((t) => [t.step, t.by]));
    expect(by).toMatchObject({ encode: 'person', send: 'person', carry: 'machine', route: 'person', hold: 'person', decode: 'person', deliver: 'person', understand: 'person' });
  });

  it('the whole 1794 line: fifteen towers, Lille to Paris, in a few minutes', () => {
    const b = line(SHIP);
    expect(b.model.line.length).toBe(15);
    const d = b.model.send(true)!;
    b.sim.runUntilTrue(() => d.decodedAt !== null, { maxTime: hours(2) });
    expect(b.message.received).toBe('SHIP ARRIVED');
    // one signal crosses the 14 hops in one to two minutes; each tower passes one every 20–35 s
    const first = d.signals[0];
    const crossing = first.reachedParisAt! - first.shownAt!;
    expect(crossing).toBeGreaterThan(sec(60));
    expect(crossing).toBeLessThan(sec(120));
    const s = d.signals;
    const perSignal = (s[s.length - 1].shownAt! - s[0].shownAt!) / (s.length - 1);
    expect(perSignal).toBeGreaterThan(sec(20));
    expect(perSignal).toBeLessThan(sec(35));
  });

  it('a longer message, words from the book and words spelled with the first division', () => {
    const b = line('Arrived safely at Lille. Weather xqz 1794!');
    b.model.send(true);
    b.sim.runUntilTrue(() => b.model.phase === 'delivered', { maxTime: hours(3) });
    expect(b.message.received).toBe('ARRIVED SAFELY AT LILLE. WEATHER XQZ 1794!');
    expect(b.message.sent).toBe(Array.from('Arrived safely at Lille. Weather xqz 1794!').length);
  });

  it('spelled letter by letter it takes more signals, and longer', () => {
    const a = line(SHIP);
    const da = a.model.send(true)!;
    a.sim.runUntilTrue(() => da.decodedAt !== null, { maxTime: hours(2) });
    const b = line(SHIP);
    const db = b.model.send(false)!;
    b.sim.runUntilTrue(() => db.decodedAt !== null, { maxTime: hours(2) });
    expect(b.message.received).toBe('SHIP ARRIVED');
    expect(db.signals.length).toBeGreaterThan(da.signals.length);
    expect(db.decodedAt! - db.handedAt!).toBeGreaterThan(da.decodedAt! - da.handedAt!);
  });
});

describe('A1 · fog at one tower stops everything beyond it', () => {
  it('fog at tower 3 before the dispatch: tower 3 and everything beyond it stay still, and tower 2 cannot go on', () => {
    const b = line(SHIP);
    b.model.setFog(FOG_TOWER, true);
    b.model.send(true);
    b.sim.runFor(hours(1));
    const done = b.model.line.towers.map((t) => t.completions);
    for (let k = FOG_TOWER; k < done.length; k++) expect(done[k], `tower ${k + 1}`).toBe(0);
    for (let k = FOG_TOWER; k < done.length; k++) expect(b.model.line.towers[k].sem.moves, `tower ${k + 1} moved`).toBe(0);
    // Lille has formed the first signal; tower 2 cannot be sure tower 3 copies it, so the line waits there
    expect(b.model.line.towers[0].sem.display.reg).toBe('OR');
    expect(b.model.line.towers[1].waitingFor).toMatch(/fog/);
    expect(b.message.received).toBe('');
    // the fog lifts: the dispatch goes on and arrives
    b.model.setFog(FOG_TOWER, false);
    b.sim.runUntilTrue(() => b.model.phase === 'delivered', { maxTime: b.sim.now + hours(2) });
    expect(b.message.received).toBe('SHIP ARRIVED');
  });

  it('fog in the middle of a dispatch: what is past the fog gets through, the rest waits', () => {
    const b = line('Arrived safely. Write back soon.');
    const d = b.model.send(true)!;
    const t3 = b.model.line.towers[FOG_TOWER];
    b.sim.runUntilTrue(() => t3.completions >= 3, { maxTime: hours(1) });
    b.model.setFog(FOG_TOWER, true);
    const atFog = t3.completions;
    b.sim.runFor(minutes(30));
    const after = b.model.line.towers.map((t) => t.completions);
    // nothing new at the fogged tower or beyond it; the towers beyond have passed on only what they had
    expect(after[FOG_TOWER]).toBe(atFog);
    for (let k = FOG_TOWER + 1; k < after.length; k++) expect(after[k], `tower ${k + 1}`).toBeLessThanOrEqual(atFog);
    const snapshot = [...after];
    b.sim.runFor(hours(1));
    expect(b.model.line.towers.map((t) => t.completions)).toEqual(snapshot);
    expect(d.decodedAt).toBeNull();
    b.model.setFog(FOG_TOWER, false);
    b.sim.runUntilTrue(() => b.model.phase === 'delivered', { maxTime: b.sim.now + hours(2) });
    expect(b.message.received).toBe('ARRIVED SAFELY. WRITE BACK SOON.');
  });

  it('fog at any tower stops the line there; behind it, each tower holds a signal and waits', () => {
    for (const k of [1, 6, 13]) {
      const b = line(SHIP);
      b.model.setFog(k, true);
      b.model.send(true);
      b.sim.runFor(hours(1));
      const done = b.model.line.towers.map((t) => t.completions);
      for (let j = k; j < done.length; j++) expect(done[j], `fog at ${k + 1}, tower ${j + 1}`).toBe(0);
      if (k >= 3) expect(done[0], `fog at ${k + 1}: Lille sent some`).toBeGreaterThan(0);
      else expect(done[0], 'fog at tower 2: Lille cannot complete a signal it cannot see copied').toBe(0);
      expect(b.message.received).toBe('');
    }
  });
});

describe('A1 · daylight', () => {
  it('the posts close a quarter of an hour after sunset; a dispatch handed at night goes at dawn', () => {
    const b = line(SHIP, { date: MISSION_DATE });
    b.sim.clockStart = 17; // after dusk on 1 December
    const d = b.model.send(true)!;
    b.sim.runUntilTrue(() => d.decodedAt !== null, { maxTime: days(2) });
    const lilleOpens = b.model.line.hoursOf(0, hours(16)).open; // the next morning
    expect(d.signals[0].shownAt!).toBeGreaterThanOrEqual(lilleOpens);
    expect(b.sim.timeOfDay(d.signals[0].shownAt!)!).toBeGreaterThan(7.4);
    expect(b.sim.timeOfDay(d.signals[0].shownAt!)!).toBeLessThan(8);
    expect(b.message.received).toBe('SHIP ARRIVED');
  });

  it('dusk stops a dispatch half way; it finishes the next morning', () => {
    const b = line('Arrived safely. Write back soon.', { date: MISSION_DATE });
    b.sim.clockStart = 16 + 18 / 60; // 16:18: four minutes before Lille closes
    const d = b.model.send(true)!;
    b.sim.runFor(hours(2));
    expect(d.decodedAt).toBeNull();
    const shown = d.signals.filter((s) => s.shownAt !== null).length;
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(d.signals.length);
    b.sim.runUntilTrue(() => d.decodedAt !== null, { maxTime: days(2) });
    expect(b.sim.dayNumber(d.decodedAt!)).toBe(1);
    expect(b.message.received).toBe('ARRIVED SAFELY. WRITE BACK SOON.');
  });
});

describe('A1 · the stationnaires copy every signal, in order, with nothing lost', () => {
  it('no tower turns its regulator before the next tower has copied what it shows', () => {
    const b = line('Meet me at noon.');
    const N = b.model.line.length;
    const shown: Display[][] = b.model.line.towers.map((t) => [t.sem.display]);
    const violations: string[] = [];
    for (const t of b.model.line.towers) {
      t.sem.started.on((d) => {
        const k = t.index;
        const before = shown[k][shown[k].length - 1];
        const indicatorsAtOblique = (d.reg === 'OL' || d.reg === 'OR') && d.reg === before.reg;
        if (k < N - 1 && !indicatorsAtOblique) {
          const down = b.model.line.towers[k + 1].sem;
          if (down.moving || !sameDisplay(down.display, before)) violations.push(`tower ${k + 1} at ${b.sim.now}`);
        }
        shown[k].push(d);
      });
    }
    b.model.send(true);
    b.sim.runUntilTrue(() => b.model.phase === 'delivered', { maxTime: hours(2) });
    expect(violations).toEqual([]);
    const seqs = completions(b);
    for (const s of seqs) expect(s).toEqual(seqs[0]);
    expect(b.message.received).toBe('MEET ME AT NOON.');
  });

  it('a stationnaire keeps a register of every signal he passed', () => {
    const b = line(SHIP, { stations: 5 });
    b.model.send(true);
    b.sim.runUntilTrue(() => b.model.phase === 'delivered', { maxTime: hours(2) });
    for (const t of b.model.line.towers) expect(t.register.length).toBe(6);
  });
});

describe('A1 · the code', () => {
  it('92 numbered signals, every one a distinct shown position, none closed or service', () => {
    expect(SIGNAL_COUNT).toBe(92);
    const all = allSignals();
    const keys = new Set(all.map((s) => `${s.d.reg}${s.d.a}${s.d.b}`));
    expect(keys.size).toBe(92);
    for (const { n, d } of all) {
      expect(d.reg === 'H' || d.reg === 'V').toBe(true);
      expect(signalNumber(d)).toBe(n);
      expect(serviceSignal(d)).toBeNull();
      expect(sameDisplay(d, CLOSED_H) || sameDisplay(d, CLOSED_V)).toBe(false);
    }
    // 2 × 7 × 7 = 98 = 92 + 2 double-closed + 4 service
    expect(new Set(Object.values(SERVICE).map((d) => `${d.reg}${d.a}${d.b}`)).size).toBe(4);
  });

  it('a signal formed at the oblique keeps its arms still while the regulator is carried home', () => {
    const sim = new Sim();
    for (const { d } of allSignals()) {
      for (const ob of ['OL', 'OR'] as const) {
        const s = new Semaphore(sim, 't');
        const [form, set, done] = movementsFor(d, ob === 'OL' ? 'message' : 'service', false);
        s.set(form);
        sim.runToIdle();
        s.set(set);
        sim.runToIdle();
        const before = { a: s.indA.target, b: s.indB.target };
        s.set(done);
        sim.runToIdle();
        expect(s.indA.target).toBe(before.a);
        expect(s.indB.target).toBe(before.b);
        expect(Math.abs(poseFor(s.regulator.target, done).theta - s.regulator.target)).toBe(0);
        expect(sameDisplay(set, formationFor(d, ob))).toBe(true);
      }
    }
  });

  it('division 1 has 92 signs; the book has 92 pages of 92 lines, each entry in one place', () => {
    expect(DIVISION_1.length).toBe(92);
    const places = new Set(BOOK.map((e) => `${e.page}.${e.line}`));
    expect(places.size).toBe(BOOK.length);
    for (const e of BOOK) {
      expect(e.page).toBeGreaterThanOrEqual(1);
      expect(e.page).toBeLessThanOrEqual(92);
      expect(e.line).toBeGreaterThanOrEqual(1);
      expect(e.line).toBeLessThanOrEqual(92);
    }
    expect(lookUp('ship')).toBeDefined();
    expect(lookUp('arrived')).toBeDefined();
  });

  it('SHIP ARRIVED: two book entries (four signals); spelled, letter pairs where they fit', () => {
    expect(encodeDispatch(SHIP).map((e) => e.text)).toEqual(['SHIP', 'ARRIVED']);
    expect(encodeDispatch(SHIP, { useBook: false }).map((e) => e.text)).toEqual(['S', 'HI', 'P', ' ', 'AR', 'RI', 'VE', 'D']);
  });

  it('the adapter round-trips text through the real code, capitals only, punctuation it has', () => {
    const b = line('x');
    const a = b.model.adapter;
    for (const t of ['Meet me at noon.', 'Arrived safely. Write back soon.', 'Condé est restitué à la République', "The ship's crew (12 men) arrived; all well?", 'SOS', '']) {
      const once = a.decode(a.encode(t));
      expect(a.decode(a.encode(once))).toBe(once);
    }
    expect(a.decode(a.encode('Meet me at noon.'))).toBe('MEET ME AT NOON.');
    expect(decodeUnits(encodeUnits('restored to the republic'))).toBe('RESTORED TO THE REPUBLIC');
    expect(encodeUnits('restored to the republic').length).toBe(1); // a whole phrase on one line of the book
    expect(a.code).toMatch(/Chappe/);
  });
});

describe('A1 · the shared message', () => {
  it('auto-carry picks up mid-message on a second visit, and the far end receives one message', () => {
    const thread = new ThreadStore(null);
    const text = 'Arrived safely. Write back soon.';
    const first = mountHeadless(station, { thread, message: text });
    first.model.adapter.carry!({ maxChars: 8 }); // 'Arrived '
    first.sim.runUntilTrue(() => first.model.current?.decodedAt !== null && first.model.current?.decodedAt !== undefined, { maxTime: hours(2) });
    expect(thread.current!.sent).toBe(8);
    expect(thread.current!.received).toBe('ARRIVED');
    first.dispose();
    const second = mountHeadless(station, { thread });
    second.model.adapter.carry!();
    second.sim.runUntilTrue(() => second.model.phase === 'delivered', { maxTime: hours(2) });
    expect(thread.current!.received).toBe('ARRIVED SAFELY. WRITE BACK SOON.');
    expect(thread.current!.sent).toBe(Array.from(text).length);
  });

  it('a signal made by hand at Lille that is not the next of the dispatch goes down the line but does not move the dispatch on', () => {
    const b = line(SHIP, { stations: 4 });
    b.model.handSet({ reg: 'OL', a: 0, b: 0 });
    b.sim.runFor(sec(10));
    b.model.handSet(formationFor(displayFor(7), 'OL'));
    b.sim.runFor(sec(10));
    b.model.handSet(displayFor(7));
    b.sim.runFor(minutes(2));
    expect(b.model.line.towers[3].register.map((m) => m.number)).toEqual([7]);
    expect(b.message.sent).toBe(0);
  });
});

describe('A1 · the mission', () => {
  it('SHIP ARRIVED reaches Paris before dusk, through the fog at tower 3', () => {
    const b = mountHeadless(station);
    const run = b.mission('ship-arrived');
    expect(b.sim.clockStart).toBeCloseTo(MISSION_START);
    expect(b.message.text).toBe(SHIP);
    // the director encodes it from the book a minute into the mission
    b.sim.at(minutes(1), () => b.model.send(true));
    b.sim.runUntilTrue(() => b.model.line.towers[FOG_TOWER].fog, { maxTime: minutes(5) });
    expect(b.model.line.towers[FOG_TOWER].fog).toBe(true);
    b.sim.runUntilTrue(() => (run.check(), run.state.complete), { maxTime: hours(3) });
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/SHIP ARRIVED took 6 signals/);
    expect(wall).toMatch(/decoded at 16:\d\d/);
    expect(wall).toMatch(/33 people/);
  });

  it('handed over after the posts have closed, it cannot reach Paris before dusk', () => {
    const b = mountHeadless(station);
    const run = b.mission('ship-arrived');
    b.sim.at(minutes(45), () => b.model.send(true)); // 16:25: Lille has closed
    b.sim.runFor(hours(3));
    run.check();
    expect(run.state.goals[0]).toBe(true);
    expect(run.state.goals[2]).toBe(false);
  });
});
