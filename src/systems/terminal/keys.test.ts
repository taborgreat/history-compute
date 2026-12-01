/**
 * Your keyboard on the terminals, headless: bindModel33Keys and bindGlassKeys
 * on a stand-in stage that delivers keys as the bench's stage does (a key
 * typed with Ctrl reaches only handlers registered with `ctrl: true`). Ctrl
 * with a letter is the terminal's CTRL and that key; fast typing keeps its order.
 */
import { describe, expect, it } from 'vitest';
import type { KeyHandlers, Stage } from '../../bench/stage';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { CTRL_KEY_NAMES } from '../../parts/keyboard/view';
import { GlassTerminal } from './glass';
import { bindGlassKeys } from './glass/view';
import { EchoHost, Model33, Typist } from './index';
import { bindModel33Keys } from './view';

/** A stage with only keys: `type(key, { ctrl })` delivers a keydown the way Stage does. */
function keysOnlyStage() {
  const handlers = new Map<string, Set<KeyHandlers>>();
  const stage = {
    keys: {
      on: (key: string, h: KeyHandlers) => {
        let set = handlers.get(key);
        if (!set) handlers.set(key, (set = new Set()));
        set.add(h);
        return () => set!.delete(h);
      },
    },
  } as unknown as Stage;
  const type = (key: string, o: { ctrl?: boolean; repeat?: boolean; at?: number } = {}) => {
    const e = { key, code: '', ctrlKey: !!o.ctrl, shiftKey: false, altKey: false, metaKey: false, repeat: !!o.repeat, timeStamp: o.at ?? performance.now(), preventDefault() {} } as unknown as KeyboardEvent;
    if (e.ctrlKey && key.toLowerCase() === 'r') return;
    const sets = key === '*' ? [handlers.get('*')] : [handlers.get(key), handlers.get('*')];
    for (const set of sets)
      for (const h of [...(set ?? [])]) {
        if (e.ctrlKey && !h.ctrl) continue;
        h.down?.(e);
      }
  };
  const ctrlNames = () => [...handlers.entries()].filter(([, s]) => [...s].some((h) => h.ctrl)).map(([k]) => k);
  return { stage, type, ctrlNames };
}

function model33() {
  const sim = new Sim({ seed: 1 });
  const tty = new Model33(sim);
  const host = new EchoHost(sim, tty.port, { echo: true });
  const typist = new Typist(sim, tty, { cps: 20 });
  const s = keysOnlyStage();
  return { sim, tty, host, typist, ...s };
}

describe('your keyboard on a Model 33 (bindModel33Keys)', () => {
  it('^D, ^S and ^Q go down the line as 0x04, 0x13 and 0x11, and a plain d as D', () => {
    const { sim, tty, host, typist, stage, type } = model33();
    bindModel33Keys(stage, sim, tty, typist);
    type('d', { ctrl: true });
    type('S', { ctrl: true }); // Caps Lock on: the same control
    type('q', { ctrl: true });
    type('d');
    sim.runFor(sec(2));
    expect(host.chars.map((c) => c.code)).toEqual([0x04, 0x13, 0x11, 0x44]);
  });

  it('only Ctrl with a letter or [ \\ ] is taken: the browser keeps Ctrl with everything else', () => {
    const { sim, tty, typist, stage, ctrlNames } = model33();
    bindModel33Keys(stage, sim, tty, typist);
    expect(ctrlNames().sort()).toEqual([...CTRL_KEY_NAMES].sort());
    expect(ctrlNames()).not.toContain('*');
    expect(ctrlNames()).not.toContain('=');
  });

  it('ctrl: false leaves Ctrl keys alone', () => {
    const { sim, tty, host, typist, stage, type, ctrlNames } = model33();
    bindModel33Keys(stage, sim, tty, typist, { ctrl: false });
    type('d', { ctrl: true });
    sim.runFor(sec(1));
    expect(host.chars.length).toBe(0);
    expect(ctrlNames()).toEqual([]);
  });

  it('keys typed in a burst go out in the order typed, even with time stamps out of order', () => {
    const { sim, tty, host, typist, stage, type } = model33();
    bindModel33Keys(stage, sim, tty, typist);
    const t0 = performance.now();
    type('h', { at: t0 + 5 });
    type('i', { at: t0 + 2 });
    type('!', { at: t0 + 1 });
    sim.runFor(sec(2));
    expect(host.text).toBe('HI!');
  });
});

describe('your keyboard on a glass terminal (bindGlassKeys)', () => {
  const rig = (kind: 'vt100' | 'vt52' | 'vt05' = 'vt100') => {
    const sim = new Sim();
    const vt = new GlassTerminal(sim, { kind });
    const got: number[] = [];
    vt.port.received.on((c) => got.push(c.code));
    return { sim, vt, got, ...keysOnlyStage() };
  };

  it('Ctrl with a letter sends its control code on the VT100, VT52 and VT05', () => {
    for (const kind of ['vt100', 'vt52', 'vt05'] as const) {
      const { sim, vt, got, stage, type } = rig(kind);
      bindGlassKeys(stage, sim, vt);
      type('c', { ctrl: true });
      type('u', { ctrl: true });
      type('[', { ctrl: true });
      sim.runFor(ms(400));
      expect(got, kind).toEqual([0x03, 0x15, 0x1b]);
    }
  });

  it('a burst of keys is struck one after another, in order, each up before the next goes down', () => {
    const { sim, vt, got, stage, type } = rig();
    bindGlassKeys(stage, sim, vt);
    const t0 = performance.now();
    for (const [i, ch] of [...'hello'].entries()) type(ch, { at: t0 + (i % 2) }); // all in one frame, stamps jumbled
    let overlap = false;
    vt.keyboard.pressed.on(() => {
      if (vt.keyboard.held().filter((k) => k.kind !== 'shift').length > 1) overlap = true;
    });
    sim.runFor(ms(600));
    expect(String.fromCharCode(...got)).toBe('hello');
    expect(overlap).toBe(false);
  });
});
