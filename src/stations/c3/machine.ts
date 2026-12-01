/**
 * Hollerith's electric tabulating machine (1890), headless.
 *
 * Hollerith (1894): "a press or circuit-closing device, the upper and movable
 * portion of which is provided with projecting spring-actuated needles, or
 * points corresponding in number and relative position to the holes which
 * may possibly be punched in the record card. The lower or fixed plate
 * consists of a piece of hard rubber provided with a corresponding number of
 * cups partially filled with mercury, which through suitable wires are
 * connected with the binding posts of the switch board. If a punched card is
 * placed in this bed, and the handle depressed, wherever there is a hole in
 * the card the needle will dip down into the mercury, while at all other
 * points the needles will be pressed back." Counters: "an electromagnet, so
 * arranged that each time a circuit is closed through it the armature is
 * actuated so as to register 1 … and will count to 9,999." Combinations: "By
 * a simple use of the well-known electrical relay we can secure this or any
 * other possible combination." The sorting box: "compartments (usually 24) …
 * The lids of these compartments are controlled by electro-magnets operated
 * in exactly the same manner as the electromagnets of the counters."
 *
 * Every circuit here is a real circuit on the solver: a battery, the pin
 * through the hole into the mercury, and the magnets wired to that cup. A
 * counter that counts a combination is worked through relay contacts in
 * series, one relay on each cup of the combination.
 *
 *  wiring 'switchboard' (1890, v1 and v2): the cups are wired to counters,
 *      relays and lids at the switchboard's binding posts (a plan)
 *  wiring 'panel' (1906, v3): a removable wiring panel (the plugboard part):
 *      a wire from a hole's hub to a counter's hub
 */
import { Circuit, type Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { createBattery, type CellBattery, type CellType } from '../../parts/battery';
import { ControlPanel, PanelLayout, Plugboard, PULSE } from '../../parts/plugboard';
import type { PunchedCard } from '../../parts/punched-card';
import { createRelay, type Relay } from '../../parts/relay';
import { Electromagnet, type MagnetSpec } from '../../parts/relay/magnet';
import { answerAt, CENSUS, posKey, type Pos } from './card';

/** The Leclanché cell (1866), the usual open-circuit cell of the day: about 1.46 V; its resistance here is assumed. */
export const LECLANCHE: CellType = { id: 'leclanche', name: 'Leclanché cell', volts: 1.46, ohms: 0.8, source: 'EMF about 1.46 V; internal resistance assumed' };
/** The battery and the magnets are ASSUMED (no figures found): 6 cells; magnets of 12 Ω. */
export const CELLS = 6;
export const MAGNET_OHMS = 12;
/** A counter's magnet (assumed): pulls in at 0.15 A in a few milliseconds. */
export const COUNTER_MAGNET: MagnetSpec = { pullIn: 0.15, dropOut: 0.08, tau: ms(3), travel: ms(6), travelBack: ms(8) };
/** A relay for a combination (assumed). */
export const COMBO_RELAY: MagnetSpec = { pullIn: 0.12, dropOut: 0.07, tau: ms(2), travel: ms(4), travelBack: ms(5) };
/** A lid's latch magnet (assumed); the lid springs open on its own once the latch lets go. */
export const LID_MAGNET: MagnetSpec = { pullIn: 0.15, dropOut: 0.08, tau: ms(3), travel: ms(5), travelBack: ms(6) };
export const LID_OPENS: Time = ms(120);

export const COUNTERS = 40;
export const COMPARTMENTS = 24;
/** A dial: 100 divisions; the units hand moves one a count, the hundreds hand one for each turn of it: 9,999. */
export const DIAL_DIVISIONS = 100;
export const CAPACITY = 9999;

export interface CounterRule {
  label: string;
  /** Every one of these places must be a hole (relays in series)… */
  all: Pos[];
  /** …and, if given, at least one of these (relay contacts in parallel). */
  any?: Pos[];
}
export interface LidRule {
  label: string;
  pos: Pos;
}
/** The switchboard: what each of the 40 counters counts, and which place opens each lid. */
export interface Plan {
  name: string;
  counters: (CounterRule | null)[];
  lids: (LidRule | null)[];
}

export class DialCounter {
  count = 0;
  /** Counts in all (it turns over at 10,000: the hands simply go round). */
  steps = 0;
  /** Hand positions in divisions, continuous (the view shows them mod 100). */
  readonly units: Motion;
  readonly hundreds: Motion;
  label = '';
  readonly stepped = new Emitter<number>();

  constructor(
    sim: Sim,
    readonly index: number,
  ) {
    this.units = new Motion(sim, 0);
    this.hundreds = new Motion(sim, 0);
  }

  step(): void {
    this.steps++;
    this.count = (this.count + 1) % (CAPACITY + 1);
    this.units.go(this.steps, ms(25), 'out');
    this.hundreds.go(Math.floor(this.steps / 100), ms(25), 'out');
    this.stepped.emit(this.count);
  }

  /** Back to zero (the clerk turns the hands back after copying the totals down). */
  reset(): void {
    this.count = 0;
    this.steps = 0;
    this.units.set(0);
    this.hundreds.set(0);
  }
}

export class Lid {
  label = '';
  isOpen = false;
  /** 0 shut, 1 open. */
  readonly open: Motion;
  readonly cards: PunchedCard[] = [];
  constructor(
    sim: Sim,
    readonly index: number,
  ) {
    this.open = new Motion(sim, 0);
  }
}

/** The 1906 wiring panel's hubs: a hub for each of the 288 places, the 40 counters and the 24 lids. */
export const HOLLERITH_PANEL = new PanelLayout('Hollerith wiring panel', [
  {
    id: 'hole',
    label: 'CARD PLACES (MERCURY CUPS)',
    kind: 'exit',
    count: 288,
    perRow: 24,
    at: [0, 1],
    gapEvery: 6,
    labels: Array.from({ length: 288 }, (_, i) => {
      const r = Math.floor(i / 24);
      const c = i % 24;
      for (const q of CENSUS) for (const a of q.answers) if (a.pos[0] === r && a.pos[1] === c) return a.code;
      return `${c + 1}/${r + 1}`;
    }),
    hint: 'One hub for each place on the card: it is live while a pin stands in that cup’s mercury',
  },
  { id: 'counter', label: 'COUNTERS', kind: 'entry', count: COUNTERS, perRow: 10, at: [0, 14.5], gapEvery: 5, hint: 'A counter’s magnet: an impulse here registers 1' },
  { id: 'lid', label: 'SORTING BOX LIDS', kind: 'entry', count: COMPARTMENTS, perRow: 12, at: [14, 14.5], gapEvery: 6, hint: 'A compartment’s lid magnet: an impulse here lets the lid fly open (hand feeding only)' },
]);
export const holeHub = (p: Pos) => `hole.${p[0] * 24 + p[1] + 1}`;
export const counterHub = (i: number) => `counter.${i + 1}`;
export const lidHub = (k: number) => `lid.${k + 1}`;
export const hubPos = (id: string): Pos | null => {
  const m = /^hole\.(\d+)$/.exec(id);
  if (!m) return null;
  const i = Number(m[1]) - 1;
  return [Math.floor(i / 24), i % 24];
};

interface Built {
  circuits: Circuit[];
  magnets: Electromagnet[];
  relays: Relay[];
  /** The pin-into-mercury contact for each wired place. */
  pins: Map<string, { pos: Pos; sw: Switch }>;
  bell: Switch;
  bellMagnet: Electromagnet;
  battery: CellBattery;
}

export class Tabulator {
  readonly counters: DialCounter[];
  readonly lids: Lid[];
  /** The pin box: 0 up, 1 down on the card (the pins over holes in the mercury). */
  readonly pins: Motion;
  /** The card in the press bed. */
  card: PunchedCard | null = null;
  readonly board = new Plugboard(HOLLERITH_PANEL);
  wiring: 'switchboard' | 'panel';
  plan: Plan;
  /** The sorting box is switched in (it works only when a clerk feeds the press by hand). */
  boxOn = true;
  bells = 0;
  /** Lids that opened for the card in the press now. */
  readonly openedNow: number[] = [];
  /** Counters that stepped for the card in the press now. */
  readonly steppedNow: number[] = [];
  readonly changed = new Emitter<void>();
  readonly rang = new Emitter<Time>();
  /** When the pins reach the bottom: the places where a pin went into the mercury of a wired cup. */
  readonly contact = new Emitter<{ card: PunchedCard | null; closed: Pos[] }>();
  private built: Built | null = null;
  private down = false;
  private dirty = false;
  private offs: (() => void)[] = [];

  constructor(
    private readonly sim: Sim,
    opts: { wiring: 'switchboard' | 'panel'; plan: Plan; panel?: ControlPanel },
  ) {
    this.counters = Array.from({ length: COUNTERS }, (_, i) => new DialCounter(sim, i));
    this.lids = Array.from({ length: COMPARTMENTS }, (_, k) => new Lid(sim, k));
    this.pins = new Motion(sim, 0);
    this.wiring = opts.wiring;
    this.plan = opts.plan;
    if (opts.panel) this.board.insert(opts.panel);
    this.offs.push(this.board.changed.on(() => this.rebuild()));
    this.rebuild();
  }

  /** True while the pins are down. */
  get pressed(): boolean {
    return this.down;
  }

  /** The battery (the bell's circuit stands for all of them in the view). */
  get battery(): CellBattery | null {
    return this.built?.battery ?? null;
  }

  /** The relays of the combinations (for the Inside lens). */
  get relays(): Relay[] {
    return this.built?.relays ?? [];
  }

  /** Battery current now, summed over the circuits (A). */
  get current(): number {
    let a = 0;
    for (const c of this.built?.circuits ?? []) for (const k of c.components) if (k.name.startsWith('battery') && !k.name.includes('internal')) a += Math.abs(k.current);
    return a;
  }

  setPlan(plan: Plan): void {
    this.plan = plan;
    this.rebuild();
  }

  setWiring(w: 'switchboard' | 'panel'): void {
    this.wiring = w;
    this.rebuild();
  }

  /** Bring the pins down onto the card over `dur`; at the bottom, every pin over a hole closes its cup's circuit. */
  pressDown(dur: Time): Time {
    this.pins.go(1, dur, 'in');
    const t = this.sim.now + dur;
    this.sim.at(t, () => this.contactAll(true), 'the pins dip into the mercury');
    return t;
  }

  /** Lift the pins: every circuit opens as its pin leaves the mercury. */
  pressUp(dur: Time): void {
    this.contactAll(false);
    this.pins.go(0, dur, 'out');
  }

  /** The clerk shuts a lid (after dropping the card in). */
  shut(k: number, dur: Time = ms(150)): void {
    const lid = this.lids[k];
    if (!lid?.isOpen) return;
    lid.isOpen = false;
    lid.open.go(0, dur, 'inOut');
    this.changed.emit();
  }

  resetCounters(): void {
    for (const c of this.counters) c.reset();
    this.changed.emit();
  }

  emptyBox(): PunchedCard[] {
    const out: PunchedCard[] = [];
    for (const l of this.lids) {
      out.push(...l.cards);
      l.cards.length = 0;
      if (l.isOpen) this.shut(l.index, 0);
    }
    this.changed.emit();
    return out;
  }

  dispose(): void {
    this.teardown();
    for (const o of this.offs) o();
    this.changed.clear();
    this.rang.clear();
    this.contact.clear();
  }

  // --- the circuits ---------------------------------------------------------------------------------------------

  /** Rebuild every circuit from the switchboard plan or the panel (deferred while the pins are down). */
  rebuild(): void {
    if (this.down) {
      this.dirty = true;
      return;
    }
    this.teardown();
    const sim = this.sim;
    const built: Built = { circuits: [], magnets: [], relays: [], pins: new Map(), bell: null!, bellMagnet: null!, battery: null! };
    const label = (i: number, text: string) => (this.counters[i].label = text);
    for (const c of this.counters) c.label = '';
    for (const l of this.lids) l.label = '';

    /** One circuit: the battery, a pin contact for each of `places` (in parallel), the loads from the cups' common node to earth. */
    const cupCircuit = (name: string, places: Pos[], loads: { kind: 'counter' | 'lid' | 'relay'; index: number; pos?: Pos }[]) => {
      const c = new Circuit(sim, name);
      const plus = c.node('battery +');
      createBattery(c, plus, c.gnd, { cells: CELLS, cell: LECLANCHE, name: 'battery' });
      const cup = c.node('cups');
      for (const p of places) built.pins.set(posKey(p), { pos: p, sw: c.switch(`pin ${p[1] + 1}/${p[0] + 1}`, plus, cup, false) });
      const relays = new Map<string, Relay>();
      for (const load of loads) {
        if (load.kind === 'relay') {
          const r = createRelay(sim, { name: `relay ${load.pos![1] + 1}/${load.pos![0] + 1}`, ohms: MAGNET_OHMS, ...COMBO_RELAY, windings: [{ circuit: c, a: cup, b: c.gnd }] });
          built.relays.push(r);
          relays.set(posKey(load.pos!), r);
          continue;
        }
        const coil = c.coil(`${load.kind} ${load.index + 1}`, cup, c.gnd, MAGNET_OHMS);
        const m = new Electromagnet(sim, `${load.kind} ${load.index + 1} magnet`, load.kind === 'lid' ? LID_MAGNET : COUNTER_MAGNET, [{ coil }]);
        built.magnets.push(m);
        if (load.kind === 'counter') m.struck.on((side) => side === 'front' && this.countOn(load.index));
        else m.struck.on((side) => side === 'front' && this.lidOn(load.index));
      }
      built.circuits.push(c);
      return relays;
    };

    if (this.wiring === 'switchboard') {
      const plan = this.plan;
      // which loads hang on each cup
      const loads = new Map<string, { pos: Pos; list: { kind: 'counter' | 'lid' | 'relay'; index: number; pos?: Pos }[] }>();
      const on = (p: Pos) => {
        const k = posKey(p);
        let e = loads.get(k);
        if (!e) loads.set(k, (e = { pos: p, list: [] }));
        return e.list;
      };
      const combos: { index: number; rule: CounterRule }[] = [];
      plan.counters.forEach((rule, i) => {
        if (!rule) return;
        label(i, rule.label);
        if (rule.all.length === 1 && !rule.any?.length) on(rule.all[0]).push({ kind: 'counter', index: i });
        else if (!rule.all.length && rule.any?.length) for (const p of rule.any) on(p).push({ kind: 'counter', index: i });
        else combos.push({ index: i, rule });
      });
      plan.lids.forEach((rule, k) => {
        if (!rule) return;
        this.lids[k].label = rule.label;
        on(rule.pos).push({ kind: 'lid', index: k });
      });
      const relayAt = new Map<string, Relay>();
      for (const { rule } of combos) for (const p of [...rule.all, ...(rule.any ?? [])]) if (!on(p).some((l) => l.kind === 'relay')) on(p).push({ kind: 'relay', index: -1, pos: p });
      for (const [k, e] of loads) {
        const rs = cupCircuit(`cup ${k}`, [e.pos], e.list);
        for (const [rk, r] of rs) relayAt.set(rk, r);
      }
      // each combination: battery, the relays' front contacts in series (and in parallel for the 'any' places), the counter
      for (const { index, rule } of combos) {
        const c = new Circuit(sim, `combination ${index + 1}`);
        const plus = c.node('battery +');
        createBattery(c, plus, c.gnd, { cells: CELLS, cell: LECLANCHE, name: 'battery' });
        let at = plus;
        for (const p of rule.all) {
          const nxt = c.node(`after ${posKey(p)}`);
          relayAt.get(posKey(p))!.contact(c, at, nxt, 'NO');
          at = nxt;
        }
        if (rule.any?.length) {
          const nxt = c.node('after any');
          for (const p of rule.any) relayAt.get(posKey(p))!.contact(c, at, nxt, 'NO');
          at = nxt;
        }
        const coil = c.coil(`counter ${index + 1}`, at, c.gnd, MAGNET_OHMS);
        const m = new Electromagnet(sim, `counter ${index + 1} magnet`, COUNTER_MAGNET, [{ coil }]);
        m.struck.on((side) => side === 'front' && this.countOn(index));
        built.magnets.push(m);
        built.circuits.push(c);
      }
    } else {
      // the panel: every net joining at least one cup hub to at least one counter or lid hub is one circuit
      const seen = new Set<string>();
      for (const h of HOLLERITH_PANEL.list) {
        if (h.group.id !== 'hole' || seen.has(h.id)) continue;
        const net = this.board.joined(h.id);
        for (const id of net) seen.add(id);
        const places = net.map(hubPos).filter((p): p is Pos => p !== null);
        const list: { kind: 'counter' | 'lid'; index: number }[] = [];
        for (const id of net) {
          const m = /^(counter|lid)\.(\d+)$/.exec(id);
          if (m) list.push({ kind: m[1] as 'counter' | 'lid', index: Number(m[2]) - 1 });
        }
        if (!list.length) continue;
        for (const l of list) {
          const names = places.map((p) => (answerAt('census', p) ?? answerAt('telegrams', p))?.a.label ?? `place ${p[1] + 1}/${p[0] + 1}`).join(' or ');
          if (l.kind === 'counter') this.counters[l.index].label = names;
          else this.lids[l.index].label = names;
        }
        cupCircuit(`net ${h.id}`, places, list);
      }
    }
    // the bell: rings when the handle reaches the bottom of its stroke
    {
      const c = new Circuit(sim, 'bell');
      const plus = c.node('battery +');
      built.battery = createBattery(c, plus, c.gnd, { cells: CELLS, cell: LECLANCHE, name: 'battery' });
      const n = c.node('handle contact');
      built.bell = c.switch('handle at the bottom', plus, n, false);
      const coil = c.coil('bell magnet', n, c.gnd, MAGNET_OHMS);
      built.bellMagnet = new Electromagnet(sim, 'bell', COUNTER_MAGNET, [{ coil }]);
      built.bellMagnet.struck.on((side) => {
        if (side !== 'front') return;
        this.bells++;
        this.rang.emit(sim.now);
      });
      built.circuits.push(c);
    }
    this.built = built;
    this.dirty = false;
    this.changed.emit();
  }

  private teardown(): void {
    const b = this.built;
    if (!b) return;
    for (const m of b.magnets) m.dispose();
    for (const r of b.relays) r.dispose();
    b.bellMagnet?.dispose();
    this.built = null;
  }

  private contactAll(closed: boolean): void {
    const b = this.built;
    if (!b) return;
    if (closed) {
      this.down = true;
      this.openedNow.length = 0;
      this.steppedNow.length = 0;
      const card = this.card;
      const shut: Pos[] = [];
      for (const { pos, sw } of b.pins.values()) {
        // no card: every pin goes into its cup
        const hole = !card || card.has(pos[0], pos[1]);
        if (hole) {
          shut.push(pos);
          sw.set(true);
        }
      }
      b.bell.set(true);
      // on the 1906 panel, follow the impulses through its wires too (for the Inside lens)
      if (this.wiring === 'panel') this.board.route(shut.map((p) => [holeHub(p), PULSE] as const));
      this.contact.emit({ card, closed: shut });
    } else {
      for (const { sw } of b.pins.values()) sw.set(false);
      b.bell.set(false);
      this.down = false;
      if (this.dirty) this.rebuild();
    }
    this.changed.emit();
  }

  private countOn(i: number): void {
    this.counters[i].step();
    this.steppedNow.push(i);
    this.changed.emit();
  }

  private lidOn(k: number): void {
    const lid = this.lids[k];
    if (!this.boxOn) return;
    this.openedNow.push(k);
    if (lid.isOpen) return;
    lid.isOpen = true;
    lid.open.go(1, LID_OPENS, 'out');
    this.changed.emit();
  }
}

/** A blank v3 panel. */
export function blankHollerithPanel(name: string, job = ''): ControlPanel {
  return new ControlPanel(HOLLERITH_PANEL, name, job);
}
