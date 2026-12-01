/**
 * C3 · Hollerith's tabulator and the 1890 census: the headless bench.
 *
 *  v1  the hand-fed press (1890): a clerk sets each card in the press, pulls
 *      the handle, and drops the card into the compartment whose lid flew open
 *  v2  automatic feeding (around 1900): the machine feeds the cards down
 *      through the press; sorting stays with the clerk at the hand press
 *  v3  the 1906 tabulator: automatic feeding, and a removable wiring panel
 *      (the plugboard part) sets what each counter counts
 *
 * On the bench: the punch clerk at the pantograph punch, the census cards,
 * the press with its pins and mercury cups, 40 dial counters, and the sorting
 * box. Jobs: the census (500 generated people), and telegram cards to be
 * sorted by the city they go to.
 *
 * The message: a telegram written on a card, its city punched as one hole.
 * The machine reads the hole and opens that city's lid; a clerk drops the card
 * in; the box's cards go on the city's mail train; a messenger boy delivers.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step, Unit } from '../../contracts/thread';
import { travelTime } from '../../core/carry';
import { Emitter } from '../../core/emitter';
import { boolSignal, numSignal } from '../../core/signal';
import type { EventHandle } from '../../core/sim';
import { hours, ms, sec, type Time } from '../../core/time';
import { ControlPanel } from '../../parts/plugboard';
import { CardPunch, PunchedCard, type CardPunchSpec } from '../../parts/punched-card';
import { answerAt, CENSUS, CITIES, CENSUS_CARD, type City, type Job, type Pos } from './card';
import { answerCode, holesFor, makeCensus, type Person } from './census';
import { COMPARTMENTS, Tabulator, type CounterRule } from './machine';
import { censusPanel, lidsFor, plan, sortedBy, telegramPanel } from './plans';

export type C3Version = 'v1' | 'v2' | 'v3';
export const versionOf = (v: string | null): C3Version => (v === 'v2' || v === 'v3' ? v : 'v1');

/**
 * The pantograph punch, worked by a clerk. Census clerks prepared about 500
 * cards a day (Census Bureau; IBM). ASSUMED split: 6 s to put a card in and
 * take it out, 2 s to bring the stylus over the next place on the keyboard and
 * 1.2 s to press it through: about 55 s for a card of 15 holes, 500 in an
 * 8-hour day.
 */
export const PANTOGRAPH: CardPunchSpec = { mode: 'hole', strokeUs: ms(1200), moveUs: ms(2000), loadUs: sec(6) };
/** "An experienced tabulator clerk could process 80 punch cards per minute" (Census Bureau). */
export const CLERK_CPM = 80;
/** The automatic feed: 150 cards a minute (the 1906 machine's speed; the 1900 feed's own figure was not found). */
export const FEED_CPM = 150;
/** The clerk's stroke, as shares of one card: set it in, pins down, held, up, out and into its compartment (assumed shares). */
const HAND = { place: 0.29, down: 0.16, hold: 0.11, up: 0.13, drop: 0.31 };
const AUTO = { place: 0.4, down: 0.15, hold: 0.15, up: 0.15, drop: 0.15 };
/** The clerk writes a telegram on its card (assumed: 2 characters a second). */
export const WRITE_CHAR_US: Time = ms(500);
/** From the train to your friend's door: a messenger boy across town (km, assumed). */
export const TOWN_KM = 2;
/** Your friend reads the telegram (assumed). */
export const READ_US: Time = sec(20);

const DOES: Record<Step, Doer> = {
  write: 'none', // the telegram was written at the counter before it came to the machine room
  encode: 'person', // the clerk copies it onto a card and punches its city at the pantograph
  send: 'none',
  carry: 'person', // the box's cards go by mail train, bagged and carried by people
  route: 'person', // the press opens the city's lid; the clerk drops the card in (spec 1.5)
  hold: 'machine', // the card holds the city as a hole; the box holds the cards till the train
  deliver: 'person', // a messenger boy
  decode: 'person', // your friend reads the writing on the card
  understand: 'person',
  reply: 'none',
};

export interface Telegram {
  city: City;
  text: string;
  /** The shared message's telegram (its characters from `from` on). */
  mine?: boolean;
}

export interface CardRecord {
  card: PunchedCard;
  person?: Person;
  telegram?: Telegram;
}

export interface Departure {
  city: City;
  at: Time;
  cards: PunchedCard[];
  arrives: Time;
}

export interface C3Model extends StationModel {
  readonly version: C3Version;
  readonly tab: Tabulator;
  readonly punch: CardPunch;
  readonly job: Job;
  /** The question the lids sort by (null: the box is not wired to sort). */
  readonly sortBy: string | null;
  /** 'hand': a clerk feeds the press; 'auto': the automatic feed (v2, v3). */
  readonly feed: 'hand' | 'auto';
  /** The stack waiting at the press (or in the feed's hopper), top first. */
  readonly stack: PunchedCard[];
  /** Cards done that went into no compartment (the feed's stacker, or the clerk's pile). */
  readonly done: PunchedCard[];
  /** What each card is. */
  readonly records: Map<number, CardRecord>;
  readonly people: Person[];
  /** The clerk's pace at the hand press, cards a minute. */
  clerkCpm: number;
  readonly running: boolean;
  /** The phase of the card in the press now. */
  readonly phase: 'idle' | 'place' | 'down' | 'hold' | 'up' | 'drop';
  readonly changed: Emitter<void>;
  /** Boards for the 1906 wiring panel (v3): in the machine is `tab.board.panel`. */
  readonly panels: ControlPanel[];
  /** The census: `n` generated people, their cards punched (as from the punching room) and stacked at the press. */
  loadCensus(n?: number): void;
  /** The telegram cards: `n` for random cities, punched and stacked. */
  loadTelegrams(n: number): void;
  setJob(job: Job): void;
  /** Wire the lids to sort by a question (v1, v2: the switchboard; v3: the panel's lid wires). */
  sortOn(qid: string | null): void;
  setFeed(f: 'hand' | 'auto'): void;
  /** Work through the stack (the clerk, or the feed). */
  run(): void;
  stop(): void;
  /** One card: set it in, press, drop. */
  one(): void;
  /** The 1906 panel: put a board in. */
  insertPanel(p: ControlPanel): void;
  /** The pantograph punch clerk punches a card for one more generated person. */
  punchNext(then?: (c: PunchedCard) => void): void;
  /** A new census of `n` people, every card punched at the pantograph, hole by hole (about 500 cards in a working day). */
  punchCensus(n?: number): void;
  /** Punch a card by hand at the pantograph: these places. */
  punchCard(places: Pos[], label?: string, then?: (c: PunchedCard) => void): PunchedCard;
  /** True totals of the cards counted so far, by counter (computed from the people and telegrams, not the holes). */
  trueTotals(): number[];
  /** Cards in a compartment that do not belong there by the question the box sorts on (and cards never dropped). */
  misfiled(): { compartment: number; card: PunchedCard }[];
  /** Cards pressed, by the clerk or the feed. */
  readonly pressed: number;
  /** When the last card of the stack was finished (sim time), or null. */
  readonly stackDoneAt: Time | null;
  readonly departures: Departure[];
  /** Cards that could not be dropped: no lid, or two lids at once. */
  readonly strays: number;
  readonly twoLids: number;
  resetCounters(): void;
  emptyBox(): void;
  /** Take every card off the stack at the press. */
  clearStack(): void;
  /** The friend's city (a mission sets it from the thread). */
  setFriendCity(name: string): void;
  readonly friendCity: City;
  /** Schedule the mail trains (on by default for the telegram job). */
  readonly trainsOn: boolean;
  /** The telegraph clerk writes a telegram for your friend's city on a card and punches it (it goes on top of the stack). */
  writeTelegram(text: string, then?: (card: PunchedCard) => void): boolean;
  /** The telegram cards: how many, how many in (or gone on the train from) the right compartment, in a wrong one, not yet sorted. */
  telegramStats(): { total: number; right: number; wrong: number; unsorted: number };
}

export function createC3(ctx: ModelContext): C3Model {
  const { sim, courier, wire, paper, params } = ctx;
  const version = versionOf(ctx.version);
  if (sim.clockStart === null) sim.clockStart = 16 + 40 / 60;
  sim.calendar ??= { year: 1890, month: 10, day: 6 };
  const changed = new Emitter<void>();
  const panels: ControlPanel[] = version === 'v3' ? [censusPanel(), telegramPanel()] : [];
  let job: Job = params.job === 'telegrams' ? 'telegrams' : 'census';
  let sortBy: string | null = job === 'census' ? 'conjugal' : 'city';
  const tab = new Tabulator(sim, { wiring: version === 'v3' ? 'panel' : 'switchboard', plan: plan(job, sortBy), panel: panels[0] });
  const punch = new CardPunch(sim, { ...PANTOGRAPH });
  let feed: 'hand' | 'auto' = version === 'v1' ? 'hand' : 'auto';
  tab.boxOn = feed === 'hand';
  let stack: PunchedCard[] = [];
  const done: PunchedCard[] = [];
  const records = new Map<number, CardRecord>();
  let people: Person[] = [];
  let running = false;
  let phase: C3Model['phase'] = 'idle';
  let pressedCount = 0;
  let stackDoneAt: Time | null = null;
  let strays = 0;
  let twoLids = 0;
  let clerkCpm = typeof params.clerkCpm === 'number' ? (params.clerkCpm as number) : CLERK_CPM;
  const departures: Departure[] = [];
  const pending: EventHandle[] = [];
  let friendCity: City = CITIES[0];
  let trainsOn = true;
  /** Counted cards, for the true totals. */
  const countedCards: PunchedCard[] = [];
  let nextPerson = 0;

  const later = (t: Time, fn: () => void, label: string) => {
    const h = sim.at(t, () => {
      const i = pending.indexOf(h);
      if (i >= 0) pending.splice(i, 1);
      fn();
    }, label);
    pending.push(h);
    return h;
  };

  // ---- jobs and wiring --------------------------------------------------------------------------------
  const rewire = () => {
    if (version === 'v3') return; // the panel says
    tab.setPlan(plan(job, sortBy));
  };

  const loadCensus = (n = 500) => {
    people = makeCensus(sim.rng, n);
    nextPerson = 0;
    stack = people.map((p) => {
      const c = new PunchedCard(CENSUS_CARD, `person ${p.n}`);
      for (const [r, cc] of holesFor(p)) c.punch(r, cc);
      c.punchedCount = 0;
      records.set(c.id, { card: c, person: p });
      return c;
    });
    changed.emit();
  };

  const telegramCard = (t: Telegram, label: string) => {
    const c = new PunchedCard(CENSUS_CARD, label);
    c.punch(t.city.pos[0], t.city.pos[1]);
    c.punchedCount = 0;
    records.set(c.id, { card: c, telegram: t });
    return c;
  };

  const loadTelegrams = (n: number) => {
    const cards: PunchedCard[] = [];
    for (let i = 0; i < n; i++) {
      const city = sim.rng.pick(CITIES);
      cards.push(telegramCard({ city, text: '' }, `telegram ${i + 1} for ${city.name}`));
    }
    stack.push(...cards);
    changed.emit();
  };

  // ---- the Wire lens ------------------------------------------------------------------------------------
  wire.span = sec(4);
  const pinSig = boolSignal(sim, 'pins in the mercury');
  const circuits = numSignal(sim, 'circuits closed');
  const bellSig = boolSignal(sim, 'bell');
  const lidSig = numSignal(sim, 'lid opened');
  wire.track({ id: 'pins', label: 'Press · pins down in the mercury', high: 'down', low: 'up' }).bind(pinSig);
  const tCircuits = wire.track({ id: 'circuits', label: 'Circuits closed through the card', kind: 'analog', unit: 'circuits', min: 0, max: 24 });
  tCircuits.bind(circuits);
  wire.track({ id: 'bell', label: 'Bell', high: 'ring', low: '—', color: '#e3c06b' }).bind(bellSig);
  const tLid = wire.track({ id: 'lid', label: 'Sorting box · lid that flew open', kind: 'analog', unit: 'compartment', min: 0, max: COMPARTMENTS, color: '#7ee081' });
  tLid.bind(lidSig);
  const counterTracks = [0, 1, 2, 3].map((i) => wire.track({ id: `counter-${i + 1}`, label: `Counter ${i + 1} magnet`, high: 'pulled', low: 'rest', color: '#9d7bff' }));
  const counterSigs = [0, 1, 2, 3].map((i) => boolSignal(sim, `counter ${i + 1}`));
  counterSigs.forEach((s, i) => counterTracks[i].bind(s));
  const counterLabels = () => counterTracks.forEach((t, i) => (t.def.label = `Counter ${i + 1} magnet${tab.counters[i].label ? ` (${tab.counters[i].label})` : ''}`));
  counterLabels();
  const offs: (() => void)[] = [
    tab.changed.on(counterLabels),
    tab.rang.on(() => {
      bellSig.set(true);
      later(sim.now + ms(40), () => bellSig.set(false), 'the bell stops');
    }),
    tab.contact.on((e) => {
      pinSig.set(true);
      circuits.set(e.closed.length);
      tCircuits.mark(sim.now, sim.now + ms(60), brief(e.card), 1);
    }),
  ];
  tab.counters.slice(0, 4).forEach((c, i) =>
    offs.push(
      c.stepped.on(() => {
        counterSigs[i].set(true);
        later(sim.now + ms(30), () => counterSigs[i].set(false), 'the counter magnet lets go');
      }),
    ),
  );

  const brief = (card: PunchedCard | null): string => {
    if (!card) return 'no card!';
    const r = records.get(card.id);
    if (r?.telegram) return r.telegram.city.name;
    if (r?.person) return `${r.person.sex} ${r.person.race} ${r.person.age}`;
    return `${card.count} holes`;
  };
  const describe = (card: PunchedCard | null): string => {
    if (!card) return 'no card!';
    const r = records.get(card.id);
    if (r?.telegram) return `for ${r.telegram.city.name}`;
    const codes: string[] = [];
    for (let c = 0; c < card.format.cols; c++)
      for (const row of card.column(c)) {
        const a = answerAt(job, [row, c]);
        codes.push(a ? a.a.code : `${c + 1}/${row + 1}`);
      }
    return codes.join(' ');
  };

  // ---- the Paper lens: one row per card pressed ---------------------------------------------------------------
  paper.define('The press, card by card', [
    { key: 'n', label: 'Card', predict: false },
    { key: 'holes', label: 'Holes (as punched)', hint: 'The answers on the card, by their codes on the punch’s keyboard', predict: false },
    { key: 'counters', label: 'Counters that step', hint: 'Every counter whose circuit (and relays) the card closes' },
    { key: 'lid', label: 'Lid that opens', hint: 'The compartment wired to the card’s answer for the question the box sorts on' },
    { key: 'where', label: 'The card goes', predict: false },
  ]);

  // ---- the clerk (or the feed) ------------------------------------------------------------------------------------
  let busyToken = 0;
  const cycleUs = () => (feed === 'hand' ? 60e6 / Math.max(10, clerkCpm) : 60e6 / FEED_CPM);
  const shares = () => (feed === 'hand' ? HAND : AUTO);

  /** One card through the press; `then` when it is out. */
  const cycleCard = (then: () => void) => {
    const card = stack.shift();
    if (!card) {
      then();
      return;
    }
    const token = busyToken;
    const T = cycleUs();
    const s = shares();
    phase = 'place';
    tab.card = card;
    changed.emit();
    const t0 = sim.now;
    const tDown = t0 + T * s.place;
    const tHold = tDown + T * s.down;
    const tUp = tHold + T * s.hold;
    const tOut = tUp + T * s.up;
    const tDone = tOut + T * s.drop;
    later(tDown, () => {
      if (token !== busyToken) return;
      phase = 'down';
      tab.pressDown(T * s.down);
      changed.emit();
    }, feed === 'hand' ? 'the clerk pulls the handle down' : 'the feed brings the pins down');
    later(tHold, () => {
      phase = 'hold';
      changed.emit();
    }, 'the pins stand in the mercury');
    later(tUp, () => {
      phase = 'up';
      tab.pressUp(T * s.up);
      pinSig.set(false);
      circuits.set(0);
      changed.emit();
    }, 'the pins lift');
    later(tOut, () => {
      phase = 'drop';
      changed.emit();
    }, feed === 'hand' ? 'the clerk takes the card out' : 'the card is pushed out');
    later(tDone, () => {
      // where it goes: the compartment whose lid opened (by hand), or the pile
      const opened = [...new Set(tab.openedNow)];
      const stepped = [...new Set(tab.steppedNow)].sort((a, b) => a - b);
      let where = 'the pile';
      if (feed === 'hand' && opened.length) {
        const k = opened[0];
        tab.lids[k].cards.push(card);
        where = `compartment ${k + 1}${tab.lids[k].label ? ` (${tab.lids[k].label})` : ''}`;
        if (opened.length > 1) twoLids++;
        for (const o of tab.lids) if (o.isOpen) tab.shut(o.index, ms(120));
        lidSig.set(k + 1);
        tLid.mark(tDown, sim.now, tab.lids[k].label || String(k + 1), 1);
        later(sim.now + ms(60), () => lidSig.set(0), 'the lid is shut');
        const r = records.get(card.id);
        if (r?.telegram?.mine) courier.record('route', 'person', 'the clerk at the sorting box', `the press opened the ${tab.lids[k].label || `compartment ${k + 1}`} lid; the clerk dropped your telegram in`);
        const city = CITIES.find((c) => c.name === tab.lids[k].label);
        if (city && trainsOn) scheduleTrain(city, trainAt(city.train));
      } else {
        if (feed === 'hand' && sortBy) strays++;
        done.push(card);
        where = feed === 'hand' ? 'the pile (no lid opened)' : 'the stacker';
      }
      countedCards.push(card);
      pressedCount++;
      paper.row({
        n: pressedCount,
        holes: describe(card),
        counters: stepped.length ? stepped.map((i) => i + 1).join(' ') : '—',
        lid: opened.length ? opened.map((k) => `${k + 1}${tab.lids[k].label ? ` ${tab.lids[k].label}` : ''}`).join(', ') : '—',
        where,
      });
      tab.card = null;
      phase = 'idle';
      changed.emit();
      then();
    }, feed === 'hand' ? 'the clerk drops the card in its compartment' : 'the card drops into the stacker');
  };

  const runLoop = () => {
    if (!running) return;
    if (!stack.length) {
      running = false;
      stackDoneAt = sim.now;
      changed.emit();
      return;
    }
    cycleCard(runLoop);
  };

  const run = () => {
    if (running || phase !== 'idle' || !stack.length) return;
    running = true;
    stackDoneAt = null;
    changed.emit();
    runLoop();
  };

  const stop = () => {
    running = false;
    changed.emit();
  };

  // ---- the mail trains: the box's compartments for each city go out at its train ------------------------------
  const trainAt = (hour: number): Time => {
    const tod = sim.timeOfDay() ?? 0;
    const dh = (((hour - tod) % 24) + 24) % 24;
    return sim.now + hours(dh);
  };
  /** The next train booked for each city (a train goes only when one is booked: the day's mail cars, not an endless timetable). */
  const booked = new Map<string, Time>();
  const scheduleTrain = (city: City, at: Time) => {
    const was = booked.get(city.name);
    if (was !== undefined && was >= sim.now) return;
    booked.set(city.name, at);
    later(at, () => {
      booked.delete(city.name);
      depart(city);
    }, `the mail train for ${city.name} leaves`);
  };
  const scheduleTrains = () => {
    if (!trainsOn || job !== 'telegrams') return;
    for (const city of CITIES) scheduleTrain(city, trainAt(city.train));
  };
  const compartmentOf = (city: City): number => tab.lids.findIndex((l) => l.label === city.name);
  const depart = (city: City) => {
    const k = compartmentOf(city);
    const cards = k >= 0 ? tab.lids[k].cards.splice(0) : [];
    // and any card for this city that missed the box: it waits for tomorrow's train
    const arrives = sim.now + travelTime(city.km, 'train');
    const d: Departure = { city, at: sim.now, cards, arrives };
    departures.push(d);
    changed.emit();
    const mine = cards.map((c) => records.get(c.id)?.telegram).filter((t): t is Telegram => !!t?.mine);
    for (const t of mine) {
      courier.record('carry', 'person', 'the mail clerks and the train', `in the mail bag for ${city.name}, on the ${fmtHour(city.train)} train (${city.km} km)`);
      later(arrives, () => {
        const boy = travelTime(TOWN_KM, 'messenger-boy');
        later(sim.now + boy, () => {
          courier.record('deliver', 'person', 'a messenger boy', `the telegram card, at your friend’s door in ${city.name}`);
          later(sim.now + READ_US, () => {
            courier.receive(t.text);
            courier.record('decode', 'person', 'your friend', `reads the writing on the card: “${t.text}”`);
            courier.record('understand', 'person', 'your friend', t.text);
            changed.emit();
          }, 'your friend reads the telegram');
        }, 'the messenger boy reaches your friend');
      }, `the train reaches ${city.name}`);
    }
  };
  const fmtHour = (h: number) => {
    const hh = Math.floor(h);
    const mm = Math.round((h - hh) * 60);
    return `${hh > 12 ? hh - 12 : hh}:${String(mm).padStart(2, '0')}`;
  };

  // ---- the message: auto-carry ----------------------------------------------------------------------------------
  /** The telegraph clerk writes `text` on a card, a character at a time, and punches its city at the pantograph; the card goes on top of the stack. */
  let writing = false;
  const writeTelegram = (text: string, then?: (card: PunchedCard) => void): boolean => {
    const cs = Array.from(text);
    if (writing || !cs.length) return false;
    writing = true;
    let written = 0;
    const writeNext = () => {
      written++;
      courier.advance(1);
      courier.record('encode', 'person', 'the telegraph clerk', `written on a card: “${cs.slice(0, written).join('')}”`);
      if (written < cs.length) later(sim.now + WRITE_CHAR_US, writeNext, 'the clerk writes on the card');
      else punchIt();
    };
    later(sim.now + WRITE_CHAR_US, writeNext, 'the clerk writes on the card');
    const punchIt = () => {
      const city = friendCity;
      const t: Telegram = { city, text, mine: true };
      const card = new PunchedCard(CENSUS_CARD, `your telegram, for ${city.name}`);
      records.set(card.id, { card, telegram: t });
      punch.cut(card, [[...city.pos] as [number, number]], (c) => {
        courier.record('encode', 'person', 'the telegraph clerk', `“${text}” written on the card; ${city.name} punched at the pantograph (column ${city.pos[1] + 1}, place ${city.pos[0] + 1})`);
        courier.record('hold', 'machine', 'the punched card', `one hole: ${city.name}`);
        stack.unshift(c);
        writing = false;
        changed.emit();
        then?.(c);
      });
    };
    changed.emit();
    return true;
  };

  let carrying = false;
  const carry = (opts: { maxChars?: number } = {}) => {
    if (carrying) return;
    const rest = Array.from(courier.remaining());
    if (!rest.length) return;
    const n = Math.min(rest.length, Math.max(1, Math.floor(opts.maxChars ?? rest.length)));
    carrying = true;
    const ok = writeTelegram(rest.slice(0, n).join(''), () => {
      // the job: telegrams, the box sorting by city, a clerk at the press
      if (job !== 'telegrams') setJob('telegrams');
      if (sortBy !== 'city') sortOn('city');
      if (feed !== 'hand') setFeed('hand');
      const go = () => {
        if (phase !== 'idle') {
          later(sim.now + ms(200), go, 'the clerk finishes the card in the press');
          return;
        }
        if (!running) run();
        carrying = false;
      };
      go();
    });
    if (!ok) carrying = false;
  };

  // ---- the courier's code: the writing on the card ------------------------------------------------------------------
  const adapter: StationAdapter = {
    does: DOES,
    code: 'handwriting on the card; its city punched as one hole',
    encode: (text) => Array.from(text).map((ch): Unit => ({ char: ch, code: ch, kind: 'char' })),
    decode: (units) => units.map((u) => u.char).join(''),
    carry,
  };

  const setJob = (j: Job) => {
    if (j === job) return;
    job = j;
    sortBy = j === 'telegrams' ? 'city' : 'conjugal';
    if (version === 'v3') {
      const p = panels[j === 'telegrams' ? 1 : 0];
      if (p) tab.board.insert(p);
    }
    rewire();
    scheduleTrains();
    changed.emit();
  };

  const sortOn = (qid: string | null) => {
    sortBy = qid;
    if (version === 'v3') {
      const p = tab.board.panel;
      if (p) {
        for (let k = 0; k < COMPARTMENTS; k++) p.unplug(`lid.${k + 1}`);
        lidsFor(job, qid).forEach((l, k) => l && p.connect(`hole.${l.pos[0] * 24 + l.pos[1] + 1}`, `lid.${k + 1}`));
      }
    } else rewire();
    changed.emit();
  };

  const setFeed = (f: 'hand' | 'auto') => {
    if (version === 'v1') f = 'hand';
    feed = f;
    tab.boxOn = f === 'hand';
    changed.emit();
  };

  /** On the 1906 panel, the question the lids are wired for (each lid joined to exactly one answer's place). */
  const panelSort = (): string | null => {
    const lids = tab.lids.map((_, k) => {
      const places = tab.board.joined(`lid.${k + 1}`).map((id) => /^hole\.(\d+)$/.exec(id)).filter((m): m is RegExpExecArray => !!m);
      if (places.length !== 1) return null;
      const i = Number(places[0][1]) - 1;
      return { label: '', pos: [Math.floor(i / 24), i % 24] as Pos };
    });
    return sortedBy(job, lids);
  };

  // ---- true totals: from the people and telegrams, not from the holes ----------------------------------------------
  /** Each card's true answers, as the places they would be punched in (from the person or telegram, not from the holes). */
  const truth = new Map<number, Set<string>>();
  const truthOf = (rec: CardRecord | undefined): Set<string> => {
    if (!rec) return new Set();
    let t = truth.get(rec.card.id);
    if (t) return t;
    t = new Set<string>();
    if (rec.telegram) t.add(`${rec.telegram.city.pos[0]},${rec.telegram.city.pos[1]}`);
    if (rec.person)
      for (const q of CENSUS) {
        const code = answerCode(rec.person, q.id);
        const a = code === null ? undefined : q.answers.find((x) => x.code === code);
        if (a) t.add(`${a.pos[0]},${a.pos[1]}`);
      }
    truth.set(rec.card.id, t);
    return t;
  };
  const ruleHolds = (rec: CardRecord | undefined, rule: CounterRule): boolean => {
    if (!rec) return false;
    const t = truthOf(rec);
    const has = (p: Pos) => t.has(`${p[0]},${p[1]}`);
    return rule.all.every(has) && (!rule.any?.length || rule.any.some(has));
  };
  const trueTotals = (): number[] => {
    if (version === 'v3') {
      // on the panel a counter counts every place wired to it
      return tab.counters.map((_, i) => {
        const places = tab.board.joined(`counter.${i + 1}`).map((id) => /^hole\.(\d+)$/.exec(id)).filter((m): m is RegExpExecArray => !!m).map((m) => [Math.floor((Number(m[1]) - 1) / 24), (Number(m[1]) - 1) % 24] as Pos);
        if (!places.length) return 0;
        return countedCards.filter((c) => ruleHolds(records.get(c.id), { label: '', all: [], any: places })).length;
      });
    }
    return tab.plan.counters.map((rule) => (rule ? countedCards.filter((c) => ruleHolds(records.get(c.id), rule)).length : 0));
  };

  const misfiled = () => {
    const out: { compartment: number; card: PunchedCard }[] = [];
    tab.lids.forEach((lid, k) => {
      const want = lidsFor(job, version === 'v3' ? panelSort() : sortBy)[k];
      for (const c of lid.cards) if (!want || !ruleHolds(records.get(c.id), { label: '', all: [want.pos] })) out.push({ compartment: k, card: c });
    });
    return out;
  };

  scheduleTrains();
  // a fresh bench has a job on it already: the census, 500 people
  if (params.blank !== true) {
    if (job === 'census') loadCensus(typeof params.people === 'number' ? (params.people as number) : 500);
    else loadTelegrams(typeof params.telegrams === 'number' ? (params.telegrams as number) : 200);
  }

  return {
    version,
    tab,
    punch,
    get job() {
      return job;
    },
    get sortBy() {
      return version === 'v3' ? panelSort() : sortBy;
    },
    get feed() {
      return feed;
    },
    get stack() {
      return stack;
    },
    done,
    records,
    get people() {
      return people;
    },
    get clerkCpm() {
      return clerkCpm;
    },
    set clerkCpm(v: number) {
      clerkCpm = Math.max(10, Math.min(120, v));
      changed.emit();
    },
    get running() {
      return running;
    },
    get phase() {
      return phase;
    },
    changed,
    panels,
    loadCensus(n = 500) {
      if (running || phase !== 'idle') return;
      setJob('census');
      stack = [];
      loadCensus(n);
    },
    loadTelegrams(n) {
      if (running || phase !== 'idle') return;
      setJob('telegrams');
      loadTelegrams(n);
    },
    setJob,
    sortOn,
    setFeed,
    run,
    stop,
    one() {
      if (running || phase !== 'idle' || !stack.length) return;
      cycleCard(() => {
        if (!stack.length) stackDoneAt = sim.now;
      });
    },
    insertPanel(p) {
      if (phase !== 'idle') return;
      tab.board.insert(p);
      changed.emit();
    },
    punchNext(then) {
      const p = people.length ? people[nextPerson % people.length] : makeCensus(sim.rng, 1)[0];
      nextPerson++;
      const holes = holesFor(p);
      const c = new PunchedCard(CENSUS_CARD, `person ${p.n} (again)`);
      records.set(c.id, { card: c, person: p });
      punch.cut(c, holes.map((h) => [h[0], h[1]] as [number, number]), (card) => {
        stack.push(card);
        changed.emit();
        then?.(card);
      });
    },
    punchCensus(n = 500) {
      if (running || phase !== 'idle') return;
      setJob('census');
      punch.cancel();
      stack = [];
      people = makeCensus(sim.rng, n);
      nextPerson = 0;
      for (const p of people) {
        const c = new PunchedCard(CENSUS_CARD, `person ${p.n}`);
        records.set(c.id, { card: c, person: p });
        punch.cut(c, holesFor(p).map((x) => [x[0], x[1]] as [number, number]), (card) => {
          stack.push(card);
          changed.emit();
        });
      }
      changed.emit();
    },
    punchCard(places, label = 'a card punched by hand', then) {
      const c = new PunchedCard(CENSUS_CARD, label);
      records.set(c.id, { card: c });
      punch.cut(c, places.map((h) => [h[0], h[1]] as [number, number]), (card) => {
        stack.push(card);
        changed.emit();
        then?.(card);
      });
      return c;
    },
    trueTotals,
    misfiled,
    get pressed() {
      return pressedCount;
    },
    get stackDoneAt() {
      return stackDoneAt;
    },
    departures,
    get strays() {
      return strays;
    },
    get twoLids() {
      return twoLids;
    },
    resetCounters() {
      tab.resetCounters();
      countedCards.length = 0;
      changed.emit();
    },
    emptyBox() {
      done.push(...tab.emptyBox());
      changed.emit();
    },
    clearStack() {
      if (running) return;
      stack = [];
      changed.emit();
    },
    setFriendCity(name) {
      friendCity = CITIES.find((c) => c.name.toLowerCase() === name.trim().toLowerCase()) ?? CITIES[0];
      changed.emit();
    },
    get friendCity() {
      return friendCity;
    },
    get trainsOn() {
      return trainsOn;
    },
    writeTelegram,
    telegramStats() {
      let total = 0;
      let right = 0;
      let wrong = 0;
      for (const r of records.values()) if (r.telegram) total++;
      tab.lids.forEach((lid) => {
        for (const c of lid.cards) {
          const t = records.get(c.id)?.telegram;
          if (!t) continue;
          if (lid.label === t.city.name) right++;
          else wrong++;
        }
      });
      for (const d of departures)
        for (const c of d.cards) {
          const t = records.get(c.id)?.telegram;
          if (!t) continue;
          if (t.city === d.city) right++;
          else wrong++;
        }
      return { total, right, wrong, unsorted: total - right - wrong };
    },
    adapter,
    state() {
      const counted = tab.counters.filter((c) => c.label).length;
      return {
        job: job === 'census' ? 'the census' : 'telegram cards',
        'the box sorts by': sortBy ? (CENSUS.find((q) => q.id === sortBy)?.label ?? 'destination') : '— (no lids wired)',
        feed: feed === 'hand' ? 'by hand, a clerk at the press' : 'the automatic feed',
        'cards waiting': stack.length,
        'cards pressed': pressedCount,
        'counters in use': counted,
        'bell rang': tab.bells,
        'cards in the box': tab.lids.reduce((s, l) => s + l.cards.length, 0),
        'on the pile': done.length,
        'mail trains gone': departures.length,
        'wiring': version === 'v3' ? `panel: ${tab.board.panel?.name ?? 'none'}` : `switchboard: ${tab.plan.name}`,
      };
    },
    dispose() {
      busyToken++;
      for (const h of pending) sim.cancel(h);
      for (const o of offs) o();
      tab.dispose();
      punch.dispose();
      changed.clear();
    },
  };
}
