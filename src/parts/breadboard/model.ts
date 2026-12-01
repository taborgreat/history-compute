/**
 * A breadboard for relay logic: a battery with a + rail and a − rail, input
 * switches, relays (A2's relay, the carried part) each with two changeover
 * contact sets, and lamps, all on binding posts. You join posts with wires.
 * Born at D2 (Shannon), reusable wherever someone wires relays by hand.
 * Headless: everything is one real circuit on the solver.
 *
 *   const board = createBreadboard(sim, { switches: ['A', 'B'], relays: 8, lamps: 3 });
 *   board.connect('plus1', 'S1.in');            // a wire between two posts
 *   board.setSwitch(0, true);
 *   board.analyze().lamps[0].expr              // what the wiring computes, as an expression
 *
 * Posts (TerminalId):
 *   plus1…plusN, minus1…minusN      the rails (every post of a rail is one conductor)
 *   S1.in, S1.out                    switch 1 (a knife switch: closed joins in and out)
 *   R1.coil1, R1.coil2               relay 1's winding
 *   R1.1.C, R1.1.NO, R1.1.NC          relay 1's first changeover: common, front (make), back (break)
 *   R1.2.C, R1.2.NO, R1.2.NC          its second changeover
 *   L1.a, L1.b                       lamp 1
 *
 * A wire is a real conductor in the circuit (a closed switch of a thousandth of
 * an ohm), so the current in every wire is solved, not drawn. Taking a wire
 * away opens it.
 */
import { Circuit, type Lamp, type NodeId, type Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import { createBattery, type CellBattery, type CellType } from '../battery/model';
import { createRelay, type Relay, type RelayPreset } from '../relay/model';
import { TELEPHONE_RELAY } from '../logic/relay-face';

export type TerminalId = string;

export type TerminalOwner = 'plus' | 'minus' | 'switch' | 'relay' | 'lamp';

export interface Terminal {
  id: TerminalId;
  node: NodeId;
  owner: TerminalOwner;
  /** Which switch, relay or lamp (0-based); the post number on a rail. */
  index: number;
  /** 'in', 'out', 'coil1', 'coil2', '1.C', '1.NO', '1.NC', '2.C', …, 'a', 'b', or the rail's post. */
  role: string;
}

export interface BoardWire {
  id: number;
  a: TerminalId;
  b: TerminalId;
  /** The wire itself, a conductor in the circuit. */
  sw: Switch;
}

export interface BoardSwitch {
  label: string;
  caption: string;
  sw: Switch;
}

export interface ContactSet {
  /** 1 or 2 */
  set: number;
  /** Front contact, common to NO. */
  no: Switch;
  /** Back contact, common to NC. */
  nc: Switch;
}

export interface BoardRelay {
  relay: Relay;
  label: string;
  sets: ContactSet[];
}

export interface BoardLamp {
  lamp: Lamp;
  label: string;
  caption: string;
}

export interface BreadboardOptions {
  /** Labels of the input switches ('A', 'B', 'C'). */
  switches: string[];
  relays: number;
  lamps: number;
  /** Posts on each rail (default 6). Any post takes several wires. */
  railPosts?: number;
  /** The battery: cells of this type in series (default 16 dry cells, 24 V). */
  cells?: number;
  cell?: CellType;
  preset?: RelayPreset;
  /** Each lamp's resistance hot and its rating (default a 24 V, 3 W lamp: 192 Ω). */
  lampOhms?: number;
  lampWatts?: number;
}

/**
 * The dry cell (Leclanché, in a sealed zinc can) that worked bells, telephones
 * and experimenters' benches by the 1930s: 1.5 volts, a fraction of an ohm when
 * new. The internal resistance is assumed.
 */
export const DRY_CELL: CellType = { id: 'dry', name: 'dry cell', volts: 1.5, ohms: 0.08, source: 'about 1.5 V a cell; internal resistance assumed' };

export interface Netlist {
  wires: [TerminalId, TerminalId][];
  /** Switch labels and captions to show ('L', 'Lyon'). */
  switches?: { label: string; caption?: string }[];
  /** Lamp captions ('south line'). */
  lamps?: string[];
  title?: string;
}

export class Breadboard {
  readonly circuit: Circuit;
  readonly battery: CellBattery;
  readonly plus: NodeId;
  readonly minus: NodeId;
  readonly switches: BoardSwitch[];
  readonly relays: BoardRelay[];
  readonly lamps: BoardLamp[];
  readonly terminals = new Map<TerminalId, Terminal>();
  /** Fires when the wiring or the labels change. */
  readonly changed = new Emitter<void>();
  /** Fires when an input switch is thrown. */
  readonly thrown = new Emitter<number>();
  title = '';
  private live: BoardWire[] = [];
  private nextId = 1;

  constructor(
    readonly sim: Sim,
    readonly opts: BreadboardOptions,
  ) {
    const c = (this.circuit = new Circuit(sim, 'the breadboard'));
    this.plus = c.node('+ rail');
    this.minus = c.gnd;
    this.battery = createBattery(c, this.plus, c.gnd, { cells: opts.cells ?? 16, cell: opts.cell ?? DRY_CELL, name: 'battery' });
    const posts = opts.railPosts ?? 6;
    for (let i = 1; i <= posts; i++) {
      this.addTerminal(`plus${i}`, this.plus, 'plus', i - 1, `${i}`);
      this.addTerminal(`minus${i}`, this.minus, 'minus', i - 1, `${i}`);
    }
    this.switches = opts.switches.map((label, i) => {
      const a = this.addTerminal(`S${i + 1}.in`, c.node(`switch ${label} in`), 'switch', i, 'in');
      const b = this.addTerminal(`S${i + 1}.out`, c.node(`switch ${label} out`), 'switch', i, 'out');
      return { label, caption: '', sw: c.switch(`switch ${label}`, a.node, b.node, false) };
    });
    const preset = opts.preset ?? TELEPHONE_RELAY;
    this.relays = Array.from({ length: opts.relays }, (_, i) => {
      const label = `R${i + 1}`;
      const x = this.addTerminal(`${label}.coil1`, c.node(`${label} coil 1`), 'relay', i, 'coil1');
      const y = this.addTerminal(`${label}.coil2`, c.node(`${label} coil 2`), 'relay', i, 'coil2');
      const relay = createRelay(sim, { ...preset, name: `relay ${label}`, windings: [{ circuit: c, a: x.node, b: y.node }] });
      const sets: ContactSet[] = [1, 2].map((set) => {
        const com = this.addTerminal(`${label}.${set}.C`, c.node(`${label} set ${set} common`), 'relay', i, `${set}.C`);
        const no = this.addTerminal(`${label}.${set}.NO`, c.node(`${label} set ${set} front`), 'relay', i, `${set}.NO`);
        const nc = this.addTerminal(`${label}.${set}.NC`, c.node(`${label} set ${set} back`), 'relay', i, `${set}.NC`);
        return {
          set,
          no: relay.contact(c, com.node, no.node, 'NO', `${label} set ${set} front contact`),
          nc: relay.contact(c, com.node, nc.node, 'NC', `${label} set ${set} back contact`),
        };
      });
      return { relay, label, sets };
    });
    this.lamps = Array.from({ length: opts.lamps }, (_, i) => {
      const label = `L${i + 1}`;
      const a = this.addTerminal(`${label}.a`, c.node(`${label} a`), 'lamp', i, 'a');
      const b = this.addTerminal(`${label}.b`, c.node(`${label} b`), 'lamp', i, 'b');
      return { lamp: c.lamp(`lamp ${label}`, a.node, b.node, opts.lampOhms ?? 192, opts.lampWatts ?? 3), label, caption: '' };
    });
  }

  private addTerminal(id: TerminalId, node: NodeId, owner: TerminalOwner, index: number, role: string): Terminal {
    const t = { id, node, owner, index, role };
    this.terminals.set(id, t);
    return t;
  }

  /** The wires in place now. */
  get wires(): readonly BoardWire[] {
    return this.live;
  }

  /** Join two posts with a wire. Returns null for a post joined to itself, an unknown post, or a wire already there. */
  connect(a: TerminalId, b: TerminalId): BoardWire | null {
    const ta = this.terminals.get(a);
    const tb = this.terminals.get(b);
    if (!ta || !tb || a === b) return null;
    if (this.live.some((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a))) return null;
    const id = this.nextId++;
    const w: BoardWire = { id, a, b, sw: this.circuit.switch(`wire ${id} (${a}–${b})`, ta.node, tb.node, true) };
    this.live.push(w);
    this.changed.emit();
    return w;
  }

  /** Take a wire away. */
  disconnect(id: number): void {
    const i = this.live.findIndex((w) => w.id === id);
    if (i < 0) return;
    const [w] = this.live.splice(i, 1);
    w.sw.set(false);
    this.changed.emit();
  }

  /** Take every wire away. */
  clear(): void {
    if (!this.live.length) return;
    for (const w of this.live) w.sw.set(false);
    this.live = [];
    this.changed.emit();
  }

  /** Wire the board from a netlist (after clearing it), and set its labels. */
  load(n: Netlist): void {
    for (const w of this.live) w.sw.set(false);
    this.live = [];
    for (const [a, b] of n.wires) {
      const ta = this.terminals.get(a);
      const tb = this.terminals.get(b);
      if (!ta || !tb) throw new Error(`netlist: no post ${!ta ? a : b}`);
      const id = this.nextId++;
      this.live.push({ id, a, b, sw: this.circuit.switch(`wire ${id} (${a}–${b})`, ta.node, tb.node, true) });
    }
    this.switches.forEach((s, i) => {
      s.label = n.switches?.[i]?.label ?? this.opts.switches[i];
      s.caption = n.switches?.[i]?.caption ?? '';
    });
    this.lamps.forEach((l, i) => (l.caption = n.lamps?.[i] ?? ''));
    this.title = n.title ?? '';
    this.changed.emit();
  }

  /** The wiring now, as a netlist. */
  netlist(): Netlist {
    return {
      wires: this.live.map((w) => [w.a, w.b] as [TerminalId, TerminalId]),
      switches: this.switches.map((s) => ({ label: s.label, caption: s.caption })),
      lamps: this.lamps.map((l) => l.caption),
      title: this.title,
    };
  }

  setSwitch(i: number, on: boolean): void {
    const s = this.switches[i];
    if (!s || s.sw.closed === on) return;
    s.sw.set(on);
    this.thrown.emit(i);
  }

  toggleSwitch(i: number): void {
    const s = this.switches[i];
    if (s) this.setSwitch(i, !s.sw.closed);
  }

  /** Set every switch from bits (true = closed). */
  setInputs(bits: boolean[]): void {
    bits.forEach((b, i) => this.setSwitch(i, b));
  }

  get inputs(): boolean[] {
    return this.switches.map((s) => s.sw.closed);
  }

  lit(i: number): boolean {
    return this.lamps[i].lamp.brightness > 0.5;
  }

  /** Relays with any wire on their posts. */
  relaysWired(): number[] {
    const used = new Set<number>();
    for (const w of this.live)
      for (const id of [w.a, w.b]) {
        const t = this.terminals.get(id)!;
        if (t.owner === 'relay') used.add(t.index);
      }
    return [...used].sort((a, b) => a - b);
  }

  /** Every relay at rest and every contact settled (nothing in flight). */
  get settled(): boolean {
    return this.relays.every((r) => !r.relay.magnet.flying && (r.relay.operated.value === Math.abs(r.relay.magnet.steady) >= r.relay.magnet.pullIn || hysteresisHolds(r.relay)));
  }

  /** The battery's current, A (a short circuit draws amperes). */
  get batteryCurrent(): number {
    return this.battery.current;
  }

  get shorted(): boolean {
    return this.battery.current > 2;
  }

  dispose(): void {
    for (const r of this.relays) r.relay.dispose();
    this.changed.clear();
    this.thrown.clear();
  }
}

/** A neutral relay between drop-out and pull-in stays where it is. */
function hysteresisHolds(r: Relay): boolean {
  const i = Math.abs(r.magnet.steady);
  return i >= r.magnet.dropOut && i < r.magnet.pullIn;
}

/** The name of a post, for its hover tag. */
export function postName(board: Breadboard, id: TerminalId): string {
  const t = board.terminals.get(id);
  if (!t) return id;
  switch (t.owner) {
    case 'plus':
      return '+ rail (24 V)';
    case 'minus':
      return '− rail';
    case 'switch': {
      const s = board.switches[t.index];
      return `switch ${s.label}${s.caption ? ` (${s.caption})` : ''}, ${t.role === 'in' ? 'in' : 'out'}`;
    }
    case 'lamp':
      return `lamp ${t.index + 1}${board.lamps[t.index].caption ? ` (${board.lamps[t.index].caption})` : ''}`;
    case 'relay': {
      const r = board.relays[t.index].label;
      if (t.role.startsWith('coil')) return `${r} coil`;
      const [set, kind] = t.role.split('.');
      return `${r} set ${set}: ${kind === 'C' ? 'common' : kind === 'NO' ? 'front contact (NO): closed when pulled' : 'back contact (NC): closed at rest'}`;
    }
  }
}

export function createBreadboard(sim: Sim, opts: BreadboardOptions): Breadboard {
  return new Breadboard(sim, opts);
}
