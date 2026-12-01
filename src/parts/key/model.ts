/**
 * The telegraph key: a spring-loaded lever. Pressing it carries the lever from
 * its back stop down to its front contact; the spring lifts it back when you
 * let go. How long it is held is the signal. Headless.
 *
 * Like a relay's armature, the key's lever can work any number of contacts in
 * any circuits: a front (NO) contact that closes the line when pressed, and a
 * back (NC) contact that is closed at rest (the European open-circuit key
 * received through it; a pole changer's lever is a key with both).
 *
 * The model measures every press and every gap (µs), for the operator's own
 * ear and the Paper lens. Its contact closes the instant the key is pressed and
 * opens the instant it is let go: the finger's travel is part of the press.
 */
import type { Circuit, NodeId, Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import { boolSignal, type Signal } from '../../core/signal';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { Contacts, type ContactKind, type Lever, type Side } from '../relay/contacts';

export type KeyHand = 'hand' | 'auto';

export interface KeyStroke {
  /** When the key went down, µs. */
  t: Time;
  /** How long it was held (on release), µs. */
  held?: Time;
  /** How long it had been up before this press (null for the first), µs. */
  gap: Time | null;
  by: KeyHand;
}

export class TelegraphKey implements Lever {
  /** Lever position: 0 up (back stop), 1 down on the contact. */
  readonly lever: Motion;
  readonly down: Signal<boolean>;
  readonly left = new Emitter<Side>();
  readonly struck = new Emitter<Side>();
  readonly contacts: Contacts;
  /** Fires when the key goes down. */
  readonly pressed = new Emitter<KeyStroke>();
  /** Fires when it comes up, with how long it was held. */
  readonly released = new Emitter<KeyStroke>();
  /** Every stroke so far (the last 2000). */
  readonly strokes: KeyStroke[] = [];
  /** Who worked it last. */
  by: KeyHand = 'hand';

  private _side: Side = 'back';
  private lastUp: Time | null = null;
  private current: KeyStroke | null = null;

  constructor(
    private readonly sim: Sim,
    readonly name = 'key',
    /** How long the lever takes to cross its gap, for the view (µs). */
    private readonly travel: Time = ms(4),
  ) {
    this.lever = new Motion(sim, 0);
    this.down = boolSignal(sim, `${name} down`, false);
    this.contacts = new Contacts(this);
  }

  get side(): Side {
    return this._side;
  }
  get flying(): boolean {
    return false;
  }
  get isDown(): boolean {
    return this._side === 'front';
  }

  /** A contact worked by the lever: NO closes when pressed, NC opens when pressed. */
  contact(circuit: Circuit, a: NodeId, b: NodeId, kind: ContactKind = 'NO', name?: string): Switch {
    return this.contacts.add(circuit, a, b, kind, name ?? `${this.name} ${kind === 'NO' ? 'front' : 'back'} contact`);
  }

  /** Press (true) or release (false) at sim.now. Repeats are ignored. */
  press(down: boolean, by: KeyHand = 'hand'): void {
    if (down === this.isDown) return;
    const now = this.sim.now;
    this.by = by;
    if (down) {
      this.lever.go(1, this.travel, 'out');
      this._side = 'front';
      this.left.emit('back');
      this.struck.emit('front');
      this.current = { t: now, gap: this.lastUp === null ? null : now - this.lastUp, by };
      this.strokes.push(this.current);
      if (this.strokes.length > 2000) this.strokes.splice(0, this.strokes.length - 2000);
      this.down.set(true);
      this.pressed.emit(this.current);
    } else {
      this.lever.go(0, this.travel * 1.5, 'out');
      this._side = 'back';
      this.left.emit('front');
      this.struck.emit('back');
      this.lastUp = now;
      const s = this.current;
      if (s) s.held = now - s.t;
      this.current = null;
      this.down.set(false);
      if (s) this.released.emit(s);
    }
  }

  /** How long the key has been in its present state, µs. */
  since(): Time {
    return this.sim.now - this.down.since;
  }

  state(): Record<string, string | number | boolean> {
    const last = [...this.strokes].reverse().find((s) => s.held !== undefined);
    return {
      lever: this.isDown ? 'pressed: contact closed' : 'up: contact open',
      'last press': last?.held !== undefined ? `${Math.round(last.held / 1000)} ms` : '—',
      presses: this.strokes.length,
      'worked by': this.by === 'auto' ? 'the auto-operator' : 'you',
    };
  }

  dispose(): void {
    this.contacts.dispose();
    this.pressed.clear();
    this.released.clear();
  }
}

export function createKey(sim: Sim, name?: string): TelegraphKey {
  return new TelegraphKey(sim, name);
}
