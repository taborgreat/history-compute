/**
 * I3's Done-when list, headless:
 *  - Moving the mouse diagonally turns both wheels, and the counts match the cursor
 * plus: each wheel turns only for motion along its direction; lifting; the
 * keyset's chords; following a link with Jump Link; the mission; the adapter.
 */
import { describe, expect, it } from 'vitest';
import { ms } from '../../core/time';
import { MOUSE_SRI_1968 } from '../../parts/mouse';
import { mountHeadless } from '../../testing/harness';
import station from './index';
import { chordFor, chordKeys, decodeKeyset, encodeKeyset, letterFor } from './keyset';
import { SAMPLE_INTERVAL, type NlsModel } from './model';
import { DISPLAY, linkAt } from './nls';

const R = MOUSE_SRI_1968.wheels[0].diameter / 2;

function mount(message = 'Arrived safely. Write back soon.') {
  const b = mountHeadless(station, { message });
  // (not spread: b.message is a getter)
  return Object.assign(b, { m: b.model as NlsModel });
}

/** The bug's place for a pair of A/D numbers (the display generator's mapping). */
function bugFor(m: NlsModel, x: number, y: number) {
  const max = m.mouse.codeMax;
  return { x: (x / max) * (DISPLAY.width - 1), y: ((max - y) / max) * (DISPLAY.height - 1) };
}

describe('I3 · moving the mouse diagonally turns both wheels, and the counts match the cursor', () => {
  it('a diagonal push turns both wheels; at the next reading the A/D numbers follow the wheels and the bug is where the numbers say', () => {
    const b = mount();
    b.sim.runFor(SAMPLE_INTERVAL * 2);
    const before = { ...b.m.reading };
    const bug0 = { ...b.m.bug };
    // 3 cm to the right and 4 cm away from you: up and to the right on the screen
    b.m.mouse.move(0.03, -0.04);
    expect(b.m.mouse.wheels[0].angle).toBeCloseTo(0.03 / R, 9);
    expect(b.m.mouse.wheels[1].angle).toBeCloseTo(0.04 / R, 9);
    // each wheel also slid sideways by the other wheel's share
    expect(b.m.mouse.wheels[0].slid).toBeCloseTo(0.04, 9);
    expect(b.m.mouse.wheels[1].slid).toBeCloseTo(0.03, 9);
    b.sim.runFor(SAMPLE_INTERVAL);
    const after = b.m.reading;
    // the counts are the A/D converter reading each wiper: half the range at the middle, plus each wheel's share of its travel
    const t = MOUSE_SRI_1968.transducer;
    if (t.kind !== 'potentiometer') throw new Error('expected potentiometers');
    const max = 2 ** t.adcBits - 1;
    const expectCode = (turns: number) => Math.round((0.5 + turns / t.turns) * max);
    expect(after.x).toBe(expectCode(0.03 / (Math.PI * 2 * R)));
    expect(after.y).toBe(expectCode(0.04 / (Math.PI * 2 * R)));
    expect(after.x).toBeGreaterThan(before.x);
    expect(after.y).toBeGreaterThan(before.y);
    // and the cursor (the bug) is exactly where those counts put it: right, and up the screen
    const want = bugFor(b.m, after.x, after.y);
    expect(b.m.bug.x).toBeCloseTo(want.x, 9);
    expect(b.m.bug.y).toBeCloseTo(want.y, 9);
    expect(b.m.bug.x).toBeGreaterThan(bug0.x);
    expect(b.m.bug.y).toBeLessThan(bug0.y);
    // the Paper lens recorded the reading
    const row = b.paper.rows[b.paper.rows.length - 1];
    expect(row.cells.xc).toBe(String(after.x));
    expect(row.cells.yc).toBe(String(after.y));
  });

  it('straight across turns only the X wheel and moves the bug only across; straight away only the Y wheel', () => {
    const b = mount();
    b.sim.runFor(SAMPLE_INTERVAL);
    const r0 = { ...b.m.reading };
    b.m.mouse.move(0.02, 0);
    b.sim.runFor(SAMPLE_INTERVAL);
    expect(b.m.mouse.wheels[1].angle).toBeCloseTo(0, 9);
    expect(b.m.reading.x).toBeGreaterThan(r0.x);
    expect(b.m.reading.y).toBe(r0.y);
    const r1 = { ...b.m.reading };
    b.m.mouse.move(0, -0.02);
    b.sim.runFor(SAMPLE_INTERVAL);
    expect(b.m.reading.x).toBe(r1.x);
    expect(b.m.reading.y).toBeGreaterThan(r1.y);
  });

  it('the controller reads every 30 ms: the bug moves in steps, not in between', () => {
    const b = mount();
    b.sim.runFor(SAMPLE_INTERVAL);
    const n = b.m.samples;
    b.m.mouse.move(0.01, 0);
    const bug = { ...b.m.bug };
    b.sim.runFor(ms(10));
    expect(b.m.bug).toEqual(bug);
    b.sim.runFor(SAMPLE_INTERVAL);
    expect(b.m.bug.x).toBeGreaterThan(bug.x);
    expect(b.m.samples).toBeGreaterThan(n);
  });

  it('lifted, the mouse moves but the bug stays: "I can lift it and replace it without having the spot changed"', () => {
    const b = mount();
    b.m.mouse.move(0.02, -0.01);
    b.sim.runFor(SAMPLE_INTERVAL * 2);
    const bug = { ...b.m.bug };
    b.m.mouse.setLifted(true);
    b.m.mouse.move(-0.08, 0.05);
    b.m.mouse.setLifted(false);
    b.sim.runFor(SAMPLE_INTERVAL * 2);
    expect(b.m.bug).toEqual(bug);
  });
});

describe('I3 · the keyset', () => {
  it('letters are the binary numbers 1 to 26: thumb a, index finger b, both c, middle finger d', () => {
    expect([chordFor('a'), chordFor('b'), chordFor('c'), chordFor('d'), chordFor('z')]).toEqual([1, 2, 3, 4, 26]);
    // keys left to right: little, ring, middle, index, thumb
    expect(chordKeys(1)).toEqual([false, false, false, false, true]);
    expect(chordKeys(2)).toEqual([false, false, false, true, false]);
    expect(chordKeys(10)).toEqual([false, true, false, true, false]); // j: ring and index
    expect(letterFor(27)).toBeNull();
  });

  it('a chord is read when every key is up again', () => {
    const b = mount();
    const got: string[] = [];
    b.m.keyset.chord.on((e) => got.push(e.letter ?? '?'));
    // j = 10: ring finger (key 1) and index finger (key 3)
    b.m.keyset.press(1, true);
    b.m.keyset.press(3, true);
    b.m.keyset.press(1, false);
    expect(got).toEqual([]);
    b.m.keyset.press(3, false);
    expect(got).toEqual(['j']);
  });

  it('the adapter encodes letters as chords and round-trips', () => {
    const b = mount();
    const a = b.model.adapter;
    const text = 'Meet me at noon.';
    expect(a.decode(a.encode(text))).toBe(text);
    expect(encodeKeyset('c')[0].bits).toEqual([0, 0, 0, 1, 1]);
    expect(decodeKeyset(encodeKeyset('Hi'))).toBe('Hi');
    expect(a.does.understand).toBe('person');
    expect(station.sideStation).toBe(true);
  });
});

/** Push the mouse until the bug is on the link in the message (as a person would: look, push, look again). */
function pointAtLink(b: ReturnType<typeof mount>) {
  const target = b.m.lines().flatMap((l) => l.spans.map((s) => ({ l, s })))[0];
  expect(target).toBeDefined();
  const tx = ((target.s.col0 + target.s.col1) / 2) * DISPLAY.cellW;
  const ty = (target.l.row + 0.5) * DISPLAY.cellH;
  for (let i = 0; i < 12 && !linkAt(b.m.lines(), b.m.bug.x, b.m.bug.y); i++) {
    // display units to metres of mouse travel (the whole range of a wheel spans the display)
    const span = b.m.mouse.reach * 2;
    const dx = ((tx - b.m.bug.x) / DISPLAY.width) * span;
    const dz = ((ty - b.m.bug.y) / DISPLAY.height) * span;
    b.m.mouse.move(dx, dz);
    b.sim.runFor(SAMPLE_INTERVAL * 2);
  }
}

describe('I3 · following a link', () => {
  it('point at the link, type J L, select: the note opens below the dotted line', () => {
    const b = mount();
    b.sim.runFor(SAMPLE_INTERVAL);
    expect(b.m.showing).toBeNull();
    pointAtLink(b);
    expect(linkAt(b.m.lines(), b.m.bug.x, b.m.bug.y)?.span.link).toEqual({ file: 'NOTES', name: 'ROUTE' });
    // selecting without the command only says how
    b.m.mouse.press(2, true);
    b.sim.runFor(SAMPLE_INTERVAL);
    b.m.mouse.press(2, false);
    expect(b.m.showing).toBeNull();
    expect(b.m.feedback).toMatch(/Jump Link/);
    b.m.type('j');
    b.m.type('l');
    expect(b.m.command).toBe('jump link');
    b.m.mouse.press(2, true);
    b.sim.runFor(SAMPLE_INTERVAL);
    b.m.mouse.press(2, false);
    expect(b.m.showing).toEqual({ file: 'NOTES', name: 'ROUTE' });
    // the scanning frame shows the ROUTE statement and what is under it
    const lower = b.m.lines().filter((l) => l.frame === 'lower' && l.kind === 'statement').map((l) => l.text);
    expect(lower[0]).toMatch(/^\(ROUTE\)/);
    expect(lower.join(' ')).toMatch(/blue door/);
    // J R goes back
    b.m.type('j');
    b.m.type('r');
    expect(b.m.showing).toBeNull();
  });

  it('the message is statement 1A of the mail file, frozen at the top', () => {
    const b = mount('Meet me at noon.');
    const upper = b.m.lines().filter((l) => l.frame === 'upper' && l.kind === 'statement');
    expect(upper.some((l) => l.text === 'Meet me at noon.' && l.statement === '1A')).toBe(true);
  });
});

describe('I3 · the controller', () => {
  it('a button pressed and let go between two readings is still seen (the controller marks a change during the sample period)', () => {
    const b = mount();
    pointAtLink(b);
    b.m.type('j');
    b.m.type('l');
    b.sim.runFor(ms(5));
    b.m.mouse.press(2, true);
    b.sim.runFor(ms(10));
    b.m.mouse.press(2, false);
    expect(b.m.showing).toBeNull();
    b.sim.runFor(SAMPLE_INTERVAL);
    expect(b.m.showing).toEqual({ file: 'NOTES', name: 'ROUTE' });
  });

  it('turning the mouse in place moves the bug: both wheels are off the point it turns about', () => {
    const b = mount();
    b.sim.runFor(SAMPLE_INTERVAL);
    const bug = { ...b.m.bug };
    b.m.mouse.turn(0.4);
    b.sim.runFor(SAMPLE_INTERVAL);
    expect(b.m.bug.x).not.toBeCloseTo(bug.x, 3);
    expect(b.m.bug.y).not.toBeCloseTo(bug.y, 3);
  });
});

describe('I3 · the mission', () => {
  it('open a linked note from inside a message', () => {
    const b = mount();
    const run = b.mission('jump-link');
    run.check();
    expect(run.state.complete).toBe(false);
    pointAtLink(b);
    // J on the keyset (ring and index), L on the keyboard
    b.m.keyset.press(1, true);
    b.m.keyset.press(3, true);
    b.m.keyset.press(1, false);
    b.m.keyset.press(3, false);
    b.m.type('l');
    b.m.mouse.press(2, true);
    b.sim.runFor(SAMPLE_INTERVAL);
    b.m.mouse.press(2, false);
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/You pushed the mouse \d+\.\d cm/);
    expect(wall).toMatch(/A demo, not a product/);
  });
});
