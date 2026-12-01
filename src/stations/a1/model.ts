/**
 * A1 · the optical telegraph (France, 1790s): the headless machine.
 *
 *   Lille  ── 14 hops, about 230 km, one stationnaire's telescope to the next ──  Paris
 *   director encodes                                                        director decodes
 *   with the codebook                                                       with the codebook;
 *   (a person)        each tower copies the one before it (a person)        a courier walks it
 *                     the light carries it (the semaphores)                 to the door
 *
 * The line is line.ts (towers, stationnaires, weather, daylight); the code is
 * codebook.ts; this file is the dispatch: what the Lille director hands over,
 * how the Paris director reads it back, and the shared message moving through
 * the ten steps.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { travelTime } from '../../core/carry';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { formatTimeOfDay, minutes, sec, type Time } from '../../core/time';
import { displayGlyphText, type Display } from '../../parts/semaphore/model';
import { SERVICE, SERVICE_WORDS, displayFor, movementsFor, type ServiceSignal } from '../../parts/semaphore/signals';
import { FairCopy, bookEntry, decodeUnits, division1, encodeDispatch, encodeUnits, entryCode, entrySignals, signalCount, type Entry } from './codebook';
import { Line, PARIS, type LineConfig, type TowerMove } from './line';
import { formatDate, republicanDate, type CalendarDate } from './sun';

/** The day the bench opens on when no mission sets one: the day the line reported Le Quesnoy retaken. */
export const DEFAULT_DATE: CalendarDate = { year: 1794, month: 8, day: 15 };
/** 9 in the morning, Paris solar time. */
export const DEFAULT_CLOCK = 9;

export const DEFAULTS: LineConfig = {
  stations: 15,
  km: 230,
  date: DEFAULT_DATE,
  readSec: [2, 4],
  margin: 0.25,
};

/** The Lille director looks a word up in the codebook (assumed: about ten seconds), or writes down a sign of the first division. */
export const LOOKUP_BOOK: Time = sec(10);
export const LOOKUP_SIGN: Time = sec(3);
/** The Paris director reads each entry back from the book (assumed). */
export const READ_BACK: Time = sec(6);
/** He writes the dispatch out fair and seals it (assumed). */
export const FAIR_COPY: Time = minutes(3);
/** From the telegraph at the Louvre to the door it is for, km (assumed: across the middle of Paris). */
export const DELIVER_KM = 1.5;

/** One signal the director handed to the Lille stationnaire. */
export interface HandedSignal {
  kind: 'message' | 'service';
  /** The display it completes at (horizontal or vertical). */
  display: Display;
  number: number | null;
  service: ServiceSignal | null;
  close: boolean;
  /** The entry it belongs to (message signals), and whether it is that entry's last. */
  entry: number | null;
  last: boolean;
  /** When it was completed at Lille, and when at Paris. */
  shownAt: Time | null;
  reachedParisAt: Time | null;
}

export interface Dispatch {
  id: number;
  /** The text the director encoded. */
  text: string;
  entries: Entry[];
  signals: HandedSignal[];
  useBook: boolean;
  /** Characters of the shared message this dispatch carries (from message.sent at the time). */
  firstChar: number;
  chars: number;
  /** A word space owed before it, at the far end (picking up after a word break). */
  spaceBefore: boolean;
  encodedAt: Time | null;
  handedAt: Time | null;
  startedAt: Time | null;
  finishedAtLille: Time | null;
  /** The 'end' signal came to rest at Paris. */
  endedAtParis: Time | null;
  decodedAt: Time | null;
  /** Characters of the message advanced so far (in this dispatch). */
  advanced: number;
}

export type DeskPhase = 'idle' | 'encoding' | 'sending' | 'decoding' | 'writing out' | 'with the courier' | 'delivered';

export interface OpticalTelegraphModel extends StationModel {
  readonly line: Line;
  readonly config: Readonly<LineConfig>;
  /** Fires when anything a panel shows changes (a dispatch, the phase, fog). */
  readonly changed: Emitter<void>;
  /** The dispatches handed over so far. */
  readonly dispatches: readonly Dispatch[];
  readonly current: Dispatch | null;
  readonly phase: DeskPhase;
  /** What Paris has decoded on this visit. */
  readonly parisCopy: string;
  /** Signals Paris has received (completed at the last tower), in order. */
  readonly parisSignals: readonly TowerMove[];
  /** Encode the rest of the message (or `text`) without sending: the director's plan. */
  plan(useBook: boolean, text?: string): Entry[];
  /** Encode the rest of the message with (or without) the codebook and hand it to the Lille stationnaire. */
  send(useBook: boolean, opts?: { maxChars?: number }): Dispatch | null;
  setFog(k: number, on: boolean): void;
  /** Work Lille's manipulator by hand. */
  handSet(d: Display): void;
  takeHandles(on: boolean): void;
  /** Time of day now, 'HH:MM'. */
  clock(t?: Time): string;
  /** The courier's walk, once he sets out. */
  readonly courierWalk: { departs: Time; arrives: Time } | null;
  readonly deliveredAt: Time | null;
  /** Changes whenever the shared message (or how much of it is sent) changes: for panels. */
  messageKey(): string;
  /** The date shown on the time bar. */
  dateText(t?: Time): string;
  setDate(d: CalendarDate): void;
}

const STEPS_DOER: Record<Step, Doer> = {
  write: 'none', // the dispatch was written before it reached the telegraph office
  encode: 'person', // the director, with the codebook
  send: 'person', // the Lille stationnaire at the manipulator
  carry: 'machine', // the semaphores: light from tower to tower
  route: 'person', // every stationnaire copies it on to the next tower
  hold: 'person', // each stationnaire enters every signal in his register; the directors keep theirs
  deliver: 'person', // a courier on foot
  decode: 'person', // the director at Paris, with the codebook
  understand: 'person',
  reply: 'none', // a reply would be a new dispatch, the other way
};

export function createOpticalTelegraph(ctx: ModelContext): OpticalTelegraphModel {
  const { sim, courier, wire, paper, params } = ctx;
  if (sim.clockStart === null) sim.clockStart = DEFAULT_CLOCK;
  const cfg: LineConfig = { ...DEFAULTS, date: { ...DEFAULTS.date } };
  if (typeof params.stations === 'number') cfg.stations = Math.max(2, Math.min(30, Math.round(params.stations)));
  if (typeof params.km === 'number') cfg.km = params.km;
  if (params.date && typeof params.date === 'object') cfg.date = { ...(params.date as CalendarDate) };
  if (Array.isArray(params.readSec)) cfg.readSec = params.readSec as [number, number];
  const updateDateText = () => {
    const r = republicanDate(cfg.date);
    sim.dateStart = `${formatDate(cfg.date)}${r ? ` (${r})` : ''}`;
  };
  updateDateText();

  const line = new Line(sim, cfg);
  const N = line.length;
  const changed = new Emitter<void>();
  const dispatches: Dispatch[] = [];
  let current: Dispatch | null = null;
  let phase: DeskPhase = 'idle';
  const setPhase = (p: DeskPhase) => {
    if (p === phase) return;
    phase = p;
    changed.emit();
  };
  let nextId = 1;
  let courierWalk: { departs: Time; arrives: Time } | null = null;
  let deliveredAt: Time | null = null;
  const pending: EventHandle[] = [];
  const later = (dt: Time, fn: () => void, label: string) => {
    const h = sim.after(dt, fn, label);
    pending.push(h);
    if (pending.length > 200) pending.splice(0, pending.length - 200);
    return h;
  };

  // ---- the Wire lens: the signal hopping from tower to tower --------------------------------------
  wire.span = minutes(4);
  const lanes = line.towers.map((t) => t.name);
  const hops = wire.sequence({ id: 'hops', label: 'Each signal, tower to tower', lanes });
  const lilleTrack = wire.track({ id: 'lille', label: 'Lille: regulator', kind: 'digital', high: 'signal shown', low: 'forming', color: '#ffb347' });
  const parisTrack = wire.track({ id: 'paris', label: 'Paris: regulator', kind: 'digital', high: 'signal shown', low: 'forming', color: '#7ee081' });
  const lastComplete: (Time | null)[] = line.towers.map(() => null);
  const completedCount = line.towers.map(() => 0);
  /** Completion times of signal i at each tower, for the hop arrows. */
  const signalTimes: Map<number, Time>[] = line.towers.map(() => new Map());

  // ---- Paper lens: one row per signal written down at Paris ----------------------------------------
  paper.define('Signals read at Paris', [
    { key: 'reg', label: 'Regulator', hint: 'horizontal or vertical: the position the signal was carried to' },
    { key: 'first', label: 'First arm', hint: 'the indicator at the right end (horizontal) or the top (vertical)' },
    { key: 'second', label: 'Second arm', hint: 'the indicator at the other end' },
    { key: 'number', label: 'Signal', hint: 'its number, 1–92, or the service signal it is' },
    { key: 'closed', label: 'Closed', hint: 'were the indicators folded after it? (a first-division sign)' },
    { key: 'entry', label: 'Entry', hint: 'page.line in the book, or the first-division sign' },
    { key: 'meaning', label: 'Meaning', hint: 'what the director writes down' },
    { key: 'lille', label: 'Left Lille', predict: false },
    { key: 'paris', label: 'At Paris', predict: false },
  ]);

  // ---- Lille: which handed signal has been shown -------------------------------------------------------
  let ptrDispatch = 0;
  let ptrSignal = 0;
  let awaitingClose: HandedSignal | null = null;
  const nextHanded = (): { d: Dispatch; s: HandedSignal; i: number } | null => {
    while (ptrDispatch < dispatches.length) {
      const d = dispatches[ptrDispatch];
      if (d.handedAt !== null && ptrSignal < d.signals.length) return { d, s: d.signals[ptrSignal], i: ptrSignal };
      if (d.handedAt === null) return null;
      ptrDispatch++;
      ptrSignal = 0;
    }
    return null;
  };
  const shownAtLille = (d: Dispatch, s: HandedSignal) => {
    s.shownAt = sim.now;
    d.startedAt ??= sim.now;
    ptrSignal++;
    if (s.kind === 'message' && s.last && s.entry !== null) {
      // that entry has gone out from Lille: move the shared message on
      const e = d.entries[s.entry];
      const upTo = s.entry === d.entries.length - 1 ? d.chars : e.to;
      if (upTo > d.advanced) {
        courier.advance(upTo - d.advanced);
        d.advanced = upTo;
      }
    }
    if (s.kind === 'service' && s.service === 'end') {
      if (d.chars > d.advanced) {
        courier.advance(d.chars - d.advanced);
        d.advanced = d.chars;
      }
      d.finishedAtLille = sim.now;
    }
    const shownSoFar = d.signals.filter((x) => x.shownAt !== null).map((x) => (x.service ? x.service.toUpperCase() : String(x.number)));
    courier.record('send', 'person', 'the Lille stationnaire at the manipulator', `signals shown: ${shownSoFar.join(' ')}`);
    changed.emit();
  };
  const onLilleMove = (m: TowerMove) => {
    if (m.kind === 'close' && awaitingClose) {
      const h = nextHanded();
      if (h && h.s === awaitingClose) shownAtLille(h.d, h.s);
      awaitingClose = null;
      return;
    }
    if (m.kind !== 'complete') return;
    awaitingClose = null;
    const h = nextHanded();
    if (!h) return;
    const sameAsHanded = h.s.service ? m.service === h.s.service : m.number === h.s.number && m.service === null;
    if (!sameAsHanded) return; // a mistake at the handles: it goes down the line, but the dispatch does not move on
    if (h.s.close) awaitingClose = h.s;
    else shownAtLille(h.d, h.s);
  };

  // ---- Paris: the director reads the signals and the book ------------------------------------------------
  const parisSignals: TowerMove[] = [];
  let pendingPage: TowerMove | null = null;
  let lastCorr: TowerMove | null = null;
  let parisFair = new FairCopy();
  let parisCopy = '';
  let inDispatch = false;
  let readQueue: Promise<void> | null = null;
  void readQueue;
  let readyAt: Time = 0;
  const parisDispatch = () => dispatches.find((d) => d.handedAt !== null && d.endedAtParis === null) ?? null;
  /** The director writes an entry down after looking it up: in order, each after the last. */
  const writeDown = (entry: { kind: 'book' | 'sign'; text: string; code: string }, from: TowerMove[]) => {
    const start = Math.max(sim.now, readyAt);
    readyAt = start + READ_BACK;
    later(
      readyAt - sim.now,
      () => {
        const d = parisDispatch() ?? dispatches[dispatches.length - 1] ?? null;
        let text = parisFair.add(entry);
        if (d && d.spaceBefore && parisCopy === '' ) {
          const before = courier.message?.received ?? '';
          if (before && !before.endsWith(' ') && !text.startsWith(' ')) text = ' ' + text;
        }
        if (!text) return;
        parisCopy += text;
        courier.receive(text);
        courier.record('carry', 'machine', `the semaphores of ${N} towers, read by telescope`, `${N - 1} hops over ${Math.round(cfg.km)} km, by daylight`);
        courier.record('route', 'person', `the stationnaires of ${N} towers, each copying the tower before`, 'copied position by position, without knowing the meaning');
        courier.record('hold', 'person', "the stationnaires' registers and the directors' books", `${parisSignals.length} signals entered`);
        courier.record('decode', 'person', 'the director at Paris, with the codebook', parisCopy.trim());
        for (const m of from) paperRow(m, entry);
        changed.emit();
      },
      'the Paris director writes it down',
    );
  };
  const paperRow = (m: TowerMove, entry: { kind: 'book' | 'sign'; text: string; code: string } | null, note?: string) => {
    const d = m.display;
    const g = displayGlyphText(d).split(' ');
    const sent = findHanded(m);
    paper.row({
      reg: d.reg === 'H' ? 'horizontal' : 'vertical',
      first: g[1],
      second: g[2],
      number: m.service ? m.service : m.number,
      closed: entry ? entry.kind === 'sign' : false,
      entry: entry ? entry.code : m.service ? 'service' : '',
      meaning: entry ? (entry.text === ' ' ? '(end of word)' : entry.text) : m.service ? SERVICE_WORDS[m.service] : (note ?? ''),
      lille: sent?.shownAt !== null && sent?.shownAt !== undefined ? clock(sent.shownAt) : '',
      paris: clock(m.t),
    });
  };
  const findHanded = (m: TowerMove): HandedSignal | null => {
    for (const d of dispatches) for (const s of d.signals) if (s.reachedParisAt === m.t) return s;
    return null;
  };
  const markReachedParis = (m: TowerMove) => {
    for (const d of dispatches) {
      for (const s of d.signals) {
        if (s.reachedParisAt !== null || s.shownAt === null) continue;
        const same = s.service ? m.service === s.service : m.number === s.number && !m.service;
        if (same) {
          s.reachedParisAt = m.t;
          return;
        }
        return; // signals arrive in order: the first not yet arrived must be this one
      }
    }
  };
  const onParisMove = (m: TowerMove) => {
    if (m.kind === 'close') {
      // the last signal was a first-division sign
      if (lastCorr && pendingPage === lastCorr) {
        const n = lastCorr.number!;
        const s = division1(n);
        if (s !== undefined) writeDown({ kind: 'sign', text: s, code: String(n) }, [lastCorr]);
        pendingPage = null;
        lastCorr = null;
      }
      return;
    }
    if (m.kind !== 'complete') return;
    parisSignals.push(m);
    markReachedParis(m);
    if (m.service) {
      if (m.service === 'activity') {
        inDispatch = true;
        setPhase('decoding');
      } else if (m.service === 'error') {
        // cancel the last signal: a page waiting for its line is dropped
        pendingPage = null;
        lastCorr = null;
      } else if (m.service === 'end') {
        inDispatch = false;
        pendingPage = null;
        const d = parisDispatch();
        if (d) {
          d.endedAtParis = sim.now;
          later(Math.max(0, readyAt - sim.now) + 1, () => finishDispatch(d), 'the director has read it all');
        }
      }
      paperRow(m, null);
      changed.emit();
      return;
    }
    if (m.number === null) return;
    lastCorr = m;
    if (pendingPage) {
      // the second of a pair: page, then line
      const p = pendingPage.number!;
      const e = bookEntry(p, m.number);
      writeDown(e ? { kind: 'book', text: e.text, code: `${p}.${m.number}` } : { kind: 'book', text: `[${p}.${m.number}?]`, code: `${p}.${m.number}` }, [pendingPage, m]);
      pendingPage = null;
      lastCorr = null;
    } else {
      pendingPage = m;
    }
    changed.emit();
  };
  void inDispatch;

  const finishDispatch = (d: Dispatch) => {
    d.decodedAt = sim.now;
    changed.emit();
    if (!courier.allSent) {
      // more of the message is still to come: the director keeps what he has
      setPhase('decoding');
      return;
    }
    setPhase('writing out');
    later(
      FAIR_COPY,
      () => {
        const departs = sim.now;
        const arrives = departs + travelTime(DELIVER_KM, 'foot');
        courierWalk = { departs, arrives };
        setPhase('with the courier');
        later(
          arrives - departs,
          () => {
            deliveredAt = sim.now;
            courier.record('deliver', 'person', 'a courier on foot', 'the dispatch, written out fair and sealed');
            courier.record('understand', 'person', 'your friend', courier.message?.received ?? parisCopy);
            setPhase('delivered');
          },
          'the courier knocks',
        );
      },
      'the director has written it out fair',
    );
  };

  // ---- every move on the line ---------------------------------------------------------------------
  line.moved.on((m) => {
    const t = line.towers[m.k];
    if (m.k === 0) lilleTrack.push(m.kind === 'complete' || m.kind === 'close' ? 1 : 0);
    if (m.k === N - 1) parisTrack.push(m.kind === 'complete' || m.kind === 'close' ? 1 : 0);
    if (m.kind === 'complete') {
      const i = completedCount[m.k]++;
      signalTimes[m.k].set(i, m.t);
      if (signalTimes[m.k].size > 400) signalTimes[m.k].delete(i - 400);
      const label = m.service ? m.service : String(m.number);
      if (m.k > 0) {
        const t0 = signalTimes[m.k - 1].get(i);
        if (t0 !== undefined) hops.send({ t0, t1: m.t, from: line.towers[m.k - 1].name, to: t.name, label });
      }
      const prev = lastComplete[m.k];
      lastComplete[m.k] = m.t;
      if (m.k === 0) lilleTrack.mark(prev !== null && m.t - prev < minutes(2) ? Math.max(prev, m.t - sec(20)) : m.t - sec(8), m.t, label, 0);
      if (m.k === N - 1) parisTrack.mark(m.t - sec(8), m.t, label, 0);
    }
    if (m.k === 0) onLilleMove(m);
    if (m.k === N - 1) onParisMove(m);
  });
  line.weather.on(() => changed.emit());

  // ---- the Lille director ------------------------------------------------------------------------------
  const plan = (useBook: boolean, text?: string) => encodeDispatch(text ?? courier.remaining(), { useBook });

  const send = (useBook: boolean, opts: { maxChars?: number } = {}): Dispatch | null => {
    const rest = Array.from(courier.remaining());
    if (!rest.length) return null;
    if (current && current.handedAt !== null && current.endedAtParis === null && current.signals.some((s) => s.shownAt === null)) {
      // one dispatch at a time from this desk
      return null;
    }
    const n = Math.min(opts.maxChars ?? Infinity, rest.length);
    const text = rest.slice(0, n).join('');
    const entries = encodeDispatch(text, { useBook });
    const m = courier.message;
    const all = m ? Array.from(m.text) : [];
    const prevChar = m && m.sent > 0 ? all[m.sent - 1] : '';
    const spaceBefore = !!m && m.received.length > 0 && (/\s/.test(prevChar) || /\s/.test(rest[0]));
    const d: Dispatch = {
      id: nextId++,
      text,
      entries,
      signals: [],
      useBook,
      firstChar: m?.sent ?? 0,
      chars: n,
      spaceBefore,
      encodedAt: null,
      handedAt: null,
      startedAt: null,
      finishedAtLille: null,
      endedAtParis: null,
      decodedAt: null,
      advanced: 0,
    };
    const svcSignal = (s: ServiceSignal): HandedSignal => ({ kind: 'service', display: SERVICE[s], number: null, service: s, close: false, entry: null, last: false, shownAt: null, reachedParisAt: null });
    d.signals.push(svcSignal('activity'));
    entries.forEach((e, i) => {
      const ns = entrySignals(e);
      ns.forEach((num, j) =>
        d.signals.push({ kind: 'message', display: displayFor(num), number: num, service: null, close: e.kind === 'sign', entry: i, last: j === ns.length - 1, shownAt: null, reachedParisAt: null }),
      );
    });
    d.signals.push(svcSignal('end'));
    dispatches.push(d);
    current = d;
    courierWalk = null;
    deliveredAt = null;
    setPhase('encoding');
    // the director looks every word up, then hands the list to the stationnaire
    const lookup = entries.reduce((s, e) => s + (e.kind === 'book' ? LOOKUP_BOOK : LOOKUP_SIGN), 0);
    later(
      lookup,
      () => {
        d.encodedAt = sim.now;
        courier.record('encode', 'person', 'the director at Lille, with the codebook', entries.map((e) => `${e.text === ' ' ? '␣' : e.text} ${entryCode(e)}`).join(' · '));
        d.handedAt = sim.now;
        const moves: Display[] = [];
        for (const s of d.signals) moves.push(...movementsFor(s.display, s.kind, s.close));
        line.enqueue(moves);
        setPhase('sending');
      },
      'the director hands the dispatch to the stationnaire',
    );
    return d;
  };

  const clock = (t: Time = sim.now) => formatTimeOfDay(sim.timeOfDay(t) ?? 0);

  const adapter: StationAdapter = {
    does: STEPS_DOER,
    code: 'Chappe codebook (92 signals; 92 pages of 92 lines)',
    encode: encodeUnits,
    decode: decodeUnits,
    carry: (opts) => {
      if (!courier.remaining()) return;
      line.takeHandles(false);
      send(true, opts);
    },
  };

  const state = (): Record<string, unknown> => {
    const fogAt = line.towers.filter((t) => t.fog).map((t) => t.name);
    const lille = line.towers[0];
    const paris = line.towers[N - 1];
    return {
      date: sim.dateStart,
      time: clock(),
      towers: N,
      km: cfg.km,
      'Lille works': `${clock(line.hoursOf(0).open)}–${clock(line.hoursOf(0).close)}`,
      'Paris works': `${clock(line.hoursOf(N - 1).open)}–${clock(line.hoursOf(N - 1).close)}`,
      fog: fogAt.length ? fogAt.join(', ') : 'none',
      phase,
      'Lille shows': displayGlyphText(lille.sem.display),
      'Paris shows': displayGlyphText(paris.sem.display),
      'signals completed at Lille': lille.completions,
      'signals completed at Paris': paris.completions,
      'Paris has written': parisCopy.trim(),
      dispatch: current ? current.entries.map((e) => (e.text === ' ' ? '␣' : e.text)).join(' ') : '',
      'dispatch signals': current ? current.signals.length : 0,
    };
  };

  return {
    adapter,
    line,
    get config() {
      return cfg;
    },
    changed,
    get dispatches() {
      return dispatches;
    },
    get current() {
      return current;
    },
    get phase() {
      return phase;
    },
    get parisCopy() {
      return parisCopy.trim();
    },
    get parisSignals() {
      return parisSignals;
    },
    plan,
    send,
    setFog: (k, on) => line.setFog(k, on),
    handSet: (d) => line.handSet(d),
    takeHandles: (on) => line.takeHandles(on),
    clock,
    get courierWalk() {
      return courierWalk;
    },
    get deliveredAt() {
      return deliveredAt;
    },
    messageKey: () => { const m = courier.message; return m ? `${m.id}:${m.sent}:${m.text.length}` : 'none'; },
    dateText: () => sim.dateStart ?? formatDate(cfg.date),
    setDate(d) {
      cfg.date = { ...d };
      updateDateText();
      changed.emit();
    },
    state,
    dispose() {
      for (const h of pending) sim.cancel(h);
      line.dispose();
      changed.clear();
    },
  };
}

/** Signals a text takes with and without the book (for the mission's wall and the HUD). */
export function signalsFor(text: string, useBook: boolean): number {
  return signalCount(encodeDispatch(text, { useBook })) + 2;
}

export { PARIS };
