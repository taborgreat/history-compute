/**
 * The crossbar switch, headless: born at B4. Built as Western Electric's
 * (Scudder and Reynolds, "Crossbar Dial Telephone Switching System", Bell
 * System Technical Journal, January 1939):
 *
 *  1. A frame of vertical units (twenty on the 200-point switch, ten on the
 *     100-point), each with a HOLD magnet at the bottom and a long armature, the
 *     holding bar, running up past ten sets of make contacts: one set at each
 *     crosspoint. The ten horizontal rows of contacts are strapped across from
 *     unit to unit: ten horizontal paths.
 *  2. Five horizontal SELECTING bars run across all the units, each with a
 *     flexible wire finger at every vertical. Each bar has two SELECT magnets:
 *     one rocks it so its fingers move down, the other so they move up. So five
 *     bars choose among ten rows; centring springs bring a bar back level.
 *  3. To close a crosspoint: operate the select magnet for its row (the fingers
 *     of that row move into place at every vertical), then the hold magnet of
 *     its vertical (the holding bar presses the finger there, and the finger
 *     presses the contacts closed). Then let the select magnet go: the bar and
 *     its other fingers return, but the finger caught under the holding bar
 *     stays latched, and the contacts stay closed for as long as the hold
 *     magnet is held. "The selecting magnet is operated but momentarily."
 *  4. A vertical holds one connection at a time; another select operation
 *     while its holding bar is down catches nothing there. When the hold magnet
 *     is released at the end of the call, the finger springs back and the
 *     contacts open. Ten connections can stand in the switch at once, one on
 *     each horizontal path.
 *
 * Magnet resistances, thresholds and times are ASSUMED (the paper says only
 * "relay-like movements" and "a fraction of a second" for a whole marker).
 */
import type { Circuit, Coil, NodeId, Switch } from '../../core/circuit';
import { Emitter, type Unsub } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { Contacts, type ContactKind } from '../relay/contacts';
import { Electromagnet, type MagnetSpec } from '../relay/magnet';
import { fmtAmps } from '../relay/model';

export interface CrossbarMagnetSpec extends MagnetSpec {
  ohms: number;
}

/** ASSUMED: light relay-like magnets on a 48 V battery. */
export const CROSSBAR_MAGNETS: Record<'select' | 'hold', CrossbarMagnetSpec> = {
  select: { ohms: 120, pullIn: 0.15, dropOut: 0.08, tau: ms(3), travel: ms(8), travelBack: ms(10) },
  hold: { ohms: 120, pullIn: 0.15, dropOut: 0.08, tau: ms(4), travel: ms(12), travelBack: ms(12) },
};

export interface CoilPlace {
  circuit: Circuit;
  a: NodeId;
  b: NodeId;
}

export interface CrossbarOptions {
  name?: string;
  /** Horizontal rows (10: two to a selecting bar). */
  rows?: number;
  /** Vertical units (10 for the 100-point switch, 20 for the 200-point). */
  cols?: number;
  /** Where each row's select magnet coil sits. */
  select(row: number): CoilPlace;
  /** Where each vertical's hold magnet coil sits. */
  hold(col: number): CoilPlace;
  magnets?: Partial<Record<'select' | 'hold', CrossbarMagnetSpec>>;
}

export interface CrosspointChange {
  row: number;
  col: number;
  closed: boolean;
  t: Time;
}

/** One magnet of the switch: its coil and its armature. */
export interface CrossbarMagnet {
  coil: Coil;
  magnet: Electromagnet;
  contacts: Contacts;
}

export class CrossbarSwitch {
  readonly name: string;
  readonly rows: number;
  readonly cols: number;
  /** Selecting bars (rows / 2). */
  readonly bars: number;
  readonly select: CrossbarMagnet[];
  readonly hold: CrossbarMagnet[];
  readonly changed = new Emitter<CrosspointChange>();
  /** Crosspoints closed since the bench was set up. */
  closures = 0;
  private readonly latched: boolean[][];
  private readonly contacts: { row: number; col: number; sw: Switch }[] = [];
  private readonly offs: Unsub[] = [];

  constructor(
    private readonly sim: Sim,
    o: CrossbarOptions,
  ) {
    this.name = o.name ?? 'crossbar switch';
    this.rows = o.rows ?? 10;
    this.cols = o.cols ?? 10;
    this.bars = Math.ceil(this.rows / 2);
    const mk = (kind: 'select' | 'hold', place: CoilPlace, label: string): CrossbarMagnet => {
      const spec = o.magnets?.[kind] ?? CROSSBAR_MAGNETS[kind];
      const coil = place.circuit.coil(`${this.name}: ${label}`, place.a, place.b, spec.ohms);
      const magnet = new Electromagnet(sim, `${this.name}: ${label}`, spec, [{ coil }]);
      return { coil, magnet, contacts: new Contacts(magnet) };
    };
    this.select = Array.from({ length: this.rows }, (_, r) => mk('select', o.select(r), `select magnet, row ${r}`));
    this.hold = Array.from({ length: this.cols }, (_, c) => mk('hold', o.hold(c), `hold magnet, vertical ${c}`));
    this.latched = Array.from({ length: this.rows }, () => new Array(this.cols).fill(false));
    this.hold.forEach((h, c) => {
      this.offs.push(
        // the holding bar comes down: it catches every finger standing in position at this vertical
        h.magnet.struck.on((side) => {
          if (side !== 'front') return;
          if (this.heldRow(c) !== null) return;
          for (let r = 0; r < this.rows; r++) if (this.fingerInPlace(r)) this.latch(r, c, true);
        }),
        // the holding bar lets go: the finger springs back, the contacts open
        h.magnet.left.on((side) => {
          if (side !== 'front') return;
          for (let r = 0; r < this.rows; r++) if (this.latched[r][c]) this.latch(r, c, false);
        }),
      );
    });
  }

  /** The bar a row belongs to, and which way its magnet rocks it (+1 fingers up, −1 down). */
  barOf(row: number): { bar: number; dir: 1 | -1 } {
    return { bar: Math.floor(row / 2), dir: row % 2 === 0 ? 1 : -1 };
  }

  /** A row's fingers are in place: its select magnet has pulled the bar over, and the bar's other magnet is not fighting it. */
  fingerInPlace(row: number): boolean {
    const m = this.select[row].magnet;
    if (m.side !== 'front' || m.flying) return false;
    const other = row % 2 === 0 ? row + 1 : row - 1;
    const o = this.select[other]?.magnet;
    return !o || o.side === 'back';
  }

  /** How far a bar is rocked: −1 (fingers down) … 0 (level) … +1 (fingers up). The view reads it every frame. */
  tilt(bar: number, t?: Time): number {
    const up = this.select[bar * 2]?.magnet.armature.at(t) ?? 0;
    const down = this.select[bar * 2 + 1]?.magnet.armature.at(t) ?? 0;
    return up - down;
  }

  closed(row: number, col: number): boolean {
    return this.latched[row]?.[col] ?? false;
  }

  /** The row whose crosspoint a vertical holds, or null. */
  heldRow(col: number): number | null {
    for (let r = 0; r < this.rows; r++) if (this.latched[r][col]) return r;
    return null;
  }

  /** The verticals with a crosspoint closed in a row. */
  inRow(row: number): number[] {
    const out: number[] = [];
    for (let c = 0; c < this.cols; c++) if (this.latched[row][c]) out.push(c);
    return out;
  }

  /** Crosspoints closed now. */
  get closedCount(): number {
    let n = 0;
    for (const row of this.latched) for (const x of row) if (x) n++;
    return n;
  }

  /** One pair of a crosspoint's springs, as a contact in any circuit: closed while the crosspoint is closed. */
  crosspointContact(row: number, col: number, circuit: Circuit, a: NodeId, b: NodeId, name?: string): Switch {
    const sw = circuit.switch(name ?? `${this.name}: crosspoint ${row},${col}`, a, b, this.closed(row, col));
    this.contacts.push({ row, col, sw });
    return sw;
  }

  /** "Off-normal" springs on a magnet (closed while it is operated, for NO), as the paper says some switches had. */
  magnetContact(kind: 'select' | 'hold', index: number, circuit: Circuit, a: NodeId, b: NodeId, contact: ContactKind = 'NO', name?: string): Switch {
    const m = (kind === 'select' ? this.select : this.hold)[index];
    return m.contacts.add(circuit, a, b, contact, name ?? `${this.name}: ${kind} magnet ${index} off-normal springs`);
  }

  state(): Record<string, string | number | boolean> {
    const s: Record<string, string | number | boolean> = {
      size: `${this.rows} × ${this.cols} (${this.rows * this.cols} crosspoints)`,
      'crosspoints closed': this.closedCount,
      'select magnets operated': this.select.map((m, r) => (m.magnet.side === 'front' ? r : null)).filter((x) => x !== null).join(', ') || 'none',
      'hold magnets operated': this.hold.map((m, c) => (m.magnet.side === 'front' ? c : null)).filter((x) => x !== null).join(', ') || 'none',
    };
    for (let r = 0; r < this.rows; r++) {
      const v = this.inRow(r);
      if (v.length) s[`row ${r}`] = `verticals ${v.join(' and ')}`;
    }
    const busiest = this.hold.find((m) => m.magnet.side === 'front');
    if (busiest) s['a hold magnet’s current'] = fmtAmps(busiest.magnet.drive());
    return s;
  }

  dispose(): void {
    for (const off of this.offs) off();
    for (const m of [...this.select, ...this.hold]) {
      m.contacts.dispose();
      m.magnet.dispose();
    }
    this.changed.clear();
  }

  private latch(row: number, col: number, on: boolean): void {
    if (this.latched[row][col] === on) return;
    this.latched[row][col] = on;
    if (on) this.closures++;
    for (const c of this.contacts) if (c.row === row && c.col === col) c.sw.set(on);
    this.changed.emit({ row, col, closed: on, t: this.sim.now });
  }
}

export function createCrossbar(sim: Sim, o: CrossbarOptions): CrossbarSwitch {
  return new CrossbarSwitch(sim, o);
}
