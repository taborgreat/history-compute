/**
 * The Morse embossing register (1844): clockwork draws a paper strip between
 * two rollers; while current flows, an electromagnet pulls a lever whose steel
 * points press the paper up into grooves in a roller, embossing a raised line.
 * A short current leaves a dot, a long one a dash, and the strip keeps them to
 * be read by eye. Headless.
 *
 * From Vail (The American Electro Magnetic Telegraph, 1845): a weight on a cord
 * drives the gear train, "the rate being determined by the adjustment of the
 * wings of the fly"; the pen has "three steel points ... each of which strike
 * into its own appropriate groove in the steel roller"; the strip is "one and a
 * half inches in width", wound in coils about 15 inches across.
 *
 * Paper speed: no figure was found for Morse's register. The default, 4 feet a
 * minute (20 mm/s), is the only period figure found, for a later ink recorder
 * (Prescott, Electricity and the Electric Telegraph, 1878, p. 494).
 *
 * The clockwork here starts the moment the first stroke comes and runs down
 * after `runOn` of silence: the receiving clerk released and stopped it by hand.
 */
import type { Circuit, Coil, NodeId } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import type { Motion } from '../../core/motion';
import type { Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { Electromagnet, type MagnetSpec } from '../relay/magnet';
import { fmtAmps } from '../relay/model';

/** One embossed mark: where on the strip (metres from the start of the paper) and when. */
export interface EmbossedMark {
  from: number;
  /** Null while the points are still pressed. */
  to: number | null;
  t0: Time;
  t1: Time | null;
}

export interface RegisterPreset extends MagnetSpec {
  label: string;
  ohms: number;
  source: string;
}

/**
 * A register worked straight from the line, as on the 1844 line (Vail describes
 * no relay). The 20 Ω winding is assumed; the 0.1 A pull-in follows from Prescott
 * (1860): 50 Grove cells work a register only at about 50 miles.
 */
export const MAIN_LINE_REGISTER: RegisterPreset = {
  label: 'register, main-line magnet',
  ohms: 20,
  pullIn: 0.1,
  dropOut: 0.06,
  tau: ms(4),
  travel: ms(8),
  travelBack: ms(9),
  source: 'pull-in from Prescott 1860 (register at about 50 miles on 50 Grove cells); winding and times assumed',
};

/** A register worked by a relay from a local battery (winding and figures assumed, like a local sounder's but stronger). */
export const LOCAL_REGISTER: RegisterPreset = {
  label: 'register, local magnet',
  ohms: 4,
  pullIn: 0.2,
  dropOut: 0.12,
  tau: ms(4),
  travel: ms(8),
  travelBack: ms(9),
  source: 'assumed (a heavier stroke than a local sounder)',
};

export interface RegisterOptions extends MagnetSpec {
  name?: string;
  label?: string;
  circuit: Circuit;
  a: NodeId;
  b: NodeId;
  ohms: number;
  /** Paper speed, metres a second (default 4 feet a minute). */
  paperSpeed?: number;
  /** Strip width, metres (default 1.5 inches). */
  stripWidth?: number;
  /** How long the clockwork runs on after the last stroke (default 6 s). */
  runOn?: Time;
}

export const FOUR_FEET_A_MINUTE = (4 * 0.3048) / 60;

export class Register {
  readonly coil: Coil;
  readonly magnet: Electromagnet;
  readonly paperSpeed: number;
  readonly stripWidth: number;
  /** Every mark embossed so far. */
  readonly marks: EmbossedMark[] = [];
  /** The points came down / went up. */
  readonly stroke = new Emitter<{ down: boolean; t: Time }>();
  private label: string;
  private running = false;
  private pos0 = 0;
  private tStart: Time = 0;
  private stopAt: EventHandle | null = null;
  private readonly runOn: Time;

  constructor(
    readonly sim: Sim,
    readonly name: string,
    opts: RegisterOptions,
  ) {
    this.label = opts.label ?? 'register';
    this.paperSpeed = opts.paperSpeed ?? FOUR_FEET_A_MINUTE;
    this.stripWidth = opts.stripWidth ?? 1.5 * 0.0254;
    this.runOn = opts.runOn ?? sec(6);
    this.coil = opts.circuit.coil(`${name} magnet`, opts.a, opts.b, opts.ohms);
    this.magnet = new Electromagnet(sim, name, opts, [{ coil: this.coil }]);
    this.magnet.struck.on((side) => side === 'front' && this.pointsDown());
    this.magnet.left.on((side) => side === 'front' && this.pointsUp());
  }

  /** The lever: 0 at rest, 1 with the points pressed into the paper. */
  get lever(): Motion {
    return this.magnet.armature;
  }
  /** True while the points are pressed. */
  get down(): Signal<boolean> {
    return this.magnet.operated;
  }
  /** Is the clockwork running? */
  get moving(): boolean {
    return this.running;
  }

  /** Metres of paper drawn past the points by time t. */
  paperAt(t: Time = this.sim.now): number {
    return this.running ? this.pos0 + (this.paperSpeed * Math.max(0, t - this.tStart)) / 1e6 : this.pos0;
  }

  /** Put a differently wound magnet in (main-line or local). */
  rewind(p: RegisterPreset): void {
    this.label = p.label;
    this.coil.setOhms(p.ohms);
    this.magnet.setSpec(p);
  }

  state(): Record<string, string | number | boolean> {
    const m = this.magnet;
    return {
      instrument: this.label,
      points: m.side === 'front' && !m.flying ? 'pressed into the paper' : 'lifted',
      clockwork: this.running ? `running, ${(this.paperSpeed * 1000).toFixed(0)} mm/s` : 'stopped',
      'paper drawn': `${(this.paperAt() * 100).toFixed(1)} cm`,
      marks: this.marks.length,
      'magnet current': fmtAmps(m.drive()),
      'pulls in at': fmtAmps(m.pullIn),
    };
  }

  dispose(): void {
    this.sim.cancel(this.stopAt);
    this.magnet.dispose();
    this.stroke.clear();
  }

  private start(): void {
    this.sim.cancel(this.stopAt);
    this.stopAt = null;
    if (this.running) return;
    this.pos0 = this.paperAt();
    this.tStart = this.sim.now;
    this.running = true;
  }

  private runDownLater(): void {
    this.sim.cancel(this.stopAt);
    this.stopAt = this.sim.after(
      this.runOn,
      () => {
        this.pos0 = this.paperAt();
        this.running = false;
        this.stopAt = null;
      },
      `${this.name}: clockwork stopped`,
    );
  }

  private pointsDown(): void {
    this.start();
    this.marks.push({ from: this.paperAt(), to: null, t0: this.sim.now, t1: null });
    if (this.marks.length > 20000) this.marks.splice(0, this.marks.length - 20000);
    this.stroke.emit({ down: true, t: this.sim.now });
  }

  private pointsUp(): void {
    const m = this.marks[this.marks.length - 1];
    if (m && m.to === null) {
      m.to = this.paperAt();
      m.t1 = this.sim.now;
    }
    this.runDownLater();
    this.stroke.emit({ down: false, t: this.sim.now });
  }
}

export function createRegister(sim: Sim, opts: RegisterOptions): Register {
  return new Register(sim, opts.name ?? 'register', opts);
}
