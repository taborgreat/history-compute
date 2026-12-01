/**
 * The manual switchboard, headless (born at B2): a common-battery lamp board of
 * the Western Electric No. 1 kind (Louisville, 1897: the first board with
 * cut-off and supervisory relays; Kingsbury 1915 p. 391), as worked until the
 * 1920s. Every relay is the relay part (born at A2), every lamp a lamp on the
 * circuit solver.
 *
 *   each line, its own loop, fed from the common battery (24 V):
 *     battery ─ line relay ─ cut-off relay's back contact ─┐
 *     battery ─ [plug of a cord in this jack] ─ supervisory relay (‖ 31 Ω) ─ repeating-coil winding ─┤
 *                                                              └─ the subscriber's line ─ telephone ─ back
 *   line lamps:   battery ─ line relay's front contact ─ line lamp            (lit while the subscriber's loop is closed)
 *   each cord's sleeve: battery ─ supervisory lamp ─ 80 Ω ─ [plug in jack k] ─ cut-off relay k
 *                       the supervisory relay's front contact puts 40 Ω across the lamp (dark while off hook)
 *   ringing:      ringing machine ─ [ringing key, calling plug in jack k] ─ the line ─ the subscriber's bell
 *
 * What happens (and what you can watch):
 *  - Lift a receiver: the loop closes through the line relay, which pulls in and
 *    lights the line lamp under that subscriber's jack.
 *  - Plug the answering cord in: its sleeve current pulls the cut-off relay,
 *    which takes the line relay off the line (the line lamp goes out); the
 *    loop is now fed through the cord's supervisory relay. The cord's
 *    supervisory lamp is lit while that subscriber's receiver is on the hook
 *    and dark while it is off.
 *  - The listening key puts the operator's headset across the cord.
 *  - The ringing key (it springs back) cuts the calling side off the cord and
 *    puts the ringing machine on the called line; the bell rings while held.
 *  - Both supervisory lamps lit means both have hung up: take the cords down.
 *
 * Figures: 24 V (Fagen 1975 pp. 500, 508); supervisory relay about 20 Ω,
 * shunted by about 31 Ω; a 12 V supervisory lamp with about 80 Ω in series,
 * darkened by 40 Ω across it (Cyclopedia of Telephony 1911, vol. 2, ch.
 * XXVI); 24 V lamps of about 0.1 A (ch. XXII); ringing machines 16⅔ Hz at
 * 75–110 V until 1917 (Fagen pp. 120–121). ASSUMED: the line relay's 100 Ω
 * and the cut-off relay's 30 Ω windings, the repeating coil's 40 Ω of
 * windings in each side, every relay's pull-in current and times, and the
 * ringing machine's 50 Ω.
 */
import { Circuit, type Lamp, type NodeId, type Resistor, type Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { createRelay, fmtAmps, type Relay } from '../relay/model';

export type CordEndId = 'answer' | 'call';

export interface BoardLineOptions {
  /** The subscriber's number on the board ('12'). */
  number: string;
  /** Who it is ('Dr. Hale'). */
  label?: string;
  /** Resistance of the subscriber's line, both wires, Ω. */
  ohms: number;
}

export interface SwitchboardOptions {
  lines: BoardLineOptions[];
  /** Cord pairs at the position (real positions had 15–17). */
  pairs?: number;
  /** The common battery, V. */
  volts?: number;
  /** The ringing machine: volts rms and cycles a second. */
  ringing?: { volts: number; hz: number };
}

/** Assumed relay figures (no period values found): pull in well within the loops' currents. */
export const LINE_RELAY = { ohms: 100, pullIn: 0.015, dropOut: 0.008, tau: ms(3), travel: ms(4) };
export const CUT_OFF_RELAY = { ohms: 30, pullIn: 0.04, dropOut: 0.02, tau: ms(2), travel: ms(3) };
export const SUPERVISORY_RELAY = { ohms: 20, shunt: 31, pullIn: 0.012, dropOut: 0.007, tau: ms(3), travel: ms(4) };
/** Ohms of the repeating coil's windings in each side of a cord (assumed). */
export const FEED_OHMS = 40;
/** The No. 1 board's lamps (Cyclopedia of Telephony 1911, vol. 2). */
export const LINE_LAMP = { ohms: 240, watts: 2.4 };
export const SUPERVISORY_LAMP = { ohms: 120, watts: 1.2, series: 80, dim: 40 };
/** The ringing machine (Fagen pp. 120–121: 16⅔ Hz, 75–110 V until 1917). Its resistance is assumed. */
export const RINGING_MACHINE = { volts: 80, hz: 50 / 3, ohms: 50 };
/** Steps per cycle in which the ringing current is solved. */
const RING_STEPS = 12;

export interface BoardLine {
  readonly index: number;
  readonly number: string;
  readonly label: string;
  /** The subscriber's loop. */
  readonly loop: Circuit;
  /** Where the subscriber's telephone goes in the loop (its talk terminals). */
  readonly subscriber: { a: NodeId; b: NodeId };
  /** Where the subscriber's bell goes in the board's ringing circuit. */
  readonly bell: { a: NodeId; b: NodeId };
  readonly lineRelay: Relay;
  readonly cutOff: Relay;
  readonly lamp: Lamp;
  readonly line: Resistor;
  readonly ringLine: Resistor;
  /** The cord end in this jack, if any. */
  plugged: { pair: number; end: CordEndId } | null;
}

export interface CordEnd {
  readonly pair: number;
  readonly end: CordEndId;
  /** The jack it is in (a line index), or null on the shelf. */
  jack: number | null;
  readonly supervisory: Relay;
  readonly lamp: Lamp;
  readonly sleeve: Circuit;
  /** Per line: the plug's contacts in that line's loop and in this sleeve. */
  readonly tip: Switch[];
  readonly sleeveSw: Switch[];
}

export interface CordPair {
  readonly index: number;
  readonly answer: CordEnd;
  readonly call: CordEnd;
  /** The listening key is thrown (it locks). */
  listening: boolean;
  /** The ringing key is held down (it springs back). */
  ringing: boolean;
  /** Per line: the ringing key's contact to that line, in the ringing circuit. */
  readonly ringSw: Switch[];
}

export type BoardEvent =
  | { kind: 'plug'; pair: number; end: CordEndId; jack: number | null; from: number | null }
  | { kind: 'listen'; pair: number; on: boolean }
  | { kind: 'ring'; pair: number; on: boolean }
  | { kind: 'line-lamp'; line: number; lit: boolean }
  | { kind: 'supervisory'; pair: number; end: CordEndId; lit: boolean };

export class Switchboard {
  readonly lines: BoardLine[] = [];
  readonly pairs: CordPair[] = [];
  readonly lamps: Circuit;
  readonly ringing: Circuit;
  readonly volts: number;
  readonly ringingVolts: number;
  readonly ringingHz: number;
  /** Every change on the board: plugs, keys, lamps. */
  readonly changed = new Emitter<BoardEvent>();
  private readonly generator: ReturnType<Circuit['battery']>;
  private readonly offs: (() => void)[] = [];
  private stopRing: (() => void) | null = null;
  private ringT0: Time = 0;
  private lampState = new Map<string, boolean>();

  constructor(
    private readonly sim: Sim,
    o: SwitchboardOptions,
  ) {
    this.volts = o.volts ?? 24;
    this.ringingVolts = o.ringing?.volts ?? RINGING_MACHINE.volts;
    this.ringingHz = o.ringing?.hz ?? RINGING_MACHINE.hz;
    const P = o.pairs ?? 4;
    const N = o.lines.length;
    // the circuits that every line and cord share
    this.lamps = new Circuit(sim, 'the line lamps');
    const lampBus = this.lamps.node('battery + (lamps)');
    this.lamps.battery('common battery (lamps)', lampBus, this.lamps.gnd, this.volts, 0.01);
    this.ringing = new Circuit(sim, 'the ringing circuit');
    const gen = this.ringing.node('ringing machine');
    this.generator = this.ringing.battery('ringing machine', gen, this.ringing.gnd, 0, RINGING_MACHINE.ohms);
    // the lines: their loops first (the supervisory relays need a winding in each)
    const loops = o.lines.map((l, k) => {
      const c = new Circuit(sim, `line ${l.number}`);
      const B = c.node('common battery +');
      c.battery('common battery', B, c.gnd, this.volts, 0.01);
      const X = c.node('after the line relay');
      const R = c.node('the line, exchange end');
      const S = c.node('the line, subscriber’s end');
      return { c, B, X, R, S, k };
    });
    // sleeve circuits, one per cord end
    const sleeves: { c: Circuit; B: NodeId; L: NodeId; Q: NodeId }[] = [];
    for (let p = 0; p < P; p++) {
      for (const end of ['answer', 'call'] as CordEndId[]) {
        const c = new Circuit(sim, `cord ${p + 1} ${end === 'answer' ? 'answering' : 'calling'} sleeve`);
        const B = c.node('common battery +');
        c.battery('common battery', B, c.gnd, this.volts, 0.01);
        sleeves.push({ c, B, L: c.node('after the supervisory lamp'), Q: c.node('the plug’s sleeve') });
      }
    }
    // the cut-off relays: a winding in every sleeve, each behind that cord end's plug-in-this-jack contact
    const cutOffs: Relay[] = [];
    const sleeveSw: Switch[][] = sleeves.map(() => []);
    for (let k = 0; k < N; k++) {
      const windings = sleeves.map((s, si) => {
        const n = s.c.node(`jack ${o.lines[k].number} sleeve`);
        sleeveSw[si][k] = s.c.switch(`plug in jack ${o.lines[k].number}`, s.Q, n, false);
        return { circuit: s.c, a: n, b: s.c.gnd, name: `cut-off relay ${o.lines[k].number} (cord ${Math.floor(si / 2) + 1})` };
      });
      cutOffs.push(createRelay(sim, { name: `cut-off relay ${o.lines[k].number}`, ...CUT_OFF_RELAY, windings }));
    }
    // the supervisory relays: a winding in every line's loop, behind the plug's contact there
    const tips: Switch[][] = sleeves.map(() => []);
    const sups: Relay[] = sleeves.map((_, si) => {
      const windings = loops.map((L) => {
        const y = L.c.node(`cord ${Math.floor(si / 2) + 1} ${si % 2 ? 'calling' : 'answering'}: after the plug`);
        const z = L.c.node(`cord ${Math.floor(si / 2) + 1} ${si % 2 ? 'calling' : 'answering'}: after the supervisory relay`);
        tips[si][L.k] = L.c.switch(`cord ${Math.floor(si / 2) + 1} ${si % 2 ? 'calling' : 'answering'} plug`, L.B, y, false);
        L.c.resistor('supervisory relay shunt', y, z, SUPERVISORY_RELAY.shunt);
        L.c.resistor('repeating coil winding', z, L.R, FEED_OHMS);
        return { circuit: L.c, a: y, b: z, name: `supervisory relay winding (line ${o.lines[L.k].number})` };
      });
      return createRelay(sim, { name: `supervisory relay, cord ${Math.floor(si / 2) + 1} ${si % 2 ? 'calling' : 'answering'}`, ...SUPERVISORY_RELAY, windings });
    });
    // the sleeves' lamps, and the supervisory relays' contacts that darken them
    const supLamps: Lamp[] = sleeves.map((s, si) => {
      const lamp = s.c.lamp('supervisory lamp', s.B, s.L, SUPERVISORY_LAMP.ohms, SUPERVISORY_LAMP.watts);
      const m = s.c.node('the darkening shunt');
      sups[si].contact(s.c, s.B, m, 'NO', 'supervisory relay front contact');
      s.c.resistor('darkening resistance', m, s.L, SUPERVISORY_LAMP.dim);
      s.c.resistor('lamp resistance', s.L, s.Q, SUPERVISORY_LAMP.series);
      return lamp;
    });
    // each line: line relay, cut-off contact, the line, the lamp, the ringing path
    o.lines.forEach((l, k) => {
      const L = loops[k];
      const lineRelay = createRelay(sim, { name: `line relay ${l.number}`, ...LINE_RELAY, windings: [{ circuit: L.c, a: L.B, b: L.X }] });
      cutOffs[k].contact(L.c, L.X, L.R, 'NC', `cut-off relay ${l.number} back contact`);
      const line = L.c.resistor(`line ${l.number}`, L.R, L.S, l.ohms);
      const lampNode = this.lamps.node(`lamp ${l.number}`);
      lineRelay.contact(this.lamps, lampBus, lampNode, 'NO', `line relay ${l.number} front contact`);
      const lamp = this.lamps.lamp(`line lamp ${l.number}`, lampNode, this.lamps.gnd, LINE_LAMP.ohms, LINE_LAMP.watts);
      const rl = this.ringing.node(`line ${l.number}, exchange end`);
      const rs = this.ringing.node(`line ${l.number}, subscriber’s end`);
      const ringLine = this.ringing.resistor(`line ${l.number} (ringing)`, rl, rs, l.ohms);
      this.lines.push({
        index: k,
        number: l.number,
        label: l.label ?? `No. ${l.number}`,
        loop: L.c,
        subscriber: { a: L.S, b: L.c.gnd },
        bell: { a: rs, b: this.ringing.gnd },
        lineRelay,
        cutOff: cutOffs[k],
        lamp,
        line,
        ringLine,
        plugged: null,
      });
    });
    // the cord pairs
    for (let p = 0; p < P; p++) {
      const mk = (end: CordEndId): CordEnd => {
        const si = p * 2 + (end === 'call' ? 1 : 0);
        return { pair: p, end, jack: null, supervisory: sups[si], lamp: supLamps[si], sleeve: sleeves[si].c, tip: tips[si], sleeveSw: sleeveSw[si] };
      };
      const ringSw = this.lines.map((ln) => this.ringing.switch(`cord ${p + 1} ringing key to line ${ln.number}`, gen, this.ringLineEnd(ln), false));
      this.pairs.push({ index: p, answer: mk('answer'), call: mk('call'), listening: false, ringing: false, ringSw });
    }
    // lamps: report changes
    const watch = (key: string, lit: () => boolean, ev: () => BoardEvent) => {
      const check = () => {
        const v = lit();
        if (this.lampState.get(key) === v) return;
        this.lampState.set(key, v);
        this.changed.emit(ev());
      };
      check();
      return check;
    };
    for (const ln of this.lines) {
      const check = watch(`L${ln.index}`, () => this.lineLampLit(ln.index), () => ({ kind: 'line-lamp', line: ln.index, lit: this.lineLampLit(ln.index) }));
      this.offs.push(this.lamps.solved.on(check));
    }
    for (const pr of this.pairs) {
      for (const e of [pr.answer, pr.call]) {
        const check = watch(`S${pr.index}${e.end}`, () => this.supervisoryLit(pr.index, e.end), () => ({ kind: 'supervisory', pair: pr.index, end: e.end, lit: this.supervisoryLit(pr.index, e.end) }));
        this.offs.push(e.sleeve.solved.on(check));
      }
    }
  }

  private ringLineEnd(ln: BoardLine): NodeId {
    // the exchange end of the line's ringing path is the node the ringing line starts from
    return ln.ringLine.a;
  }

  // --- reading the board -----------------------------------------------------------------

  /** Is the line lamp under jack k lit? (by its brightness: its relay's contact closed) */
  lineLampLit(k: number): boolean {
    return this.lines[k].lamp.brightness > 0.25;
  }

  /** Is a cord end's supervisory lamp lit? (dimmed to dark while that subscriber is off the hook) */
  supervisoryLit(pair: number, end: CordEndId): boolean {
    return this.pairs[pair][end].lamp.brightness > 0.25;
  }

  /** Brightness of a lamp for drawing, 0–1: light grows about as the voltage to the 3.4 (so a dimmed lamp looks dark). */
  glow(lamp: Lamp): number {
    const b = Math.max(0, lamp.brightness);
    return Math.min(1, Math.pow(b, 1.7));
  }

  /** The cord end in jack k, if any. */
  inJack(k: number): CordEnd | null {
    const p = this.lines[k].plugged;
    return p ? this.pairs[p.pair][p.end] : null;
  }

  /** A pair with both plugs on the shelf, or null. */
  freePair(): number | null {
    const p = this.pairs.find((x) => x.answer.jack === null && x.call.jack === null);
    return p ? p.index : null;
  }

  /** Are lines a and b joined through a cord (both its plugs in, and not ringing)? */
  connected(a: number, b: number): boolean {
    return this.pairs.some((p) => !p.ringing && ((p.answer.jack === a && p.call.jack === b) || (p.answer.jack === b && p.call.jack === a)));
  }

  /** The current in a subscriber's loop now (solved), A. */
  loopCurrent(k: number): number {
    return this.lines[k].line.current;
  }

  // --- working the board --------------------------------------------------------------------

  /** Put a plug in a jack, or back on the shelf (null). False if the jack is taken. */
  plug(pair: number, end: CordEndId, jack: number | null): boolean {
    const e = this.pairs[pair][end];
    if (jack === e.jack) return true;
    if (jack !== null && this.lines[jack].plugged) return false;
    const from = e.jack;
    if (from !== null) {
      this.lines[from].plugged = null;
      e.sleeveSw[from].set(false);
      e.tip[from].set(false);
      this.pairs[pair].ringSw[from].set(false);
    }
    e.jack = jack;
    if (jack !== null) {
      this.lines[jack].plugged = { pair, end };
      e.sleeveSw[jack].set(true);
      this.applyTip(pair, end);
      if (end === 'call' && this.pairs[pair].ringing) this.pairs[pair].ringSw[jack].set(true);
    }
    this.changed.emit({ kind: 'plug', pair, end, jack, from });
    return true;
  }

  /** Throw or restore the listening key (it locks where it is put). */
  setListening(pair: number, on: boolean): void {
    const p = this.pairs[pair];
    if (p.listening === on) return;
    p.listening = on;
    this.changed.emit({ kind: 'listen', pair, on });
  }

  /** Hold the ringing key down (true) or let it spring back (false). */
  setRinging(pair: number, on: boolean): void {
    const p = this.pairs[pair];
    if (p.ringing === on) return;
    p.ringing = on;
    // the calling side comes off the cord while ringing, and the machine goes onto the called line
    this.applyTip(pair, 'call');
    const j = p.call.jack;
    if (j !== null) p.ringSw[j].set(on);
    this.updateMachine();
    this.changed.emit({ kind: 'ring', pair, on });
  }

  /** The ringing machine runs while any ringing key is down. */
  get machineRunning(): boolean {
    return this.stopRing !== null;
  }

  /** The machine's EMF at time t, V. */
  ringingEmf(t: Time = this.sim.now): number {
    if (!this.stopRing) return 0;
    return this.ringingVolts * Math.SQRT2 * Math.sin(2 * Math.PI * this.ringingHz * ((t - this.ringT0) / 1e6));
  }

  state(): Record<string, string | number | boolean> {
    const lit = this.lines.filter((l) => this.lineLampLit(l.index)).map((l) => l.number);
    const cords = this.pairs.filter((p) => p.answer.jack !== null || p.call.jack !== null).map((p) => `cord ${p.index + 1}: ${this.jackName(p.answer.jack)} ↔ ${this.jackName(p.call.jack)}`);
    return {
      'common battery': `${this.volts} V`,
      'line lamps lit': lit.length ? lit.join(', ') : 'none',
      cords: cords.length ? cords.join('; ') : 'all on the shelf',
      'ringing machine': this.machineRunning ? `${this.ringingVolts} V at ${this.ringingHz.toFixed(1)} Hz` : 'idle',
    };
  }

  lineState(k: number): Record<string, string | number | boolean> {
    const l = this.lines[k];
    return {
      line: `${l.number} · ${l.label}`,
      'loop current': fmtAmps(this.loopCurrent(k)),
      'line relay': l.lineRelay.operated.value ? 'pulled in' : 'released',
      'cut-off relay': l.cutOff.operated.value ? 'operated: a plug is in the jack' : 'released',
      'line lamp': this.lineLampLit(k) ? 'lit' : 'dark',
      jack: l.plugged ? `cord ${l.plugged.pair + 1} ${l.plugged.end === 'answer' ? 'answering' : 'calling'} plug` : 'empty',
    };
  }

  pairState(p: number): Record<string, string | number | boolean> {
    const pr = this.pairs[p];
    return {
      'answering plug': this.jackName(pr.answer.jack),
      'calling plug': this.jackName(pr.call.jack),
      'listening key': pr.listening ? 'thrown: the operator is on the line' : 'normal',
      'ringing key': pr.ringing ? 'held: ringing' : 'normal',
      'answering lamp': this.supervisoryLit(p, 'answer') ? 'lit' : 'dark',
      'calling lamp': this.supervisoryLit(p, 'call') ? 'lit' : 'dark',
    };
  }

  jackName(k: number | null): string {
    return k === null ? 'on the shelf' : `jack ${this.lines[k].number}`;
  }

  dispose(): void {
    this.stopRing?.();
    this.stopRing = null;
    for (const off of this.offs) off();
    for (const l of this.lines) {
      l.lineRelay.dispose();
      l.cutOff.dispose();
    }
    for (const p of this.pairs) {
      p.answer.supervisory.dispose();
      p.call.supervisory.dispose();
    }
    this.changed.clear();
  }

  /** A plug's contact in its line's loop: closed while in the jack, except a calling plug while its pair rings. */
  private applyTip(pair: number, end: CordEndId): void {
    const p = this.pairs[pair];
    const e = p[end];
    if (e.jack === null) return;
    e.tip[e.jack].set(!(end === 'call' && p.ringing));
  }

  private updateMachine(): void {
    const any = this.pairs.some((p) => p.ringing);
    if (any && !this.stopRing) {
      this.ringT0 = this.sim.now;
      const step = Math.round(1e6 / (this.ringingHz * RING_STEPS));
      const tick = () => this.generator.setVolts(this.ringingEmf());
      this.stopRing = this.sim.every(step, tick, 'the ringing machine');
      tick();
    } else if (!any && this.stopRing) {
      this.stopRing();
      this.stopRing = null;
      this.generator.setVolts(0);
    }
  }
}

export function createSwitchboard(sim: Sim, o: SwitchboardOptions): Switchboard {
  return new Switchboard(sim, o);
}
