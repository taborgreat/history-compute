/**
 * The relay (a carried part, spec 1.3): born at A2 as the telegraph repeater,
 * later the switch that B3, D2, D3 and D4 are built from. Headless.
 *
 * A relay is an electromagnet (see magnet.ts) whose armature works contacts.
 * Its winding is a Coil in one circuit; each contact is a Switch in ANY circuit,
 * the same one or another. That is the whole point of it: a weak current in
 * one circuit opens and closes a second, separate circuit with its own battery.
 *
 *   const r = createRelay(sim, {
 *     name: 'Baltimore relay', ...TELEGRAPH_RELAY,
 *     windings: [{ circuit: line, a: lineEnd, b: line.gnd }],
 *   });
 *   r.contact(local, localBattery, sounderTop, 'NO');   // closes the local circuit when pulled
 *   r.contact(other, x, y, 'NC');                        // opens when pulled (Shannon's NOT)
 *
 * Any number of contact sets, front (NO) and back (NC). Several windings, each
 * with a sense, for differential relays. `kind: 'polar'` for a polarized relay.
 */
import type { Circuit, Coil, NodeId, Switch } from '../../core/circuit';
import type { Signal } from '../../core/signal';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import type { Motion } from '../../core/motion';
import { Contacts, type ContactKind, type Side } from './contacts';
import { Electromagnet, type MagnetSpec } from './magnet';

export interface RelayWinding {
  circuit: Circuit;
  a: NodeId;
  b: NodeId;
  /** Resistance of this winding, Ω. Default: the relay's `ohms`. */
  ohms?: number;
  /** Turns relative to the first winding, with sign (−1: wound against it). Default 1. */
  sense?: number;
  name?: string;
}

export interface RelayOptions extends MagnetSpec {
  name?: string;
  /** Resistance of each winding, Ω (default 150, the American main-line relay). */
  ohms?: number;
  /** One winding for an ordinary relay; two wound against each other for a differential relay. */
  windings: RelayWinding[];
}

/** Figures for the parts library: a relay as built for a purpose, with where the numbers come from. */
export interface RelayPreset extends MagnetSpec {
  ohms: number;
  label: string;
  source: string;
}

/**
 * The American main-line relay. 150 Ω: "Main line relays are, as a rule, now wound
 * to 150 ohms" (Maver, American Telegraphy, 1892, p. 93). Pull-in 6 mA: Prescott
 * (1860) says 50 Grove cells work a relay at 800 miles but a register only at
 * about 50; on No. 9 iron wire (18 Ω a mile) that is about 6.4 mA, and Pope's
 * sizing rule (one Grove cell per 150 Ω of circuit, 1881) gives a working
 * current of about 13 mA, twice that. Drop-out, τ and travel are assumed: a few
 * milliseconds for a light armature moving a fraction of a millimetre (no period
 * figure found).
 */
export const TELEGRAPH_RELAY: RelayPreset = {
  label: 'main-line relay, 150 Ω',
  ohms: 150,
  pullIn: 0.006,
  dropOut: 0.004,
  tau: ms(2),
  travel: ms(2),
  travelBack: ms(2.5),
  source: 'Maver 1892 p. 93 (150 Ω); pull-in from Prescott 1860 and Pope 1881; times assumed',
};

/**
 * A general-purpose telephone relay of the 1930s, as Shannon's circuits and
 * Bell Labs' relay calculators used, here on a 24-volt battery: it pulls in in
 * about 8 ms and lets go in about 10 ms.
 *
 * What the sources give (checked for K-3):
 *  - Times. "The ordinary relay, however, releases in from 0.005 to 0.015
 *    second" (F. A. Zupa, "The Y-Type Relay", Bell Laboratories Record 16:9,
 *    May 1938, p. 311). The operate and release times of general-purpose relays
 *    "lie in the range from 5 to 50 milliseconds, with the majority in the
 *    lower part of the range" (R. L. Peek Jr., "Principles of Slow Release
 *    Relay Design", Bell System Technical Journal 33:1, Jan. 1954, p. 188); of
 *    most telephone relays, 1 to 100 ms (Peek, "Estimation and Control of the
 *    Operate Time of Relays", same issue, p. 109). A short-travel U-type relay
 *    takes "about twice the time to operate" of the 1952 wire-spring relay's
 *    2.5 to 7 ms at 23 to 2.3 W (A. C. Keller, "A New General Purpose Relay for
 *    Telephone Switching Systems", BSTJ 31:6, Nov. 1952, p. 1048): about 5 to
 *    14 ms. 8 ms to operate and 10 ms to release sit inside all of these.
 *  - Winding and power. Central offices worked their relays from a 48–50 V
 *    battery ("the 50-volt equipment needed for the switching apparatus",
 *    H. N. Wagar, "Economics of Telephone Relay Applications", BSTJ 33:1, Jan.
 *    1954, p. 229). Speed relays had "coil windings of about 1000 ohms
 *    resistance, or less, corresponding to power inputs of 2.3 watts, or
 *    greater, when connected to a 48-volt supply" (Keller 1952, p. 1048), and
 *    "the optimum coil resistances ... lie between 200 and 400 ohms" for 50 V
 *    relays held operated for long (Wagar 1954, p. 252). So 400 Ω is a Bell
 *    System winding: on 50 V it draws 125 mA, 6.3 W. The 24-volt battery
 *    (60 mA, 1.4 W) is the benches' own, not an office's.
 *  - Size: no overall dimensions were found (Wagar 1938 gives only that the
 *    U type takes "vertically the same space as the flat relay").
 * Assumed: the 30 mA pull-in and 18 mA drop-out, and the split of the operate
 * time between the coil current rising (τ = 5 ms) and the armature's flight.
 * (Born in the logic part at D2; it lives here with the relay's other presets,
 * and src/parts/logic still exports it.)
 */
export const TELEPHONE_RELAY: RelayPreset = {
  label: 'telephone relay, general purpose (1930s), 400 Ω on 24 V',
  ohms: 400,
  pullIn: 0.03,
  dropOut: 0.018,
  tau: ms(5),
  travel: ms(4.5),
  travelBack: ms(4),
  source:
    'Operate about 8 ms, release about 10 ms: the ordinary relay releases in 5–15 ms (Zupa, Bell Laboratories Record, May 1938, p. 311); general-purpose relays operate and release in 5–50 ms, mostly at the low end (Peek, BSTJ 33, Jan. 1954, p. 188). 400 Ω: the 200–400 Ω optimum for 50 V relays (Wagar, BSTJ 33, Jan. 1954, p. 252); here on 24 V. Pull-in and drop-out currents and τ assumed',
};

export class Relay {
  readonly magnet: Electromagnet;
  readonly coils: Coil[];
  readonly contacts: Contacts;

  constructor(
    readonly sim: Sim,
    readonly name: string,
    opts: RelayOptions,
  ) {
    const ohms = opts.ohms ?? 150;
    this.coils = opts.windings.map((w, i) =>
      w.circuit.coil(w.name ?? (opts.windings.length > 1 ? `${name} winding ${i + 1}` : `${name} coil`), w.a, w.b, w.ohms ?? ohms),
    );
    this.magnet = new Electromagnet(
      sim,
      name,
      opts,
      this.coils.map((coil, i) => ({ coil, sense: opts.windings[i].sense ?? 1 })),
    );
    this.contacts = new Contacts(this.magnet);
  }

  /** A contact set worked by the armature, in any circuit. NO closes when pulled; NC opens when pulled. */
  contact(circuit: Circuit, a: NodeId, b: NodeId, kind: ContactKind = 'NO', name?: string): Switch {
    return this.contacts.add(circuit, a, b, kind, name ?? `${this.name} ${kind === 'NO' ? 'front' : 'back'} contact`);
  }

  get armature(): Motion {
    return this.magnet.armature;
  }
  /** True while pulled in (on the front stop). */
  get operated(): Signal<boolean> {
    return this.magnet.operated;
  }
  get side(): Side {
    return this.magnet.side;
  }
  /** The current the magnet feels now, A (signed; the difference for a differential relay). */
  drive(t?: Time): number {
    return this.magnet.drive(t);
  }

  /** For the Inside card. */
  state(): Record<string, string | number | boolean> {
    const m = this.magnet;
    const s: Record<string, string | number | boolean> = {
      armature: m.flying ? (m.bound === 'front' ? 'pulling in' : 'falling back') : m.side === 'front' ? (m.kind === 'polar' ? 'thrown to mark' : 'pulled in') : m.kind === 'polar' ? 'thrown to space' : 'released',
      'coil current': fmtAmps(m.drive()),
      'pulls in at': fmtAmps(m.pullIn) + (m.kind === 'polar' ? ' (either way)' : ''),
    };
    if (m.kind === 'neutral') s['drops out below'] = fmtAmps(m.dropOut);
    if (m.tauRelease > m.tau) s['slow to release'] = `the pull dies away ${Math.round(m.tauRelease / m.tau)}× slower than it grows (a copper slug)`;
    this.coils.forEach((c, i) => (s[this.coils.length > 1 ? `winding ${i + 1}` : 'winding'] = `${Math.round(c.ohms)} Ω`));
    for (const c of this.contacts.list) s[c.sw.name] = c.sw.closed ? 'closed' : 'open';
    return s;
  }

  dispose(): void {
    this.contacts.dispose();
    this.magnet.dispose();
  }
}

export function createRelay(sim: Sim, opts: RelayOptions): Relay {
  return new Relay(sim, opts.name ?? 'relay', opts);
}

/** '13.4 mA', '0.25 A', '850 µA' */
export function fmtAmps(a: number): string {
  const x = Math.abs(a);
  const sign = a < 0 ? '−' : '';
  if (x >= 1) return `${sign}${x.toFixed(2)} A`;
  if (x >= 0.1) return `${sign}${Math.round(x * 1000)} mA`;
  if (x >= 0.001) return `${sign}${(x * 1000).toFixed(1)} mA`;
  if (x >= 1e-6) return `${sign}${Math.round(x * 1e6)} µA`;
  return '0 mA';
}
