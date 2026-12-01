/**
 * Edison's quadruplex (1874): four telegrams on one wire at once, two each way.
 * Headless; every part is a real circuit on the solver.
 *
 * DIPLEX (two the same way): each end has two keys.
 *  - The polar key works a POLE CHANGER, which reverses the battery on the line:
 *    key down sends + current, key up sends − current. At the far end a POLAR
 *    relay (with a permanent magnet) follows the DIRECTION and ignores the size.
 *  - The other key works a TRANSMITTER, which switches the battery between its
 *    short end (B, a quarter of the cells) and the whole of it (4B, the long end
 *    added): weak or strong. A NEUTRAL relay, adjusted between the two, follows
 *    the STRENGTH and ignores the direction. "The smaller section of the battery
 *    usually contains about one third the number of cells that the larger
 *    section does" (Prescott 1878 p. 857): cells 1 : 3, current 1 : 4.
 *  - When the polarity reverses, the current passes through zero and the
 *    neutral relay lets go for a few milliseconds: the "kick". Edison's answer
 *    (Maver 1892 pp. 232, 295): take the neutral relay's local circuit from its
 *    BACK stop, through a sluggish REPEATING SOUNDER (the "bug trap") whose own
 *    back contact works the reading sounder. A kick then only touches the back
 *    stop for a couple of milliseconds, far too briefly to pull the repeating
 *    sounder in. (Try it: every kick is counted, and none reaches the sounder.)
 *
 * DUPLEX (both ways): every relay has two equal windings wound against each
 * other. The home battery's current splits equally between the line and an
 * ARTIFICIAL LINE (a rheostat set to match the real line and the far end), so
 * the home relays feel nothing of their own sending; current coming in from the
 * far end runs through both windings the same way, and they answer to it.
 *
 * In the solver both ends share one circuit (the line joins them); the keys,
 * pole changers, transmitters, repeating sounders and reading sounders work
 * through local circuits of their own.
 */
import { decodeMorse, encodeMorse, isSpace, morseUnitUs } from '../../codes';
import type { ModelContext } from '../../contracts/station';
import { Circuit, type NodeId, type Resistor } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import { numSignal, type Signal } from '../../core/signal';
import type { EventHandle } from '../../core/sim';
import { ms } from '../../core/time';
import type { WireTrack } from '../../core/wire';
import { CELLS, createBattery, type CellBattery } from '../../parts/battery/model';
import { createKey, type TelegraphKey } from '../../parts/key/model';
import { createRelay, type Relay, type RelayPreset } from '../../parts/relay/model';
import { createSounder, LOCAL_SOUNDER, type Sounder, type SounderPreset } from '../../parts/sounder/model';
import { createLine, LINE_WIRES, type LineWire } from '../../parts/wire/model';
import { buildAdapter, CLERK_FINISH, DELIVER_KM, fmtMa, keyingStats, round1, wordCount, type TelegraphCommon, type TelegraphConfig } from './common';
import { TelegramDesk } from './desk';
import { stepTrack } from './wire-steps';
import { AutoOperator, Clerk, LocalText, Sender, type TextSource } from './operator';

export type EndId = 'W' | 'B';
export type Side = 'polar' | 'neutral';

/** Polar relay: thrown either way by about 5 mA (the weak current is about 10). Windings and figures assumed. */
export const QUAD_POLAR_RELAY: RelayPreset = {
  label: 'polar relay, two windings of 100 Ω',
  ohms: 100,
  kind: 'polar',
  pullIn: 0.005,
  tau: ms(2),
  travel: ms(2),
  source: 'principle: Prescott 1878, Maver 1892; windings and thresholds assumed',
};

/** Neutral relay: adjusted between the weak current (about 10 mA) and the strong (about 41 mA). */
export const QUAD_NEUTRAL_RELAY: RelayPreset = {
  label: 'neutral relay, two windings of 100 Ω',
  ohms: 100,
  kind: 'neutral',
  pullIn: 0.025,
  dropOut: 0.018,
  tau: ms(3),
  travel: ms(2),
  travelBack: ms(2),
  source: 'principle: Prescott 1878, Maver 1892; windings and thresholds assumed',
};

/**
 * The pole changer and transmitter: magnets worked from the keys through local
 * circuits (figures assumed). They were built not to break the line as they
 * changed over ("continuity preserving"): a battery off the line for even a few
 * milliseconds unbalances the far end's duplex, and its own sending leaks into
 * its own relays. Here their contacts change over in one instant (travel 0).
 */
export const QUAD_TRANSMITTING_MAGNET: RelayPreset = {
  label: 'transmitting magnet, 4 Ω',
  ohms: 4,
  pullIn: 0.13,
  dropOut: 0.08,
  tau: ms(3),
  travel: 0,
  source: 'assumed',
};

/**
 * The repeating sounder ("bug trap"), worked from the neutral relay's back stop: held in while the
 * current is weak, let go while it is strong. Deliberately sluggish to pull in (a time constant of
 * 8 ms), so the moment a kick holds the neutral armature on its back stop never pulls it in. It
 * starts the bench held in, as the weak current at rest holds it. Figures assumed.
 */
export const BUG_TRAP: SounderPreset = {
  label: 'repeating sounder, 4 Ω',
  ohms: 4,
  working: 0.44,
  pullIn: 0.22,
  dropOut: 0.14,
  tau: ms(8),
  travel: ms(5),
  travelBack: ms(5),
  initial: 'front',
  source: 'Maver 1892 pp. 232, 295; figures assumed',
};

export interface QuadEnd {
  id: EndId;
  place: string;
  keys: Record<Side, TelegraphKey>;
  poleChanger: Relay;
  transmitter: Relay;
  /** The short end (B) and the long end (3B) of the main battery. */
  short: CellBattery;
  long: CellBattery;
  /** Keeps the battery's resistance the same when only the short end is on (equal to the long end's). */
  compensation: Resistor;
  polarRelay: Relay;
  neutralRelay: Relay;
  bugTrap: Sounder;
  sounders: Record<Side, Sounder>;
  artificialLine: Resistor;
  /** One cell for each local circuit: pole changer, transmitter, polar-side sounder, repeating sounder, neutral-side sounder. */
  localBatteries: CellBattery[];
  /** The junction where the line and artificial-line windings meet. */
  junction: NodeId;
}

export interface QuadChannel {
  id: string;
  /** 'Washington to Baltimore, polar side' */
  label: string;
  from: EndId;
  to: EndId;
  side: Side;
  key: TelegraphKey;
  sender: Sender;
  auto: AutoOperator;
  clerk: Clerk;
  source: TextSource;
  /** Someone else's telegram, or null for the shared message. */
  traffic: LocalText | null;
  wpm: number;
  sound: Sounder;
}

export interface QuadModel extends TelegraphCommon {
  readonly kind: 'quadruplex';
  readonly main: Circuit;
  readonly line: LineWire;
  readonly ends: Record<EndId, QuadEnd>;
  readonly channels: QuadChannel[];
  readonly desk: TelegramDesk;
  /** Current in the line, A: + from Washington toward Baltimore. */
  readonly lineCurrent: Signal<number>;
  /** Start the other three operators on their telegrams. */
  startTraffic(): void;
  readonly trafficStarted: boolean;
  /** The resistance that balances the artificial line against the real one, Ω. */
  balancingOhms(): number;
  /** How many times each neutral relay has kicked (let go for less than a dot during a reversal). */
  readonly kicks: Record<EndId, number>;
}

/** Other people's telegrams on the other three sides (made up for the bench; ordinary traffic of the time). */
export const TRAFFIC = {
  'W-neutral': 'Market report. Flour firm at six dollars. Wheat one twenty. Corn quiet. Ship the Baltimore order by the night train and confirm by wire.',
  'B-polar': 'Steamer arrived this morning. All well on board. Want coal and stores before sailing. Await your orders by wire tonight.',
  'B-neutral': 'Hotel full tonight. Have taken rooms for your party at the Eutaw House. Will meet the evening train with a carriage.',
};

const WINDING = 100; // Ω, each winding of each relay

export function createQuad(ctx: ModelContext, cfg: TelegraphConfig): QuadModel {
  const { sim, courier, wire, paper } = ctx;
  const settings = (wpm = cfg.wpm) => ({ wpm, variant: cfg.variant });
  const changed = new Emitter<void>();
  const main = new Circuit(sim, 'the line (quadruplex)');
  const lineA = main.node('line, Washington end');
  const lineB = main.node('line, Baltimore end');
  const line = createLine(main, lineA, lineB, { miles: cfg.miles, wire: 'iron-no9', name: 'the line' });
  const lineCurrent = numSignal(sim, 'line current', 0);
  const kicks: Record<EndId, number> = { W: 0, B: 0 };

  const buildEnd = (id: EndId, place: string, lineNode: NodeId): QuadEnd => {
    const n = (s: string) => main.node(`${place}: ${s}`);
    const batMinus = n('battery −');
    const tap = n('battery tap');
    const batPlus = n('battery +');
    const x = n('battery out');
    const j = n('junction');
    const q = n('between the line windings');
    const qa = n('between the artificial-line windings');
    const art = n('artificial line');
    const short = createBattery(main, tap, batMinus, { cells: cfg.cells, cell: 'grove', name: `${place} battery, short end` });
    const long = createBattery(main, batPlus, tap, { cells: cfg.cells * 3, cell: 'grove', name: `${place} battery, long end` });
    const compNode = n('compensation');
    const compensation = main.resistor(`${place} compensating resistance`, tap, compNode, cfg.cells * 3 * CELLS.grove.ohms);

    // the keys work the transmitting magnets through local circuits of their own
    const localBatteries: CellBattery[] = [];
    const keys = {} as Record<Side, TelegraphKey>;
    const magnets = {} as Record<Side, Relay>;
    for (const side of ['polar', 'neutral'] as Side[]) {
      const k = createKey(sim, `${place} ${side} key`);
      const c = new Circuit(sim, `${place} ${side === 'polar' ? 'pole changer' : 'transmitter'} local circuit`);
      const p = c.node('local battery +');
      const kq = c.node('after the key');
      localBatteries.push(createBattery(c, p, c.gnd, { cells: 1, cell: 'grove', name: 'local battery' }));
      k.contact(c, p, kq, 'NO', 'key contact');
      magnets[side] = createRelay(sim, {
        name: `${place} ${side === 'polar' ? 'pole changer' : 'transmitter'}`,
        ...QUAD_TRANSMITTING_MAGNET,
        windings: [{ circuit: c, a: kq, b: c.gnd }],
      });
      keys[side] = k;
    }
    const poleChanger = magnets.polar;
    const transmitter = magnets.neutral;
    // transmitter: key up, the short end (through the compensating resistance); key down, the whole battery
    transmitter.contact(main, compNode, x, 'NC', 'short end');
    transmitter.contact(main, batPlus, x, 'NO', 'long end');
    // pole changer: key down, + to the line (− to earth); key up, the other way about
    poleChanger.contact(main, x, j, 'NO', '+ to line');
    poleChanger.contact(main, batMinus, main.gnd, 'NO', '− to earth');
    poleChanger.contact(main, batMinus, j, 'NC', '− to line');
    poleChanger.contact(main, x, main.gnd, 'NC', '+ to earth');

    // differential relays: line windings (sense −1) toward the line, artificial-line windings (+1) toward the rheostat
    const polarRelay = createRelay(sim, {
      name: `${place} polar relay`,
      ...QUAD_POLAR_RELAY,
      windings: [
        { circuit: main, a: j, b: q, ohms: WINDING, sense: -1, name: `${place} polar relay, line winding` },
        { circuit: main, a: j, b: qa, ohms: WINDING, sense: 1, name: `${place} polar relay, artificial-line winding` },
      ],
    });
    const neutralRelay = createRelay(sim, {
      name: `${place} neutral relay`,
      ...QUAD_NEUTRAL_RELAY,
      windings: [
        { circuit: main, a: q, b: lineNode, ohms: WINDING, sense: -1, name: `${place} neutral relay, line winding` },
        { circuit: main, a: qa, b: art, ohms: WINDING, sense: 1, name: `${place} neutral relay, artificial-line winding` },
      ],
    });
    const artificialLine = main.resistor(`${place} artificial line`, art, main.gnd, 1000);

    // the receiving side: polar relay → sounder; neutral relay → repeating sounder → sounder
    const local = (name: string) => {
      const c = new Circuit(sim, `${place} ${name}`);
      const p = c.node('local battery +');
      const a = c.node('after the contact');
      localBatteries.push(createBattery(c, p, c.gnd, { cells: 1, cell: 'grove', name: 'local battery' }));
      return { c, p, a };
    };
    const l1 = local('polar side local circuit');
    polarRelay.contact(l1.c, l1.p, l1.a, 'NO', 'mark contact');
    const polarSounder = createSounder(sim, { name: `${place} polar-side sounder`, circuit: l1.c, a: l1.a, b: l1.c.gnd, ...LOCAL_SOUNDER });
    // Edison's arrangement: the neutral relay's local circuit is closed on its BACK stop, so a kick (the
    // armature touching the back stop for a moment) only closes it for a couple of milliseconds, too short to
    // move the sluggish repeating sounder; the repeating sounder's back contact works the reading sounder
    const l2 = local('neutral relay local circuit');
    neutralRelay.contact(l2.c, l2.p, l2.a, 'NC', 'back contact');
    const bugTrap = createSounder(sim, { name: `${place} repeating sounder`, circuit: l2.c, a: l2.a, b: l2.c.gnd, ...BUG_TRAP });
    const l3 = local('neutral side local circuit');
    bugTrap.contact(l3.c, l3.p, l3.a, 'NC', 'repeating contact');
    const neutralSounder = createSounder(sim, { name: `${place} neutral-side sounder`, circuit: l3.c, a: l3.a, b: l3.c.gnd, ...LOCAL_SOUNDER });

    // a kick: the neutral relay lets go and pulls in again within a few ms
    let releasedAt: number | null = null;
    neutralRelay.magnet.left.on((s) => s === 'front' && (releasedAt = sim.now));
    neutralRelay.magnet.struck.on((s) => {
      if (s === 'front' && releasedAt !== null && sim.now - releasedAt < ms(20)) kicks[id]++;
    });

    return {
      id,
      place,
      keys,
      poleChanger,
      transmitter,
      short,
      long,
      compensation,
      polarRelay,
      neutralRelay,
      bugTrap,
      sounders: { polar: polarSounder, neutral: neutralSounder },
      artificialLine,
      localBatteries,
      junction: j,
    };
  };

  const ends: Record<EndId, QuadEnd> = { W: buildEnd('W', 'Washington', lineA), B: buildEnd('B', 'Baltimore', lineB) };

  /** The artificial line that makes the outgoing current split equally (both ends alike). */
  const balancingOhms = () => {
    const W2 = 2 * WINDING;
    const rBat = ends.W.short.ohms + ends.W.compensation.ohms;
    const A = 2 * W2 + line.ohms;
    const X = (A + Math.sqrt(A * A + 4 * A * rBat)) / 2;
    return X - W2;
  };
  const balance = () => {
    const r = balancingOhms() * cfg.balance;
    ends.W.artificialLine.setOhms(r);
    ends.B.artificialLine.setOhms(r);
  };
  balance();
  main.solved.on(() => lineCurrent.set(line.current));
  lineCurrent.set(line.current);

  // ---- Wire lens -------------------------------------------------------------------------------
  wire.span = Math.round(60 * morseUnitUs(cfg.wpm, cfg.variant));
  const tr = (id: string, label: string, high: string, low: string, color?: string) => wire.track({ id, label, kind: 'digital', high, low, color });
  const tracks = {
    wPolarKey: tr('w-polar-key', 'Washington polar key (your telegram)', 'down', 'up', '#ffb347'),
    wNeutralKey: tr('w-neutral-key', 'Washington neutral key', 'down', 'up', '#ffb347'),
    line: wire.track({ id: 'line', label: 'Line current (+ toward Baltimore)', kind: 'analog', unit: 'mA', min: -60, max: 60, color: '#ffb347' }),
    bPolar: tr('b-polar-relay', 'Baltimore polar relay', 'mark', 'space', '#6fd3ff'),
    bNeutral: tr('b-neutral-relay', 'Baltimore neutral relay', 'on', 'off', '#6fd3ff'),
    bPolarSounder: tr('b-polar-sounder', 'Baltimore polar-side sounder', 'click', 'clack', '#7ee081'),
    bNeutralSounder: tr('b-neutral-sounder', 'Baltimore neutral-side sounder', 'click', 'clack', '#7ee081'),
    bPolarKey: tr('b-polar-key', 'Baltimore polar key', 'down', 'up', '#c9a2ff'),
    bNeutralKey: tr('b-neutral-key', 'Baltimore neutral key', 'down', 'up', '#c9a2ff'),
    wPolarSounder: tr('w-polar-sounder', 'Washington polar-side sounder', 'click', 'clack', '#ff8fb1'),
    wNeutralSounder: tr('w-neutral-sounder', 'Washington neutral-side sounder', 'click', 'clack', '#ff8fb1'),
  };
  tracks.wPolarKey.bind(ends.W.keys.polar.down);
  tracks.wNeutralKey.bind(ends.W.keys.neutral.down);
  tracks.bPolarKey.bind(ends.B.keys.polar.down);
  tracks.bNeutralKey.bind(ends.B.keys.neutral.down);
  stepTrack(tracks.line, lineCurrent, 1000);
  tracks.bPolar.bind(ends.B.polarRelay.operated);
  tracks.bNeutral.bind(ends.B.neutralRelay.operated);
  tracks.bPolarSounder.bind(ends.B.sounders.polar.down);
  tracks.bNeutralSounder.bind(ends.B.sounders.neutral.down);
  tracks.wPolarSounder.bind(ends.W.sounders.polar.down);
  tracks.wNeutralSounder.bind(ends.W.sounders.neutral.down);

  // ---- the four sides: an operator at one end, a clerk at the other ------------------------------
  const channel = (from: EndId, side: Side, text: string | null, wpm: number, keyTrack: WireTrack, soundTrack: WireTrack): QuadChannel => {
    const to: EndId = from === 'W' ? 'B' : 'W';
    const key = ends[from].keys[side];
    const traffic = text === null ? null : new LocalText(text);
    const source: TextSource = traffic ?? courier;
    const sender = new Sender(sim, key, source, settings(wpm), keyTrack);
    const auto = new AutoOperator(sim, key, settings(wpm), `${ends[from].place} ${side} operator`);
    const sound = ends[to].sounders[side];
    const clerk = new Clerk(sim, settings(cfg.wpm), soundTrack, ms(350), `the ${ends[to].place} ${side}-side clerk`);
    clerk.listen(sound.down);
    return {
      id: `${from}-${side}`,
      label: `${ends[from].place} to ${ends[to].place}, ${side} side`,
      from,
      to,
      side,
      key,
      sender,
      auto,
      clerk,
      source,
      traffic,
      wpm,
      sound,
    };
  };
  const channels: QuadChannel[] = [
    channel('W', 'polar', null, cfg.wpm, tracks.wPolarKey, tracks.bPolarSounder),
    channel('W', 'neutral', TRAFFIC['W-neutral'], cfg.wpm - 1, tracks.wNeutralKey, tracks.bNeutralSounder),
    channel('B', 'polar', TRAFFIC['B-polar'], cfg.wpm + 1, tracks.bPolarKey, tracks.wPolarSounder),
    channel('B', 'neutral', TRAFFIC['B-neutral'], cfg.wpm, tracks.bNeutralKey, tracks.wNeutralSounder),
  ];
  const mine = channels[0];

  const desk = new TelegramDesk(sim, courier, mine.sender, mine.clerk, {
    sendWho: 'the Washington pole changer and battery',
    carryWho: () => 'one line, shared by four telegrams',
    carryForm: () => `${fmtMa(lineCurrent.value)} reversing in direction (this side) and stepping in strength (the other) on ${round1(cfg.miles)} miles of ${LINE_WIRES['iron-no9'].name}`,
    holdBy: 'person',
    holdWho: 'the Baltimore polar-side clerk',
    holdForm: () => 'pencilled on a telegram blank as he hears it',
    finishTime: CLERK_FINISH,
    deliverKm: DELIVER_KM,
  });

  // ---- traffic on the other three sides ---------------------------------------------------------------
  let trafficStarted = false;
  const startTraffic = () => {
    if (trafficStarted) return;
    trafficStarted = true;
    channels.slice(1).forEach((ch, i) => ch.auto.send(ch.traffic!.remaining(), ms(300 + 450 * i)));
  };
  mine.key.pressed.on((s) => s.by === 'hand' && startTraffic());

  // ---- Paper lens: one row per key event, on any of the four keys -----------------------------------------
  paper.define('Key events (four keys)', [
    { key: 'key', label: 'Key', hint: 'which key moved' },
    { key: 'line', label: 'Line mA', hint: 'current in the line, + toward Baltimore' },
    { key: 'bp', label: 'B polar', hint: 'Baltimore polar relay: mark (+) or space (−)' },
    { key: 'bn', label: 'B neutral', hint: 'Baltimore neutral relay: on (strong) or off (weak)' },
    { key: 'bs', label: 'B sounders', hint: 'Baltimore polar-side and neutral-side sounders: down (D) or up (u)' },
    { key: 'wp', label: 'W polar', hint: 'Washington polar relay' },
    { key: 'wn', label: 'W neutral', hint: 'Washington neutral relay' },
    { key: 'ws', label: 'W sounders', hint: 'Washington polar-side and neutral-side sounders' },
  ]);
  let rowAt: EventHandle | null = null;
  let rowKey = '';
  const at = (s: Sounder) => (s.magnet.side === 'front' && !s.magnet.flying ? 'D' : 'u');
  const writeRow = () => {
    sim.cancel(rowAt);
    rowAt = null;
    const B = ends.B;
    const W = ends.W;
    paper.row({
      key: rowKey,
      line: +(lineCurrent.value * 1000).toFixed(1),
      bp: B.polarRelay.side === 'front' ? 'mark' : 'space',
      bn: B.neutralRelay.operated.value ? 'on' : 'off',
      bs: `${at(B.sounders.polar)} ${at(B.sounders.neutral)}`,
      wp: W.polarRelay.side === 'front' ? 'mark' : 'space',
      wn: W.neutralRelay.operated.value ? 'on' : 'off',
      ws: `${at(W.sounders.polar)} ${at(W.sounders.neutral)}`,
    });
  };
  for (const ch of channels) {
    const name = `${ch.from} ${ch.side === 'polar' ? 'pole' : 'strength'}`;
    const onStroke = (down: boolean) => () => {
      if (rowAt) writeRow();
      rowKey = `${name} ${down ? '↓' : '↑'}`;
      rowAt = sim.after(ms(60), writeRow, 'paper row');
    };
    ch.key.pressed.on(onStroke(true));
    ch.key.released.on(onStroke(false));
  }

  // ---- configuration -------------------------------------------------------------------------------------------
  const configure = (patch: Partial<TelegraphConfig>) => {
    const before = { ...cfg };
    Object.assign(cfg, patch);
    cfg.wpm = Math.min(25, Math.max(5, Math.round(cfg.wpm)));
    cfg.miles = Math.min(1000, Math.max(1, cfg.miles));
    cfg.cells = Math.min(30, Math.max(1, Math.round(cfg.cells)));
    cfg.balance = Math.min(2, Math.max(0.25, cfg.balance));
    line.setMiles(cfg.miles);
    for (const e of [ends.W, ends.B]) {
      e.short.setCells(cfg.cells);
      e.long.setCells(cfg.cells * 3);
      e.compensation.setOhms(cfg.cells * 3 * CELLS.grove.ohms);
    }
    balance();
    if (cfg.wpm !== before.wpm || cfg.variant !== before.variant) {
      channels.forEach((ch, i) => {
        const w = cfg.wpm + [0, -1, 1, 0][i];
        ch.wpm = w;
        ch.sender.retune(settings(w));
        ch.auto.retune(settings(w));
        ch.clerk.retune(settings(cfg.wpm));
      });
      wire.span = Math.round(60 * morseUnitUs(cfg.wpm, cfg.variant));
    }
    changed.emit();
  };

  const press = (down: boolean) => {
    if (mine.auto.running) mine.auto.stop();
    mine.key.press(down, 'hand');
  };

  const adapter = buildAdapter(
    () => cfg.variant,
    (opts) => {
      const rest = Array.from(courier.remaining());
      if (!rest.length) return;
      const n = Math.min(opts?.maxChars ?? Infinity, rest.length);
      const m = courier.message;
      const prev = m && m.sent > 0 ? Array.from(m.text)[m.sent - 1] : '';
      const wordBreak = !!m && m.received.length > 0 && (isSpace(prev) || isSpace(rest[0]));
      startTraffic();
      mine.auto.send(rest.slice(0, n).join(''), wordBreak ? mine.auto.wordGapUs : mine.auto.unitUs);
    },
    () => 'person',
  );

  const state = (): Record<string, unknown> => ({
    version: 'v3',
    code: cfg.variant === 'american' ? 'American Morse' : 'International Morse',
    wpm: cfg.wpm,
    miles: cfg.miles,
    'battery (each end)': `${cfg.cells} + ${cfg.cells * 3} Grove cells`,
    'artificial line (Ω)': Math.round(ends.W.artificialLine.ohms),
    'line current (mA)': +(lineCurrent.value * 1000).toFixed(2),
    'Baltimore polar relay': ends.B.polarRelay.side === 'front' ? 'mark' : 'space',
    'Baltimore neutral relay': ends.B.neutralRelay.operated.value ? 'on' : 'off',
    kicks: kicks.B + kicks.W,
    telegram: desk.phase,
    sent: courier.message?.sent ?? 0,
    channels: channels.map((c) => `${c.label}: ${c.clerk.copy.length} letters copied`).join('; '),
  });

  return {
    kind: 'quadruplex',
    version: 'v3',
    adapter,
    get config() {
      return cfg;
    },
    configure,
    changed,
    main,
    line,
    ends,
    channels,
    desk,
    lineCurrent,
    startTraffic,
    get trafficStarted() {
      return trafficStarted;
    },
    balancingOhms,
    kicks,
    press,
    keyFor: () => mine.key,
    sendAll: () => adapter.carry?.(),
    stopAuto: () => mine.auto.stop(),
    get autoRunning() {
      return mine.auto.running;
    },
    stats: () => keyingStats(mine.sender, wordCount(courier.message?.text ?? '')),
    state,
    dispose() {
      sim.cancel(rowAt);
      for (const ch of channels) {
        ch.auto.stop();
        ch.sender.dispose();
        ch.clerk.dispose();
      }
      desk.dispose();
      for (const e of [ends.W, ends.B]) {
        for (const r of [e.poleChanger, e.transmitter, e.polarRelay, e.neutralRelay]) r.dispose();
        for (const s of [e.bugTrap, e.sounders.polar, e.sounders.neutral]) s.dispose();
        e.keys.polar.dispose();
        e.keys.neutral.dispose();
      }
      changed.clear();
    },
  };
}

/** What a traffic telegram would read at the far end (capitals, the code's own signs). */
export function asReceived(text: string, variant: 'american' | 'international'): string {
  return decodeMorse(encodeMorse(text, { variant }), { variant });
}
