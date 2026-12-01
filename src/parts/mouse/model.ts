/**
 * The mouse (born at I3; the Alto's mouse at I4 and the workstations after
 * are further variants): a box you move on the table, whose motion becomes
 * numbers the computer turns into a pointer's position.
 *
 * The 1968 SRI mouse (Engelbart's patent, US 3,541,541, filed 1967): two
 * wheels with their axes at right angles, each rim standing out through the
 * bottom of the case, and a ball bearing as the third point of support. "The
 * knife-edged wheels each rolled in just one direction ... Each slid without
 * turning when the mouse was moved in the other direction" (Computer History
 * Museum). Each wheel turns the shaft of a multiturn potentiometer, so its
 * angle is a voltage: "The mouse produces two analog voltages as the two
 * wheels rotate, each changing in proportion to the X or Y movement over the
 * table top. These voltages control — via an A/D converter, the computer's
 * memory, and the display generator — the coordinates of a tracking spot"
 * (Engelbart, NASA CR-1270, 1969). A potentiometer has end stops: at a stop
 * its wheel locks and skids, and the user lifts the mouse and sets it down
 * again; lifted, the wheels turn nothing, so the spot stays put.
 *
 * Motion is in the TABLE's frame (x to the right, z toward you, metres) and
 * the mouse's own frame turns with it (yaw, counter-clockwise seen from
 * above). Each wheel measures only the part of ITS contact point's motion
 * along its rolling direction, so turning the mouse in place moves the spot,
 * and a mouse held at an angle moves the spot at that angle.
 *
 * The patent also describes digital transducers (an incremental encoder and
 * an up/down counter): `transducer.kind === 'encoder'` counts wheel turns
 * with no end stops, the form later mice took. Headless; times are the sim's.
 */
import { Emitter } from '../../core/emitter';
import { boolSignal, numSignal, type Signal } from '../../core/signal';
import type { Sim } from '../../core/sim';

export interface WheelSpec {
  name: string;
  /** Where the wheel touches the table, in the mouse's frame (m): x to its right, z toward its tail (your hand). */
  at: [number, number];
  /** The direction it rolls in, mouse frame, a unit vector (x, z). Moving that way turns it forward. */
  rolls: [number, number];
  /** Wheel diameter, m. */
  diameter: number;
  /**
   * A ball mouse's roller: where its hub is drawn, mouse frame (x, height, z), m, against the ball
   * (the view's only use; the model reads the motion at `at`, the ball's place).
   */
  hub?: [number, number, number];
}

export interface PotTransducer {
  kind: 'potentiometer';
  /** Turns from stop to stop (a multiturn potentiometer). */
  turns: number;
  /** Volts across the potentiometer: its wiper gives 0 at one stop, this at the other. */
  volts: number;
  /** Bits of the A/D converter that reads the wiper voltage. */
  adcBits: number;
}

export interface EncoderTransducer {
  kind: 'encoder';
  /** Counts per wheel turn (quadrature: four edges per slot). */
  countsPerTurn: number;
}

export interface MouseVariant {
  id: string;
  name: string;
  year: number;
  /** The X wheel (rolls left–right) and the Y wheel (rolls forward–back). */
  wheels: [WheelSpec, WheelSpec];
  transducer: PotTransducer | EncoderTransducer;
  buttons: number;
  /** Case outside, m. */
  body: { width: number; length: number; height: number };
  /** The third point of support, mouse frame (m), if any. */
  bearing?: [number, number];
  /** Other points of support (ball bearings), mouse frame (m). */
  bearings?: [number, number][];
  /**
   * A ball mouse: the ball that rolls on the table, mouse frame (x, z) and diameter, m. Its two
   * rollers (the wheels, with a `hub`) are turned by the ball, not by the table.
   */
  ball?: { at: [number, number]; diameter: number };
  /** Materials for the case and the buttons (default: the SRI mouse's wood and black). */
  look?: { case: string; button: string };
  /** How it is described on the Inside card. */
  source: string;
}

/**
 * The SRI mouse of the 1968 demonstration: three buttons on top, the cord out
 * of the front, two knife-edged wheels on potentiometers. The case size is the
 * Computer History Museum's production-run three-button SRI mouse (2⅜ × 2¾ ×
 * 4 in); the wheels' size and places, the potentiometers' turns and the A/D
 * converter's bits are assumed (no figure was found): see the I3 Then panel.
 */
export const MOUSE_SRI_1968: MouseVariant = {
  id: 'sri-1968',
  name: 'SRI mouse (1968)',
  year: 1968,
  wheels: [
    { name: 'X wheel', at: [0, 0.026], rolls: [1, 0], diameter: 0.025 },
    { name: 'Y wheel', at: [0.022, -0.004], rolls: [0, -1], diameter: 0.025 },
  ],
  transducer: { kind: 'potentiometer', turns: 3, volts: 10, adcBits: 10 },
  buttons: 3,
  body: { width: 0.07, length: 0.102, height: 0.06 },
  bearing: [-0.02, -0.032],
  source: 'Engelbart, US patent 3,541,541 (filed 21 June 1967); NASA CR-1270 (1969)',
};

/**
 * The Alto's mouse (Xerox PARC, 1973 on; Bill English's group): three
 * buttons on top, and underneath "three ball bearings, and the x and y
 * rotations of one of these bearings are sensed by the Alto" (Thacker et al.,
 * CSL-79-11, 1979), by "two encoders which digitize its position as it is
 * rolled over a table-top" (Alto Hardware Manual, 1979). Its resolution is
 * "approximately 100 points per inch" (HW79): here each roller turns once an
 * inch of travel and counts 100 a turn. Encoders count, with no end stops.
 * The case size and the ball's, the rollers' and the bearings' sizes and
 * places are assumed (no figures were found).
 */
export const MOUSE_ALTO_1973: MouseVariant = {
  id: 'alto-1973',
  name: 'Alto mouse (1973)',
  year: 1973,
  wheels: [
    { name: 'X roller', at: [0, 0.012], rolls: [1, 0], diameter: 0.0254 / Math.PI, hub: [0.0095 + 0.0254 / Math.PI / 2, 0.0095, 0.012] },
    { name: 'Y roller', at: [0, 0.012], rolls: [0, -1], diameter: 0.0254 / Math.PI, hub: [0, 0.0095, 0.012 - 0.0095 - 0.0254 / Math.PI / 2] },
  ],
  transducer: { kind: 'encoder', countsPerTurn: 100 },
  buttons: 3,
  body: { width: 0.075, length: 0.1, height: 0.04 },
  bearings: [
    [-0.025, -0.03],
    [0.025, -0.03],
  ],
  ball: { at: [0, 0.012], diameter: 0.019 },
  look: { case: 'mouse-alto', button: 'mouse-button' },
  source: 'Thacker et al., "Alto: A Personal Computer" (CSL-79-11, 1979); Alto Hardware Manual (1979): three buttons, a sensed ball bearing, two encoders, about 100 points an inch',
};

/**
 * The Xerox Star's mouse (1981): two buttons, SELECT and ADJUST (Smith et
 * al., AFIPS NCC 1982). Its insides are drawn and counted as the Alto's
 * (assumed: no description of its mechanism was found).
 */
export const MOUSE_STAR_1981: MouseVariant = {
  ...MOUSE_ALTO_1973,
  id: 'star-1981',
  name: 'Star mouse (1981)',
  year: 1981,
  buttons: 2,
  look: { case: 'mouse-star', button: 'mouse-button' },
  source: 'Smith, Irby, Kimball, Verplank and Harslem, "The Star User Interface: An Overview", AFIPS NCC 1982: two buttons, SELECT and ADJUST; the mechanism assumed to be the Alto’s',
};

export interface WheelState {
  /** Net turning, radians (forward positive), from the middle of the potentiometer's travel. */
  angle: number;
  /** Total distance it has slid sideways without turning, m. */
  slid: number;
  /** Total distance it was pushed along its rolling direction while locked at a stop (skidding), m. */
  skidded: number;
  /** Sliding sideways or skidding just now (last move). */
  slipping: boolean;
  /** At a stop of the potentiometer (−1 low, +1 high, 0 free). */
  atStop: -1 | 0 | 1;
}

export interface MouseReading {
  /** The two numbers the computer gets: A/D codes (potentiometers) or counts (encoders). */
  x: number;
  y: number;
}

export class Mouse {
  /** Position of the case's centre on the table, m. */
  x: number;
  z: number;
  /** Turn of the case, radians, counter-clockwise seen from above. */
  yaw = 0;
  lifted = false;
  readonly wheels: [WheelState, WheelState];
  readonly buttons: boolean[];
  /** Wiper voltages (potentiometers) or count signals, for the Wire lens. */
  readonly xOut: Signal<number>;
  readonly yOut: Signal<number>;
  readonly buttonSignals: Signal<boolean>[];
  /** Fires after any motion or button change. */
  readonly changed = new Emitter<void>();
  /** Total distance the case has moved on the table (not counting lifted moves), m. */
  travelled = 0;
  /** Sim time of the last motion. */
  movedAt = -Infinity;

  constructor(
    readonly sim: Sim,
    readonly variant: MouseVariant = MOUSE_SRI_1968,
    at: [number, number] = [0, 0],
  ) {
    this.x = at[0];
    this.z = at[1];
    this.wheels = [blankWheel(), blankWheel()];
    this.buttons = Array.from({ length: variant.buttons }, () => false);
    this.xOut = numSignal(sim, `${variant.wheels[0].name} ${variant.transducer.kind === 'potentiometer' ? 'volts' : 'counts'}`, this.output(0));
    this.yOut = numSignal(sim, `${variant.wheels[1].name} ${variant.transducer.kind === 'potentiometer' ? 'volts' : 'counts'}`, this.output(1));
    this.buttonSignals = this.buttons.map((_, i) => boolSignal(sim, `button ${i + 1}`));
  }

  /** The angle range a wheel can turn through, ± radians from the middle (Infinity for an encoder). */
  get travel(): number {
    const t = this.variant.transducer;
    return t.kind === 'potentiometer' ? t.turns * Math.PI : Infinity;
  }

  /** How far the case can move along one wheel's direction from the middle to a stop, m. */
  get reach(): number {
    return this.travel * (this.variant.wheels[0].diameter / 2);
  }

  /** Move the case on the table by (dx, dz) metres and turn it by dyaw radians, as one smooth motion. */
  move(dx: number, dz: number, dyaw = 0): void {
    const dist = Math.hypot(dx, dz) + Math.abs(dyaw) * 0.05;
    const n = Math.max(1, Math.ceil(dist / 0.002));
    for (const w of this.wheels) w.slipping = false;
    for (let i = 0; i < n; i++) this.step(dx / n, dz / n, dyaw / n);
    this.movedAt = this.sim.now;
    this.publish();
  }

  /** Turn the case in place about its centre. */
  turn(dyaw: number): void {
    this.move(0, 0, dyaw);
  }

  /** Lift the case off the table (the wheels turn nothing) or set it down. */
  setLifted(on: boolean): void {
    if (this.lifted === on) return;
    this.lifted = on;
    this.changed.emit();
  }

  press(button: number, down: boolean): void {
    if (button < 0 || button >= this.buttons.length || this.buttons[button] === down) return;
    this.buttons[button] = down;
    this.buttonSignals[button].set(down);
    this.changed.emit();
  }

  /** Volts on a potentiometer's wiper (0 at the low stop … `volts` at the high one). */
  voltage(i: 0 | 1): number {
    const t = this.variant.transducer;
    if (t.kind !== 'potentiometer') return 0;
    return t.volts * (0.5 + this.wheels[i].angle / (2 * this.travel));
  }

  /** What the computer reads now: the A/D converter's codes, or the encoders' counts. */
  read(): MouseReading {
    return { x: this.code(0), y: this.code(1) };
  }

  /** The A/D code for one wheel (potentiometers), or its count (encoders). */
  code(i: 0 | 1): number {
    const t = this.variant.transducer;
    if (t.kind === 'potentiometer') {
      const max = 2 ** t.adcBits - 1;
      return Math.round((this.voltage(i) / t.volts) * max);
    }
    // (a hair of slack, so a whole number of turns summed from many small steps counts whole)
    return Math.floor((this.wheels[i].angle / (2 * Math.PI)) * t.countsPerTurn + 1e-6);
  }

  /** The largest code the converter gives (potentiometers), or Infinity. */
  get codeMax(): number {
    const t = this.variant.transducer;
    return t.kind === 'potentiometer' ? 2 ** t.adcBits - 1 : Infinity;
  }

  /** Wheel turns from the middle (for readouts). */
  turns(i: 0 | 1): number {
    return this.wheels[i].angle / (2 * Math.PI);
  }

  /** A contact point (mouse frame) in the table's frame for a given yaw. */
  private worldOf(at: [number, number], yaw: number): [number, number] {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    return [this.x + at[0] * c + at[1] * s, this.z - at[0] * s + at[1] * c];
  }

  private step(dx: number, dz: number, dyaw: number): void {
    const yaw0 = this.yaw;
    const yaw1 = yaw0 + dyaw;
    if (!this.lifted) {
      this.variant.wheels.forEach((spec, i) => {
        const w = this.wheels[i];
        const [x0, z0] = this.worldOf(spec.at, yaw0);
        // where the contact point goes: the case moves, then turns about its centre
        const c = Math.cos(yaw1);
        const s = Math.sin(yaw1);
        const x1 = this.x + dx + spec.at[0] * c + spec.at[1] * s;
        const z1 = this.z + dz - spec.at[0] * s + spec.at[1] * c;
        const mx = x1 - x0;
        const mz = z1 - z0;
        // the wheel's rolling direction and its axle's direction, at the middle of the step
        const ym = (yaw0 + yaw1) / 2;
        const cm = Math.cos(ym);
        const sm = Math.sin(ym);
        const rx = spec.rolls[0] * cm + spec.rolls[1] * sm;
        const rz = -spec.rolls[0] * sm + spec.rolls[1] * cm;
        const along = mx * rx + mz * rz;
        const across = mx * -rz + mz * rx;
        const r = spec.diameter / 2;
        const want = w.angle + along / r;
        const lim = this.travel;
        const got = Math.max(-lim, Math.min(lim, want));
        if (got !== want) {
          // locked at the potentiometer's stop: the wheel skids instead of turning
          w.skidded += Math.abs(want - got) * r;
          w.slipping = true;
        }
        w.angle = got;
        w.atStop = got >= lim ? 1 : got <= -lim ? -1 : 0;
        if (Math.abs(across) > 1e-7) {
          w.slid += Math.abs(across);
          w.slipping = true;
        }
      });
      this.travelled += Math.hypot(dx, dz);
    }
    this.x += dx;
    this.z += dz;
    this.yaw = yaw1;
  }

  private output(i: 0 | 1): number {
    return this.variant.transducer.kind === 'potentiometer' ? this.voltage(i) : this.code(i);
  }

  private publish(): void {
    this.xOut.set(this.output(0));
    this.yOut.set(this.output(1));
    this.changed.emit();
  }

  dispose(): void {
    this.changed.clear();
  }
}

function blankWheel(): WheelState {
  return { angle: 0, slid: 0, skidded: 0, slipping: false, atStop: 0 };
}

export function createMouse(sim: Sim, variant: MouseVariant = MOUSE_SRI_1968, at: [number, number] = [0, 0]): Mouse {
  return new Mouse(sim, variant, at);
}
