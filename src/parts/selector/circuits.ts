/**
 * The relay sets that work a Strowger switch, headless: every relay is the
 * shared relay part (relay/model.ts) with its coil in a solved circuit, and
 * every decision is a contact opening or closing. Nothing here counts pulses
 * in software: the switch's ratchets count them, and two slow-to-release relays
 * tell one train of pulses from the next by the pause between them.
 *
 * ConnectorRelaySet (the final selector: the last two digits pick a line out of 100)
 *
 *   calling loop:  battery ─ A (one winding) ─ tip ── the caller's set ── ring ─ A (other winding) ─ earth
 *
 *   local circuit (its own battery):
 *   battery ─ A make ─ B ─ earth                         B holds while A follows the pulses (slow to release)
 *   battery ─ B make ─ A break ─ p                        every break of the line: a pulse of current at p
 *   p ─ VON break ──────────────┬─ C (series relay) ─ vertical magnet ─ earth
 *   p ─ VON make ─ q ─ C make ──┘                        the first train goes up (C holds through it)
 *   q ─ C break ─ T break ─ BY break ─ r ─ rotary magnet ─ earth
 *                                     r ─ D (rotary series relay) ─ earth
 *   battery ─ B make ─ NR make ─ D break ─ C break ─ private wiper:
 *                                 idle line ─ BY break ─ T   (switch through; T locks)
 *                                 busy line ─ T break ─ BY   (busy tone; BY locks)
 *   battery ─ B break ─ VON make ─ release magnet ─ earth   the caller hangs up: home again
 *
 *  1. Lifting the receiver closes the loop: A pulls in, and A's make contact
 *     operates B. B is slow to release, so it stays up through every break of
 *     the dial; only a break longer than its hold-over (hanging up) lets it go.
 *  2. Each break releases A, whose break contact sends a pulse of current through
 *     C and the vertical magnet: the shaft steps up a level. C operates on the
 *     first pulse; the shaft's first step operates the vertical off-normal
 *     springs (VON), which pass the following pulses to the vertical magnet
 *     through C's make contact. C is slow to release: it holds through the 40 ms
 *     makes between pulses, and falls back in the pause between digits.
 *  3. With C back and VON operated, the next train's pulses go to the rotary
 *     magnet (and D, in multiple with it): the wipers step round the level. D
 *     holds through that train and falls back in the pause after it.
 *  4. When D falls back with the wipers in the bank (NR operated), the private
 *     wiper tests the line it stands on: if idle, T operates and locks, switching
 *     the call through to it; if busy, BY operates and the caller hears busy.
 *  5. Hanging up releases A for good; B falls back; its break contact and the
 *     VON make operate the release magnet, and the switch goes home.
 *
 * GroupSelectorRelaySet (a first selector: one digit picks a group, then it
 * hunts by itself for a free trunk to the next switch)
 *
 *   p ─ VON break / VON make ─ C make ─ C ─ vertical magnet ─ earth     (the digit lifts the shaft)
 *   battery ─ B make ─ VON make ─ C break ─ h ─ H break ─ S break ─ interrupter ─ rotary magnet ─ earth
 *   h ─ private wiper: free trunk → H                    H stops the hunt and switches the line through
 *   battery ─ B make ─ H make ─ H ;  pWire ─ H make ─ H   H holds, then is held from the next switch's B
 *   battery ─ B break ─ H break ─ VON make ─ release magnet ─ earth
 *
 * After the digit, C falls back and the rotary magnet drives itself through its
 * own interrupter springs, a step at a time, while the private wiper tests each
 * trunk in turn; the first free one operates H, which stops the hunt and (in
 * the station's loop circuit) moves the calling line on to the next switch.
 * If every trunk on the level is busy, the wipers reach the 11th step, whose
 * springs stop the hunt and give busy tone.
 *
 * Simplifications (name them in the Then panel): the busy test closes one of
 * two contacts (to T or to BY) according to the line under the private wiper,
 * instead of testing the potential on the private wire; the line relay is fed
 * straight from the exchange battery (no repeating coil, no condensers: talking
 * is not solved here); relay figures are assumed (see the presets).
 */
import { Circuit, type NodeId, type Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import { boolSignal, type Signal } from '../../core/signal';
import type { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import type { MagnetSpec } from '../relay/magnet';
import { createRelay, type Relay, type RelayWinding } from '../relay/model';
import { StrowgerSwitch, type StrowgerOptions } from './model';

/** A relay as built for one job in a switch's relay set. ASSUMED figures (no period data found), chosen so the circuits work as the sources describe. */
export interface SwitchRelaySpec extends MagnetSpec {
  ohms: number;
  label: string;
  note: string;
}

/**
 * The exchange battery, volts. ASSUMED 48 V, the usual voltage of later
 * Strowger exchanges (the earliest used local batteries at the telephones).
 */
export const EXCHANGE_VOLTS = 48;

export const SWITCH_RELAYS = {
  /** The line relay: two 200 Ω windings feeding the loop; quick, so it follows every break. */
  line: { label: 'line relay A', ohms: 200, pullIn: 0.025, dropOut: 0.015, tau: ms(2), travel: ms(3), travelBack: ms(4), note: 'follows the line: pulls in when the loop is closed, falls back at every break' },
  /**
   * The hold (release) relay: slow to release, about 0.3 s. It must hold through
   * the breaks of a dial (60–70 ms at ten a second; longer at a slow dial) and
   * still let go soon after the caller hangs up.
   */
  hold: { label: 'hold relay B', ohms: 500, pullIn: 0.012, dropOut: 0.0035, tau: ms(90), travel: ms(4), travelBack: ms(5), note: 'slow to release (about 0.3 s): holds the switch through the breaks of the dial' },
  /**
   * The series relay: in series with the vertical magnet, slow to release,
   * about 0.15 s. It must hold through the makes between pulses (40 ms at ten
   * a second, about 50 ms at the slowest dials) and fall back early in the pause
   * between digits: the GPO dial guaranteed at least about 0.22 s of lost motion
   * and 0.42 s between trains, "to allow switching of the selectors to be
   * completed" (britishtelephones.com); Automatic Electric's senders left "about
   * one-third of a second", "slightly longer than the maximum hunting time of a
   * Strowger selector" (US patent 1,702,392, 1922).
   */
  series: { label: 'series relay C', ohms: 5, pullIn: 0.12, dropOut: 0.036, tau: ms(45), travel: ms(3), travelBack: ms(4), note: 'in series with the vertical magnet, slow to release (about 0.15 s): holds through one train of pulses, falls back in the pause' },
  /** The rotary series relay, in multiple with the rotary magnet: the same job for the second train (US patent 2,052,051). */
  rotarySeries: { label: 'rotary series relay D', ohms: 300, pullIn: 0.016, dropOut: 0.0048, tau: ms(45), travel: ms(3), travelBack: ms(4), note: 'beside the rotary magnet, slow to release: holds through the second train' },
  /** The switching relay: switches the call through to the line the wipers found. */
  switching: { label: 'switching relay T', ohms: 400, pullIn: 0.04, dropOut: 0.025, tau: ms(2), travel: ms(4), travelBack: ms(5), note: 'operates if the line under the private wiper is idle: switches the call through' },
  busy: { label: 'busy relay BY', ohms: 400, pullIn: 0.04, dropOut: 0.025, tau: ms(2), travel: ms(4), travelBack: ms(5), note: 'operates if the line under the private wiper is busy: busy tone to the caller' },
  /** The group selector's test and switching relay: quick, so the hunting wipers stop on the free trunk they test. */
  test: { label: 'switching relay H', ohms: 400, pullIn: 0.04, dropOut: 0.025, tau: ms(1.5), travel: ms(3), travelBack: ms(5), note: 'tests each trunk as the wipers reach it: the first free one stops the hunt and gets the call' },
} satisfies Record<string, SwitchRelaySpec>;

export type SwitchRelayName = keyof typeof SWITCH_RELAYS;

/** The calling loop's ends at this switch: the line relay's windings go from `feed` (battery +) to `tip`, and from `ring` to the loop's earth. */
export interface LoopPlace {
  circuit: Circuit;
  feed: NodeId;
  tip: NodeId;
  ring: NodeId;
}

interface LocalNodes {
  battery: NodeId;
}

function localCircuit(sim: Sim, name: string, volts: number): { circuit: Circuit; nodes: LocalNodes } {
  const circuit = new Circuit(sim, name);
  const battery = circuit.node('battery −48 V bus');
  circuit.battery('exchange battery', battery, circuit.gnd, volts, 0.05);
  return { circuit, nodes: { battery } };
}

function relay(sim: Sim, name: string, spec: SwitchRelaySpec, windings: RelayWinding[]): Relay {
  return createRelay(sim, { name, ...spec, windings });
}

// --- the connector ------------------------------------------------------------------------------------

export type LineTest = 'idle' | 'busy';

export interface ConnectorOptions {
  name: string;
  /** The calling loop, where the line relay's windings sit. */
  loop: LoopPlace;
  /** What the private wiper finds on a bank contact. Unassigned numbers should answer 'busy'. */
  test(level: number, contact: number): LineTest;
  volts?: number;
  switchOptions?: Partial<Omit<StrowgerOptions, 'vertical' | 'rotary' | 'release'>>;
  relays?: Partial<Record<'line' | 'hold' | 'series' | 'rotarySeries' | 'switching' | 'busy', SwitchRelaySpec>>;
}

/** A connector: the Strowger switch with its relay set. The last two digits of a number. */
export class ConnectorRelaySet {
  readonly name: string;
  readonly sw: StrowgerSwitch;
  readonly local: Circuit;
  readonly battery: NodeId;
  readonly A: Relay;
  readonly B: Relay;
  readonly C: Relay;
  readonly D: Relay;
  readonly T: Relay;
  readonly BY: Relay;
  /** The private wiper's two test contacts (one closes for an idle line, the other for a busy one). */
  readonly pIdle: Switch;
  readonly pBusy: Switch;
  /** Through to the called line (T operated). */
  readonly through: Signal<boolean>;
  /** Busy tone to the caller (BY operated). */
  readonly busyTone: Signal<boolean>;
  /** Fires after each test of a line by the private wiper. */
  readonly tested = new Emitter<{ level: number; contact: number; result: LineTest }>();

  constructor(
    sim: Sim,
    private readonly o: ConnectorOptions,
  ) {
    this.name = o.name;
    const spec = (k: SwitchRelayName & keyof NonNullable<ConnectorOptions['relays']>) => o.relays?.[k] ?? SWITCH_RELAYS[k];
    const { circuit: c, nodes } = localCircuit(sim, `${o.name}: relay set`, o.volts ?? EXCHANGE_VOLTS);
    this.local = c;
    this.battery = nodes.battery;
    const bat = nodes.battery;
    const n = (label: string) => c.node(`${o.name}: ${label}`);

    // the line relay, its two windings in the calling loop
    const L = o.loop;
    this.A = relay(sim, `${o.name}: line relay A`, spec('line'), [
      { circuit: L.circuit, a: L.feed, b: L.tip, name: `${o.name}: line relay A (battery side)` },
      { circuit: L.circuit, a: L.ring, b: L.circuit.gnd, name: `${o.name}: line relay A (earth side)` },
    ]);
    // B, worked by A's make contact
    const nB = n('B coil');
    this.A.contact(c, bat, nB, 'NO', `${o.name}: A make (to B)`);
    this.B = relay(sim, `${o.name}: hold relay B`, spec('hold'), [{ circuit: c, a: nB, b: c.gnd }]);
    // the pulse path
    const p1 = n('after B');
    const p = n('pulse');
    this.B.contact(c, bat, p1, 'NO', `${o.name}: B make (pulsing)`);
    this.A.contact(c, p1, p, 'NC', `${o.name}: A break (pulsing)`);
    // the switch, with its magnets' coils in this circuit
    const vIn = n('vertical magnet');
    const rIn = n('rotary magnet');
    const zIn = n('release magnet');
    this.sw = new StrowgerSwitch(sim, {
      name: o.name,
      ...o.switchOptions,
      eleventhStep: o.switchOptions?.eleventhStep ?? false,
      vertical: { circuit: c, a: vIn, b: c.gnd },
      rotary: { circuit: c, a: rIn, b: c.gnd },
      release: { circuit: c, a: zIn, b: c.gnd },
    });
    const sw = this.sw;
    // vertical branch: the first pulse through VON's break contact, the rest through VON's make and C's make
    const cIn = n('series relay');
    const q = n('after VON make');
    sw.verticalOffNormal.contact(c, p, cIn, 'NC', `${o.name}: VON break`);
    sw.verticalOffNormal.contact(c, p, q, 'NO', `${o.name}: VON make`);
    this.C = relay(sim, `${o.name}: series relay C`, spec('series'), [{ circuit: c, a: cIn, b: vIn }]);
    this.C.contact(c, q, cIn, 'NO', `${o.name}: C make`);
    // rotary branch: with C back, through T and BY's break contacts, to the rotary magnet and D
    const r1 = n('after C break');
    const r2 = n('after T break');
    this.C.contact(c, q, r1, 'NC', `${o.name}: C break (rotary)`);
    this.T = relay(sim, `${o.name}: switching relay T`, spec('switching'), [{ circuit: c, a: n('T coil'), b: c.gnd }]);
    this.BY = relay(sim, `${o.name}: busy relay BY`, spec('busy'), [{ circuit: c, a: n('BY coil'), b: c.gnd }]);
    const tCoil = this.T.coils[0].a;
    const byCoil = this.BY.coils[0].a;
    this.T.contact(c, r1, r2, 'NC', `${o.name}: T break (rotary)`);
    this.BY.contact(c, r2, rIn, 'NC', `${o.name}: BY break (rotary)`);
    this.D = relay(sim, `${o.name}: rotary series relay D`, spec('rotarySeries'), [{ circuit: c, a: rIn, b: c.gnd }]);
    // the test: after the second train, with the wipers in the bank
    const t1 = n('test: after B');
    const t2 = n('test: after NR');
    const t3 = n('test: after D break');
    const t4 = n('private wiper');
    const tIdle = n('test: idle line');
    const tBusy = n('test: busy line');
    this.B.contact(c, bat, t1, 'NO', `${o.name}: B make (test)`);
    sw.rotaryOffNormal.contact(c, t1, t2, 'NO', `${o.name}: NR make`);
    this.D.contact(c, t2, t3, 'NC', `${o.name}: D break (test)`);
    this.C.contact(c, t3, t4, 'NC', `${o.name}: C break (test)`);
    this.pIdle = c.switch(`${o.name}: private wiper on an idle line`, t4, tIdle, false);
    this.pBusy = c.switch(`${o.name}: private wiper on a busy line`, t4, tBusy, false);
    // each relay's way in is broken by the other: once one has operated (and locked), the other cannot,
    // even when the line under the wiper turns busy because this very call is on it
    this.BY.contact(c, tIdle, tCoil, 'NC', `${o.name}: BY break (test)`);
    this.T.contact(c, tBusy, byCoil, 'NC', `${o.name}: T break (test)`);
    this.T.contact(c, t1, tCoil, 'NO', `${o.name}: T make (locks T)`);
    this.BY.contact(c, t1, byCoil, 'NO', `${o.name}: BY make (locks BY)`);
    // release: B back and the shaft off normal
    const z1 = n('release: after B break');
    this.B.contact(c, bat, z1, 'NC', `${o.name}: B break (release)`);
    sw.verticalOffNormal.contact(c, z1, zIn, 'NO', `${o.name}: VON make (release)`);

    this.through = this.T.operated;
    this.busyTone = this.BY.operated;
    // the private wiper follows the shaft
    sw.stepped.on(() => this.retest());
    sw.releasing.on(() => this.retest());
    sw.restored.on(() => this.retest());
  }

  /** The line the wipers stand on now, or null. */
  get line(): string | null {
    const w = this.sw.wipers();
    return w ? StrowgerSwitch.digits(w.level, w.contact) : null;
  }

  /** Is this switch in use (held by a caller)? */
  get seized(): boolean {
    return this.B.side === 'front' || this.B.magnet.flying;
  }

  /** Put the private wiper's contacts right for the line under it (call when a line's state changes). */
  retest(): void {
    const w = this.sw.wipers();
    const r: LineTest | null = w ? this.o.test(w.level, w.contact) : null;
    this.pIdle.set(r === 'idle');
    this.pBusy.set(r === 'busy');
    if (w && r) this.tested.emit({ level: w.level, contact: w.contact, result: r });
  }

  relays(): Relay[] {
    return [this.A, this.B, this.C, this.D, this.T, this.BY];
  }

  state(): Record<string, string | number | boolean> {
    const on = (r: Relay) => (r.side === 'front' ? 'operated' : 'released');
    return {
      ...this.sw.state(),
      'line relay A': on(this.A),
      'hold relay B': on(this.B),
      'series relay C': on(this.C),
      'rotary series relay D': on(this.D),
      'switching relay T': on(this.T),
      'busy relay BY': on(this.BY),
    };
  }

  dispose(): void {
    for (const r of this.relays()) r.dispose();
    this.sw.dispose();
    this.tested.clear();
  }
}

// --- the group selector -------------------------------------------------------------------------------

export interface GroupSelectorOptions {
  name: string;
  loop: LoopPlace;
  /** Is the trunk on this bank contact free? (Unequipped outlets: false.) */
  free(level: number, contact: number): boolean;
  volts?: number;
  switchOptions?: Partial<Omit<StrowgerOptions, 'vertical' | 'rotary' | 'release'>>;
  relays?: Partial<Record<'line' | 'hold' | 'series' | 'test', SwitchRelaySpec>>;
}

/** A first (group) selector: one digit lifts the shaft; then it hunts across that level for a free trunk. */
export class GroupSelectorRelaySet {
  readonly name: string;
  readonly sw: StrowgerSwitch;
  readonly local: Circuit;
  readonly battery: NodeId;
  /** The private wire back from the next switch: connect battery to it through that switch's B make to hold H. */
  readonly pWire: NodeId;
  readonly A: Relay;
  readonly B: Relay;
  readonly C: Relay;
  readonly H: Relay;
  readonly pFree: Switch;
  /** Switched through to a trunk (H operated). */
  readonly through: Signal<boolean>;
  /** Every trunk on the level was busy: the wipers are on the 11th step. */
  readonly allBusy: Signal<boolean>;
  /** Fires as the hunting wipers test each trunk. */
  readonly tested = new Emitter<{ level: number; contact: number; free: boolean }>();

  constructor(
    sim: Sim,
    private readonly o: GroupSelectorOptions,
  ) {
    this.name = o.name;
    const spec = (k: 'line' | 'hold' | 'series' | 'test') => o.relays?.[k] ?? SWITCH_RELAYS[k];
    const { circuit: c, nodes } = localCircuit(sim, `${o.name}: relay set`, o.volts ?? EXCHANGE_VOLTS);
    this.local = c;
    this.battery = nodes.battery;
    const bat = nodes.battery;
    const n = (label: string) => c.node(`${o.name}: ${label}`);
    const L = o.loop;
    this.A = relay(sim, `${o.name}: line relay A`, spec('line'), [
      { circuit: L.circuit, a: L.feed, b: L.tip },
      { circuit: L.circuit, a: L.ring, b: L.circuit.gnd },
    ]);
    const nB = n('B coil');
    this.A.contact(c, bat, nB, 'NO', `${o.name}: A make (to B)`);
    this.B = relay(sim, `${o.name}: hold relay B`, spec('hold'), [{ circuit: c, a: nB, b: c.gnd }]);
    const p1 = n('after B');
    const p = n('pulse');
    this.B.contact(c, bat, p1, 'NO', `${o.name}: B make (pulsing)`);
    this.A.contact(c, p1, p, 'NC', `${o.name}: A break (pulsing)`);
    const vIn = n('vertical magnet');
    const rIn = n('rotary magnet');
    const zIn = n('release magnet');
    this.sw = new StrowgerSwitch(sim, {
      name: o.name,
      ...o.switchOptions,
      eleventhStep: true,
      vertical: { circuit: c, a: vIn, b: c.gnd },
      rotary: { circuit: c, a: rIn, b: c.gnd },
      release: { circuit: c, a: zIn, b: c.gnd },
    });
    const sw = this.sw;
    const cIn = n('series relay');
    const q = n('after VON make');
    sw.verticalOffNormal.contact(c, p, cIn, 'NC', `${o.name}: VON break`);
    sw.verticalOffNormal.contact(c, p, q, 'NO', `${o.name}: VON make`);
    this.C = relay(sim, `${o.name}: series relay C`, spec('series'), [{ circuit: c, a: cIn, b: vIn }]);
    this.C.contact(c, q, cIn, 'NO', `${o.name}: C make`);
    // the hunt: after the digit (C back), the rotary magnet drives itself through its interrupter
    const h1 = n('hunt: after B');
    const h2 = n('hunt: after VON');
    const h3 = n('private wiper');
    const h4 = n('hunt: after H break');
    const h5 = n('hunt: after S break');
    this.B.contact(c, bat, h1, 'NO', `${o.name}: B make (hunt)`);
    sw.verticalOffNormal.contact(c, h1, h2, 'NO', `${o.name}: VON make (hunt)`);
    this.C.contact(c, h2, h3, 'NC', `${o.name}: C break (hunt)`);
    this.H = relay(sim, `${o.name}: switching relay H`, spec('test'), [{ circuit: c, a: n('H coil'), b: c.gnd }]);
    const hCoil = this.H.coils[0].a;
    this.H.contact(c, h3, h4, 'NC', `${o.name}: H break (hunt)`);
    sw.eleventhStepSprings.contact(c, h4, h5, 'NC', `${o.name}: S break (hunt)`);
    sw.interrupter(c, h5, rIn);
    // the test, at each trunk the wipers reach
    this.pFree = c.switch(`${o.name}: private wiper on a free trunk`, h3, hCoil, false);
    // H holds: from its own B at first, then from the next switch's B over the private wire
    const hl = n('H lock');
    this.pWire = n('private wire from the next switch');
    this.B.contact(c, bat, hl, 'NO', `${o.name}: B make (holds H)`);
    this.H.contact(c, hl, hCoil, 'NO', `${o.name}: H make (lock)`);
    this.H.contact(c, this.pWire, hCoil, 'NO', `${o.name}: H make (held over the private wire)`);
    // release: B back, H back, the shaft off normal
    const z0 = n('release: after B break');
    const z1 = n('release: after H break');
    this.B.contact(c, bat, z0, 'NC', `${o.name}: B break (release)`);
    this.H.contact(c, z0, z1, 'NC', `${o.name}: H break (release)`);
    sw.verticalOffNormal.contact(c, z1, zIn, 'NO', `${o.name}: VON make (release)`);

    this.through = this.H.operated;
    this.allBusy = boolSignal(sim, `${o.name}: all trunks busy`, false);
    sw.eleventhStepSprings.changed.on((on) => this.allBusy.set(on));
    sw.stepped.on(() => this.retest());
    sw.releasing.on(() => this.retest());
    sw.restored.on(() => this.retest());
  }

  /** Put the private wiper's test contact right for the trunk under it. */
  retest(): void {
    const w = this.sw.wipers();
    const free = !!w && this.o.free(w.level, w.contact);
    this.pFree.set(free);
    if (w) this.tested.emit({ level: w.level, contact: w.contact, free });
  }

  relays(): Relay[] {
    return [this.A, this.B, this.C, this.H];
  }

  state(): Record<string, string | number | boolean> {
    const on = (r: Relay) => (r.side === 'front' ? 'operated' : 'released');
    return {
      ...this.sw.state(),
      'line relay A': on(this.A),
      'hold relay B': on(this.B),
      'series relay C': on(this.C),
      'switching relay H': on(this.H),
      trunks: this.allBusy.value ? 'all busy: 11th step' : this.H.side === 'front' ? `through on trunk ${this.sw.position}` : '—',
    };
  }

  dispose(): void {
    for (const r of this.relays()) r.dispose();
    this.sw.dispose();
    this.tested.clear();
  }
}
