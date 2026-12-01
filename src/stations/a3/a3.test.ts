/**
 * A3's Done-when list, headless:
 *  - typed text prints on tape
 *  - dropping one pulse corrupts what follows until reset
 * plus: the ratchet and type wheel parts; pulses too short for the magnets are
 * lost on the line; the unison stop; the adapter round-trips text and
 * auto-carry picks up mid-message; the mission can be finished.
 */
import { describe, expect, it } from 'vitest';
import { Circuit } from '../../core/circuit';
import { hours, minutes, ms, sec } from '../../core/time';
import { Sim } from '../../core/sim';
import { Electromagnet } from '../../parts/relay/magnet';
import { Ratchet } from '../../parts/ratchet/model';
import { PrintedTape, TypeWheel } from '../../parts/typewheel/model';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { FAULT_OFFICE, PRICES } from './missions';
import type { TickerModel } from './model';
import { FIGURES, LETTERS, asPrinted, decodeUnits, encodeUnits, printables } from './wheels';

function ticker(message: string, params: Record<string, unknown> = {}) {
  const b = mountHeadless(station, { message, params });
  return { ...b, m: b.model as TickerModel };
}

/** Run until the transmitter has nothing left to do. */
function drain(b: ReturnType<typeof ticker>, max = hours(1)) {
  b.sim.runUntilTrue(() => !b.m.transmitter.busy, { maxTime: b.sim.now + max });
  b.sim.runFor(sec(1));
}

describe('A3 · typed text prints on tape', () => {
  it('a message sent from the keyboard prints on every office’s tape, and reaches your friend', () => {
    const b = ticker('What hath God wrought');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.m.phase === 'delivered', { maxTime: hours(1) });
    for (const o of b.m.offices) expect(o.ticker.reading, o.name).toBe('WHAT HATH GOD WROUGHT');
    expect(b.message.received).toBe('WHAT HATH GOD WROUGHT');
    expect(b.message.sent).toBe(Array.from('What hath God wrought').length);
    const by = Object.fromEntries(b.message.trail.filter((t) => t.station === 'a3').map((t) => [t.step, t.by]));
    expect(by).toMatchObject({ encode: 'machine', send: 'machine', carry: 'machine', hold: 'machine', decode: 'machine', deliver: 'person', understand: 'person' });
  });

  it('prices: letters print from one wheel along one edge, figures and eighths from the other along the other edge', () => {
    const b = ticker(PRICES);
    b.m.sendMessage();
    drain(b);
    const want = 'ERIE 72¾. READ. 95¾. W.U. 73.';
    expect(asPrinted(PRICES)).toBe(want);
    for (const o of b.m.offices) expect(o.ticker.reading).toBe(want);
    const tape = b.m.offices[0].ticker.tape;
    expect(tape.text(0)).toBe('ERIE    . READ.    . W.U.   .');
    expect(tape.text(1)).toBe('     72¾        95¾       73 ');
    expect(b.message.received).toBe(want);
  });

  it('each key sends a count of pulses: the steps from where the wheel stands to the character', () => {
    const b = ticker('x');
    const tx = b.m.transmitter;
    b.m.key('C'); // from the blank: 3 steps
    drain(b);
    expect(tx.pulses.L).toBe(3);
    b.m.key('A'); // from C round to A: 26 steps
    drain(b);
    expect(tx.pulses.L).toBe(3 + 26);
    expect(b.m.offices[1].ticker.reading).toBe('CA');
    // a figure first turns the letter wheel on to its blank (A to blank: 27 steps), then the figure wheel
    b.m.key('7');
    drain(b);
    expect(tx.pulses.L).toBe(3 + 26 + 27);
    expect(tx.pulses.F).toBe(7);
    expect(b.m.offices[2].ticker.reading).toBe('CA7');
  });

  it('every pulse goes through every office’s magnet in series: the same current in each', () => {
    const b = ticker('x');
    const w = b.m.wires.L;
    w.contact.set(true);
    const i = b.m.offices.map((o) => o.ticker.coils.L.current);
    expect(i[0]).toBeGreaterThan(0.1);
    for (const x of i) expect(x).toBeCloseTo(i[0], 6);
    w.contact.set(false);
  });
});

describe('A3 · dropping one pulse corrupts what follows until reset', () => {
  it('one office’s pawl slips once: everything it prints after is wrong; the others are right', () => {
    const b = ticker('x');
    const k = 1;
    b.m.sendText('HO');
    drain(b);
    b.m.losePulse(k, 'L');
    b.m.sendText('RSE STOCKS');
    drain(b);
    const good = 'HORSE STOCKS';
    expect(b.m.offices[0].ticker.reading).toBe(good);
    expect(b.m.offices[2].ticker.reading).toBe(good);
    const bad = b.m.offices[k].ticker.reading;
    expect(bad.slice(0, 2)).toBe('HO');
    // every letter after the lost pulse is one place short on the wheel
    // (the space comes out as the period: the letter wheel stops one short of its blank)
    expect(bad.slice(2)).toBe('QRD.RSNBJR');
    expect(b.m.inStep(k)).toBe(false);
    expect(b.m.offices[k].wrong).toBe(10);
  });

  it('it stays wrong, character after character, until the inspector sets the wheels; then it is right again', () => {
    const b = ticker('x');
    b.m.losePulse(FAULT_OFFICE, 'L');
    b.m.sendText('ABC');
    drain(b);
    b.m.sendText('DEF');
    drain(b);
    const o = b.m.offices[FAULT_OFFICE];
    // the A's pulse was lost: the wheel stayed at its blank, and every letter after came out one place behind
    expect(o.ticker.reading).toBe(' ABCDE');
    b.m.inspect(FAULT_OFFICE);
    b.sim.runUntilTrue(() => o.inspector?.done !== null && o.inspector?.done !== undefined, { maxTime: b.sim.now + hours(1) });
    expect(b.m.inStep(FAULT_OFFICE)).toBe(true);
    b.m.sendText('GHI');
    drain(b);
    expect(o.ticker.reading.endsWith('GHI')).toBe(true);
    expect(o.resets).toBe(1);
  });

  it('a pulse lost on the line (a bad contact) is missed by every office: all drift together', () => {
    const b = ticker('x');
    b.m.sendText('AB');
    drain(b);
    b.m.losePulse('line', 'L');
    b.m.sendText('CD');
    drain(b);
    for (const o of b.m.offices) expect(o.ticker.reading).toBe('ABBC');
    for (const o of b.m.offices) expect(b.m.inStep(o.index)).toBe(false);
  });

  it('with the unison stop fitted, four turns without printing bring every wheel back into step', () => {
    const b = ticker('x', { unison: true });
    b.m.losePulse(0, 'L');
    b.m.losePulse(2, 'F');
    b.m.sendText('A1 B2');
    drain(b);
    expect(b.m.inStep(0)).toBe(false);
    expect(b.m.inStep(2)).toBe(false);
    b.m.unison();
    drain(b);
    for (const o of b.m.offices) expect(b.m.inStep(o.index), o.name).toBe(true);
    b.m.sendText('ERIE 72');
    drain(b);
    for (const o of b.m.offices) expect(o.ticker.reading.endsWith('ERIE 72'), o.name).toBe(true);
  });

  it('without the unison stop (1867), running the wheels round does not help', () => {
    const b = ticker('x');
    b.m.losePulse(1, 'L');
    b.m.sendText('AB');
    drain(b);
    b.m.unison(); // not fitted: nothing happens
    drain(b);
    expect(b.m.inStep(1)).toBe(false);
  });
});

describe('A3 · the parts', () => {
  it('the ratchet moves one tooth for each stroke of its magnet, misses when its pawl slips, stops at a stop', () => {
    const sim = new Sim();
    const c = new Circuit(sim);
    const top = c.node();
    const bat = c.battery('b', top, c.gnd, 1.5, 0.1);
    const sw = c.switch('key', top, c.node(), false);
    const coil = c.coil('magnet', sw.b, c.gnd, 6);
    void bat;
    const mag = new Electromagnet(sim, 'm', { pullIn: 0.1, tau: ms(2), travel: ms(5) }, [{ coil }]);
    const r = new Ratchet(sim, 'r', { teeth: 10 });
    r.driveFrom(mag);
    const pulse = (n: number, make = ms(40)) => {
      for (let i = 0; i < n; i++) {
        sw.set(true);
        sim.runFor(make);
        sw.set(false);
        sim.runFor(ms(40));
      }
    };
    pulse(3);
    expect(r.position).toBe(3);
    r.slip();
    pulse(2);
    expect(r.position).toBe(4);
    expect(r.misses).toBe(1);
    r.holdAt(6);
    pulse(5);
    expect(r.tooth).toBe(6);
    // a make of half a millisecond never brings the coil current to the pull-in level
    r.holdAt(null);
    const before = r.position;
    pulse(3, ms(0.5));
    expect(r.position).toBe(before);
    expect(r.strokes).toBe(10);
  });

  it('the type wheel prints what is at its printing point; the tape keeps the tracks apart and feeds one space a print', () => {
    const sim = new Sim();
    const w = new TypeWheel('w', ['', 'A', 'B', 'C']);
    expect(w.charAt(6)).toBe('B');
    expect(w.stepsTo(3, 1)).toBe(2);
    const tape = new PrintedTape(sim, 2);
    tape.impress(['A', '']);
    tape.feed();
    tape.impress(['', '7']);
    tape.feed();
    expect(tape.text(0)).toBe('A ');
    expect(tape.text(1)).toBe(' 7');
    expect(tape.reading()).toBe('A7');
    expect(LETTERS.size).toBe(28);
    expect(FIGURES.size).toBe(18);
  });
});

describe('A3 · the shared message', () => {
  it('the adapter round-trips text: capitals, the period, figures and eighths', () => {
    const b = ticker('x');
    const a = b.model.adapter;
    for (const t of ['Meet me at noon.', 'ERIE 72 3/4.', 'Condé, 1867!', 'SOS', '', '½ 1/8 11/2']) {
      const once = a.decode(a.encode(t));
      expect(a.decode(a.encode(once))).toBe(once);
    }
    expect(a.decode(a.encode('Meet me at noon.'))).toBe('MEET ME AT NOON.');
    expect(decodeUnits(encodeUnits(PRICES))).toBe('ERIE 72¾. READ. 95¾. W.U. 73.');
    expect(printables('a  b').map((p) => p.ch).join('')).toBe('A B');
  });

  it('auto-carry picks up mid-message on a second visit, and the far end receives one message', () => {
    const thread = new ThreadStore(null);
    const text = 'Arrived safely. Write back soon.';
    const first = mountHeadless(station, { thread, message: text });
    first.model.adapter.carry!({ maxChars: 15 });
    first.sim.runUntilTrue(() => thread.current!.sent >= 15 && !(first.model as TickerModel).transmitter.busy, { maxTime: hours(1) });
    expect(thread.current!.received).toBe('ARRIVED SAFELY.');
    first.dispose();
    const second = mountHeadless(station, { thread });
    second.model.adapter.carry!();
    second.sim.runUntilTrue(() => (second.model as TickerModel).phase === 'delivered', { maxTime: hours(1) });
    expect(thread.current!.received).toBe('ARRIVED SAFELY. WRITE BACK SOON.');
  });
});

describe('A3 · the mission', () => {
  it('the prices go out; one office’s copy is garbled; the inspector sets it; the prices go again; every copy is right', () => {
    const b = mountHeadless(station);
    const m = b.model as TickerModel;
    const run = b.mission('prices');
    m.sendMessage();
    b.sim.runUntilTrue(() => !m.transmitter.busy, { maxTime: hours(1) });
    run.check();
    expect(run.state.goals[0]).toBe(true);
    const bad = m.offices.filter((o) => o.wrong > 0).map((o) => o.index);
    expect(bad).toEqual([FAULT_OFFICE]);
    expect(b.message.received).toBe(asPrinted(PRICES)); // your friend's office was not the one
    m.inspect(FAULT_OFFICE);
    b.sim.runUntilTrue(() => m.offices[FAULT_OFFICE].resets > 0, { maxTime: b.sim.now + hours(1) });
    m.sendText(m.lastSent);
    b.sim.runUntilTrue(() => (run.check(), run.state.complete), { maxTime: b.sim.now + hours(1) });
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/Office 3 missed one pulse/);
    expect(wall).toMatch(/fixed code/);
    void minutes;
  });
});
