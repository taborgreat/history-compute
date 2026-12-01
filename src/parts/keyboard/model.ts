/**
 * The keyboard (a carried part, spec 1.3): born at A3b on the 1874 typewriter,
 * the same object on the teleprinter (A5), the Model 33 (A7) and the VT100 (I1).
 * Headless, on the sim clock.
 *
 * What it is: a set of key levers, one per character, in the Sholes and
 * Glidden arrangement (QWERTY). Pressing a key carries its lever down; the
 * machine it belongs to decides what the lever does (swing a typebar, set
 * five code bars, set seven). Shift keys select the other character on each
 * key (a platen shift on the 1878 Remington, a code on the teleprinter, a
 * bit on the Model 33).
 *
 *   const kb = createKeyboard(sim, layout('sholes-glidden-1874'));
 *   kb.pressed.on(({ key }) => typewriter.strike(key.char!));
 *   kb.press('Q', true); kb.press('Q', false);       // a hand
 *   kb.tap('Q', ms(60));                             // an auto-typist: down, then up 60 ms later
 *   kb.lock = (key) => (busy ? 'locked while a character goes out' : null);
 *
 * The model keeps each key's travel as a Motion (the view reads it), counts
 * strokes, and lets the machine refuse a key (`lock`): a teleprinter's keys
 * lock while its transmitter is sending.
 */
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import type { KeyboardLayout, KeyDef, ShiftKind } from './layouts';

export type KeyHand = 'hand' | 'auto';

export interface KeyEvent {
  key: KeyDef;
  t: Time;
  by: KeyHand;
  /** Shift keys held at the time (for keyboards whose shift is a held key). */
  shifts: ShiftKind[];
}

export interface KeyboardOptions {
  /** How long a key takes to go down (and, ×1.3, to come back up), µs. Default 12 ms. */
  travel?: Time;
}

interface KeyState {
  def: KeyDef;
  travel: Motion;
  down: boolean;
  since: Time;
  by: KeyHand;
}

export class Keyboard {
  readonly partId = 'keyboard-qwerty';
  readonly pressed = new Emitter<KeyEvent>();
  readonly released = new Emitter<KeyEvent>();
  /** A key the machine would not let go down (see `lock`), with the reason. */
  readonly refused = new Emitter<KeyEvent & { reason: string }>();
  /** The machine's say: return a reason to refuse a key, or null to let it go down. */
  lock: ((key: KeyDef) => string | null) | null = null;
  /** Keys pressed so far (accepted). */
  strokes = 0;
  /** The last key accepted. */
  last: KeyEvent | null = null;

  private readonly keys = new Map<string, KeyState>();
  private readonly travelUs: Time;
  private readonly pending = new Set<EventHandle>();

  constructor(
    private readonly sim: Sim,
    readonly layout: KeyboardLayout,
    opts: KeyboardOptions = {},
  ) {
    this.travelUs = opts.travel ?? ms(12);
    for (const def of layout.keys) this.keys.set(def.id, { def, travel: new Motion(sim, 0), down: false, since: sim.now, by: 'hand' });
  }

  /** Every key, in layout order. */
  get defs(): KeyDef[] {
    return this.layout.keys;
  }

  key(id: string): KeyDef | undefined {
    return this.keys.get(id)?.def;
  }

  isDown(id: string): boolean {
    return this.keys.get(id)?.down ?? false;
  }

  /** How far down a key is now, 0–1 (the view reads this every frame). */
  travel(id: string, t: Time = this.sim.now): number {
    return this.keys.get(id)?.travel.at(t) ?? 0;
  }

  /** Keys held down now. */
  held(): KeyDef[] {
    return [...this.keys.values()].filter((k) => k.down).map((k) => k.def);
  }

  /** Shift keys held now. */
  shifts(): ShiftKind[] {
    return this.held()
      .filter((k) => k.kind === 'shift' && k.shift)
      .map((k) => k.shift!);
  }

  /**
   * Press (true) or release (false) a key at sim.now. Returns false if the key
   * doesn't exist, is already in that state, or the machine refuses it.
   */
  press(id: string, down: boolean, by: KeyHand = 'hand'): boolean {
    const k = this.keys.get(id);
    if (!k || k.down === down) return false;
    const now = this.sim.now;
    if (down) {
      const reason = this.lock?.(k.def) ?? null;
      if (reason) {
        this.refused.emit({ key: k.def, t: now, by, shifts: this.shifts(), reason });
        // the lever moves a little and stops against the lock bar
        k.travel.go(0.2, this.travelUs * 0.4, 'out');
        this.sim.after(this.travelUs, () => k.travel.go(0, this.travelUs, 'out'));
        return false;
      }
      k.down = true;
      k.since = now;
      k.by = by;
      k.travel.go(1, this.travelUs, 'in');
      this.strokes++;
      const e: KeyEvent = { key: k.def, t: now, by, shifts: this.shifts().filter((s) => s !== k.def.shift || k.def.kind !== 'shift') };
      this.last = e;
      this.pressed.emit(e);
    } else {
      k.down = false;
      k.since = now;
      k.travel.go(0, this.travelUs * 1.3, 'out');
      this.released.emit({ key: k.def, t: now, by, shifts: this.shifts() });
    }
    return true;
  }

  /** Press a key and let it go after `hold` µs (an auto-typist's stroke). Returns whether it went down. */
  tap(id: string, hold: Time = ms(60), by: KeyHand = 'auto'): boolean {
    if (!this.press(id, true, by)) return false;
    const h = this.sim.after(
      hold,
      () => {
        this.pending.delete(h);
        this.press(id, false, by);
      },
      `key ${id} up`,
    );
    this.pending.add(h);
    return true;
  }

  /**
   * Tap a key at sim time `t` (now or a little ahead): input that arrived
   * between two animation frames keeps its real spacing (see InputClock).
   */
  tapAt(t: Time, id: string, hold: Time = ms(60), by: KeyHand = 'hand'): void {
    if (t <= this.sim.now) {
      this.tap(id, hold, by);
      return;
    }
    const h = this.sim.at(
      t,
      () => {
        this.pending.delete(h);
        this.tap(id, hold, by);
      },
      `key ${id} struck`,
    );
    this.pending.add(h);
  }

  /** Press or release a key at sim time `t` (now or a little ahead). */
  pressAt(t: Time, id: string, down: boolean, by: KeyHand = 'hand'): void {
    if (t <= this.sim.now) {
      this.press(id, down, by);
      return;
    }
    const h = this.sim.at(
      t,
      () => {
        this.pending.delete(h);
        this.press(id, down, by);
      },
      `key ${id} ${down ? 'down' : 'up'}`,
    );
    this.pending.add(h);
  }

  /** Let every key up (a hand lifted from the keyboard). */
  releaseAll(by: KeyHand = 'hand'): void {
    for (const k of this.keys.values()) if (k.down) this.press(k.def.id, false, by);
  }

  /**
   * Which key types `ch`, and whether it needs the other case. Capitals-only
   * and code keyboards match letters in either case.
   */
  keyFor(ch: string): { key: KeyDef; alt: boolean } | null {
    return keyForChar(this.layout, ch);
  }

  /** For the Inside card. */
  state(): Record<string, string | number | boolean> {
    const held = this.held().map((k) => k.label || k.id);
    return {
      layout: `${this.layout.name} (${this.layout.year})`,
      keys: this.layout.keys.length,
      'keys down': held.length ? held.join(' + ') : 'none',
      strokes: this.strokes,
      'last key': this.last ? this.last.key.label || this.last.key.id : '—',
      cases: this.layout.cases === 'capitals' ? 'capitals only' : this.layout.cases === 'code' ? 'shift sent as a code' : 'shift key',
    };
  }

  dispose(): void {
    for (const h of this.pending) this.sim.cancel(h);
    this.pending.clear();
    this.pressed.clear();
    this.released.clear();
    this.refused.clear();
  }
}

export function createKeyboard(sim: Sim, layout: KeyboardLayout, opts?: KeyboardOptions): Keyboard {
  return new Keyboard(sim, layout, opts);
}

/** Which key of a layout types `ch` (and whether in the other case), or null. */
export function keyForChar(l: KeyboardLayout, ch: string): { key: KeyDef; alt: boolean } | null {
  if (ch === ' ') {
    const sp = l.keys.find((k) => k.kind === 'space');
    return sp ? { key: sp, alt: false } : null;
  }
  for (const k of l.keys) if (k.char === ch) return { key: k, alt: false };
  for (const k of l.keys) if (k.alt === ch) return { key: k, alt: true };
  if (l.cases !== 'cases') {
    const up = ch.toUpperCase();
    for (const k of l.keys) if (k.char === up) return { key: k, alt: false };
  }
  return null;
}

/**
 * A computer key (KeyboardEvent.key) to the key on this keyboard that stands
 * in the same place or types the same character: letters in either case,
 * digits and signs by their legends, Enter to RETURN / CAR RET, Shift to a
 * shift key. Returns null when the keyboard has no such key.
 */
export function keyIdForComputerKey(l: KeyboardLayout, key: string): string | null {
  if (key === ' ' || key === 'Spacebar') return l.keys.find((k) => k.kind === 'space')?.id ?? null;
  if (key === 'Enter') return l.keys.find((k) => k.fn === 'return')?.id ?? null;
  if (key === 'Shift') return l.keys.find((k) => k.kind === 'shift' && (k.shift === 'shift' || k.shift === 'upper'))?.id ?? null;
  if (key === 'Backspace') return l.keys.find((k) => k.fn === 'backspace' || k.fn === 'rubout')?.id ?? null;
  if (key === 'Delete') return l.keys.find((k) => k.fn === 'delete' || k.fn === 'rubout')?.id ?? null;
  if (key === 'Escape') return l.keys.find((k) => k.fn === 'escape')?.id ?? null;
  if (key === 'Tab') return l.keys.find((k) => k.fn === 'tab')?.id ?? null;
  if ([...key].length !== 1) return null;
  return keyForChar(l, key)?.key.id ?? null;
}
