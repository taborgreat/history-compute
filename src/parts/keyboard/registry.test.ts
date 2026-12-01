/**
 * The keyboard part's open ends, headless: layouts and looks a station adds
 * (defineLayout, defineKeyboardLook), the DEC terminals' keyboards (the VT100
 * whole: top row, keypad, ENTER two rows high; the VT52's and VT05's keys),
 * and the input clock's typing order.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { defineLayout, layout, LAYOUT_IDS, layoutIds, letterRows, type KeyboardLayout } from './index';
import { defineKeyboardLook, InputClock, keyboardLook } from './view';

const pad = (id: string, style = 'vt100'): KeyboardLayout => ({
  id,
  name: 'a test keyboard',
  year: '2026',
  style,
  source: 'this test',
  pitch: 0.019,
  rowDepth: 0.019,
  rowRise: 0,
  shape: 'square',
  keySize: 0.0165,
  cases: 'capitals',
  keys: [{ id: 'A', label: 'A', row: 0, x: 0, kind: 'char', char: 'A' }],
});

describe('layouts and looks a station adds', () => {
  it('defineLayout registers a layout under its own id; layout() finds it, made once', () => {
    let made = 0;
    defineLayout('k4-test-pad', () => (made++, pad('k4-test-pad')));
    expect(made).toBe(0);
    const l = layout('k4-test-pad');
    expect(l.id).toBe('k4-test-pad');
    expect(layout('k4-test-pad')).toBe(l);
    expect(made).toBe(1);
    expect(layoutIds()).toContain('k4-test-pad');
    expect(layoutIds().slice(0, LAYOUT_IDS.length)).toEqual([...LAYOUT_IDS]);
    // a layout given as itself, its id set from the registration
    defineLayout('k4-test-pad-2', pad('something else'));
    expect(layout('k4-test-pad-2').id).toBe('k4-test-pad-2');
  });

  it('the part’s own layouts can’t be replaced, the first definition wins, and an unknown id is an error', () => {
    const own = layout('vt100');
    defineLayout('vt100', pad('vt100'));
    expect(layout('vt100')).toBe(own);
    defineLayout('k4-test-first', pad('k4-test-first', 'teleprinter'));
    defineLayout('k4-test-first', pad('k4-test-first', 'model-33'));
    expect(layout('k4-test-first').style).toBe('teleprinter');
    expect(() => layout('k4-no-such-keyboard')).toThrow(/defineLayout/);
    expect(() => layout('toString')).toThrow();
  });

  it('defineKeyboardLook adds a look by style name; the part’s own looks stay; an unknown style draws as the VT100', () => {
    const look = { top: '#111111', ink: '#eeeeee', fnTop: '#222222', fnInk: '#dddddd', rim: null, stem: 'steel', lever: 'steel', base: 'bakelite', font: 'serif', caps: 'body' };
    defineKeyboardLook('k4-test-look', look);
    expect(keyboardLook('k4-test-look')).toBe(look);
    const m33 = keyboardLook('model-33');
    defineKeyboardLook('model-33', look);
    expect(keyboardLook('model-33')).toBe(m33);
    expect(keyboardLook('k4-unknown-look')).toBe(keyboardLook('vt100'));
  });

  it('G2’s PDP-1 console typewriter is a registered layout, not a cast id', async () => {
    const { sorobanLayout, SOROBAN } = await import('../../stations/g2/typewriter');
    expect(SOROBAN).toBe('pdp1-soroban');
    expect(layout('pdp1-soroban')).toBe(sorobanLayout());
    expect(layoutIds()).toContain('pdp1-soroban');
    expect(letterRows(sorobanLayout()).join(' ')).toMatch(/QWERTYUIOP/);
  });
});

describe('the DEC terminals’ keyboards', () => {
  const key = (l: KeyboardLayout, id: string) => l.keys.find((k) => k.id === id)!;

  it('the VT100 whole: 83 keys, the top row (SET-UP, the four arrows, PF1–PF4), the keypad, ENTER two rows high', () => {
    const l = layout('vt100');
    expect(l.keys.length).toBe(83);
    const top = ['setup', 'up', 'down', 'left', 'right', 'pf1', 'pf2', 'pf3', 'pf4'];
    expect(top.map((id) => key(l, id).row)).toEqual(top.map(() => 0));
    // SET-UP at the left; the arrows at the right of the main block; PF1–PF4 over the keypad
    expect(key(l, 'setup').x).toBeLessThan(key(l, 'Q').x);
    expect(key(l, 'right').x).toBeLessThan(key(l, 'pf1').x);
    expect(key(l, 'pf1').x).toBeCloseTo(key(l, 'kp-7').x, 6);
    expect(key(l, 'pf4').x).toBeCloseTo(key(l, 'kp-minus').x, 6);
    // 7 8 9 - / 4 5 6 , / 1 2 3 ENTER / 0 . : ENTER stands in the 1 2 3 row and the 0 . row
    const rowOf = (ids: string[]) => ids.map((id) => key(l, id).row);
    expect(rowOf(['kp-7', 'kp-8', 'kp-9', 'kp-minus'])).toEqual([1, 1, 1, 1]);
    expect(rowOf(['kp-4', 'kp-5', 'kp-6', 'kp-comma'])).toEqual([2, 2, 2, 2]);
    expect(rowOf(['kp-1', 'kp-2', 'kp-3', 'kp-enter'])).toEqual([3, 3, 3, 3]);
    expect(rowOf(['kp-0', 'kp-period'])).toEqual([4, 4]);
    expect(key(l, 'kp-enter').h).toBe(2);
    expect(key(l, 'kp-0').w).toBe(2);
    expect(key(l, 'kp-enter').x).toBeCloseTo(key(l, 'kp-comma').x, 6);
    expect(l.keys.filter((k) => (k.h ?? 1) > 1).map((k) => k.id)).toEqual(['kp-enter']);
    // the main block, one row back: Q W E … on row 2, the space bar in front
    expect(letterRows(l)).toEqual(['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM']);
    expect(key(l, 'space').row).toBe(5);
  });

  it('the VT52: SCROLL, and its 19-key keypad (three blank keys, the arrows, the digits, the point, ENTER)', () => {
    const l = layout('vt52');
    expect(key(l, 'no-scroll').label).toBe('SCROLL');
    const keypad = l.keys.filter((k) => k.id.startsWith('kp-') || ['up', 'down', 'left', 'right'].includes(k.id));
    expect(keypad.length).toBe(19);
    expect(['kp-blue', 'kp-red', 'kp-grey'].map((id) => key(l, id).fn)).toEqual(['blank', 'blank', 'blank']);
    expect(l.keys.some((k) => k.id === 'setup' || k.id.startsWith('pf'))).toBe(false);
    expect(l.year).toBe('1975');
  });

  it('the VT05: ALT where ESC is, HOME, ERASE LINE, ERASE SCREEN and four cursor keys with its own codes', () => {
    const l = layout('vt05');
    expect(key(l, 'esc').label).toBe('ALT');
    expect(['home', 'eol', 'eos', 'up', 'down', 'left', 'right'].map((id) => key(l, id).code)).toEqual([0x1d, 0x1e, 0x1f, 0x1a, 0x0b, 0x08, 0x18]);
    expect(l.year).toBe('1970');
  });

  it('the glass terminals use these layouts', async () => {
    const { glassLayout } = await import('../../systems/terminal/glass/keys');
    for (const kind of ['vt100', 'vt52', 'vt05'] as const) expect(glassLayout(kind)).toBe(layout(kind));
  });
});

describe('the input clock keeps typing order', () => {
  afterEach(() => vi.restoreAllMocks());

  it('an input never lands before the one before it: out-of-order time stamps, a stroke waiting ahead of a paused clock', () => {
    let wall = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => wall);
    const sim = new Sim();
    const clock = new InputClock(sim);
    // a frame at real speed: 1,000 µs of sim time a wall millisecond
    sim.runFor(ms(16));
    wall = 1016;
    clock.frame();
    const a = clock.now(1020); // 4 ms after the frame: ahead of the clock
    expect(a).toBe(ms(20));
    const b = clock.now(1018); // an earlier time stamp arriving after it (the old rule put it at 18 ms)
    expect(b).toBeGreaterThanOrEqual(a);
    // the clock is paused with that stroke still ahead of it; a key two seconds later (the old rule: 16 ms)
    wall = 1050;
    clock.frame();
    const c = clock.now(3100);
    expect(c).toBeGreaterThanOrEqual(b);
    // spacing is kept as before when the stamps are in order
    sim.runFor(ms(100));
    wall = 1150;
    clock.frame();
    const d = clock.now(1160);
    const e = clock.now(1165);
    expect(e - d).toBe(ms(5));
  });

  it('with a gap, each input is at least that long after the one before', () => {
    vi.spyOn(performance, 'now').mockImplementation(() => 0);
    const sim = new Sim();
    const clock = new InputClock(sim, { gap: ms(42) });
    const t = [clock.now(0), clock.now(0), clock.now(0)];
    expect(t).toEqual([0, ms(42), ms(84)]);
  });
});
