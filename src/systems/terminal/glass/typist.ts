/**
 * A person at a glass terminal's keys: types text through the real keyboard
 * part, one stroke at a time, holding SHIFT or CTRL where a character needs
 * them, and presses named keys (the arrows, PF1, RETURN). Auto-carry, Learn
 * demos, missions and the bench's own computer keyboard use it.
 *
 *   const op = new GlassTypist(sim, vt100, { cps: 5 });
 *   op.type('who\n');                    // \n is RETURN
 *   op.keys(['left', 'left', 'pf1']);     // named keys
 */
import type { EventHandle, Sim } from '../../../core/sim';
import { ms, type Time } from '../../../core/time';
import type { KeyDef } from '../../../parts/keyboard';
import type { GlassTerminal } from './terminal';

export interface GlassStroke {
  /** The key's id on the terminal's keyboard ('A', '1', 'cr', 'space', 'up', 'pf1'). */
  key: string;
  shift?: boolean;
  ctrl?: boolean;
  /** The character this stroke is for ('' for a key that types none, like an arrow). */
  ch: string;
}

/** The strokes that type `ch` on this terminal, or null if no key types it. A new line is RETURN. */
export function glassStrokesFor(term: GlassTerminal, ch: string): GlassStroke[] | null {
  const keys = term.keyboard.defs;
  const find = (pred: (k: KeyDef) => boolean) => keys.find(pred);
  if (ch === '\n' || ch === '\r') return [{ key: 'cr', ch: '\r' }];
  if (ch === '\t') return [{ key: 'tab', ch }];
  if (ch === '\b') return [{ key: 'backspace', ch }];
  if (ch === '\u007f') return [{ key: 'delete', ch }];
  if (ch === '\x1b') return [{ key: 'esc', ch }];
  if (ch === ' ') return [{ key: 'space', ch }];
  const code = ch.charCodeAt(0);
  if (ch.length === 1 && code < 0x20) {
    const g = String.fromCharCode(code | 0x60);
    const k = find((x) => x.kind === 'char' && x.char === g);
    return k ? [{ key: k.id, ctrl: true, ch }] : null;
  }
  const plain = find((x) => x.kind === 'char' && x.char === ch);
  if (plain) return [{ key: plain.id, ch }];
  const shifted = find((x) => x.kind === 'char' && x.alt === ch);
  if (shifted) return [{ key: shifted.id, shift: true, ch }];
  const folded = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (folded !== ch && folded.length === 1) return glassStrokesFor(term, folded);
  return null;
}

export interface GlassTypistOptions {
  /** Strokes a second. Default 5 (about 60 words a minute). */
  cps?: number;
  /** How long each key is held down, µs. */
  hold?: Time;
}

export class GlassTypist {
  cps: number;
  readonly hold: Time;
  private readonly queue: { stroke: GlassStroke; then?: () => void }[] = [];
  private handle: EventHandle | null = null;
  private readonly releases = new Set<EventHandle>();
  private _busy = false;

  constructor(
    private readonly sim: Sim,
    private readonly term: GlassTerminal,
    opts: GlassTypistOptions = {},
  ) {
    this.cps = opts.cps ?? 5;
    this.hold = opts.hold ?? ms(40);
  }

  get busy(): boolean {
    return this._busy;
  }

  get waiting(): number {
    return this.queue.length;
  }

  /** Type text (characters no key types are skipped); `done` when its last key has gone down. */
  type(text: string, done?: () => void): number {
    const list: GlassStroke[] = [];
    for (const ch of text) list.push(...(glassStrokesFor(this.term, ch) ?? []));
    return this.strokes(list, done);
  }

  /** Press named keys in turn ('left', 'pf1', 'cr', 'delete'). */
  keys(ids: string[], done?: () => void): number {
    return this.strokes(
      ids.map((key) => ({ key, ch: '' })),
      done,
    );
  }

  strokes(list: GlassStroke[], done?: () => void): number {
    list.forEach((s, i) => this.queue.push({ stroke: s, then: i === list.length - 1 ? done : undefined }));
    if (!list.length) done?.();
    else if (!this.handle && !this._busy) {
      this._busy = true;
      this.handle = this.sim.after(0, () => this.step(), 'the typist starts');
    }
    return list.length;
  }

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

  private step(): void {
    this.handle = null;
    const next = this.queue.shift();
    if (!next) {
      this._busy = false;
      return;
    }
    const kb = this.term.keyboard;
    const s = next.stroke;
    if (s.shift) kb.press('shift', true, 'auto');
    if (s.ctrl) kb.press('ctrl', true, 'auto');
    kb.press(s.key, true, 'auto');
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
    next.then?.();
    if (!this.queue.length) {
      this._busy = false;
      return;
    }
    const gap = Math.max(1e6 / Math.max(0.1, this.cps), this.hold + ms(5));
    this.handle = this.sim.after(gap, () => this.step(), 'the typist strikes the next key');
  }
}
