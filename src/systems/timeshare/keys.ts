/**
 * Your own keyboard on the Model 33s of a time-sharing bench, one terminal at
 * a time. It does what the terminal system's bindModel33Keys() does (letters
 * as capitals, shifted signs with SHIFT, Enter as RETURN then LINE FEED, ↓ as
 * LINE FEED, Escape as ALT MODE, Backspace and Delete as RUB OUT, Ctrl with a
 * letter as CTRL and that key; each key put on the sim clock at the moment it
 * was pressed, in the order typed), and also types < = > ?,
 * which the shared keyboard part's legends leave out (SHIFT with , - . / on
 * the machine: see model33Strokes). One clock for every key keeps them in the
 * order they were pressed. View-side: it uses the stage's keys.
 *
 *   const keys = bindTerminalKeys(stage, sim, () => ({ tty, typist }));
 *   // every frame: keys.frame();   on dispose: keys.dispose();
 */
import type { Stage } from '../../bench/stage';
import type { Sim } from '../../core/sim';
import { bindCtrlKeys, InputClock } from '../../parts/keyboard/view';
import type { Model33, Stroke, Typist } from '../terminal';
import { model33Strokes } from './operator';

export interface TerminalKeysOptions {
  /**
   * Keys of your keyboard that type something else on the Model 33: G5's Unix
   * types '|' (which the Model 33 has no key for) as the two strokes '\!',
   * the escape its upper-case terminal driver read as a vertical bar.
   */
  extra?: Record<string, string>;
  /**
   * Ctrl with a letter types that control character (CTRL and the key): ^D for
   * end of file, ^C, ^U, ^S X-OFF, ^Q X-ON. Default true; false leaves Ctrl
   * keys to the browser. Only Ctrl with a letter or [ \ ] is taken (the
   * keyboard part's bindCtrlKeys), so the browser keeps Ctrl with the rest.
   */
  ctrl?: boolean;
}

export function bindTerminalKeys(
  stage: Stage,
  sim: Sim,
  target: () => { tty: Model33; typist: Typist } | null,
  opts: TerminalKeysOptions = {},
): { frame(): void; dispose(): void } {
  const input = new InputClock(sim);
  const offs: (() => void)[] = [];
  const go = (what: string | Stroke[], e: KeyboardEvent) => {
    if (e.repeat) return;
    const t = target();
    if (!t) return;
    const at = input.now(e.timeStamp || performance.now());
    const act = () => t.typist.strokes(typeof what === 'string' ? model33Strokes(t.tty, what) : what);
    if (at > sim.now) sim.at(at, act, 'a key from your keyboard');
    else act();
  };
  const chars = new Set<string>(['<', '=', '>', '?']);
  const first = target();
  if (first)
    for (const k of first.tty.keyboard.defs)
      for (const c of [k.char, k.alt]) {
        if (!c || c.length !== 1 || c < ' ') continue;
        chars.add(c);
        chars.add(c.toLowerCase());
      }
  // the stage takes '*' as "every key": the asterisk can only be typed on the machine's own keys
  chars.delete('*');
  const extra = opts.extra ?? {};
  for (const c of Object.keys(extra)) chars.delete(c);
  for (const c of chars) offs.push(stage.keys.on(c, { down: (e) => go(e.key.length === 1 ? e.key : c, e) }));
  for (const [c, text] of Object.entries(extra)) if (c !== '*') offs.push(stage.keys.on(c, { down: (e) => go(text, e) }));
  // Ctrl with a letter: CTRL held with the key (the control character letter & 0x1f), e.g. ^D, end of file
  if (opts.ctrl !== false) offs.push(bindCtrlKeys(stage, (code, e) => go(String.fromCharCode(code), e)));
  // Enter is RETURN and LINE FEED, unless `extra` says otherwise (Unix: RETURN alone; its driver sends the line feed)
  if (!('Enter' in extra)) offs.push(stage.keys.on('Enter', { down: (e) => go('\n', e) }));
  offs.push(stage.keys.on('ArrowDown', { down: (e) => go([{ key: 'lf', ch: '\n' }], e) }));
  offs.push(stage.keys.on('Escape', { down: (e) => go([{ key: 'esc', ch: '\u001b' }], e) }));
  offs.push(stage.keys.on('Backspace', { down: (e) => go('\u007f', e) }));
  offs.push(stage.keys.on('Delete', { down: (e) => go('\u007f', e) }));
  return {
    frame: () => input.frame(),
    dispose() {
      for (const off of offs) off();
    },
  };
}
