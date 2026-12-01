/** bindTerminalKeys headless: Ctrl with a letter is the Model 33's CTRL and that key, unless turned off. */
import { describe, expect, it } from 'vitest';
import type { KeyHandlers, Stage } from '../../bench/stage';
import { Sim } from '../../core/sim';
import { sec } from '../../core/time';
import { EchoHost, Model33, Typist } from '../terminal';
import { bindTerminalKeys } from './keys';

/** A stage with only keys, delivering keydowns as Stage does (Ctrl keys only to `ctrl: true` handlers). */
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
  const type = (key: string, ctrl = false) => {
    const e = { key, code: '', ctrlKey: ctrl, repeat: false, timeStamp: performance.now() } as unknown as KeyboardEvent;
    for (const set of [handlers.get(key), handlers.get('*')])
      for (const h of [...(set ?? [])]) if (!ctrl || h.ctrl) h.down?.(e);
  };
  return { stage, type };
}

function rig(opts?: { ctrl?: boolean }) {
  const sim = new Sim({ seed: 1 });
  const tty = new Model33(sim);
  const host = new EchoHost(sim, tty.port, { echo: true });
  const typist = new Typist(sim, tty, { cps: 20 });
  const { stage, type } = keysOnlyStage();
  bindTerminalKeys(stage, sim, () => ({ tty, typist }), opts);
  return { sim, host, type };
}

describe('your keyboard on a time-sharing bench’s Model 33 (bindTerminalKeys)', () => {
  it('Ctrl with a letter types that control character: ^C, ^D, ^U (and the plain key is not typed too)', () => {
    const { sim, host, type } = rig();
    type('c', true);
    type('d', true);
    type('u', true);
    type('l');
    sim.runFor(sec(2));
    expect(host.chars.map((c) => c.code)).toEqual([0x03, 0x04, 0x15, 0x4c]);
  });

  it('ctrl: false leaves Ctrl keys to the browser', () => {
    const { sim, host, type } = rig({ ctrl: false });
    type('d', true);
    sim.runFor(sec(1));
    expect(host.chars.length).toBe(0);
  });
});
