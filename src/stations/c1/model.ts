/**
 * C1 · the Jacquard loom (1804): the headless bench.
 *
 * On the bench: the point paper (the design, square by square), the card
 * cutter at his steel plates, the chain of cards laced on the loom's
 * cylinder, and the loom with its weaver. You can punch holes yourself (the
 * Code lens), or draw on the point paper (or type letters) and have the card
 * cutter cut a card for every row; then weave, and give the ribbon to your
 * friend.
 *
 * The message (spec): letters woven as patterns, held in holes on cards.
 * Storage and repeat, with no sending: the cards hold it, the loom weaves it
 * as often as you like, and a person carries the ribbon.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { travelTime } from '../../core/carry';
import { Emitter } from '../../core/emitter';
import { boolSignal } from '../../core/signal';
import { ms, sec, type Time } from '../../core/time';
import { CardPunch, PunchedCard, type CardPunchSpec } from '../../parts/punched-card';
import { carriedChars, decodeWoven, designFor, encodeWoven, foldChar, PICKS_PER_LETTER, readWoven, THREADS, type Ground } from './font';
import { JacquardLoom, LOOM_CARD, PICK_US, type Ribbon, type WovenPick } from './loom';

/**
 * The card cutter's steel plates and hand punch, the oldest way of cutting
 * Jacquard cards (Posselt 1888: "two perforated steel plates, between which
 * the blank cards are placed, and the required holes stamped by hand by means
 * of punches"). ASSUMED times: 0.6 s to set the punch over the next hole,
 * 0.9 s to drive it through, 6 s to put a card between the plates and take it
 * out. No period figure was found.
 */
export const CUTTER: CardPunchSpec = { mode: 'hole', strokeUs: ms(900), moveUs: ms(600), loadUs: sec(6) };

/** Your friend lives across Lyon: the ribbon goes on foot (core/carry.ts, 30 km a day). */
export const FRIEND_KM = 2;
/** Looking the ribbon over and reading its letters (assumed). */
export const READ_RIBBON: Time = sec(15);

const DOES: Record<Step, Doer> = {
  write: 'none', // the words were chosen before they came to the loom
  encode: 'person', // the card cutter turns every letter into holes, square by square
  send: 'none', // nothing is sent: the loom weaves where it stands
  carry: 'person', // the ribbon goes by hand
  route: 'none',
  hold: 'machine', // the laced cards hold the letters; the loom weaves them again and again
  deliver: 'person',
  decode: 'person', // your friend reads the woven letters
  understand: 'person',
  reply: 'none',
};

export const DEFAULT_DESIGN_TEXT = 'LYON';

/** The point paper: one row per pick, 16 squares (threads); a painted square is a hole to cut. */
export class PointPaper {
  rows: boolean[][] = [];
  version = 0;
  readonly changed = new Emitter<void>();

  set(rows: boolean[][]): void {
    this.rows = rows.map((r) => Array.from({ length: THREADS }, (_, k) => !!r[k]));
    this.touch();
  }

  paint(row: number, k: number, on: boolean): void {
    while (this.rows.length <= row) this.rows.push(Array.from({ length: THREADS }, () => false));
    this.rows[row][k] = on;
    this.touch();
  }

  toggle(row: number, k: number): void {
    this.paint(row, k, !this.rows[row]?.[k]);
  }

  resize(n: number): void {
    n = Math.max(0, Math.min(600, Math.round(n)));
    while (this.rows.length < n) this.rows.push(Array.from({ length: THREADS }, () => false));
    this.rows.length = n;
    this.touch();
  }

  get squares(): number {
    return this.rows.reduce((s, r) => s + r.filter(Boolean).length, 0);
  }

  private touch(): void {
    this.version++;
    this.changed.emit();
  }
}

export interface C1Stats {
  cards: number;
  holesNow: number;
  holesByHand: number;
  holesByCutter: number;
  patches: number;
  cardsCut: number;
  cutterTime: Time;
  picks: number;
  weavingTime: Time;
  ribbons: number;
  passes: number;
}

export interface C1Model extends StationModel {
  readonly loom: JacquardLoom;
  readonly cutter: CardPunch;
  /** The point paper: the design, a row per pick. */
  readonly design: PointPaper;
  ground: Ground;
  readonly changed: Emitter<void>;
  /** Ribbons your friend has read. */
  readonly delivered: Ribbon[];
  /** Ribbons on their way. */
  readonly onTheWay: { ribbon: Ribbon; departsAt: Time; arrivesAt: Time; readAt: Time }[];
  /** Your hand at the plates: punch a hole in card i at hook k, or patch it if it is there. */
  toggleHole(i: number, k: number): void;
  addBlankCard(at?: number): void;
  removeCard(i: number): void;
  moveCard(from: number, to: number): void;
  reverseChain(): void;
  setLoop(on: boolean): void;
  /** Letters on the point paper, in the woven alphabet, with the ground under them. */
  drawText(text: string): void;
  /** The card cutter cuts a card for every row of the point paper; they are laced as the new chain. */
  cutFromPaper(then?: () => void): void;
  readonly cutting: boolean;
  /** The weaver: weave the chain (or `count` picks), one pick, stop, back to the first card. */
  weave(count?: number, then?: () => void): void;
  pick(): void;
  stop(): void;
  rewind(): void;
  /** Cut off what has been woven and carry it to your friend. */
  giveRibbon(): Ribbon | null;
  /** What the chain spells, read card by card as the loom would weave it. */
  chainText(): string;
  /** Every complete pass over the chain: what it wove, and how many holes had been punched by then. */
  readonly passLog: { text: string; holesPunched: number; t: Time }[];
  /** How many passes in a row, since the last hole was punched, wove `text`. */
  repeatsOf(text: string): number;
  /** An empty loom and blank point paper (a mission's start). */
  clearAll(): void;
  stats(): C1Stats;
}

export function createC1(ctx: ModelContext): C1Model {
  const { sim, courier, wire, paper: sheet, params } = ctx;
  sim.calendar ??= { year: 1806, month: 4, day: 12 };
  sim.clockStart ??= 10;
  const changed = new Emitter<void>();
  const loom = new JacquardLoom(sim, typeof params.pickUs === 'number' ? (params.pickUs as number) : PICK_US);
  const cutter = new CardPunch(sim, { ...CUTTER });
  const point = new PointPaper();
  let ground: Ground = (['none', 'tabby', 'satin'] as const).includes(params.ground as Ground) ? (params.ground as Ground) : 'satin';
  const delivered: Ribbon[] = [];
  const onTheWay: C1Model['onTheWay'] = [];
  let holesByHand = 0;
  let patches = 0;
  let cardsCut = 0;
  let cutterTime = 0;
  let cutting = false;
  let cutToken = 0;
  let weaveDone: (() => void) | null = null;
  const passLog: C1Model['passLog'] = [];
  const holesPunched = () => holesByHand + cutter.holes;

  // ---- the Paper lens: one row per pick ------------------------------------------------------------
  const list = (b: boolean[]) => {
    const on = b.map((x, k) => (x ? k + 1 : 0)).filter(Boolean);
    return on.length ? on.join(' ') : '—';
  };
  sheet.define('The loom, pick by pick: a hole lifts its thread', [
    { key: 'pick', label: 'Pick', predict: false },
    { key: 'card', label: 'Card', hint: 'Its place in the chain', predict: false },
    { key: 'holes', label: 'Holes (hooks 1–16)', hint: 'Where the card has a hole, its needle goes in and stays', predict: false },
    { key: 'lifted', label: 'Threads lifted', hint: 'A needle that stays leaves its hook over the griffe blade: the griffe lifts it, and its thread' },
    { key: 'face', label: 'Face of the cloth', hint: '█ warp over the weft (thread lifted), · weft over', predict: false },
    { key: 'letter', label: 'Letter', predict: false },
  ]);

  // ---- the Wire lens: the head's motions ------------------------------------------------------------
  wire.span = sec(9);
  const pressedSig = boolSignal(sim, 'card pressed');
  const griffeSig = boolSignal(sim, 'griffe up');
  const shuttleSig = boolSignal(sim, 'shuttle at the right');
  wire.track({ id: 'card', label: 'Card pressed to the needles', high: 'pressed', low: 'out' }).bind(pressedSig);
  wire.track({ id: 'griffe', label: 'Griffe', high: 'up', low: 'down' }).bind(griffeSig);
  const liftTrack = wire.track({ id: 'shed', label: 'Threads lifted', kind: 'analog', unit: 'threads', min: 0, max: THREADS });
  liftTrack.push(0);
  wire.track({ id: 'shuttle', label: 'Shuttle', high: 'right', low: 'left' }).bind(shuttleSig);

  loom.changed.on(() => {
    pressedSig.set(loom.pressed !== null);
    const up = loom.griffe.target > 0.5;
    griffeSig.set(up);
    liftTrack.push(up ? loom.selected.filter(Boolean).length : 0);
    shuttleSig.set(loom.shuttle.target > 0);
  });
  loom.picked.on((w: WovenPick) => {
    const within = (w.n - 1 - loom.cutFrom) % PICKS_PER_LETTER;
    let letter = '';
    if (within === PICKS_PER_LETTER - 1) {
      // a letter is complete: read the twelve picks just woven
      const picks = loom.cloth.slice(w.n - PICKS_PER_LETTER, w.n).map((p) => p.lifted);
      letter = picks.length === PICKS_PER_LETTER ? readWoven(picks) : '';
    }
    const face = w.lifted.map((x) => (x ? '█' : '·')).join('');
    const t1 = sim.now;
    const t0 = t1 - loom.pickUs * 0.7;
    liftTrack.mark(t0, t1, face, 0);
    liftTrack.mark(t0, t1, `card ${w.cardIndex + 1}`, 2);
    if (letter) liftTrack.mark(t1 - loom.pickUs * PICKS_PER_LETTER, t1, letter === '�' ? '?' : letter, 1);
    if (w.cardIndex === loom.chain.length - 1 && loom.cloth.length >= loom.chain.length) {
      const picks = loom.cloth.slice(loom.cloth.length - loom.chain.length).map((p) => p.lifted);
      passLog.push({ text: readWoven(picks), holesPunched: holesPunched(), t: sim.now });
    }
    sheet.row({ pick: w.n, card: w.cardIndex + 1, holes: list(w.card.pattern()), lifted: list(w.lifted), face, letter: letter === '�' ? '(no letter)' : letter }, w.lifted.some(Boolean) ? undefined : 'no thread lifted: no shed for the shuttle');
    if (weaveDone && loom.toWeave <= 1) {
      // the last pick of this run is woven; it finishes with the griffe's fall
      const fn = weaveDone;
      weaveDone = null;
      sim.after(loom.pickUs * 0.3, fn, 'the weaver stops');
    }
    changed.emit();
  });
  loom.chain.changed.on(() => changed.emit());
  point.changed.on(() => changed.emit());

  // ---- the card cutter --------------------------------------------------------------------------------
  const cutFromPaper = (then?: () => void) => {
    const rows = point.rows.map((r) => r.slice());
    if (!rows.length) return;
    const token = ++cutToken;
    cutter.cancel();
    cutting = true;
    loom.stop();
    loom.chain.clear();
    loom.rewind();
    const t0 = sim.now;
    let done = 0;
    let holes = 0;
    const text = readWoven(rows);
    const what = text && !text.includes('�') ? `«${text}»` : 'the design';
    rows.forEach((row, i) => {
      const card = new PunchedCard(LOOM_CARD, String(i + 1));
      const positions = row.map((on, k) => (on ? card.rc(k) : null)).filter((p): p is [number, number] => p !== null);
      holes += positions.length;
      cutter.cut(card, positions, (c) => {
        if (token !== cutToken) return;
        loom.chain.add(c);
        cardsCut++;
        done++;
        courier.record('encode', 'person', 'the card cutter', `${done} of ${rows.length} cards cut for ${what} (${holes} holes)`);
        if (done === rows.length) {
          cutting = false;
          cutterTime += sim.now - t0;
          courier.record('hold', 'machine', 'the card chain', `${rows.length} cards laced in a chain on the cylinder`);
          changed.emit();
          then?.();
        }
      });
    });
    changed.emit();
  };

  // ---- the courier: the ribbon goes by hand ------------------------------------------------------------
  const giveRibbon = (): Ribbon | null => {
    const r = loom.cutRibbon();
    if (!r) return null;
    const t0 = sim.now;
    const k = courier.message ? carriedChars(courier.remaining(), r.text) : 0;
    if (k > 0) courier.advance(k);
    const walk = travelTime(FRIEND_KM, 'foot');
    const trip = { ribbon: r, departsAt: t0, arrivesAt: t0 + walk, readAt: t0 + walk + READ_RIBBON };
    onTheWay.push(trip);
    courier.record('carry', 'person', 'you', `a woven ribbon of ${r.picks.length} picks, carried ${FRIEND_KM} km on foot across Lyon`);
    sim.at(trip.arrivesAt, () => courier.record('deliver', 'person', 'you', 'handed to your friend at the door'), 'the ribbon arrives');
    sim.at(trip.readAt, () => {
      onTheWay.splice(onTheWay.indexOf(trip), 1);
      delivered.push(r);
      const read = r.text.replace(/�/g, '?');
      if (read) courier.receive(read);
      courier.record('decode', 'person', 'your friend', read ? `the woven letters: ${read}` : 'a woven pattern with no letters in it');
      courier.record('understand', 'person', 'your friend', read || '(a pattern)');
      changed.emit();
    }, 'your friend reads the ribbon');
    changed.emit();
    return r;
  };

  const weave = (count?: number, then?: () => void) => {
    if (!loom.chain.length) return;
    if (!loom.chain.loop && loom.position >= loom.chain.length) loom.rewind();
    weaveDone = then ?? null;
    loom.weave(count);
  };

  // ---- auto-carry: the card cutter cuts the next letters, the weaver weaves, you carry the ribbon ----------
  let autoBusy = false;
  const carry = (opts: { maxChars?: number } = {}) => {
    if (autoBusy || cutting || loom.weaving) return;
    const rest = Array.from(courier.remaining());
    if (!rest.length) return;
    const n = Math.min(rest.length, Math.max(1, Math.floor(opts.maxChars ?? rest.length)));
    const text = rest.slice(0, n).join('');
    const rows = designFor(text, ground);
    if (!rows.length) {
      // nothing here the loom has a letter for: it cannot be woven, and is left out
      courier.record('encode', 'person', 'the card cutter', 'no letters the loom can weave');
      courier.advance(n);
      return;
    }
    autoBusy = true;
    if (loom.cutFrom < loom.cloth.length) loom.cutRibbon(); // a fresh length of cloth for these letters
    point.set(rows);
    cutFromPaper(() => {
      loom.rewind();
      weave(undefined, () => {
        autoBusy = false;
        giveRibbon();
      });
    });
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'letters woven square by square (the Bench’s 5 × 7 point-paper alphabet)',
    encode: encodeWoven,
    decode: decodeWoven,
    carry,
  };

  const stats = (): C1Stats => ({
    cards: loom.chain.length,
    holesNow: loom.chain.holes,
    holesByHand,
    holesByCutter: cutter.holes,
    patches,
    cardsCut,
    cutterTime,
    picks: loom.cloth.length,
    weavingTime: loom.weavingTime,
    ribbons: loom.ribbons.length,
    passes: loom.passes,
  });

  // a chain already cut for the bench: LYON, so there is something to weave at once
  if (params.blank !== true) {
    point.set(designFor(DEFAULT_DESIGN_TEXT, ground));
    point.rows.forEach((row, i) => {
      const card = new PunchedCard(LOOM_CARD, String(i + 1));
      row.forEach((on, k) => on && card.punch(...card.rc(k)));
      card.punchedCount = 0; // cut before you came
      loom.chain.add(card);
    });
  }

  return {
    loom,
    cutter,
    design: point,
    get ground() {
      return ground;
    },
    set ground(g: Ground) {
      ground = g;
      changed.emit();
    },
    changed,
    delivered,
    onTheWay,
    get cutting() {
      return cutting;
    },
    toggleHole(i, k) {
      const card = loom.chain.cards[i];
      if (!card || k < 0 || k >= THREADS) return;
      const [r, c] = card.rc(k);
      if (card.has(r, c)) {
        card.patch(r, c);
        patches++;
      } else {
        card.punch(r, c);
        holesByHand++;
        courier.record('encode', 'person', 'you', `${holesByHand} hole${holesByHand === 1 ? '' : 's'} punched by hand`);
      }
      loom.chain.touch();
    },
    addBlankCard(at) {
      const card = new PunchedCard(LOOM_CARD, String(loom.chain.length + 1));
      loom.chain.add(card, at ?? loom.chain.length);
    },
    removeCard(i) {
      loom.chain.remove(i);
    },
    moveCard(from, to) {
      loom.chain.move(from, to);
    },
    reverseChain() {
      loom.chain.reverse();
    },
    setLoop(on) {
      loom.chain.setLoop(on);
    },
    drawText(text) {
      point.set(designFor(text, ground));
    },
    cutFromPaper,
    weave,
    pick() {
      if (!loom.chain.loop && loom.position >= loom.chain.length) loom.rewind();
      loom.pick();
    },
    stop() {
      loom.stop();
    },
    rewind() {
      loom.rewind();
    },
    giveRibbon,
    chainText() {
      return readWoven(loom.chain.cards.map((c) => c.pattern()));
    },
    passLog,
    repeatsOf(text) {
      const now = holesPunched();
      let n = 0;
      for (let i = passLog.length - 1; i >= 0 && passLog[i].holesPunched === now; i--) if (passLog[i].text === text) n++;
      return n;
    },
    clearAll() {
      cutToken++;
      cutter.cancel();
      cutting = false;
      loom.stop();
      loom.chain.clear();
      loom.rewind();
      point.set([]);
      changed.emit();
    },
    stats,
    adapter,
    state: () => {
      const s = stats();
      return {
        cards: s.cards,
        'card on the cylinder': loom.chain.length ? (loom.position % loom.chain.length) + 1 : '—',
        'chain spells': readWoven(loom.chain.cards.map((c) => c.pattern())).replace(/�/g, '?'),
        'chain laced in a loop': loom.chain.loop,
        'holes in the chain': s.holesNow,
        'holes punched by hand': s.holesByHand,
        'holes cut by the cutter': s.holesByCutter,
        'picks woven': s.picks,
        'times round the chain': s.passes,
        ribbons: s.ribbons,
        'ribbons your friend has read': delivered.length,
        cutting,
        weaving: loom.weaving,
      };
    },
    dispose() {
      cutter.dispose();
      loom.dispose();
    },
  };
}

/** Re-exported for tests and the Code lens. */
export { foldChar };
