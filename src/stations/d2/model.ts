/**
 * D2 · Shannon: relays compute logic (1937). The headless bench: a breadboard
 * of switches, relays (A2's, the carried part), lamps and wires, read back as
 * Boolean algebra as you wire it; and the routing office whose clerk sets the
 * switches from a telegram's address so the lamp for the right line lights by
 * itself.
 */
import { decodeMorse, encodeMorse } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import type { WireTrack } from '../../core/wire';
import { createBreadboard, readBoard, type Breadboard, type BoardReading } from '../../parts/breadboard';
import { equivalent, parseExpr, type Expr } from '../../parts/logic/expr';
import { CITIES, RoutingOffice } from './office';
import { PRESETS, type PresetId } from './presets';
import { LineSender } from '../../parts/office';

/** The routing rule, as D1 wrote it on the chalkboard. */
export const RULES = {
  south: parseExpr("(L + M)·C'").expr,
  hold: parseExpr('(L + M)·C').expr,
  other: parseExpr("L'·M'").expr,
};

export interface D2Model extends StationModel {
  readonly board: Breadboard;
  readonly office: RoutingOffice;
  readonly sender: LineSender;
  readonly preset: PresetId | 'custom';
  /** Fires when the wiring, the preset or the telegram changes. */
  readonly changed: Emitter<void>;
  /** The board read as algebra (cached until the wiring changes). */
  reading(): BoardReading;
  load(id: PresetId): void;
  /** Does lamp i compute this (its reading equivalent to the expression)? */
  lampMeans(i: number, e: Expr): boolean;
  /** The last time the board settled after a switch: when, and how long the relays took. */
  readonly lastSettle: { at: Time; ms: number } | null;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written before it reached the office
  encode: 'person', // the operator's hand turns it into Morse
  send: 'machine', // the key and the office battery
  carry: 'machine', // the line (its far end is off the bench)
  route: 'machine', // the relay board decides the line; a clerk sets its switches from the address
  hold: 'person', // the clerk keeps the form until it goes (overnight, if the hold lamp lights)
  deliver: 'none',
  decode: 'none',
  understand: 'none',
  reply: 'none',
};

export function createD2(ctx: ModelContext): D2Model {
  const { sim, courier, wire, paper, params } = ctx;
  if (sim.clockStart === null) sim.clockStart = 15.5;
  const board = createBreadboard(sim, { switches: ['A', 'B', 'C'], relays: 8, lamps: 3 });
  const sender = new LineSender(sim, courier, { wpm: 15, variant: 'international', volts: 60, lineOhms: 1200, who: 'the line’s operator' });
  const office = new RoutingOffice(sim, courier, board, sender);
  const changed = new Emitter<void>();
  let preset: PresetId | 'custom' = 'routing';
  let cached: BoardReading | null = null;
  let lastSettle: { at: Time; ms: number } | null = null;

  const startPreset = (typeof params.preset === 'string' && params.preset in PRESETS ? params.preset : 'routing') as PresetId;
  board.load(PRESETS[startPreset].netlist);
  preset = startPreset;
  if (typeof params.destination === 'string') office.setDestination(params.destination);

  // ---- Wire lens: the switches, every relay's armature, the lamps, then the operator's key and the line ----------------
  wire.span = ms(400);
  const swTracks: WireTrack[] = board.switches.map((s, i) => wire.track({ id: `switch-${i + 1}`, label: `Switch ${s.label}`, kind: 'digital', high: 'closed', low: 'open', color: '#e3c06b' }));
  const relayTracks: WireTrack[] = board.relays.map((r) => wire.track({ id: `relay-${r.label}`, label: `Relay ${r.label}`, kind: 'digital', high: 'pulled', low: 'at rest', color: '#6fd3ff' }));
  const lampTracks: WireTrack[] = board.lamps.map((l, i) => wire.track({ id: `lamp-${i + 1}`, label: `Lamp ${i + 1}`, kind: 'digital', high: 'lit', low: 'dark', color: '#7ee081' }));
  board.relays.forEach((r, i) => relayTracks[i].bind(r.relay.operated));
  const pushLevels = () => {
    board.switches.forEach((s, i) => swTracks[i].push(s.sw.closed));
    board.lamps.forEach((_, i) => lampTracks[i].push(board.lit(i)));
  };
  board.circuit.solved.on(pushLevels);
  pushLevels();
  sender.bindWire(wire);
  const relabelTracks = () => {
    board.switches.forEach((s, i) => (swTracks[i].def.label = `Switch ${s.label}${s.caption ? ` (${s.caption})` : ''}`));
    board.lamps.forEach((l, i) => (lampTracks[i].def.label = `Lamp ${i + 1}${l.caption ? ` (${l.caption})` : ''}`));
  };
  relabelTracks();

  // ---- Paper lens: one row each time the board settles after a switch is thrown ----------------------------------
  const defineSheet = () =>
    paper.define('The board, each time a switch is thrown', [
      ...board.switches.map((s, i) => ({ key: `s${i}`, label: s.label, hint: `switch ${s.label}${s.caption ? `: ${s.caption}` : ''} (1 closed)` })),
      { key: 'relays', label: 'Relays pulled', hint: 'the relays whose armatures are on their front stops' },
      ...board.lamps.map((l, i) => ({ key: `l${i}`, label: l.caption || `Lamp ${i + 1}`, hint: `lamp ${i + 1} (1 lit)` })),
      { key: 'ms', label: 'Settled in', hint: 'milliseconds from the switch to the last relay coming to rest', predict: false },
    ]);
  defineSheet();
  let watch: EventHandle | null = null;
  let thrownAt: Time = 0;
  const writeRow = () => {
    const cells: Record<string, string | number> = {};
    board.switches.forEach((s, i) => (cells[`s${i}`] = s.sw.closed ? 1 : 0));
    cells.relays = board.relays.filter((r) => r.relay.operated.value).map((r) => r.label).join(' ') || '—';
    board.lamps.forEach((_, i) => (cells[`l${i}`] = board.lit(i) ? 1 : 0));
    const settle = (sim.now - thrownAt) / 1000;
    cells.ms = `${settle.toFixed(1)} ms`;
    lastSettle = { at: sim.now, ms: settle };
    paper.row(cells);
    changed.emit();
  };
  board.thrown.on(() => {
    thrownAt = sim.now;
    sim.cancel(watch);
    const poll = () => {
      if (!board.settled && sim.now - thrownAt < ms(500)) {
        watch = sim.after(ms(0.5), poll, 'the relays settle');
        return;
      }
      watch = null;
      writeRow();
    };
    watch = sim.after(ms(0.5), poll, 'the relays settle');
  });

  board.changed.on(() => {
    cached = null;
    changed.emit();
  });

  const load = (id: PresetId) => {
    board.load(PRESETS[id].netlist);
    preset = id;
    relabelTracks();
    defineSheet();
    cached = null;
    changed.emit();
  };
  // any wire laid or taken away by hand makes the board the person's own
  let loading = false;
  board.changed.on(() => {
    if (!loading) preset = 'custom';
  });
  const loadGuarded = (id: PresetId) => {
    loading = true;
    try {
      load(id);
    } finally {
      loading = false;
    }
  };
  office.changed.on(() => changed.emit());

  const adapter: StationAdapter = {
    does: DOES,
    code: 'Morse (International)',
    encode: (text) => encodeMorse(text, { variant: 'international' }),
    decode: (units) => decodeMorse(units, { variant: 'international' }),
    carry: (opts) => office.handle(opts?.maxChars),
  };

  const reading = () => (cached ??= readBoard(board));

  return {
    adapter,
    board,
    office,
    sender,
    changed,
    get preset() {
      return preset;
    },
    get lastSettle() {
      return lastSettle;
    },
    reading,
    load: loadGuarded,
    lampMeans(i, e) {
      const l = reading().lamps[i];
      return !!l?.expr && !l.feedback && equivalent(l.expr, e);
    },
    state() {
      const r = reading();
      return {
        board: preset === 'custom' ? 'your own wiring' : PRESETS[preset].name,
        switches: board.switches.map((s) => `${s.label}=${s.sw.closed ? 1 : 0}`).join(' '),
        lamps: board.lamps.map((l, i) => `${l.caption || `lamp ${i + 1}`}: ${board.lit(i) ? 'lit' : 'dark'}`).join('; '),
        'relays wired': r.relaysUsed,
        contacts: r.contactsUsed,
        telegram: `for ${office.destination}`,
        office: office.phase,
        route: office.route ?? '—',
        sent: courier.message?.sent ?? 0,
        cities: CITIES.length,
      };
    },
    dispose() {
      sim.cancel(watch);
      office.dispose();
      sender.dispose();
      board.dispose();
      changed.clear();
    },
  };
}
