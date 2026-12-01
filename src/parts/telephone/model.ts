/**
 * The telephone set, headless (born at B1; used again at B2, B3 and H5).
 *
 * Its parts, each on the circuit solver and the sim clock:
 *
 *  - CarbonTransmitter: the mouthpiece. Sound moves a diaphragm; the diaphragm
 *    presses a cell of carbon granules between two carbon electrodes, and the
 *    harder they are pressed the better they conduct. So the transmitter is a
 *    resistance that follows the voice: R = R₀ / (1 + s·x), where x (−1…+1) is
 *    how far the diaphragm is pushed in. In a circuit with a battery the
 *    current rises and falls with the voice.
 *  - TelephoneReceiver: the earpiece. A permanent magnet holds an iron
 *    diaphragm bowed toward two pole pieces wound with fine wire; the voice
 *    current adds to the magnet's pull or takes from it, and the diaphragm
 *    moves the air. The permanent magnet is what makes the pull follow the
 *    current in proportion (without it, the pull would follow the current
 *    squared and the sound would come out at twice the pitch).
 *  - HookSwitch: the receiver's weight holds the hook down; lifting the
 *    receiver lets a spring raise it, closing the talking circuit.
 *  - Ringer: the bell. A polarized electromagnet (relay/magnet.ts, kind
 *    'polar') throws a clapper between two gongs at each reversal of the
 *    alternating ringing current, so it trills at twice the current's frequency.
 *  - MagnetoGenerator: the hand crank of a magneto set: about 200 turns a
 *    minute through about 5 : 1 gearing gives about 1,000 cycles a minute
 *    (about 17 Hz) at 65–75 volts.
 *  - TelephoneSet: a set made of those, wired into a station's circuits.
 *
 *   talking circuit:  a ── hook (front contact) ── transmitter ── receiver ── b
 *   ringing circuit:  a ──┬── [cut out while cranking] ── ringer ──┬── b
 *                         └── [cut in while cranking] ── generator ┘   (magneto sets only)
 *
 * The talking and ringing currents are solved in two separate circuits: a
 * condenser kept the battery's steady current out of the bell and let the
 * alternating ringing current through it, and the steady-state solver has no
 * condensers. The stations that use the set say so in their Then panels.
 *
 * Figures (sources in the presets): the solid-back transmitter's common-battery
 * button 25–40 Ω at rest (Fagen 1975 p. 81), local-battery button 5–10 Ω; the
 * bipolar receiver 60–80 Ω (Smith 1911 p. 43); the smallest audible current
 * about 7 × 10⁻⁸ A at 512 Hz (Rayleigh 1894); the bridging ringer 1,000 Ω
 * (Carty 1890; Fagen p. 120); the hand magneto 65–75 V (Miller 1905 p. 113),
 * about 17 Hz (Cyclopedia of Telephony 1911).
 */
import type { Battery, Circuit, Coil, NodeId, Resistor, Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import { boolSignal, type Signal } from '../../core/signal';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { Contacts, type ContactKind, type Lever, type Side } from '../relay/contacts';
import { Electromagnet, type MagnetSpec } from '../relay/magnet';
import { fmtAmps } from '../relay/model';
import { Biquad, clamp, OnePoleHigh, OnePoleLow } from './dsp';

// --- the transmitter ----------------------------------------------------------------

export interface TransmitterPreset {
  label: string;
  /** Resistance at rest, Ω. */
  ohms: number;
  /** How far the resistance swings: fully pressed in it falls to ohms / (1 + swing); fully out it rises to ohms / (1 − 0.95·swing). */
  swing: number;
  /** Sound pressure at the mouthpiece that moves the diaphragm fully, Pa (a loud voice's peaks). */
  fullPa: number;
  /** Where the diaphragm answers best, Hz (instruments of the time peaked near 1,000 Hz). */
  peakHz: number;
  source: string;
}

/**
 * White's solid-back transmitter with the common-battery button, the
 * transmitter of the candlestick desk sets: "usually 25 to 40 ohms" at rest
 * (Fagen 1975 p. 81). How far it swings while speaking is less well recorded:
 * "a granular-carbon transmitter may vary between resistances of 5 to 50 ohms
 * while transmitting a particular tone" (Cyclopedia of Telephony 1911), and
 * Poole gives 50–170 Ω about 100 Ω for the Ericsson. The swing here (down to
 * two-thirds, up to nearly twice the rest value at a loud voice's peaks) is
 * inside those, and assumed.
 */
export const SOLID_BACK_CB: TransmitterPreset = {
  label: 'solid-back transmitter, common-battery button',
  ohms: 32,
  swing: 0.5,
  fullPa: 6,
  peakHz: 1000,
  source: 'Fagen 1975 p. 81 (25–40 Ω); swing assumed, within the Cyclopedia of Telephony 1911 (5–50 Ω) and Poole (50–170 Ω about 100 Ω)',
};

/** The same transmitter with the local-battery button (5–10 Ω, Fagen 1975 p. 81), for a set with its own cells. */
export const SOLID_BACK_LB: TransmitterPreset = {
  ...SOLID_BACK_CB,
  label: 'solid-back transmitter, local-battery button',
  ohms: 7.5,
  source: 'Fagen 1975 p. 81 (5–10 Ω); swing assumed as for the common-battery button',
};

export class CarbonTransmitter {
  readonly resistor: Resistor;
  /** The diaphragm's place at the last sample: −1 (out) … +1 (pressed fully in). */
  x = 0;
  /** Resistance at the last sample, Ω. */
  ohms: number;
  /** Lowest and highest resistance since `resetSpan()` (the Inside card's swing). */
  low: number;
  high: number;
  private readonly hp = new OnePoleHigh(180);
  private readonly lp = Biquad.lowpass(3400, 0.7);
  private readonly peak: Biquad;

  constructor(
    circuit: Circuit,
    a: NodeId,
    b: NodeId,
    readonly preset: TransmitterPreset = SOLID_BACK_CB,
    readonly name = 'transmitter',
  ) {
    this.resistor = circuit.resistor(name, a, b, preset.ohms);
    this.ohms = this.low = this.high = preset.ohms;
    this.peak = Biquad.peaking(preset.peakHz, 1, 6);
  }

  /** The diaphragm answers one sample of sound pressure (Pa); returns its place, −0.95…0.95. */
  diaphragm(pa: number): number {
    const y = this.lp.step(this.peak.step(this.hp.step(pa))) / this.preset.fullPa;
    this.x = clamp(y, -0.95, 0.95);
    return this.x;
  }

  /** The granules' resistance with the diaphragm at x: pressed in, they conduct better. */
  ohmsAt(x: number): number {
    return this.preset.ohms / (1 + this.preset.swing * clamp(x, -0.95, 0.95));
  }

  /** One sample: sound pressure in, resistance out (Ω). */
  step(pa: number): number {
    const r = this.ohmsAt(this.diaphragm(pa));
    this.ohms = r;
    if (r < this.low) this.low = r;
    if (r > this.high) this.high = r;
    return r;
  }

  /** Put the present resistance into the circuit (the solver re-solves; call at a block's end, not every sample). */
  commit(): void {
    this.resistor.setOhms(this.ohms);
  }

  /** Back at rest: no sound (the diaphragm settles). */
  rest(): void {
    this.x = 0;
    this.ohms = this.preset.ohms;
    this.resistor.setOhms(this.ohms);
  }

  resetSpan(): void {
    this.low = this.high = this.ohms;
  }

  state(): Record<string, string | number | boolean> {
    return {
      'at rest': `${this.preset.ohms} Ω`,
      now: `${this.ohms.toFixed(1)} Ω`,
      'swing just now': `${this.low.toFixed(1)}–${this.high.toFixed(1)} Ω`,
      diaphragm: this.x > 0.02 ? 'pressed in: granules packed, conducting better' : this.x < -0.02 ? 'drawn out: granules loose' : 'at rest',
      current: fmtAmps(this.resistor.current),
    };
  }
}

// --- the receiver ---------------------------------------------------------------------

export interface ReceiverPreset {
  label: string;
  /** Resistance of its coils, Ω. */
  ohms: number;
  /** Where the iron diaphragm answers best, Hz. */
  peakHz: number;
  /** The smallest voice current you can hear in it, A rms (Rayleigh 1894: 7 × 10⁻⁸ A at 512 Hz). */
  threshold: number;
  source: string;
}

/** The bipolar hand receiver of the desk sets: coils of 60–80 Ω, a tungsten-steel horseshoe magnet (Smith 1911 p. 43). */
export const BIPOLAR_RECEIVER: ReceiverPreset = {
  label: 'bipolar hand receiver',
  ohms: 70,
  peakHz: 1000,
  threshold: 7e-8,
  source: 'Smith, Modern American Telephony 1911 p. 43 (60–80 Ω); Rayleigh, Phil. Mag. 1894 (7 × 10⁻⁸ A at 512 Hz); Fagen 1975 p. 99 (resonances near 800–1,000 Hz)',
};

export class TelephoneReceiver {
  readonly coil: Coil;
  /** The diaphragm's deflection at the last sample, in units of what 1 mA of voice current gives. */
  x = 0;
  /** RMS of the voice current over the last stretch, A (for the Inside card). */
  level = 0;
  private readonly hp = new OnePoleHigh(150);
  private readonly lp = Biquad.lowpass(3400, 0.7);
  private readonly peak: Biquad;
  private readonly env = new OnePoleLow(8);

  constructor(
    circuit: Circuit,
    a: NodeId,
    b: NodeId,
    readonly preset: ReceiverPreset = BIPOLAR_RECEIVER,
    readonly name = 'receiver',
  ) {
    this.coil = circuit.coil(name, a, b, preset.ohms);
    this.peak = Biquad.peaking(preset.peakHz, 1.2, 6);
  }

  /**
   * One sample: the current through the coils (A; the steady part makes no
   * sound) → the sound at the ear, relative: 1 is what 1 mA of voice current gives.
   */
  step(amps: number): number {
    const ac = this.hp.step(amps);
    const y = this.lp.step(this.peak.step(ac * 1000));
    this.x = y;
    this.level = Math.sqrt(Math.max(0, this.env.step(ac * ac)));
    return y;
  }

  /** Can a voice current of this many amps rms be heard at all? */
  audible(ampsRms: number): boolean {
    return ampsRms >= this.preset.threshold;
  }

  /** Start from a steady current (lifting the receiver must not thump). */
  settle(amps: number): void {
    this.hp.reset(amps);
  }

  state(): Record<string, string | number | boolean> {
    return {
      coils: `${this.preset.ohms} Ω`,
      'steady current': fmtAmps(this.coil.current),
      'voice current': this.level > 1e-9 ? fmtAmps(this.level) + ' rms' : 'none',
      diaphragm: Math.abs(this.x) > 0.02 ? 'moving with the current' : 'still',
      'hearing begins at': fmtAmps(this.preset.threshold),
    };
  }
}

// --- the hook switch ----------------------------------------------------------------------

/**
 * The switch hook: the receiver hanging on it holds it down (on hook, the back
 * stop); lifted off, a spring raises it (off hook, the front stop) and its
 * front contacts close the talking circuit. A Lever, so any contacts in any
 * circuit can hang on it (H. L. Roosevelt's patent, filed 1877).
 *
 * A finger can also press the hook down with the receiver still at the ear
 * (`press(true)`): the contacts open as if the receiver were hung up, and close
 * again when the finger lets go. A short press is a hook flash (a signal to the
 * operator or the exchange); a run of them dials, as people could.
 */
export class HookSwitch implements Lever {
  /** 0 down (receiver on it, or a finger pressing it), 1 up. The view reads `hook.at()`. */
  readonly hook: Motion;
  /** The receiver's journey: 0 hanging on the hook, 1 up at the ear (about 0.45 s). */
  readonly receiver: Motion;
  /** The receiver lifted (it follows lift and hang, not a finger on the hook). */
  readonly off: Signal<boolean>;
  readonly left = new Emitter<Side>();
  readonly struck = new Emitter<Side>();
  readonly contacts: Contacts;
  /** Fires with true when the receiver is lifted, false when hung up. */
  readonly changed = new Emitter<boolean>();
  /** Fires with true when a finger presses the hook down, false when it lets the hook come up. */
  readonly pressed = new Emitter<boolean>();
  private _side: Side = 'back';
  private lifted = false;
  private finger = false;

  constructor(
    private readonly sim: Sim,
    readonly name = 'hook',
    private readonly travel: Time = ms(60),
  ) {
    this.hook = new Motion(sim, 0);
    this.receiver = new Motion(sim, 0);
    this.off = boolSignal(sim, `${name} off hook`, false);
    this.contacts = new Contacts(this);
  }

  get side(): Side {
    return this._side;
  }
  get flying(): boolean {
    return false;
  }
  /** The receiver is off the hook (whether or not a finger holds the hook down). */
  get offHook(): boolean {
    return this.lifted;
  }
  /** A finger is pressing the hook down. */
  get pressedDown(): boolean {
    return this.finger;
  }
  /** The hook is up and its front contacts made: the receiver off and no finger on the hook. */
  get up(): boolean {
    return this._side === 'front';
  }

  /** How long the receiver has been in its present state, µs. */
  since(): Time {
    return this.sim.now - this.off.since;
  }

  /** A contact on the hook: NO closes when the receiver is lifted, NC opens. */
  contact(circuit: Circuit, a: NodeId, b: NodeId, kind: ContactKind = 'NO', name?: string): Switch {
    return this.contacts.add(circuit, a, b, kind, name ?? `${this.name} ${kind === 'NO' ? 'front' : 'back'} contact`);
  }

  lift(): void {
    this.set(true);
  }

  hang(): void {
    this.set(false);
  }

  set(offHook: boolean): void {
    if (offHook === this.lifted) return;
    this.lifted = offHook;
    this.receiver.go(offHook ? 1 : 0, ms(450), 'inOut');
    this.moveHook();
    this.off.set(offHook);
    this.changed.emit(offHook);
  }

  /**
   * A finger on the hook, the receiver staying where it is: down opens the
   * hook's contacts as hanging up would; up lets the spring raise the hook and
   * close them again. With the receiver on the hook a press changes nothing
   * (the hook is down already), but the finger is still there when it is lifted.
   */
  press(down: boolean): void {
    if (down === this.finger) return;
    this.finger = down;
    this.moveHook();
    this.pressed.emit(down);
  }

  /** Put the hook (and its contacts) where the receiver and the finger leave it. */
  private moveHook(): void {
    const up = this.lifted && !this.finger;
    const side: Side = up ? 'front' : 'back';
    if (side === this._side) return;
    this.hook.go(up ? 1 : 0, this.travel, 'out');
    this._side = side;
    this.left.emit(up ? 'back' : 'front');
    this.struck.emit(side);
  }

  state(): Record<string, string | number | boolean> {
    if (this.lifted && this.finger) return { receiver: 'lifted, the hook pressed down by a finger: talking circuit open' };
    return { receiver: this.lifted ? 'lifted: hook up, talking circuit closed' : 'on the hook: talking circuit open' };
  }

  dispose(): void {
    this.contacts.dispose();
    this.changed.clear();
    this.pressed.clear();
  }
}

// --- the bell ------------------------------------------------------------------------------------

export interface RingerPreset extends MagnetSpec {
  label: string;
  ohms: number;
  source: string;
}

/**
 * The bridging polarized ringer (Watson's polarized bell, 1878; Carty's
 * 1,000 Ω bridging ringer, 1890, which "needs at least 75 V": Fagen 1975
 * p. 120). The pull-in current and the times are assumed.
 */
export const BRIDGING_RINGER: RingerPreset = {
  label: 'bridging polarized ringer, 1,000 Ω',
  ohms: 1000,
  kind: 'polar',
  pullIn: 0.02,
  tau: ms(4),
  travel: ms(7),
  travelBack: ms(7),
  source: 'Watson 1878 (polarized ringer), Carty 1890 (1,000 Ω bridging): Fagen 1975 pp. 116, 120; pull-in and times assumed',
};

export type Gong = 'left' | 'right';

export class Ringer {
  readonly coil: Coil;
  readonly magnet: Electromagnet;
  /** Every strike of the clapper on a gong. */
  readonly struck = new Emitter<Gong>();
  strikes = 0;
  lastStrike: Time | null = null;
  private readonly off: () => void;

  constructor(
    private readonly sim: Sim,
    circuit: Circuit,
    a: NodeId,
    b: NodeId,
    readonly preset: RingerPreset = BRIDGING_RINGER,
    readonly name = 'bell',
  ) {
    this.coil = circuit.coil(`${name} coils`, a, b, preset.ohms);
    this.magnet = new Electromagnet(sim, name, preset, [{ coil: this.coil }]);
    const strike = (side: Side) => {
      this.strikes++;
      this.lastStrike = this.sim.now;
      this.struck.emit(side === 'front' ? 'left' : 'right');
    };
    this.magnet.struck.on(strike);
    this.off = () => this.magnet.struck.clear();
  }

  /** The clapper: 0 against the right gong, 1 against the left. */
  get clapper(): Motion {
    return this.magnet.armature;
  }

  /** Has it struck within the last `within` µs? */
  ringing(within: Time = ms(120)): boolean {
    return this.lastStrike !== null && this.sim.now - this.lastStrike <= within;
  }

  state(): Record<string, string | number | boolean> {
    return {
      coils: `${this.preset.ohms} Ω`,
      'ringing current': fmtAmps(Math.abs(this.magnet.drive())),
      'throws at': `${fmtAmps(this.preset.pullIn)} either way`,
      clapper: this.ringing() ? 'trilling between the gongs' : 'still',
      strikes: this.strikes,
    };
  }

  dispose(): void {
    this.off();
    this.magnet.dispose();
    this.struck.clear();
  }
}

// --- the hand generator ------------------------------------------------------------------------------

export interface MagnetoPreset {
  label: string;
  /** EMF at the usual cranking speed, volts rms. */
  volts: number;
  /** Turns of the crank a minute. */
  crankRpm: number;
  /** Turns of the armature for one of the crank. */
  gear: number;
  /** Resistance of the armature winding, Ω. */
  ohms: number;
  source: string;
}

/**
 * The hand magneto: "65–75 volts effective" (Miller 1905 p. 113); about 200
 * crank turns a minute through about 5 : 1 gearing, about 1,000 cycles a minute
 * (Cyclopedia of Telephony 1911; Fagen p. 120). The armature's resistance is assumed.
 */
export const HAND_MAGNETO: MagnetoPreset = {
  label: 'hand magneto generator',
  volts: 70,
  crankRpm: 200,
  gear: 5,
  ohms: 500,
  source: 'Miller 1905 p. 113 (65–75 V); Cyclopedia of Telephony 1911 (200 turns a minute, about 5 : 1); armature resistance assumed',
};

/** Steps per cycle in which the ringing current is solved. */
const STEPS_PER_CYCLE = 12;

export class MagnetoGenerator {
  readonly emf: Battery;
  /** Closed while the crank turns: the generator is put across the line. */
  readonly cutIn: Switch;
  /** Opened while the crank turns: the set's own bell is cut out. */
  ringerCutOut: Switch | null = null;
  readonly turned = new Emitter<boolean>();
  private _turning = false;
  private t0: Time = 0;
  private angle0 = 0;
  private stopTicks: (() => void) | null = null;

  constructor(
    private readonly sim: Sim,
    circuit: Circuit,
    a: NodeId,
    b: NodeId,
    readonly preset: MagnetoPreset = HAND_MAGNETO,
    readonly name = 'generator',
  ) {
    const inner = circuit.node(`${name} armature`);
    this.cutIn = circuit.switch(`${name} cut-in`, a, inner, false);
    this.emf = circuit.battery(name, inner, b, 0, preset.ohms);
  }

  get turning(): boolean {
    return this._turning;
  }

  /** Cycles a second of the current it makes. */
  get hz(): number {
    return (this.preset.crankRpm * this.preset.gear) / 60;
  }

  /** The crank's angle at time t, radians. */
  crankAngle(t: Time = this.sim.now): number {
    if (!this._turning) return this.angle0;
    return this.angle0 + ((2 * Math.PI * this.preset.crankRpm) / 60) * ((t - this.t0) / 1e6);
  }

  /** EMF at time t if turning, V (the sine it makes). */
  emfAt(t: Time = this.sim.now): number {
    if (!this._turning) return 0;
    return this.preset.volts * Math.SQRT2 * Math.sin(2 * Math.PI * this.hz * ((t - this.t0) / 1e6));
  }

  /** Start or stop turning the crank. */
  turn(on: boolean): void {
    if (on === this._turning) return;
    if (on) {
      this.angle0 = this.crankAngle();
      this.t0 = this.sim.now;
      this._turning = true;
      this.ringerCutOut?.set(false);
      this.cutIn.set(true);
      const step = Math.round(1e6 / (this.hz * STEPS_PER_CYCLE));
      const tick = () => this.emf.setVolts(this.emfAt());
      tick();
      this.stopTicks = this.sim.every(step, tick, `${this.name}: ringing current`);
    } else {
      this.angle0 = this.crankAngle();
      this._turning = false;
      this.stopTicks?.();
      this.stopTicks = null;
      this.emf.setVolts(0);
      this.cutIn.set(false);
      this.ringerCutOut?.set(true);
    }
    this.turned.emit(on);
  }

  state(): Record<string, string | number | boolean> {
    return {
      crank: this._turning ? `turning, ${this.preset.crankRpm} a minute` : 'still',
      makes: `${this.preset.volts} V at ${this.hz.toFixed(1)} Hz while turned`,
      'now': `${this.emfAt().toFixed(0)} V`,
      armature: `${this.preset.ohms} Ω`,
    };
  }

  dispose(): void {
    this.stopTicks?.();
    this.turned.clear();
  }
}

// --- the whole set ---------------------------------------------------------------------------------------

export interface TelephoneSetOptions {
  name: string;
  /** The talking circuit, and the set's two terminals in it. */
  talk: { circuit: Circuit; a: NodeId; b: NodeId };
  /** The ringing circuit: the bell (and the generator of a magneto set) are bridged across a–b. */
  ring?: { circuit: Circuit; a: NodeId; b: NodeId };
  /** A hand generator: true for the usual one. */
  magneto?: boolean | MagnetoPreset;
  transmitter?: TransmitterPreset;
  receiver?: ReceiverPreset;
  ringer?: RingerPreset;
}

export class TelephoneSet {
  readonly name: string;
  readonly hook: HookSwitch;
  readonly transmitter: CarbonTransmitter;
  readonly receiver: TelephoneReceiver;
  readonly ringer: Ringer | null;
  readonly generator: MagnetoGenerator | null;
  /** The hook's front contact in the talking circuit. */
  readonly talkContact: Switch;
  readonly talkCircuit: Circuit;

  constructor(sim: Sim, o: TelephoneSetOptions) {
    this.name = o.name;
    const c = o.talk.circuit;
    this.talkCircuit = c;
    this.hook = new HookSwitch(sim, `${o.name} hook`);
    const n1 = c.node(`${o.name}: after the hook`);
    const n2 = c.node(`${o.name}: between transmitter and receiver`);
    this.talkContact = this.hook.contact(c, o.talk.a, n1, 'NO', `${o.name} hook contact`);
    this.transmitter = new CarbonTransmitter(c, n1, n2, o.transmitter ?? SOLID_BACK_CB, `${o.name} transmitter`);
    this.receiver = new TelephoneReceiver(c, n2, o.talk.b, o.receiver ?? BIPOLAR_RECEIVER, `${o.name} receiver`);
    let ringer: Ringer | null = null;
    let generator: MagnetoGenerator | null = null;
    if (o.ring) {
      const r = o.ring.circuit;
      const nb = r.node(`${o.name}: bell side`);
      const cut = r.switch(`${o.name} bell cut-out`, o.ring.a, nb, true);
      ringer = new Ringer(sim, r, nb, o.ring.b, o.ringer ?? BRIDGING_RINGER, `${o.name} bell`);
      if (o.magneto) {
        generator = new MagnetoGenerator(sim, r, o.ring.a, o.ring.b, o.magneto === true ? HAND_MAGNETO : o.magneto, `${o.name} generator`);
        generator.ringerCutOut = cut;
      }
    }
    this.ringer = ringer;
    this.generator = generator;
  }

  get offHook(): boolean {
    return this.hook.offHook;
  }

  /** The talking path's steady resistance off hook (transmitter at rest and receiver), Ω. */
  get talkOhms(): number {
    return this.transmitter.preset.ohms + this.receiver.preset.ohms;
  }

  /** Current through the talking path now (solved), A. */
  get current(): number {
    return this.talkContact.closed ? this.receiver.coil.current : 0;
  }

  state(): Record<string, string | number | boolean> {
    return {
      receiver: this.offHook ? 'off the hook' : 'on the hook',
      'talking current': fmtAmps(this.current),
      transmitter: `${this.transmitter.ohms.toFixed(1)} Ω (${this.transmitter.preset.ohms} at rest)`,
      ...(this.ringer ? { bell: this.ringer.ringing() ? 'ringing' : 'quiet' } : {}),
      ...(this.generator ? { crank: this.generator.turning ? 'turning' : 'still' } : {}),
    };
  }

  dispose(): void {
    this.hook.dispose();
    this.ringer?.dispose();
    this.generator?.dispose();
  }
}

export function createTelephoneSet(sim: Sim, o: TelephoneSetOptions): TelephoneSet {
  return new TelephoneSet(sim, o);
}
