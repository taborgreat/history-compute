/**
 * The plugboard (control panel): a field of hubs, each the end of a circuit
 * inside the machine, and patch wires plugged between them. Born at C3 (the
 * wiring panel of Hollerith's 1906 Type I tabulator), the heart of C4's IBM
 * accounting machines, and the same idea as ENIAC's program cables (D7).
 * Headless: no three.js.
 *
 *   const layout = new PanelLayout('402', [
 *     { id: 'third-reading', label: 'THIRD READING', kind: 'exit', count: 80, at: [0, 2], perRow: 40 },
 *     { id: 'counter-entry', label: 'COUNTER ENTRY', kind: 'entry', count: 80, at: [0, 6] },
 *     { id: 'list', label: 'LIST', kind: 'entry', count: 2, common: 2, at: [60, 9] },
 *   ]);
 *   const board = new Plugboard(layout);              // the machine's side: its hubs
 *   const panel = new ControlPanel(layout, 'Sales by clerk');   // a removable board
 *   panel.field('third-reading', 75, 'counter-entry', 5, 4);    // four wires side by side
 *   board.insert(panel);
 *   const r = board.route([['third-reading.75', 0b10], ['card-cycles.1', PULSE]]);
 *   r.at('counter-entry.5');                           // what arrived there this cycle
 *
 * The rule: a hub is the end of one circuit inside the machine. EXITS give out
 * impulses (a brush feeling a hole, a counter reading out, a cycle starting);
 * ENTRIES take them in (a typebar, a counter's magnet, a program start). A
 * wire joins two hubs into one conductor, so an impulse leaving an exit reaches
 * every hub joined to it by wires or by the machine's own COMMON hubs, and
 * nothing else. Two exits wired together feed each other (a back circuit):
 * whatever either gives out reaches both.
 *
 * Impulses are numbers used as sets of bits, ORed where they meet. A card
 * machine gives each punch row its own bit (the moment in the card cycle the
 * brush finds the hole); a plain "go" impulse is PULSE.
 *
 * A panel is REMOVABLE: the wires belong to the ControlPanel, not to the
 * machine. Change the job by taking one board out and putting another in; a
 * board can be wired at a table while the machine runs another.
 *
 * Simplification (name it in the Then panel of a station that relies on it):
 * any number of wires may share a hub here; on a real panel a hub took one
 * wire tip, and one impulse went to several places through split wires, a
 * hub's common partners, or bus hubs.
 */
import { Emitter } from '../../core/emitter';

export type HubId = string;
export type HubKind = 'exit' | 'entry';

/** A plain "go" impulse (a cycle impulse, a comparing exit, a program impulse). */
export const PULSE = 1 << 20;

export interface HubSpan {
  /** First and last hub (1-based, inclusive). */
  from: number;
  to: number;
  label: string;
}

export interface HubGroupDef {
  /** 'third-reading' (hub ids are `${id}.${index}`, 1-based). */
  id: string;
  /** Printed on the panel: 'THIRD READING'. */
  label: string;
  kind: HubKind;
  count: number;
  /** Where the group's first hub sits on the panel, in hub pitches: [column, row]. */
  at: [number, number];
  /** Hubs per row; a longer group wraps onto the next rows (default: all in one row). */
  perRow?: number;
  /** Extra space after every `gapEvery` hubs in a row (IBM panels group hubs in fives or tens), in pitches. */
  gapEvery?: number;
  /** Labels for the hubs (default '1' … count). */
  labels?: string[];
  /** Every `common` hubs (in order) are joined inside the machine (IBM's common hubs). Default 1. */
  common?: number;
  /** Place hub `index` (1-based) yourself, in pitches from `at` (overrides perRow and gapEvery). */
  place?: (index: number) => [number, number];
  /** Named spans printed under the row ('6A', 'MINOR'). */
  spans?: HubSpan[];
  /** One line on what the hubs do, for the hover label and the Inside card. */
  hint?: string;
}

export interface Hub {
  readonly id: HubId;
  readonly group: HubGroupDef;
  /** 1-based within its group. */
  readonly index: number;
  readonly label: string;
  readonly kind: HubKind;
  /** Position on the panel, in hub pitches (x right, y down). */
  readonly x: number;
  readonly y: number;
  /** Hubs with the same `bus` are one conductor inside the machine. */
  readonly bus: string;
}

export interface PanelLayoutOptions {
  /**
   * The wires this machine can take: true to allow one between two hubs, false or a reason (shown by
   * the editors) to refuse it, as ENIAC's program terminals took only program cables and its digit
   * terminals only eleven-wire digit cables. Default: a wire may join any two hubs.
   */
  canConnect?: (a: Hub, b: Hub) => boolean | string;
}

/** Where every hub is, and which are joined inside the machine: the machine's side of the panel. */
export class PanelLayout {
  readonly hubs = new Map<HubId, Hub>();
  readonly list: Hub[] = [];
  /** Panel size in pitches. */
  readonly width: number;
  readonly height: number;
  private readonly byGroup = new Map<string, HubGroupDef>();

  constructor(
    readonly name: string,
    readonly groups: HubGroupDef[],
    readonly options: PanelLayoutOptions = {},
  ) {
    let w = 0;
    let hgt = 0;
    for (const g of groups) {
      if (this.byGroup.has(g.id)) throw new Error(`plugboard: two groups called ${g.id}`);
      this.byGroup.set(g.id, g);
      const per = Math.max(1, g.perRow ?? g.count);
      const common = Math.max(1, g.common ?? 1);
      for (let i = 1; i <= g.count; i++) {
        const k = i - 1;
        const inRow = k % per;
        const gap = g.gapEvery ? Math.floor(inRow / g.gapEvery) * 0.5 : 0;
        const own = g.place?.(i);
        const x = g.at[0] + (own ? own[0] : inRow + gap);
        const y = g.at[1] + (own ? own[1] : Math.floor(k / per));
        const hub: Hub = {
          id: `${g.id}.${i}`,
          group: g,
          index: i,
          label: g.labels?.[k] ?? String(i),
          kind: g.kind,
          x,
          y,
          bus: common > 1 ? `${g.id}#${Math.floor(k / common)}` : `${g.id}.${i}`,
        };
        this.hubs.set(hub.id, hub);
        this.list.push(hub);
        w = Math.max(w, x + 1);
        hgt = Math.max(hgt, y + 1);
      }
    }
    this.width = w;
    this.height = hgt;
  }

  hub(id: HubId): Hub | undefined {
    return this.hubs.get(id);
  }

  group(id: string): HubGroupDef | undefined {
    return this.byGroup.get(id);
  }

  /** The hub id for a group and a 1-based index. */
  id(group: string, index: number): HubId {
    return `${group}.${index}`;
  }

  /** Why this machine can't take a wire between two hubs (its `canConnect`), or null if it can. */
  refusal(a: HubId, b: HubId): string | null {
    const rule = this.options.canConnect;
    const ha = this.hubs.get(a);
    const hb = this.hubs.get(b);
    if (!rule || !ha || !hb) return null;
    const ok = rule(ha, hb);
    if (ok === true) return null;
    return typeof ok === 'string' && ok ? ok : `${this.hubName(a)} and ${this.hubName(b)} can’t be wired together on this machine`;
  }

  /** Can this machine take a wire between two hubs? (Its `canConnect`; any two by default.) */
  canConnect(a: HubId, b: HubId): boolean {
    return this.refusal(a, b) === null;
  }

  /** 'THIRD READING 20', 'COUNTER ENTRY 6A 3', 'LIST'. */
  hubName(id: HubId): string {
    const h = this.hubs.get(id);
    if (!h) return id;
    const g = h.group;
    if (g.count === 1 || (g.common && g.common >= g.count)) return g.label;
    const span = g.spans?.find((s) => h.index >= s.from && h.index <= s.to);
    if (span) {
      const n = span.to - span.from + 1;
      if (g.common && g.common >= n) return `${g.label} ${span.label}`;
      return `${g.label} ${span.label} ${h.index - span.from + 1}`;
    }
    return `${g.label} ${h.label}`;
  }
}

export interface PatchWire {
  readonly id: number;
  readonly a: HubId;
  readonly b: HubId;
}

/**
 * A removable control panel: the board and the wires plugged into it. It knows
 * the layout it fits; it works only in a machine with that layout.
 */
export class ControlPanel {
  readonly wires: PatchWire[] = [];
  /** Bumped on every change, for views. */
  version = 0;
  readonly changed = new Emitter<void>();
  /** Wires laid and pulled since the panel was made (a rewiring's cost). */
  laid = 0;
  pulled = 0;
  private nextId = 1;

  constructor(
    readonly layout: PanelLayout,
    public name: string,
    /** A short line on the job it is wired for. */
    public job = '',
  ) {}

  /** Plug a wire between two hubs. Null for a hub joined to itself, an unknown hub, a wire already there, or one the machine refuses (`layout.refusal`). */
  connect(a: HubId, b: HubId): PatchWire | null {
    if (a === b || !this.layout.hub(a) || !this.layout.hub(b)) return null;
    if (this.wires.some((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a))) return null;
    if (this.layout.refusal(a, b) !== null) return null;
    const w: PatchWire = { id: this.nextId++, a, b };
    this.wires.push(w);
    this.laid++;
    this.touch();
    return w;
  }

  /** Pull a wire out. */
  disconnect(id: number): boolean {
    const i = this.wires.findIndex((w) => w.id === id);
    if (i < 0) return false;
    this.wires.splice(i, 1);
    this.pulled++;
    this.touch();
    return true;
  }

  /** Pull every wire touching a hub. */
  unplug(hub: HubId): number {
    const ids = this.wires.filter((w) => w.a === hub || w.b === hub).map((w) => w.id);
    for (const id of ids) this.disconnect(id);
    return ids.length;
  }

  /**
   * Lay `n` wires side by side, the way a field is wired: hub aFrom+k of group
   * `aGroup` to hub bFrom+k of group `bGroup`, k = 0 … n−1. Returns the wires laid.
   */
  field(aGroup: string, aFrom: number, bGroup: string, bFrom: number, n: number): PatchWire[] {
    const out: PatchWire[] = [];
    for (let k = 0; k < n; k++) {
      const w = this.connect(this.layout.id(aGroup, aFrom + k), this.layout.id(bGroup, bFrom + k));
      if (w) out.push(w);
    }
    return out;
  }

  /** Pull every wire. */
  clear(): void {
    if (!this.wires.length) return;
    this.pulled += this.wires.length;
    this.wires.length = 0;
    this.touch();
  }

  /** The wires at a hub. */
  at(hub: HubId): PatchWire[] {
    return this.wires.filter((w) => w.a === hub || w.b === hub);
  }

  has(a: HubId, b: HubId): boolean {
    return this.wires.some((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a));
  }

  /** A copy with the same wires (a second board wired the same way). */
  clone(name = this.name): ControlPanel {
    const p = new ControlPanel(this.layout, name, this.job);
    for (const w of this.wires) p.connect(w.a, w.b);
    p.laid = 0;
    return p;
  }

  /** Replace the wiring with a list of [a, b] pairs (leaving out any the machine refuses). */
  load(pairs: readonly (readonly [HubId, HubId])[]): void {
    this.wires.length = 0;
    for (const [a, b] of pairs) {
      if (a === b || !this.layout.hub(a) || !this.layout.hub(b) || this.has(a, b) || this.layout.refusal(a, b) !== null) continue;
      this.wires.push({ id: this.nextId++, a, b });
    }
    this.touch();
  }

  toJSON(): { name: string; job: string; wires: [HubId, HubId][] } {
    return { name: this.name, job: this.job, wires: this.wires.map((w) => [w.a, w.b]) };
  }

  static fromJSON(layout: PanelLayout, data: { name: string; job?: string; wires: [HubId, HubId][] }): ControlPanel {
    const p = new ControlPanel(layout, data.name, data.job ?? '');
    p.load(data.wires);
    p.laid = 0;
    return p;
  }

  private touch(): void {
    this.version++;
    this.changed.emit();
  }
}

/** What reached each hub in one routing: the impulse on every net, and which wires carried it. */
export class Routed {
  constructor(
    private readonly board: Plugboard,
    private readonly netValue: Map<number, number>,
  ) {}

  /** The impulse arriving at (or standing on) a hub: 0 for none. */
  at(hub: HubId): number {
    const n = this.board.netOf(hub);
    return n === -1 ? 0 : (this.netValue.get(n) ?? 0);
  }

  /** True if any impulse reached the hub. */
  live(hub: HubId): boolean {
    return this.at(hub) !== 0;
  }

  /** The wires whose net carried an impulse. */
  wires(): Set<number> {
    const out = new Set<number>();
    const p = this.board.panel;
    if (!p) return out;
    for (const w of p.wires) if (this.at(w.a)) out.add(w.id);
    return out;
  }
}

/**
 * The machine's side: its hub field (the layout) and the panel in it now.
 * `route()` follows every impulse through the panel's wires and the machine's
 * common hubs.
 */
export class Plugboard {
  private _panel: ControlPanel | null = null;
  /** Fires when a panel is put in or taken out, or the panel in it is rewired. */
  readonly changed = new Emitter<void>();
  /** Fires after every routing (for the Inside lens: which wires carried an impulse). */
  readonly routed = new Emitter<Routed>();
  /** The last routing, and when (sim time, set by the machine). */
  last: Routed | null = null;
  private nets: Map<HubId, number> | null = null;
  private offPanel: (() => void) | null = null;

  constructor(readonly layout: PanelLayout) {}

  get panel(): ControlPanel | null {
    return this._panel;
  }

  /** Put a panel in (taking out the one there). Returns the panel taken out. */
  insert(panel: ControlPanel): ControlPanel | null {
    if (panel.layout !== this.layout) throw new Error(`plugboard: panel "${panel.name}" does not fit this machine`);
    if (panel === this._panel) return null;
    const out = this.remove(false);
    this._panel = panel;
    this.offPanel = panel.changed.on(() => {
      this.nets = null;
      this.changed.emit();
    });
    this.nets = null;
    this.changed.emit();
    return out;
  }

  /** Take the panel out (the machine then has no wiring at all). */
  remove(notify = true): ControlPanel | null {
    const p = this._panel;
    if (!p) return null;
    this.offPanel?.();
    this.offPanel = null;
    this._panel = null;
    this.nets = null;
    this.last = null;
    if (notify) this.changed.emit();
    return p;
  }

  /** The net a hub belongs to (hubs on one net are one conductor), or −1 for an unknown hub. */
  netOf(hub: HubId): number {
    return this.netMap().get(hub) ?? -1;
  }

  /** The hubs joined to this one (itself included), through wires and the machine's commons. */
  joined(hub: HubId): HubId[] {
    const n = this.netOf(hub);
    if (n === -1) return [];
    const out: HubId[] = [];
    for (const [id, m] of this.netMap()) if (m === n) out.push(id);
    return out;
  }

  /** The entries an exit reaches. */
  reaches(exit: HubId): HubId[] {
    return this.joined(exit).filter((id) => id !== exit && this.layout.hub(id)?.kind === 'entry');
  }

  /** Follow impulses from the hubs giving them out to every hub joined to them. */
  route(sources: Iterable<readonly [HubId, number]>): Routed {
    const map = this.netMap();
    const value = new Map<number, number>();
    for (const [hub, v] of sources) {
      if (!v) continue;
      const n = map.get(hub);
      if (n === undefined) continue;
      value.set(n, (value.get(n) ?? 0) | v);
    }
    const r = new Routed(this, value);
    this.last = r;
    this.routed.emit(r);
    return r;
  }

  private netMap(): Map<HubId, number> {
    if (this.nets) return this.nets;
    // union-find over the hubs: the machine's commons, then the panel's wires
    const parent = new Map<HubId, HubId>();
    const find = (x: HubId): HubId => {
      let r = x;
      while (parent.get(r) !== r) r = parent.get(r)!;
      let c = x;
      while (parent.get(c) !== r) {
        const n = parent.get(c)!;
        parent.set(c, r);
        c = n;
      }
      return r;
    };
    const join = (a: HubId, b: HubId) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent.set(ra, rb);
    };
    const firstOfBus = new Map<string, HubId>();
    for (const h of this.layout.list) {
      parent.set(h.id, h.id);
      const f = firstOfBus.get(h.bus);
      if (f) join(h.id, f);
      else firstOfBus.set(h.bus, h.id);
    }
    for (const w of this._panel?.wires ?? []) if (parent.has(w.a) && parent.has(w.b)) join(w.a, w.b);
    const ids = new Map<HubId, number>();
    const out = new Map<HubId, number>();
    for (const h of this.layout.list) {
      const r = find(h.id);
      let n = ids.get(r);
      if (n === undefined) ids.set(r, (n = ids.size));
      out.set(h.id, n);
    }
    this.nets = out;
    return out;
  }
}
