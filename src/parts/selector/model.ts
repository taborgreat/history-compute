/**
 * The two-motion Strowger switch ("up and around"), headless: born at B3. The
 * mechanism only; the relay sets that work it (a connector, a group selector)
 * are in circuits.ts.
 *
 * How it works (the Inside card):
 *  1. A vertical shaft carries the wipers. Its upper part has two ratchets: ten
 *     ring-shaped teeth (the vertical ratchet) and long upright teeth (the
 *     rotary ratchet). Below hangs the bank: ten levels, one above the other,
 *     each a half-circle of ten contacts.
 *  2. Each stroke of the VERTICAL magnet's armature lifts the shaft one level
 *     with a pawl on the ring teeth; each stroke of the ROTARY magnet's turns it
 *     one contact with a pawl on the upright teeth. A double dog (two holding
 *     pawls) falls in behind each step, so the shaft stays where it was put.
 *     Its place is a COUNT of strokes, exactly as a ratchet's is (the shared
 *     ratchet part does the counting).
 *  3. At its normal place the wipers stand clear of the bank. The first rotary
 *     step carries them onto contact 1 of the level the shaft was lifted to; once
 *     in the bank they cannot rise any more. Past the tenth contact some
 *     switches have an 11th step, where cam springs tell the circuit "no free
 *     outlet on this level".
 *  4. Springs worked by the shaft tell the relays where it is: the vertical
 *     off-normal springs (operated from the first vertical step until the shaft
 *     is home), the rotary off-normal springs (from the first rotary step) and
 *     the 11th-step springs.
 *  5. The RELEASE magnet knocks the double dog out. A spring wound up by the
 *     rotary steps turns the shaft back to its normal angle, and then the shaft
 *     drops by its own weight to the bottom; the off-normal springs fall back,
 *     which opens the release magnet's circuit.
 *
 * Sources: Strowger's patent 447,918 (1891); Keith and the Ericksons' patent
 * 638,249 (1899: semicircular banks, the up-and-around motion); R. B. Hill,
 * "The Early Years of the Strowger System", Bell Laboratories Record, March
 * 1953; J. A. Scowcroft, "The SE50 Strowger Selector", GEC Telecommunications
 * No. 16 (1953): the off-normal (N, NR) and 11th-step (S) springs, the
 * interrupter springs. Magnet resistances, thresholds and times, the level
 * pitch and the restoring speed are ASSUMED (no period figures found).
 */
import type { Circuit, Coil, NodeId, Switch } from '../../core/circuit';
import { Emitter, type Unsub } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { Ratchet } from '../ratchet/model';
import { Contacts, type ContactKind, type Lever, type Side } from '../relay/contacts';
import { Electromagnet, type MagnetSpec } from '../relay/magnet';
import { fmtAmps } from '../relay/model';

/** A stepping magnet: its winding and how it pulls. */
export interface StepMagnetSpec extends MagnetSpec {
  /** Resistance of the winding, Ω. */
  ohms: number;
}

/**
 * The switch's three magnets. ASSUMED figures for a 48 V exchange battery: a
 * stepping magnet draws over an ampere and its armature takes about a hundredth
 * of a second to throw the shaft; light enough to follow a dial's ten pulses a
 * second with room to spare, and, when the rotary magnet drives itself through
 * its interrupter springs, to hunt at about 30 steps a second (Scowcroft 1953:
 * "approximately 30 steps per second" for an earth-testing selector).
 */
export const STROWGER_MAGNETS: Record<'vertical' | 'rotary' | 'release', StepMagnetSpec> = {
  vertical: { ohms: 35, pullIn: 0.45, dropOut: 0.25, tau: ms(4), travel: ms(12), travelBack: ms(10) },
  rotary: { ohms: 35, pullIn: 0.45, dropOut: 0.25, tau: ms(4), travel: ms(14), travelBack: ms(14) },
  release: { ohms: 35, pullIn: 0.45, dropOut: 0.25, tau: ms(4), travel: ms(10), travelBack: ms(10) },
};

/** Where a magnet's winding sits: between nodes a and b of a circuit. */
export interface CoilPlace {
  circuit: Circuit;
  a: NodeId;
  b: NodeId;
}

/**
 * A pile of contact springs worked by a cam or a lug on the shaft (the
 * off-normal springs, the 11th-step springs): a Lever, so make (NO) and break
 * (NC) contacts can hang on it in any circuit.
 */
export class SpringSet implements Lever {
  readonly left = new Emitter<Side>();
  readonly struck = new Emitter<Side>();
  readonly contacts: Contacts;
  /** Fires with true when operated, false when it falls back. */
  readonly changed = new Emitter<boolean>();
  private _side: Side = 'back';

  constructor(readonly name: string) {
    this.contacts = new Contacts(this);
  }

  get side(): Side {
    return this._side;
  }
  get flying(): boolean {
    return false;
  }
  get operated(): boolean {
    return this._side === 'front';
  }

  /** A contact on the springs: NO (make) closes when operated, NC (break) opens. */
  contact(circuit: Circuit, a: NodeId, b: NodeId, kind: ContactKind = 'NO', name?: string): Switch {
    return this.contacts.add(circuit, a, b, kind, name ?? `${this.name} ${kind === 'NO' ? 'make' : 'break'}`);
  }

  set(on: boolean): void {
    if (on === this.operated) return;
    const from = this._side;
    this._side = on ? 'front' : 'back';
    this.left.emit(from);
    this.struck.emit(this._side);
    this.changed.emit(on);
  }

  dispose(): void {
    this.contacts.dispose();
    this.changed.clear();
    this.left.clear();
    this.struck.clear();
  }
}

export type Motion2 = 'vertical' | 'rotary';

export interface SelectorStep {
  motion: Motion2;
  /** The shaft's level and the wipers' rotary step after the stroke. */
  level: number;
  position: number;
  /** False if the stroke did not move the shaft (a stop held it). */
  moved: boolean;
  t: Time;
}

export interface StrowgerOptions {
  name?: string;
  /** Where each magnet's winding sits. */
  vertical: CoilPlace;
  rotary: CoilPlace;
  release: CoilPlace;
  /** Levels in the bank (10). */
  levels?: number;
  /** Contacts on each level (10). */
  contacts?: number;
  /** An 11th rotary step past the last contact, with its cam springs (group selectors). Default true. */
  eleventhStep?: boolean;
  magnets?: Partial<Record<'vertical' | 'rotary' | 'release', StepMagnetSpec>>;
  /** Height of one level step, m (assumed 4 mm): sets how long the shaft takes to drop home. */
  levelPitch?: number;
  /** The restoring spring turns the wipers back this fast, µs per rotary step (assumed 6 ms). */
  restorePerStep?: Time;
}

/** The two-motion switch: shaft, wipers, three magnets, two ratchets, double dog, springs. */
export class StrowgerSwitch {
  readonly name: string;
  readonly levels: number;
  readonly contacts: number;
  readonly eleventh: boolean;
  readonly levelPitch: number;
  readonly vertical: { coil: Coil; magnet: Electromagnet; ratchet: Ratchet };
  readonly rotary: { coil: Coil; magnet: Electromagnet; ratchet: Ratchet };
  readonly release: { coil: Coil; magnet: Electromagnet };
  readonly verticalOffNormal: SpringSet;
  readonly rotaryOffNormal: SpringSet;
  readonly eleventhStepSprings: SpringSet;
  /** After every stroke of the vertical or the rotary magnet. */
  readonly stepped = new Emitter<SelectorStep>();
  /** The release magnet has knocked the dog out: the shaft is on its way home. */
  readonly releasing = new Emitter<{ level: number; position: number; t: Time }>();
  /** The shaft is home (normal) again. */
  readonly restored = new Emitter<{ t: Time }>();
  /** Strokes that moved the shaft, each way, since the bench was set up. */
  verticalSteps = 0;
  rotarySteps = 0;
  releases = 0;
  /** When the shaft last left normal, and when it was last home (µs). */
  offNormalAt: Time | null = null;
  homeAt: Time | null = null;
  private _releasing = false;
  private readonly magnetContacts: Record<'vertical' | 'rotary' | 'release', Contacts>;
  private readonly handles = new Set<EventHandle>();
  private readonly offs: Unsub[] = [];
  private readonly restorePerStep: Time;

  constructor(
    private readonly sim: Sim,
    o: StrowgerOptions,
  ) {
    this.name = o.name ?? 'Strowger switch';
    this.levels = o.levels ?? 10;
    this.contacts = o.contacts ?? 10;
    this.eleventh = o.eleventhStep ?? true;
    this.levelPitch = o.levelPitch ?? 0.004;
    this.restorePerStep = o.restorePerStep ?? ms(6);
    const spec = (k: 'vertical' | 'rotary' | 'release') => o.magnets?.[k] ?? STROWGER_MAGNETS[k];
    const magnet = (k: 'vertical' | 'rotary' | 'release', place: CoilPlace, label: string) => {
      const s = spec(k);
      const coil = place.circuit.coil(`${this.name}: ${label} coil`, place.a, place.b, s.ohms);
      return { coil, magnet: new Electromagnet(sim, `${this.name}: ${label}`, s, [{ coil }]) };
    };
    const v = magnet('vertical', o.vertical, 'vertical magnet');
    const r = magnet('rotary', o.rotary, 'rotary magnet');
    const z = magnet('release', o.release, 'release magnet');
    this.vertical = { ...v, ratchet: new Ratchet(sim, `${this.name}: vertical ratchet`, { teeth: this.levels + 1 }) };
    this.rotary = { ...r, ratchet: new Ratchet(sim, `${this.name}: rotary ratchet`, { teeth: this.contacts + 2 }) };
    this.release = z;
    this.magnetContacts = { vertical: new Contacts(v.magnet), rotary: new Contacts(r.magnet), release: new Contacts(z.magnet) };
    this.verticalOffNormal = new SpringSet(`${this.name}: vertical off-normal springs`);
    this.rotaryOffNormal = new SpringSet(`${this.name}: rotary off-normal springs`);
    this.eleventhStepSprings = new SpringSet(`${this.name}: 11th-step springs`);

    // the pawls: one tooth for every stroke of each armature
    this.offs.push(this.vertical.ratchet.driveFrom(v.magnet, () => v.magnet.travel));
    this.offs.push(this.rotary.ratchet.driveFrom(r.magnet, () => r.magnet.travel));
    this.updateStops();
    this.offs.push(
      this.vertical.ratchet.stepped.on((s) => this.onStep('vertical', !s.slipped && !s.held)),
      this.rotary.ratchet.stepped.on((s) => this.onStep('rotary', !s.slipped && !s.held)),
      // the release magnet knocks the double dog out of both ratchets
      z.magnet.struck.on((side) => {
        if (side === 'front') this.startRelease();
      }),
    );
  }

  // --- where it is ------------------------------------------------------------------------------

  /** The level the shaft stands at: 0 at normal, 1–10. */
  get level(): number {
    return this.vertical.ratchet.position;
  }

  /** The wipers' rotary step: 0 clear of the bank, 1–10 on a contact, 11 the 11th step. */
  get position(): number {
    return this.rotary.ratchet.position;
  }

  /** True while the shaft is spinning home or dropping. */
  get restoring(): boolean {
    return this._releasing;
  }

  /** At normal: bottom level, wipers clear of the bank, not moving. */
  get normal(): boolean {
    return !this._releasing && this.level === 0 && this.position === 0;
  }

  /** The bank contact under the wipers, or null (clear of the bank, on the 11th step, or on the way home). */
  wipers(): { level: number; contact: number } | null {
    if (this._releasing || this.level < 1 || this.position < 1 || this.position > this.contacts) return null;
    return { level: this.level, contact: this.position };
  }

  /** The digits that bring the wipers to an outlet: level 4, contact 7 is '47' (10 is dialled as 0). */
  static digits(level: number, contact: number): string {
    return `${level % 10}${contact % 10}`;
  }

  /** The outlet a pair of digits reaches: '47' is level 4, contact 7; '0' means 10. */
  static outletOf(number: string): { level: number; contact: number } {
    const d = (c: string) => (c === '0' ? 10 : Number(c));
    return { level: d(number.charAt(0)), contact: d(number.charAt(1)) };
  }

  // --- extra contacts ----------------------------------------------------------------------------

  /** A contact worked by one of the magnets' armatures (NO closes when it pulls). */
  magnetContact(which: 'vertical' | 'rotary' | 'release', circuit: Circuit, a: NodeId, b: NodeId, kind: ContactKind = 'NO', name?: string): Switch {
    return this.magnetContacts[which].add(circuit, a, b, kind, name ?? `${this.name}: ${which} magnet ${kind === 'NO' ? 'make' : 'break'}`);
  }

  /**
   * The rotary magnet's interrupter springs: a break contact on its own armature.
   * Put it in series with the rotary magnet and the magnet drives itself, a step
   * at a time, for as long as its circuit is closed (a selector hunting).
   */
  interrupter(circuit: Circuit, a: NodeId, b: NodeId): Switch {
    return this.magnetContact('rotary', circuit, a, b, 'NC', `${this.name}: rotary interrupter springs`);
  }

  // --- by hand ------------------------------------------------------------------------------------

  /** Set the shaft at a place with no strokes (a switch already holding a call when the bench is set up). */
  park(level: number, position: number): void {
    level = Math.max(0, Math.min(this.levels, Math.round(level)));
    position = Math.max(0, Math.min(this.contacts + (this.eleventh ? 1 : 0), Math.round(position)));
    this.vertical.ratchet.set(level);
    this.rotary.ratchet.set(level > 0 ? position : 0);
    this.verticalOffNormal.set(level > 0);
    this.rotaryOffNormal.set(this.position > 0);
    this.eleventhStepSprings.set(this.eleventh && this.position === this.contacts + 1);
    if (level > 0) this.offNormalAt = this.sim.now;
    this.updateStops();
  }

  // --- the Inside card -------------------------------------------------------------------------------

  state(): Record<string, string | number | boolean> {
    const w = this.wipers();
    return {
      shaft: this._releasing ? 'spinning home and dropping' : this.level === 0 ? 'at normal (bottom)' : `lifted to level ${this.level}`,
      wipers: w ? `on contact ${w.contact} of level ${w.level}: line ${StrowgerSwitch.digits(w.level, w.contact)}` : this.position === this.contacts + 1 ? 'on the 11th step: past the last contact' : this.position > 0 ? 'turned, off the bank' : 'clear of the bank',
      'vertical magnet': `${armature(this.vertical.magnet)} · ${fmtAmps(this.vertical.magnet.drive())}`,
      'rotary magnet': `${armature(this.rotary.magnet)} · ${fmtAmps(this.rotary.magnet.drive())}`,
      'release magnet': `${armature(this.release.magnet)} · ${fmtAmps(this.release.magnet.drive())}`,
      'vertical off-normal springs': this.verticalOffNormal.operated ? 'operated' : 'normal',
      'rotary off-normal springs': this.rotaryOffNormal.operated ? 'operated' : 'normal',
      'steps (up, round)': `${this.verticalSteps}, ${this.rotarySteps}`,
    };
  }

  dispose(): void {
    for (const h of this.handles) this.sim.cancel(h);
    this.handles.clear();
    for (const off of this.offs) off();
    this.vertical.ratchet.dispose();
    this.rotary.ratchet.dispose();
    for (const c of Object.values(this.magnetContacts)) c.dispose();
    this.vertical.magnet.dispose();
    this.rotary.magnet.dispose();
    this.release.magnet.dispose();
    this.verticalOffNormal.dispose();
    this.rotaryOffNormal.dispose();
    this.eleventhStepSprings.dispose();
    this.stepped.clear();
    this.releasing.clear();
    this.restored.clear();
  }

  // --- the mechanism ----------------------------------------------------------------------------------

  private later(dt: Time, fn: () => void, label: string): void {
    const h = this.sim.after(
      dt,
      () => {
        this.handles.delete(h);
        fn();
      },
      label,
    );
    this.handles.add(h);
  }

  /**
   * Where each pawl is stopped: the shaft cannot rise past the top level, nor at
   * all once the wipers are in the bank; the wipers cannot turn past the last
   * step; nothing moves while the shaft is on its way home.
   */
  private updateStops(): void {
    const v = this.vertical.ratchet;
    const r = this.rotary.ratchet;
    if (this._releasing) {
      v.holdAt(v.tooth);
      r.holdAt(r.tooth);
      return;
    }
    v.holdAt(this.position > 0 ? v.tooth : this.levels);
    r.holdAt(this.contacts + (this.eleventh ? 1 : 0));
  }

  private onStep(motion: Motion2, moved: boolean): void {
    if (moved) {
      if (motion === 'vertical') {
        this.verticalSteps++;
        if (!this.verticalOffNormal.operated) {
          this.offNormalAt = this.sim.now;
          this.verticalOffNormal.set(true);
        }
      } else {
        this.rotarySteps++;
        if (!this.rotaryOffNormal.operated) this.rotaryOffNormal.set(true);
        if (this.eleventh && this.position === this.contacts + 1) this.eleventhStepSprings.set(true);
      }
    }
    this.updateStops();
    this.stepped.emit({ motion, level: this.level, position: this.position, moved, t: this.sim.now });
  }

  private startRelease(): void {
    if (this._releasing || (this.level === 0 && this.position === 0)) return;
    const level = this.level;
    const position = this.position;
    this._releasing = true;
    this.releases++;
    this.updateStops();
    this.releasing.emit({ level, position, t: this.sim.now });
    // the restoring spring turns the wipers back out of the bank to the normal angle
    const turn = position * this.restorePerStep;
    this.rotary.ratchet.set(0, turn);
    this.updateStops();
    this.later(
      turn,
      () => {
        this.rotaryOffNormal.set(false);
        this.eleventhStepSprings.set(false);
        // then the shaft drops by its own weight: t = √(2h/g)
        const drop = level > 0 ? Math.round(Math.sqrt((2 * level * this.levelPitch) / 9.81) * 1e6) : 0;
        this.vertical.ratchet.set(0, drop);
        this.updateStops();
        this.later(
          drop,
          () => {
            this._releasing = false;
            this.verticalOffNormal.set(false);
            this.homeAt = this.sim.now;
            this.updateStops();
            this.restored.emit({ t: this.sim.now });
          },
          `${this.name}: the shaft lands at normal`,
        );
      },
      `${this.name}: the wipers are back at the normal angle`,
    );
  }
}

function armature(m: Electromagnet): string {
  if (m.flying) return m.bound === 'front' ? 'pulling' : 'falling back';
  return m.side === 'front' ? 'pulled' : 'released';
}

export function createStrowgerSwitch(sim: Sim, o: StrowgerOptions): StrowgerSwitch {
  return new StrowgerSwitch(sim, o);
}
