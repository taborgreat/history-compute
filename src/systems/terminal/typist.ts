/**
 * A person at a Model 33's keys: types text through the real keyboard part,
 * one stroke at a time, holding SHIFT or CTRL where a character needs them,
 * and waiting while the keys are locked (the last character still going out).
 * Learn demos, auto-carry and the bench's own computer keyboard use it, so a
 * fast typist is held to the machine's ten characters a second.
 *
 *   const op = new Typist(sim, tty, { cps: 3.3 });
 *   op.type('HELLO\n', () => console.log('struck the last key'));
 */
import { stripAccents } from '../../codes/common';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { keyForChar } from '../../parts/keyboard';
import type { Model33 } from './model33';

export interface Stroke {
  /** The key's id on the Model 33 keyboard ('A', '1', 'cr', 'lf', 'space', 'rubout', 'esc', 'here-is'). */
  key: string;
  shift?: boolean;
  ctrl?: boolean;
  /** The character this stroke is for ('' for a key that sends none, like HERE IS). */
  ch: string;
}

/** The legends the keyboard part draws for 1963's up and left arrows. */
const ARROWS: Record<string, string> = { '↑': '^', '←': '_' };
/** The base keys that SHIFT turns into @ [ \ ] ^ _ (bit-paired: SHIFT inverts the fifth unit). */
const SHIFTED_BASE: Record<string, string> = { '@': 'P', '[': 'K', '\\': 'L', ']': 'M', '^': 'N', _: 'O' };

/** How a new line is typed: RETURN then LINE FEED ('crlf', as an operator typed it), or RETURN alone ('cr': a system that feeds the line itself). */
export type NewlineKeys = 'cr' | 'crlf';

/**
 * The strokes that type `ch` on a Model 33, or null if it can't be typed (lower
 * case is typed as the capital; ` { | } ~ have no key). A new line is RETURN
 * then LINE FEED, two strokes, as an operator typed it (`newline: 'cr'`: RETURN alone).
 */
export function strokesFor(tty: Model33, ch: string, opts: { newline?: NewlineKeys } = {}): Stroke[] | null {
  const l = tty.keyboard.layout;
  if (ch === '\n') return opts.newline === 'cr' ? [{ key: 'cr', ch: '\r' }] : [{ key: 'cr', ch: '\r' }, { key: 'lf', ch: '\n' }];
  if (ch === '\r') return [{ key: 'cr', ch: '\r' }];
  if (ch === '\t') return [{ key: 'space', ch: ' ' }];
  if (ch === '\u007f') return [{ key: 'rubout', ch }];
  const code = ch.charCodeAt(0);
  if (ch.length === 1 && code < 0x20) {
    // a control: CTRL with the key whose seventh unit it clears (and SHIFT for @ [ \ ] ^ _)
    const g = String.fromCharCode(code | 0x40);
    if (/[A-Z]/.test(g)) return [{ key: g, ctrl: true, ch }];
    const base = SHIFTED_BASE[g];
    return base ? [{ key: base, ctrl: true, shift: true, ch }] : null;
  }
  let c = ARROWS[ch] ?? ch;
  if (c.charCodeAt(0) > 0x7f) {
    const plain = stripAccents(c);
    if (plain.length !== 1 || plain.charCodeAt(0) > 0x7f) return null;
    c = plain;
  }
  const hit = keyForChar(l, c);
  if (!hit) return null;
  return [{ key: hit.key.id, shift: hit.alt, ch }];
}

/** All the strokes for a text, skipping what can't be typed. */
export function strokesForText(tty: Model33, text: string, opts: { newline?: NewlineKeys } = {}): Stroke[] {
  const out: Stroke[] = [];
  for (const ch of text) out.push(...(strokesFor(tty, ch, opts) ?? []));
  return out;
}

export interface TypistOptions {
  /** Strokes a second when nothing holds the typist back. Default 3.3 (about 40 words a minute). */
  cps?: number;
  /** How long each key is held down, µs. */
  hold?: Time;
  /** A new line in the text: RETURN then LINE FEED ('crlf', the default) or RETURN alone ('cr'). */
  newline?: NewlineKeys;
}

export class Typist {
  cps: number;
  readonly hold: Time;
  /** How a new line in a text is typed: RETURN then LINE FEED, or RETURN alone. */
  newline: NewlineKeys;
  private readonly queue: { stroke: Stroke; then?: () => void }[] = [];
  private handle: EventHandle | null = null;
  private releases = new Set<EventHandle>();
  private _busy = false;

  constructor(
    private readonly sim: Sim,
    private readonly tty: Model33,
    opts: TypistOptions = {},
  ) {
    this.cps = opts.cps ?? 3.3;
    this.hold = opts.hold ?? ms(45);
    this.newline = opts.newline ?? 'crlf';
  }

  get busy(): boolean {
    return this._busy;
  }

  /** Strokes still to strike. */
  get waiting(): number {
    return this.queue.length;
  }

  /** Type a text; `done` when its last key has been struck. Returns the number of strokes queued. */
  type(text: string, done?: () => void): number {
    return this.strokes(strokesForText(this.tty, text, { newline: this.newline }), done);
  }

  /** Queue strokes; `done` when the last has been struck. */
  strokes(list: Stroke[], done?: () => void): number {
    list.forEach((s, i) => this.queue.push({ stroke: s, then: i === list.length - 1 ? done : undefined }));
    if (!list.length) done?.();
    else if (!this.handle && !this._busy) this.start();
    return list.length;
  }

  /** Stop typing: drop what is still queued and lift the hands. */
  stop(): void {
    this.queue.length = 0;
    this.sim.cancel(this.handle);
    this.handle = null;
    this._busy = false;
  }

  dispose(): void {
    this.stop();
    for (const h of this.releases) this.sim.cancel(h);
    this.releases.clear();
  }

  private start(): void {
    this._busy = true;
    this.handle = this.sim.after(0, () => this.step(), 'the typist starts');
  }

  private step(): void {
    this.handle = null;
    const next = this.queue[0];
    if (!next) {
      this._busy = false;
      return;
    }
    const kb = this.tty.keyboard;
    // the keys are locked while the last character goes out: wait for them to give
    if (!this.tty.canType && next.stroke.key !== 'here-is') {
      this.handle = this.sim.after(ms(10), () => this.step(), 'the typist waits for the keys to unlock');
      return;
    }
    if (next.stroke.key === 'here-is' && (!this.tty.motorOn || this.tty.sending)) {
      this.handle = this.sim.after(ms(10), () => this.step(), 'the typist waits for the keys to unlock');
      return;
    }
    this.queue.shift();
    const s = next.stroke;
    if (s.shift) kb.press('shift', true, 'auto');
    if (s.ctrl) kb.press('ctrl', true, 'auto');
    const went = kb.press(s.key, true, 'auto');
    const lift = this.sim.after(
      this.hold,
      () => {
        this.releases.delete(lift);
        kb.press(s.key, false, 'auto');
        if (s.ctrl) kb.press('ctrl', false, 'auto');
        if (s.shift) kb.press('shift', false, 'auto');
      },
      'the typist lifts the finger',
    );
    this.releases.add(lift);
    if (!went) {
      // refused (a lock the typist didn't see coming): try the same stroke again
      this.queue.unshift(next);
      this.handle = this.sim.after(this.hold + ms(10), () => this.step(), 'the typist tries the key again');
      return;
    }
    next.then?.();
    if (!this.queue.length) {
      this._busy = false;
      return;
    }
    const gap = Math.max(1e6 / Math.max(0.1, this.cps), this.hold + ms(5));
    this.handle = this.sim.after(gap, () => this.step(), 'the typist strikes the next key');
  }
}
