/**
 * B2 · the manual switchboard (1878 onward), as a common-battery lamp board of
 * about 1910: the headless machine.
 *
 * Six subscribers' lines end at the board (src/parts/switchboard); each has a
 * candlestick telephone (src/parts/telephone) in its loop, fed from the
 * common battery at the exchange. The operator answers lamps, asks "Number,
 * please?", puts the calling plug into the wanted line's jack, rings it, and
 * takes the cords down when both lamps light. Or you take her seat.
 *
 * The voice: the circuits carry the steady currents (solved); the voices are
 * computed sample by sample at 8,000 a second in 10 ms blocks. A cord's
 * repeating coil joins its two loops for the voice; the listening key bridges
 * the operator's set across the cord. Each group of loops joined that way
 * carries one voice current: the sum of the transmitters' voice EMFs (each
 * loop's steady current times its transmitter's change of resistance) over
 * the sum of the loops' resistances. Every receiver in the group hears it.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import { Circuit } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { createSwitchboard, type BoardEvent, type CordEndId, type Switchboard } from '../../parts/switchboard/model';
import { powerDb } from '../../parts/telephone/dsp';
import { WaveFeed } from '../../parts/telephone/feed';
import { LINE_KINDS, LineNoise } from '../../parts/telephone/line';
import { BIPOLAR_RECEIVER, CarbonTransmitter, createTelephoneSet, SOLID_BACK_CB, TelephoneReceiver, type TelephoneSet } from '../../parts/telephone/model';
import { catchChance, VOICES } from '../../parts/telephone/speech';
import { addHeard, sampleAt, SoundFifo, SoundRing, Talker, type Utterance, type WordEvent } from '../../parts/telephone/talk';
import { buildAdapter, DEFAULTS, FRIEND, FRIEND_REPLY, OPERATOR, SPOKEN_NUMBER, SUBSCRIBER, SUBSCRIBERS, TRAFFIC, YOU, type B2Config } from './common';

export type SubState = 'idle' | 'away' | 'waiting for the operator' | 'asking' | 'waiting for an answer' | 'talking' | 'coming to the phone' | 'on the line';

export interface Sub {
  readonly k: number;
  readonly number: string;
  readonly label: string;
  state: SubState;
  /** Calling someone: their line, what to say, the reply to wait for. */
  calling: { to: number; says: string; tag: string; reply: boolean; last?: boolean } | null;
  /** Who they are talking with (a line, while on a call). */
  with: number | null;
}

export interface OperatorState {
  /** What she is doing now ('answering 12', 'ringing 15', 'listening on cord 2', 'waiting'). */
  doing: string;
  /** Her hand: plugging a plug into a jack (for the view), or null. */
  reach: { pair: number; end: CordEndId; jack: number | null; until: Time } | null;
  /** The cord pair she is talking or listening on, or null. */
  on: number | null;
}

export interface ExchangeStats {
  lampLitAt: Time | null;
  answeredAt: Time | null;
  askedAt: Time | null;
  requestedAt: Time | null;
  requested: string | null;
  connectedAt: Time | null;
  rangAt: Time | null;
  friendAnsweredAt: Time | null;
  messageStartedAt: Time | null;
  messageEndedAt: Time | null;
  messageWords: number;
  messageWordsCaught: number;
  messageWordsLost: number;
  /** Words of the message said with no one on the line to hear them. */
  wordsIntoNowhere: number;
  /** Words of your message the operator caught. */
  operatorHeard: string[];
  /** Time the operator was on your line while you and your friend were connected, µs. */
  operatorOnLine: Time;
  /** Time you and your friend were connected, µs. */
  connectedFor: Time;
  /** Your cords taken down after the call. */
  clearedAt: Time | null;
  calls: number;
  repeats: number;
}

export interface ExchangeModel extends StationModel {
  readonly sim: Sim;
  readonly config: Readonly<B2Config>;
  configure(patch: Partial<B2Config>): void;
  readonly changed: Emitter<void>;
  readonly board: Switchboard;
  readonly phones: TelephoneSet[];
  readonly operatorSet: { transmitter: CarbonTransmitter; receiver: TelephoneReceiver; circuit: Circuit };
  readonly talkers: Talker[];
  readonly opTalker: Talker;
  readonly subs: Sub[];
  readonly operator: OperatorState;
  readonly stats: ExchangeStats;
  /** Sound in your earpiece (line 12) and in the operator's headset (relative), for the view. */
  readonly earpiece: SoundRing;
  readonly opEarpiece: SoundRing;
  pushMic(samples: ArrayLike<number>): void;
  /** Lines (and 'op') joined for the voice with line k now. */
  groupOf(k: number): (number | 'op')[];
  lift(): void;
  hang(): void;
  toggleHook(): void;
  /** Ask the operator for a line ("Fifteen, please."). */
  askFor(line: number): void;
  /** Say the rest of the message into your mouthpiece now. */
  sayMessage(): void;
  /** The whole call: lift, ask for your friend, tell the news, goodbye, hang up. */
  callAndTell(): void;
  stopAuto(): void;
  readonly autoRunning: boolean;
  /** Work the board (you in the operator's seat, or the view's drags). */
  plug(pair: number, end: CordEndId, jack: number | null): boolean;
  setListening(pair: number, on: boolean): void;
  setRinging(pair: number, on: boolean): void;
}

const BLOCK: Time = ms(10);
/** The operator's set: fed from the common battery through this much (assumed). */
const OP_FEED_OHMS = 150;
type Member = number | 'op';
const lid = (m: Member) => (m === 'op' ? 'op' : `line:${m}`);

export function createExchange(ctx: ModelContext): ExchangeModel {
  const { sim, courier, wire, paper } = ctx;
  const p = ctx.params;
  const cfg: B2Config = { ...DEFAULTS };
  if (p.operator === 'auto' || p.operator === 'you') cfg.operator = p.operator;
  if (typeof p.traffic === 'boolean') cfg.traffic = p.traffic;
  if (typeof p.listensIn === 'boolean') cfg.listensIn = p.listensIn;
  const changed = new Emitter<void>();

  // ---- the exchange and the telephones ----------------------------------------------------------------
  const board = createSwitchboard(sim, { lines: SUBSCRIBERS.map((s) => ({ number: s.number, label: s.label, ohms: s.ohms })), pairs: 4, volts: 24 });
  const N = board.lines.length;
  const phones = board.lines.map((l) =>
    createTelephoneSet(sim, { name: `${l.label}’s telephone`, talk: { circuit: l.loop, ...l.subscriber }, ring: { circuit: board.ringing, ...l.bell } }),
  );
  const opCircuit = new Circuit(sim, 'the operator’s set');
  const ob = opCircuit.node('common battery +');
  const o1 = opCircuit.node('after the feed');
  const o2 = opCircuit.node('between transmitter and receiver');
  opCircuit.battery('common battery', ob, opCircuit.gnd, board.volts, 0.01);
  opCircuit.resistor('feed', ob, o1, OP_FEED_OHMS);
  const opTx = new CarbonTransmitter(opCircuit, o1, o2, SOLID_BACK_CB, 'the operator’s breastplate transmitter');
  const opRx = new TelephoneReceiver(opCircuit, o2, opCircuit.gnd, BIPOLAR_RECEIVER, 'the operator’s head receiver');
  const operatorSet = { transmitter: opTx, receiver: opRx, circuit: opCircuit };

  // ---- people talking, noise, sound in and out ---------------------------------------------------------------
  const talkers = SUBSCRIBERS.map((s) => new Talker(sim, s.label, VOICES[s.voice]));
  const opTalker = new Talker(sim, 'the operator', VOICES.operator);
  const noises = SUBSCRIBERS.map((s) => {
    const n = new LineNoise(sim.rng, { miles: s.ohms / 88, kind: LINE_KINDS['copper-pair'] });
    n.telegraphNear = false; // town lines in cable, not on telegraph poles
    return n;
  });
  const mic = new SoundFifo(3);
  let micAt: Time | null = null;
  const earpiece = new SoundRing(2);
  const opEarpiece = new SoundRing(2);
  const subs: Sub[] = SUBSCRIBERS.map((s, k) => ({ k, number: s.number, label: s.label, state: 'idle', calling: null, with: null }));
  const operator: OperatorState = { doing: 'waiting', reach: null, on: null };
  const stats: ExchangeStats = {
    lampLitAt: null,
    answeredAt: null,
    askedAt: null,
    requestedAt: null,
    requested: null,
    connectedAt: null,
    rangAt: null,
    friendAnsweredAt: null,
    messageStartedAt: null,
    messageEndedAt: null,
    messageWords: 0,
    messageWordsCaught: 0,
    messageWordsLost: 0,
    wordsIntoNowhere: 0,
    operatorHeard: [],
    operatorOnLine: 0,
    connectedFor: 0,
    clearedAt: null,
    calls: 0,
    repeats: 0,
  };

  // ---- the Wire lens ----------------------------------------------------------------------------------------
  wire.span = sec(12);
  const yourTrack = wire.track({ id: 'loop12', label: 'Line 12 (you)', kind: 'analog', unit: 'mA', min: 0, max: 100, interp: 'linear', color: '#ffb347' });
  const friendTrack = wire.track({ id: 'loop15', label: 'Line 15 (friend)', kind: 'analog', unit: 'mA', min: 0, max: 100, interp: 'linear', color: '#ffd27a' });
  const opTrack = wire.track({ id: 'op', label: 'Operator’s ear', kind: 'analog', unit: 'relative', min: -4, max: 4, interp: 'linear', color: '#c9a2ff' });
  const lampTrack = wire.track({ id: 'lamp12', label: 'Lamp 12', kind: 'digital', high: 'lit', low: 'dark', color: '#fff1c8' });
  const ringTrack = wire.track({ id: 'ring', label: 'Ringing key', kind: 'digital', high: 'held', low: 'up', color: '#6fd3ff' });
  const seq = wire.sequence({ id: 'call', label: 'The call', lanes: ['You · 12', 'Operator', 'Friend · 15'] });
  const feeds = { you: new WaveFeed(yourTrack, 1000), friend: new WaveFeed(friendTrack, 1000), op: new WaveFeed(opTrack) };
  const laneOf = (m: Member) => (m === 'op' ? 'Operator' : m === YOU ? 'You · 12' : m === FRIEND ? 'Friend · 15' : null);
  const tell = (from: Member, to: Member, label: string, t0 = sim.now, t1 = sim.now + ms(300)) => {
    const a = laneOf(from);
    const b = laneOf(to);
    if (a && b) seq.send({ t0, t1, from: a, to: b, label });
  };
  lampTrack.push(false);
  ringTrack.push(false);

  // ---- the Paper lens: one row per change at the board ----------------------------------------------------------
  paper.define('The switchboard, step by step', [
    { key: 'what', label: 'What happens', predict: false },
    { key: 'lamp12', label: 'Lamp 12', hint: 'your line lamp: lit while your receiver is off and no plug is in your jack' },
    { key: 'lamp15', label: 'Lamp 15', hint: 'your friend’s line lamp' },
    { key: 'answer', label: 'Answering plug', hint: 'the rear plug of the cord on your call' },
    { key: 'call', label: 'Calling plug', hint: 'the front plug' },
    { key: 'listen', label: 'Listening key' },
    { key: 'ring', label: 'Ringing key' },
    { key: 'supA', label: 'Answering lamp', hint: 'lit while that subscriber’s receiver is on the hook' },
    { key: 'supC', label: 'Calling lamp', hint: 'lit while the called subscriber’s receiver is on the hook' },
    { key: 'hears', label: 'Operator hears you', predict: false },
  ]);
  /** The cord on your call: the one in your jack (or in your friend's), or the last one used; none before. */
  let yourPair: number | null = null;
  const row = (what: string) => {
    const pj = board.lines[YOU].plugged ?? board.lines[FRIEND].plugged;
    if (pj) yourPair = pj.pair;
    const pr = yourPair === null ? null : board.pairs[yourPair];
    paper.row({
      what,
      lamp12: board.lineLampLit(YOU) ? 'lit' : 'dark',
      lamp15: board.lineLampLit(FRIEND) ? 'lit' : 'dark',
      answer: !pr ? '—' : pr.answer.jack === null ? 'shelf' : board.lines[pr.answer.jack].number,
      call: !pr ? '—' : pr.call.jack === null ? 'shelf' : board.lines[pr.call.jack].number,
      listen: !pr ? '—' : pr.listening ? 'thrown' : 'normal',
      ring: !pr ? '—' : pr.ringing ? 'held' : 'normal',
      supA: !pr || pr.answer.jack === null ? '—' : board.supervisoryLit(pr.index, 'answer') ? 'lit' : 'dark',
      supC: !pr || pr.call.jack === null ? '—' : board.supervisoryLit(pr.index, 'call') ? 'lit' : 'dark',
      hears: groupOf(YOU).includes('op') && phones[YOU].offHook ? 'yes' : 'no',
    });
  };
  /** Is this board event part of your call (your line, your friend's, or the cord between)? */
  const yours = (e: BoardEvent) => {
    if (e.kind === 'line-lamp') return e.line === YOU || e.line === FRIEND;
    const pr = board.pairs[e.pair];
    const touches = (j: number | null) => j === YOU || j === FRIEND;
    if (e.kind === 'plug') return touches(e.jack) || touches(e.from) || touches(pr.answer.jack) || touches(pr.call.jack);
    return touches(pr.answer.jack) || touches(pr.call.jack);
  };

  // ---- who is joined to whom, for the voice ---------------------------------------------------------------------
  const live = (m: Member) => (m === 'op' ? true : phones[m].offHook && board.loopCurrent(m) > 0.002);
  function groups(): Member[][] {
    const parent = new Map<Member, Member>();
    const find = (x: Member): Member => {
      let r = x;
      while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
      return r;
    };
    const join = (a: Member, b: Member) => {
      if (!parent.has(a)) parent.set(a, a);
      if (!parent.has(b)) parent.set(b, b);
      parent.set(find(a), find(b));
    };
    for (const pr of board.pairs) {
      const ms: Member[] = [];
      if (pr.answer.jack !== null) ms.push(pr.answer.jack);
      if (pr.call.jack !== null && !pr.ringing) ms.push(pr.call.jack);
      if (pr.listening) ms.push('op');
      for (const m of ms) if (!parent.has(m)) parent.set(m, m);
      for (let i = 1; i < ms.length; i++) join(ms[0], ms[i]);
    }
    const out = new Map<Member, Member[]>();
    const all: Member[] = [...board.lines.map((l) => l.index), 'op'];
    for (const m of all) {
      if (!live(m)) continue;
      const r = parent.has(m) ? find(m) : m;
      if (!out.has(r)) out.set(r, []);
      out.get(r)!.push(m);
    }
    return [...out.values()];
  }
  function groupOf(k: number): Member[] {
    return groups().find((g) => g.includes(k)) ?? [];
  }

  // ---- the clock of sound ----------------------------------------------------------------------------------------
  let clock: EventHandle | null = null;
  let processed = sampleAt(sim.now);
  const micLive = () => mic.length > 0 || (micAt !== null && sim.now - micAt < ms(250));
  const anyLive = () => phones.some((ph) => ph.offHook) || talkers.some((t) => t.busy) || opTalker.busy || board.machineRunning || micLive();
  const wake = () => {
    if (clock) return;
    processed = Math.max(processed, sampleAt(sim.now));
    for (const f of Object.values(feeds)) f.put(0, sim.now);
    clock = sim.at((Math.floor(sim.now / BLOCK) + 1) * BLOCK, block, 'the exchange: 10 ms of sound');
  };
  const committed = new Map<CarbonTransmitter, number>();
  /** Per member: the steady current through its transmitter, its loop's resistance, its transmitter's rest value. */
  const dc = (m: Member) => {
    const tx = m === 'op' ? opTx : phones[m].transmitter;
    const I = m === 'op' ? opRx.coil.current : board.loopCurrent(m);
    const Rnow = I > 1e-6 ? board.volts / I : 1e9;
    const rest = Rnow - tx.resistor.ohms;
    const I0 = board.volts / (rest + tx.preset.ohms);
    return { tx, I0, R: board.volts / I0 };
  };
  const block = () => {
    clock = null;
    const end = sampleAt(sim.now);
    const gs = groups().map((g) => g.map((m) => (m === 'op' ? N : m)));
    const I0 = new Float64Array(N + 1);
    const R = new Float64Array(N + 1);
    const R0 = new Float64Array(N + 1);
    const where = new Int32Array(N + 1).fill(-1);
    gs.forEach((g, gi) => {
      for (const i of g) {
        const d = dc(i === N ? 'op' : i);
        I0[i] = d.I0;
        R[i] = d.R;
        R0[i] = d.tx.preset.ohms;
        where[i] = gi;
      }
    });
    const Rg = gs.map((g) => g.reduce((s, i) => s + R[i], 0));
    const txs = [...phones.map((ph) => ph.transmitter), opTx];
    const rxs = [...phones.map((ph) => ph.receiver), opRx];
    const speakers = [...talkers, opTalker];
    const emf = new Float64Array(N + 1);
    const current = new Float64Array(N + 1);
    for (let n = processed; n < end; n++) {
      // every mouthpiece, and the voice EMF each transmitter makes in its loop
      for (let i = 0; i <= N; i++) {
        const pa = speakers[i].pressure(n) + (i === YOU ? mic.next() * 20 : 0);
        const r = txs[i].step(pa);
        emf[i] = where[i] >= 0 ? -I0[i] * (r - R0[i]) : 0;
        current[i] = 0;
      }
      for (let gi = 0; gi < gs.length; gi++) {
        const g = gs[gi];
        let e = 0;
        let en = 0;
        for (const i of g) {
          e += emf[i];
          if (i < N) en += noises[i].next(n);
        }
        const ig = (e + en) / Rg[gi];
        for (const i of g) {
          current[i] = I0[i] + ig;
          const out = rxs[i].step(current[i]);
          if (i === YOU) earpiece.write(out);
          if (i === N) opEarpiece.write(out);
        }
        // what each listener got of each word being said
        for (const sp of g) {
          const w = speakers[sp].voicing(n);
          if (!w) continue;
          const v = emf[sp] / Rg[gi];
          for (const l of g) if (l !== sp) addHeard(w, l === N ? 'op' : `line:${l}`, v, en / Rg[gi]);
        }
      }
      // lines on no call still drift with the noise clock; silence in earpieces on no line
      for (let k = 0; k < N; k++) if (where[k] < 0) noises[k].next(n);
      if (where[YOU] < 0) earpiece.write(0);
      if (where[N] < 0) opEarpiece.write(0);
      feeds.you.add(current[YOU], n);
      feeds.friend.add(current[FRIEND], n);
      feeds.op.add(where[N] >= 0 ? opRx.x : 0, n);
    }
    processed = end;
    for (const tx of txs) {
      if (Math.abs(tx.ohms - (committed.get(tx) ?? tx.preset.ohms)) > 0.05) {
        tx.commit();
        committed.set(tx, tx.ohms);
      }
    }
    for (const t of speakers) for (const e of t.finished()) judge(e, t);
    // the time the operator spends on your line while you talk with your friend
    if (where[YOU] >= 0 && where[YOU] === where[FRIEND]) {
      stats.connectedFor += BLOCK;
      if (where[N] === where[YOU]) stats.operatorOnLine += BLOCK;
    }
    if (anyLive()) clock = sim.at(sim.now + BLOCK, block, 'the exchange: 10 ms of sound');
    else {
      for (const tx of txs) {
        tx.rest();
        committed.set(tx, tx.ohms);
      }
      for (const f of Object.values(feeds)) f.put(0, sim.now);
    }
  };

  // ---- judging each word: who heard it ------------------------------------------------------------------------------
  const uttHeard = new Map<Utterance, Map<string, { caught: number; total: number }>>();
  function judge(e: WordEvent, t: Talker): void {
    const caught = new Map<string, boolean>();
    const len = e.s1 - e.s0;
    for (const [l, h] of e.heard) {
      const on = len === 0 || h.n >= len * 0.5;
      if (!on) continue;
      const voice = Math.sqrt(h.voice / Math.max(1, h.n));
      const snr = powerDb(h.voice, h.noise);
      const ear = l === 'op' ? opRx : phones[Number(l.slice(5))].receiver;
      caught.set(l, len === 0 || (ear.audible(voice) && sim.rng.next() < catchChance(snr)));
    }
    e.caught = caught;
    // what the operator has heard from each line, for knowing when a call has begun
    const from = talkers.indexOf(t);
    if (from >= 0 && caught.get('op') && e.word.syllables > 0) {
      const h = opHeardFrom.get(from);
      opHeardFrom.set(from, { at: sim.now, count: h && sim.now - h.at < sec(3) ? h.count + 1 : 1 });
    }
    e.wentOut = caught.size > 0;
    let m = uttHeard.get(e.utterance);
    if (!m) uttHeard.set(e.utterance, (m = new Map()));
    if (e.word.syllables > 0) {
      for (const [l, c] of caught) {
        const x = m.get(l) ?? { caught: 0, total: 0 };
        x.total++;
        if (c) x.caught++;
        m.set(l, x);
      }
    }
    t.deliver(e);
  }
  /** Did listener l catch most of utterance u? */
  const heardBy = (u: Utterance, l: Member) => {
    const x = uttHeard.get(u)?.get(lid(l));
    return !!x && x.caught * 2 >= x.total && x.total > 0;
  };

  // ---- saying things ---------------------------------------------------------------------------------------------------
  /** Utterances finished, for the people listening for them. */
  const said = new Emitter<{ by: Member; u: Utterance }>();
  const say = (by: Member, text: string, tag: string, opts: { meaning?: unknown; delay?: Time; onWord?: (e: WordEvent) => void; onDone?: (u: Utterance) => void } = {}) => {
    const t = by === 'op' ? opTalker : talkers[by];
    const u = t.say(text, {
      tag,
      meaning: opts.meaning,
      delay: opts.delay,
      onWord: opts.onWord,
      onDone: (u) => {
        opts.onDone?.(u);
        said.emit({ by, u });
        uttHeard.delete(u);
      },
    });
    wake();
    return u;
  };

  // ---- the subscribers ---------------------------------------------------------------------------------------------
  const timers = new Map<number, EventHandle>();
  const later = (k: number, dt: Time, fn: () => void, label: string) => {
    sim.cancel(timers.get(k));
    timers.set(
      k,
      sim.after(dt, () => {
        timers.delete(k);
        fn();
      }, label),
    );
  };
  const hangUp = (k: number) => {
    sim.cancel(timers.get(k));
    timers.delete(k);
    talkers[k].stop();
    if (phones[k].offHook) phones[k].hook.hang();
    const s = subs[k];
    s.state = s.state === 'away' ? 'away' : 'idle';
    s.calling = null;
    s.with = null;
  };
  // a bell rings: someone at home comes to answer it
  phones.forEach((ph, k) =>
    ph.ringer!.struck.on(() => {
      const s = subs[k];
      if (s.state !== 'idle' || ph.offHook || timers.has(k)) return;
      if (k === YOU && !autoRunning) return; // your own bell: you answer it yourself
      later(k, SUBSCRIBER.hears, () => {
        s.state = 'coming to the phone';
        changed.emit();
        later(k, SUBSCRIBER.walks, () => {
          ph.hook.lift();
          s.state = 'on the line';
          if (k === FRIEND) stats.friendAnsweredAt ??= sim.now;
          say(k, 'Hello?', 'hello', { delay: SUBSCRIBER.speaks });
          changed.emit();
        }, `${s.label} lifts the receiver`);
      }, `${s.label} hears the bell`);
    }),
  );
  // what each person does when they have heard something
  said.on(({ by, u }) => {
    // the operator asks a caller for the number, or says it cannot be done
    if (by === 'op') {
      for (const s of subs) {
        if (!heardBy(u, s.k)) continue;
        if (u.tag === 'ask' && s.state === 'waiting for the operator' && s.calling) {
          const c = s.calling;
          s.state = 'asking';
          later(s.k, ms(400), () => askFor(s.k, c.to), `${s.label} asks for ${board.lines[c.to].number}`);
        } else if ((u.tag === 'busy' || u.tag === 'no-answer') && s.calling) later(s.k, sec(1), () => hangUp(s.k), `${s.label} hangs up`);
      }
      return;
    }
    // a called subscriber says hello: the caller begins
    const k = by as number;
    for (const s of subs) {
      if (s.k === k || !heardBy(u, s.k)) continue;
      if (u.tag === 'hello' && s.calling && s.calling.to === k && (s.state === 'waiting for an answer' || s.state === 'asking')) {
        s.state = 'talking';
        s.with = k;
        subs[k].with = s.k;
        const c = s.calling;
        // a caller with something to say begins (you, calling by hand, say your news yourself)
        if (c.tag !== 'none')
          later(s.k, ms(500), () => {
            if (c.tag === 'message') speakMessage(c.says, c.last ?? true);
            else say(s.k, c.says, c.tag);
          }, `${s.label} begins`);
      } else if ((u.tag === 'message' || u.tag === 'traffic') && subs[s.k].state === 'on the line' && subs[s.k].with === k) {
        // the called party answers what they heard
        const reply = s.k === FRIEND ? FRIEND_REPLY : TRAFFIC.find((x) => x.to === s.k)?.reply ?? 'Very well.';
        if (u.tag === 'message' && !courier.allSent) continue;
        say(s.k, reply, 'reply', {
          delay: ms(700),
          onDone: () => {
            if (s.k === FRIEND && u.tag === 'message') courier.record('reply', 'person', 'your friend', reply, 'said back at once, on the same wire; nothing keeps it');
          },
        });
      } else if (u.tag === 'reply' && s.calling && s.with === k && (s.k !== YOU || autoRunning)) {
        // the caller says goodbye and hangs up
        later(s.k, ms(500), () => say(s.k, 'Goodbye.', 'goodbye', { onDone: () => later(s.k, ms(600), () => finishCall(s.k), `${s.label} hangs up`) }), `${s.label} says goodbye`);
      }
    }
  });
  const finishCall = (k: number) => {
    if (k === YOU) autoRunning = false;
    hangUp(k);
  };
  // when the line goes dead (the other side hung up), the one left hangs up too
  const deadCheck = () => {
    for (const s of subs) {
      if (!phones[s.k].offHook || s.state !== 'on the line' || timers.has(s.k)) continue;
      const g = groupOf(s.k).filter((m) => m !== 'op');
      if (g.length <= 1) later(s.k, SUBSCRIBER.hangsUp, () => {
        const still = groupOf(s.k).filter((m) => m !== 'op');
        if (still.length <= 1) hangUp(s.k);
      }, `${s.label}: the line is dead`);
    }
  };

  // ---- you ---------------------------------------------------------------------------------------------------------
  let autoRunning = false;
  let autoTimer: EventHandle | null = null;
  function askFor(k: number, to: number): void {
    const s = subs[k];
    if (!phones[k].offHook) return;
    s.state = 'waiting for an answer';
    if (s.calling) s.calling.to = to;
    else s.calling = { to, says: '', tag: 'none', reply: false };
    if (k === YOU) {
      stats.requestedAt = sim.now;
      stats.requested = board.lines[to].number;
    }
    say(k, `${SPOKEN_NUMBER[board.lines[to].number] ?? board.lines[to].number}, please.`, 'number', { meaning: { to } });
    tell(k, 'op', `“${SPOKEN_NUMBER[board.lines[to].number]}, please.”`);
  }
  let spokenThisVisit = '';
  let caughtThisVisit = '';
  const onMessageWord = (e: WordEvent) => {
    const w = e.word;
    const caught = e.caught?.get(lid(FRIEND)) ?? false;
    const reached = e.caught?.has(lid(FRIEND)) ?? false;
    if (e.caught?.get('op') && w.syllables > 0) stats.operatorHeard.push(w.text);
    if (e.repeat === 0) {
      if (!reached) {
        if (w.syllables > 0) stats.wordsIntoNowhere++;
        return;
      }
      courier.advance(w.chars);
      spokenThisVisit += w.text + w.sep;
      if (w.syllables > 0) stats.messageWords++;
      courier.record('send', 'person', 'you', `spoken: “${spokenThisVisit.trim()}”`);
      courier.record('encode', 'machine', 'the carbon transmitter', `${(board.loopCurrent(YOU) * 1000).toFixed(0)} mA from the exchange’s battery, rising and falling with your voice`);
      courier.record('carry', 'machine', 'your line, the cord and its repeating coil, your friend’s line', 'one wave of voice current through both loops');
    } else if (!reached) return;
    if (caught) {
      courier.receive(w.text + w.sep);
      caughtThisVisit += w.text + w.sep;
      if (w.syllables > 0) stats.messageWordsCaught++;
      courier.record('deliver', 'machine', 'your friend’s receiver', 'the sound, at your friend’s ear');
      courier.record('decode', 'machine', 'your friend’s receiver', 'the varying current back into sound');
      courier.record('understand', 'person', 'your friend', caughtThisVisit);
    } else if (e.repeat < 1) {
      stats.repeats++;
      say(FRIEND, 'What was that?', 'what');
      talkers[YOU].repeat(e, ms(1100));
    } else {
      courier.receive('…' + w.sep);
      caughtThisVisit += '…' + w.sep;
      stats.messageWordsLost++;
    }
  };
  const speakMessage = (text: string, last: boolean) => {
    talkers[YOU].stop();
    const s = subs[YOU];
    s.state = 'talking';
    s.calling = { to: FRIEND, says: text, tag: 'message', reply: last, last };
    say(YOU, text, 'message', {
      onWord: onMessageWord,
      onDone: () => {
        stats.messageEndedAt = sim.now;
        if (!last && autoRunning) later(YOU, sec(1), () => finishCall(YOU), 'you hang up');
      },
    });
    stats.messageStartedAt ??= sim.now;
    const u = talkers[YOU].saying;
    if (u && u.lead && groupOf(YOU).includes(FRIEND)) {
      courier.advance(Array.from(u.lead).length);
      courier.receive(u.lead);
      spokenThisVisit += u.lead;
      caughtThisVisit += u.lead;
    }
    tell(YOU, FRIEND, `your news, ${text.split(/\s+/).filter(Boolean).length} words`, sim.now, sim.now + sec(2));
  };
  const startCall = (k: number, to: number, says: string, tag: string, last = true) => {
    const s = subs[k];
    s.calling = { to, says, tag, reply: last, last };
    s.state = 'waiting for the operator';
    if (!phones[k].offHook) phones[k].hook.lift();
    wake();
  };
  const carry = (opts?: { maxChars?: number }) => {
    const rest = Array.from(courier.remaining());
    if (!rest.length) return;
    const n = Math.min(opts?.maxChars ?? Infinity, rest.length);
    stopAuto();
    autoRunning = true;
    const chunk = rest.slice(0, n).join('');
    const last = n >= rest.length;
    if (phones[YOU].offHook && groupOf(YOU).includes(FRIEND)) speakMessage(chunk, last);
    else {
      if (phones[YOU].offHook) hangUp(YOU);
      later(YOU, ms(600), () => startCall(YOU, FRIEND, chunk, 'message', last), 'you lift your receiver');
    }
    // give up after two minutes with no one on the line
    autoTimer = sim.after(sec(120), () => {
      autoTimer = null;
      if (autoRunning && !groupOf(YOU).includes(FRIEND)) finishCall(YOU);
    }, 'you give up');
  };
  const stopAuto = () => {
    autoRunning = false;
    sim.cancel(autoTimer);
    autoTimer = null;
  };

  // ---- the operator ------------------------------------------------------------------------------------------------
  interface Job {
    what: string;
    run(done: () => void): void;
  }
  const jobs: Job[] = [];
  let working = false;
  const pending = new Set<number>(); // lines whose lamp she has seen but not yet answered
  const pairWork = new Map<number, { from: number; to: number | null; tries: number; answered: boolean; cleared: boolean; listenTimer: EventHandle | null }>();
  /** She waits on one caller for the number (the job is not done until she has it, or gives up for now). */
  let awaiting: { pair: number; finish: () => void; timer: EventHandle } | null = null;
  const opAfter = (dt: Time, fn: () => void, label: string) => sim.after(dt, fn, label);
  const enqueue = (j: Job, first = false) => {
    if (first) jobs.unshift(j);
    else jobs.push(j);
    next();
  };
  /** Ask a caller for the number, and stay with them until she has it (or 6 s pass: then she comes back in 4). */
  const askAndWait = (pair: number, k: number, done: () => void) => {
    listenOn(pair);
    say('op', OPERATOR.ask, 'ask', {
      onDone: () => {
        if (k === YOU) stats.askedAt = sim.now;
      },
    });
    tell('op', k, '“Number, please?”');
    const finish = () => {
      if (!awaiting || awaiting.pair !== pair) return;
      sim.cancel(awaiting.timer);
      awaiting = null;
      done();
    };
    awaiting = {
      pair,
      finish,
      timer: opAfter(sec(6), () => {
        finish();
        // still no number: she comes back to that caller in a few seconds
        opAfter(sec(4), () => {
          const w = pairWork.get(pair);
          const pr = board.pairs[pair];
          if (!w || w.to !== null || pr.answer.jack !== k || pr.call.jack !== null || !phones[k].offHook) return;
          enqueue({ what: `asking ${board.lines[k].number} again`, run: (d) => askAndWait(pair, k, d) });
        }, 'the operator comes back to the caller');
      }, 'the operator waits for the number'),
    };
  };
  /** After the called party answers she stays on the line until she hears the caller begin (or 6 s), then leaves. */
  const opHeardFrom = new Map<number, { at: Time; count: number }>();
  const supervise = (pair: number): Job => ({
    what: `on cord ${pair + 1} until they begin`,
    run(done) {
      const w = pairWork.get(pair);
      if (!w || w.cleared) return done();
      listenOn(pair);
      const t0 = sim.now;
      const look = () => {
        const h = opHeardFrom.get(w.from);
        const begun = h && h.at > t0 && h.count >= 2;
        if (!w.cleared && !begun && sim.now - t0 < OPERATOR.supervise) return void opAfter(ms(250), look, 'the operator listens');
        opAfter(begun ? ms(800) : 0, () => {
          if (board.pairs[pair].listening && operator.on === pair) board.setListening(pair, false);
          if (operator.on === pair) operator.on = null;
          if (cfg.listensIn && !w.cleared) opAfter(OPERATOR.listenAfter, () => enqueue(listenIn(pair)), 'the operator listens in');
          done();
        }, 'the operator leaves the line');
      };
      look();
    },
  });
  /** Each job's completion counts only for the job she is on (a seat change abandons the one in hand). */
  let jobToken = 0;
  const next = () => {
    if (working || cfg.operator !== 'auto') return;
    const j = jobs.shift();
    if (!j) {
      operator.doing = 'waiting';
      changed.emit();
      return;
    }
    working = true;
    operator.doing = j.what;
    changed.emit();
    const token = ++jobToken;
    j.run(() => {
      if (token !== jobToken) return;
      working = false;
      operator.reach = null;
      next();
    });
  };
  /** Her hand puts a plug in (or takes it out) at the end of a reach. */
  const reach = (pair: number, end: CordEndId, jack: number | null, then: (ok: boolean) => void) => {
    operator.reach = { pair, end, jack, until: sim.now + OPERATOR.reach };
    opAfter(OPERATOR.reach, () => then(board.plug(pair, end, jack)), `the operator ${jack === null ? 'takes out' : 'puts in'} a plug`);
  };
  const listenOn = (pair: number | null) => {
    for (const pr of board.pairs) if (pr.listening && pr.index !== pair) board.setListening(pr.index, false);
    if (pair !== null) board.setListening(pair, true);
    operator.on = pair;
  };
  const answer = (k: number): Job => ({
    what: `answering ${board.lines[k].number}`,
    run(done) {
      pending.delete(k);
      if (!board.lineLampLit(k)) return done(); // hung up before she got there
      const pair = board.freePair();
      if (pair === null) {
        // no free cord: wait for one
        opAfter(sec(1), () => enqueue(answer(k)), 'the operator waits for a free cord');
        return done();
      }
      reach(pair, 'answer', k, (ok) => {
        if (!ok) return done();
        if (k === YOU) stats.answeredAt = sim.now;
        pairWork.set(pair, { from: k, to: null, tries: 0, answered: false, cleared: false, listenTimer: null });
        opAfter(OPERATOR.key, () => askAndWait(pair, k, done), 'the operator throws the listening key');
      });
    },
  });
  const connect = (pair: number, to: number): Job => ({
    what: `connecting ${board.lines[to].number}`,
    run(done) {
      const w = pairWork.get(pair);
      if (!w || board.pairs[pair].answer.jack === null) return done();
      w.to = to;
      // repeat the number back, then the busy test: a line in use, or a plug already in its jack
      say('op', `${SPOKEN_NUMBER[board.lines[to].number]}.`, 'repeat');
      const busy = board.lines[to].plugged !== null || phones[to].offHook || to === w.from;
      if (busy) {
        opAfter(ms(900), () => {
          say('op', OPERATOR.busy, 'busy');
          done();
        }, 'the operator tests the line: busy');
        return;
      }
      opAfter(ms(600), () =>
        reach(pair, 'call', to, (ok) => {
          if (!ok) return done();
          if (w.from === YOU && to === FRIEND) {
            stats.connectedAt = sim.now;
            courier.record('route', 'person', 'the operator', `cord ${pair + 1}: jack ${board.lines[YOU].number} to jack ${board.lines[to].number}, rung by hand`);
          }
          done();
          enqueue(ring(pair));
        }), 'the operator reaches for the calling plug');
    },
  });
  const ring = (pair: number): Job => ({
    what: `ringing ${board.lines[board.pairs[pair].call.jack ?? 0].number}`,
    run(done) {
      const w = pairWork.get(pair);
      const pr = board.pairs[pair];
      if (!w || pr.call.jack === null || w.answered || !board.supervisoryLit(pair, 'call')) return done();
      w.tries++;
      if (w.from === YOU) stats.rangAt ??= sim.now;
      board.setRinging(pair, true);
      tell('op', pr.call.jack, 'rings');
      opAfter(OPERATOR.ring, () => {
        board.setRinging(pair, false);
        done();
        // watch the calling lamp; ring again if it stays lit
        opAfter(OPERATOR.ringGap, () => {
          const w2 = pairWork.get(pair);
          if (!w2 || w2.answered || board.pairs[pair].call.jack === null) return;
          if (!board.supervisoryLit(pair, 'call')) return;
          if (w2.tries >= OPERATOR.rings) {
            enqueue({
              what: 'telling the caller',
              run(d2) {
                listenOn(pair);
                say('op', OPERATOR.noAnswer, 'no-answer');
                reach(pair, 'call', null, () => d2());
              },
            });
          } else enqueue(ring(pair));
        }, 'the operator watches the calling lamp');
      }, 'the operator lets the ringing key go');
    },
  });
  const withdraw = (pair: number): Job => ({
    what: `leaving cord ${pair + 1}`,
    run(done) {
      if (board.pairs[pair].listening) board.setListening(pair, false);
      if (operator.on === pair) operator.on = null;
      done();
    },
  });
  const listenIn = (pair: number): Job => ({
    what: `listening on cord ${pair + 1}`,
    run(done) {
      const w = pairWork.get(pair);
      if (!w || w.cleared || board.pairs[pair].call.jack === null) return done();
      listenOn(pair);
      w.listenTimer = opAfter(OPERATOR.listenFor, () => enqueue(withdraw(pair)), 'the operator leaves the line');
      done();
    },
  });
  const clear = (pair: number): Job => ({
    what: `taking down cord ${pair + 1}`,
    run(done) {
      const w = pairWork.get(pair);
      const pr = board.pairs[pair];
      if (w) {
        w.cleared = true;
        sim.cancel(w.listenTimer);
      }
      if (pr.listening) board.setListening(pair, false);
      if (operator.on === pair) operator.on = null;
      const from = w?.from ?? null;
      const takeCall = (then: () => void) => (pr.call.jack !== null ? reach(pair, 'call', null, () => then()) : then());
      const takeAnswer = (then: () => void) => (pr.answer.jack !== null ? reach(pair, 'answer', null, () => then()) : then());
      takeCall(() =>
        takeAnswer(() => {
          pairWork.delete(pair);
          if (from === YOU) {
            stats.clearedAt = sim.now;
            row('the operator takes down the cords');
          }
          done();
        }),
      );
    },
  });
  // the operator watches her board
  board.changed.on((e) => {
    if (e.kind === 'line-lamp') {
      if (e.line === YOU) lampTrack.push(e.lit);
      if (e.lit && e.line === YOU) stats.lampLitAt = sim.now;
      if (e.lit) tell(e.line, 'op', `lamp ${board.lines[e.line].number} lights`);
      if (yours(e)) row(`lamp ${board.lines[e.line].number} ${e.lit ? 'lights' : 'goes out'}`);
      if (e.lit && cfg.operator === 'auto' && !pending.has(e.line)) {
        pending.add(e.line);
        const react = OPERATOR.reactMin + sim.rng.next() * (OPERATOR.reactMax - OPERATOR.reactMin);
        opAfter(react, () => enqueue(answer(e.line)), 'the operator sees the lamp');
      }
    } else if (e.kind === 'supervisory') {
      const w = pairWork.get(e.pair);
      const pr = board.pairs[e.pair];
      if (yours(e)) row(`cord ${e.pair + 1}: ${e.end === 'answer' ? 'answering' : 'calling'} lamp ${e.lit ? 'lights' : 'goes dark'}`);
      if (!w || cfg.operator !== 'auto') return;
      if (e.end === 'call' && !e.lit && !w.answered && pr.call.jack !== null && !pr.ringing) {
        // the called party has answered: she stays a moment, then leaves the line
        w.answered = true;
        enqueue(supervise(e.pair), true);
      }
      // both lamps lit (or a caller gone before the call was made): take the cords down
      const aLit = pr.answer.jack === null || board.supervisoryLit(e.pair, 'answer');
      const cLit = pr.call.jack === null || board.supervisoryLit(e.pair, 'call');
      if (e.lit && aLit && cLit && !w.cleared) {
        w.cleared = true;
        opAfter(OPERATOR.clear, () => enqueue(clear(e.pair)), 'the operator sees both lamps lit');
      }
    } else if (e.kind === 'plug') {
      if (yours(e)) row(`cord ${e.pair + 1}: ${e.end === 'answer' ? 'answering' : 'calling'} plug ${e.jack === null ? 'taken out' : 'into jack ' + board.lines[e.jack].number}`);
    } else if (e.kind === 'listen') {
      if (yours(e)) row(`cord ${e.pair + 1}: listening key ${e.on ? 'thrown' : 'restored'}`);
    } else if (e.kind === 'ring') {
      ringTrack.push(board.pairs.some((x) => x.ringing));
      if (yours(e)) row(`cord ${e.pair + 1}: ringing key ${e.on ? 'held' : 'let go'}`);
    }
    deadCheck();
    wake();
  });
  // she hears the number asked for
  said.on(({ by, u }) => {
    if (by === 'op' || u.tag !== 'number' || cfg.operator !== 'auto') return;
    if (!heardBy(u, 'op')) return;
    const pj = board.lines[by].plugged;
    if (!pj || pj.end !== 'answer') return;
    const to = (u.meaning as { to: number }).to;
    // she has the number: she puts the call through before anything else
    if (awaiting?.pair === pj.pair) {
      jobs.unshift(connect(pj.pair, to));
      awaiting.finish();
    } else enqueue(connect(pj.pair, to), true);
  });
  // you, in the operator's seat: a caller tells you the number when you come on the line
  board.changed.on((e) => {
    if (cfg.operator !== 'you' || e.kind !== 'listen' || !e.on) return;
    const a = board.pairs[e.pair].answer.jack;
    if (a === null) return;
    const s = subs[a];
    if (s.state === 'waiting for the operator' && s.calling) {
      const c = s.calling;
      s.state = 'asking';
      later(a, ms(1200), () => askFor(a, c.to), `${s.label} asks for ${board.lines[c.to].number}`);
    }
  });
  for (const ph of phones) ph.hook.changed.on(() => {
    deadCheck();
    wake();
  });
  phones[YOU].hook.changed.on((off) => {
    row(off ? 'you lift your receiver' : 'you hang up');
    if (!off) {
      talkers[YOU].stop();
      if (subs[YOU].with === FRIEND) stats.calls++;
      subs[YOU].state = 'idle';
      subs[YOU].calling = null;
      subs[YOU].with = null;
    } else if (subs[YOU].state === 'idle') subs[YOU].state = 'waiting for the operator';
    changed.emit();
  });
  phones[FRIEND].hook.changed.on((off) => row(off ? 'your friend lifts the receiver' : 'your friend hangs up'));

  // ---- other subscribers' calls (traffic) ---------------------------------------------------------------------------------
  if (cfg.traffic) {
    for (const t of TRAFFIC) {
      sim.at(sim.now + t.at, () => {
        if (!cfg.traffic) return;
        const s = subs[t.from];
        if (s.state !== 'idle' || phones[t.from].offHook || phones[t.to].offHook) return;
        startCall(t.from, t.to, t.says, 'traffic');
      }, `${SUBSCRIBERS[t.from].label} lifts the receiver`);
    }
  }

  // ---- settings ------------------------------------------------------------------------------------------------------------
  const configure = (patch: Partial<B2Config>) => {
    const was = cfg.operator;
    Object.assign(cfg, patch);
    if (cfg.operator === 'you') {
      jobs.length = 0;
      jobToken++;
      working = false;
      if (awaiting) {
        sim.cancel(awaiting.timer);
        awaiting = null;
      }
      operator.doing = 'your seat';
    } else if (was === 'you') {
      // back in her seat: she looks over the board and takes up what is waiting
      working = false;
      for (const l of board.lines) {
        if (board.lineLampLit(l.index) && !pending.has(l.index)) {
          pending.add(l.index);
          enqueue(answer(l.index));
        }
      }
      for (const pr of board.pairs) {
        const used = pr.answer.jack !== null || pr.call.jack !== null;
        const aLit = pr.answer.jack === null || board.supervisoryLit(pr.index, 'answer');
        const cLit = pr.call.jack === null || board.supervisoryLit(pr.index, 'call');
        if (used && aLit && cLit) {
          if (!pairWork.has(pr.index)) pairWork.set(pr.index, { from: pr.answer.jack ?? -1, to: pr.call.jack, tries: 0, answered: true, cleared: true, listenTimer: null });
          enqueue(clear(pr.index));
        }
      }
      next();
    }
    changed.emit();
  };

  const adapter = buildAdapter(carry);
  const state = (): Record<string, unknown> => ({
    'your receiver': phones[YOU].offHook ? 'off the hook' : 'on the hook',
    'your lamp': board.lineLampLit(YOU) ? 'lit' : 'dark',
    'your friend': subs[FRIEND].state,
    'connected to your friend': board.connected(YOU, FRIEND),
    operator: cfg.operator === 'auto' ? operator.doing : 'you, at the board',
    'operator on your line': groupOf(YOU).includes('op'),
    'your loop (mA)': +(board.loopCurrent(YOU) * 1000).toFixed(1),
    'words your friend heard': stats.messageWordsCaught,
    'words the operator heard': stats.operatorHeard.length,
    sent: courier.message?.sent ?? 0,
  });

  return {
    sim,
    adapter,
    get config() {
      return cfg;
    },
    configure,
    changed,
    board,
    phones,
    operatorSet,
    talkers,
    opTalker,
    subs,
    operator,
    stats,
    earpiece,
    opEarpiece,
    pushMic(samples) {
      mic.push(samples);
      micAt = sim.now;
      if (mic.length) wake();
    },
    groupOf,
    lift() {
      stopAuto();
      phones[YOU].hook.lift();
    },
    hang() {
      stopAuto();
      hangUp(YOU);
    },
    toggleHook() {
      stopAuto();
      if (phones[YOU].offHook) hangUp(YOU);
      else phones[YOU].hook.lift();
    },
    askFor(line) {
      if (!phones[YOU].offHook) phones[YOU].hook.lift();
      askFor(YOU, line);
    },
    sayMessage() {
      stopAuto();
      const rest = courier.remaining();
      if (!rest) return;
      if (!phones[YOU].offHook) phones[YOU].hook.lift();
      speakMessage(rest, true);
    },
    callAndTell: () => carry(),
    stopAuto,
    get autoRunning() {
      return autoRunning;
    },
    plug(pair, end, jack) {
      const ok = board.plug(pair, end, jack);
      wake();
      return ok;
    },
    setListening(pair, on) {
      board.setListening(pair, on);
      if (on) operator.on = pair;
      else if (operator.on === pair) operator.on = null;
    },
    setRinging(pair, on) {
      board.setRinging(pair, on);
    },
    state,
    dispose() {
      stopAuto();
      sim.cancel(clock);
      for (const h of timers.values()) sim.cancel(h);
      for (const t of [...talkers, opTalker]) t.dispose();
      for (const ph of phones) ph.dispose();
      board.dispose();
      said.clear();
      changed.clear();
    },
  };
}
