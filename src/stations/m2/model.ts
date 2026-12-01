/**
 * M2 · Clay tokens and cuneiform: the headless machine.
 *
 *  v1  tokens in a clay envelope (from about 3500 BCE): the goods in the
 *      message are counted out as tokens, one per sheep or measure of grain,
 *      and sealed in a hollow clay ball. Only breaking it shows what is inside.
 *  v2  signs pressed on the outside (about 3300 BCE): each token is pressed into
 *      the wet outside before it goes in, so the outside says what is inside.
 *  v3  cuneiform on tablets (from about 3200 BCE; letters in envelopes in the
 *      second millennium): the scribe presses the message into a wet tablet,
 *      wedge by wedge, from a small real sign set (src/codes/cuneiform.ts), and
 *      wraps it in a clay case with the address and a seal.
 *
 * Then a messenger walks it from Uruk to Ur (about 60 km) at the pace in
 * core/carry.ts, and the trader there breaks it open and counts or reads.
 * Every step is a person's. No perpetual timers.
 */
import { CUNEIFORM_SOURCES, decodeCuneiform, encodeCuneiform, writeText, type CuneiformWord, type SignUse } from '../../codes/cuneiform';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import type { CarrierMode } from '../../contracts/view';
import { travelTime } from '../../core/carry';
import { Emitter } from '../../core/emitter';
import { boolSignal } from '../../core/signal';
import { minutes, ms, sec, type Time } from '../../core/time';
import { ClayEnvelope } from '../../parts/writing/envelope/model';
import { ReedStylus } from '../../parts/writing/stylus/model';
import { ClayTablet } from '../../parts/writing/tablet/model';
import { countGoods, decodeTokens, encodeTokens, readCount, tally, type TokenKind } from '../../parts/writing/tokens/model';

export type M2Version = 'v1' | 'v2' | 'v3';

export function versionOf(v: string | null): M2Version {
  return v === 'v1' || v === 'v2' ? v : 'v3';
}

/** The road: Uruk to Ur, about 60 km as the crow flies between the two sites. */
export const ROUTE = { from: 'Uruk', to: 'Ur', km: 60 } as const;

export interface ClayConfig {
  /** How the messenger travels. */
  carrier: Extract<CarrierMode, 'foot' | 'donkey'>;
  /** One wedge pressed with the stylus (assumed). */
  wedgeTime: Time;
  /** Taking one token from the tray and setting it in the envelope (assumed). */
  tokenTime: Time;
}

export const DEFAULTS: ClayConfig = { carrier: 'foot', wedgeTime: ms(500), tokenTime: sec(2) };

/** Pressing a token into the wet outside first (v2), assumed. */
export const IMPRESS_TIME = sec(2);
/** Closing the envelope over the tokens, or wrapping the case round a tablet, assumed. */
export const CLOSE_TIME = minutes(2);
/** Rolling the cylinder seal over the clay, assumed. */
export const SEAL_TIME = sec(15);
/** Writing the address on the case, per sign (the same pace as the letter). */
/** Handing it to the messenger and his setting out. */
export const HANDOFF_TIME = minutes(2);
/** At the far end: the trader takes it, and after a while knocks it open. */
export const OPEN_DELAY = minutes(5);
export const BREAK_TIME = sec(20);
/** Counting one token, or reading one sign, at the far end (assumed). */
export const COUNT_TIME = sec(1);
export const READ_TIME = sec(1.5);

export type Phase = 'encoding' | 'encoded' | 'closing' | 'sealed' | 'handing' | 'on the road' | 'arrived' | 'opening' | 'read' | 'broken early';

export interface Journey {
  from: string;
  to: string;
  km: number;
  by: CarrierMode;
  departsAt: Time;
  arrivesAt: Time;
}

export interface ClayModel extends StationModel {
  readonly version: M2Version;
  readonly config: Readonly<ClayConfig>;
  configure(patch: Partial<ClayConfig>): void;
  readonly changed: Emitter<void>;
  readonly stylus: ReedStylus;
  readonly envelope: ClayEnvelope;
  /** v3: the letter. */
  readonly tablet: ClayTablet | null;
  /** v1, v2: the tokens counted out of the message, in order; and how many are in. */
  readonly tokenPlan: TokenKind[];
  readonly tokensIn: number;
  /** v3: the signs to press, in order (with the word each belongs to); and how far the scribe has got. */
  readonly signPlan: { word: number; use: SignUse }[];
  readonly signsDone: number;
  readonly words: { chunk: string; word: CuneiformWord | null }[];
  readonly phase: Phase;
  /** The hand is working (a wedge or a token under way). */
  readonly working: ReturnType<typeof boolSignal>;
  readonly journey: Journey | null;
  readonly deliveredAt: Time | null;
  /** The envelope was whole when the trader took it. */
  readonly arrivedWhole: boolean | null;
  /** What the far end made of it. */
  readonly readAtFarEnd: string | null;
  /** v2: what the outside said at the far end, before breaking it. */
  readonly outsideRead: string | null;
  /** v2: the outside matched the inside when it was broken. */
  readonly checked: boolean | null;
  /** The next piece of work: a token (v1, v2) or a wedge (v3). False when there is none to do now. */
  work(): boolean;
  /** Hold to keep working. */
  hold(on: boolean): void;
  /** Close the envelope (v1, v2) or wrap the tablet in its case (v3), and roll the seal. */
  seal(): boolean;
  /** Give it to the messenger. */
  send(): boolean;
  /** Break the envelope open here (to check; it can't then be sent whole). */
  breakHere(): boolean;
  /** Let the people do the rest, at their pace. */
  doAll(): void;
  /** Before the work starts, re-plan from the message as it stands now. */
  refresh(): void;
  stats(): { wedges: number; signs: number; tokens: number; writing: Time | null; road: Time | null };
}

export function createClay(ctx: ModelContext): ClayModel {
  const { sim, courier, wire, paper } = ctx;
  const version = versionOf(ctx.version);
  const v3 = version === 'v3';
  sim.clockStart = 7;
  const cfg: ClayConfig = { ...DEFAULTS };
  const p = ctx.params;
  if (p.carrier === 'foot' || p.carrier === 'donkey') cfg.carrier = p.carrier;
  if (typeof p.wedgeTime === 'number') cfg.wedgeTime = p.wedgeTime;
  if (typeof p.tokenTime === 'number') cfg.tokenTime = p.tokenTime;

  const changed = new Emitter<void>();
  const working = boolSignal(sim, 'the hand at work', false);
  const stylus = new ReedStylus(sim, { wedgeTime: cfg.wedgeTime });
  stylus.heldBy = 'the scribe';
  const envelope = new ClayEnvelope(sim, { kind: v3 ? 'case' : 'bulla' });
  const tablet = v3 ? new ClayTablet(sim, { width: 0.052, height: 0.07 }) : null;

  // ---- what the message becomes (planned from what is left of it, until the work starts) ------------------------------
  let planned: string | null = null;
  const chars: string[] = [];
  const tokenPlan: TokenKind[] = [];
  const words: { chunk: string; word: CuneiformWord | null }[] = [];
  const signPlan: { word: number; use: SignUse }[] = [];
  /** For each word: the characters of the text it ends at. */
  const wordEnds: number[] = [];
  const plan = (text: string) => {
    planned = text;
    chars.splice(0, chars.length, ...Array.from(text));
    tokenPlan.length = 0;
    words.length = 0;
    signPlan.length = 0;
    wordEnds.length = 0;
    if (!v3) {
      for (const g of countGoods(text)) for (let i = 0; i < g.count; i++) tokenPlan.push(g.kind);
      return;
    }
    words.push(...writeText(text));
    let at = 0;
    words.forEach((w, i) => {
      at += Array.from(w.chunk).length;
      wordEnds[i] = Math.min(at, chars.length);
      if (w.word) for (const use of w.word.signs) signPlan.push({ word: i, use });
    });
  };
  /** At most this many characters go on this tablet or into this envelope (auto-carry's maxChars). */
  let planLimit: number | undefined;
  /** Before the first token or wedge, follow the message as it stands. */
  const refresh = () => {
    if (firstWorkAt !== null || phase !== 'encoding') return;
    const rest = Array.from(courier.remaining());
    const text = (planLimit !== undefined ? rest.slice(0, planLimit) : rest).join('');
    if (text !== planned) {
      plan(text);
      changed.emit();
    }
  };

  let tokensIn = 0;
  let signsDone = 0;
  let wedgesInSign = 0;
  let phase: Phase = 'encoding';
  let journey: Journey | null = null;
  let deliveredAt: Time | null = null;
  let arrivedWhole: boolean | null = null;
  let readAtFarEnd: string | null = null;
  let outsideRead: string | null = null;
  let checked: boolean | null = null;
  let firstWorkAt: Time | null = null;
  let encodedAt: Time | null = null;
  let sentChars = 0;
  let busyUntil: Time = 0;
  let holding = false;
  refresh();

  const nothingToSay = () => (v3 ? signPlan.length === 0 : tokenPlan.length === 0);

  // ---- Wire lens -----------------------------------------------------------------------------------------------
  wire.span = minutes(2);
  const handTrack = wire.track({ id: 'hand', label: v3 ? 'Stylus in the clay' : 'Hand with a token', kind: 'digital', high: v3 ? 'pressing' : 'working', low: 'still', color: '#e0a06b' });
  handTrack.bind(working);
  const road = wire.sequence({ id: 'road', label: 'The road', lanes: [ROUTE.from, 'on the road', ROUTE.to] });

  // ---- Paper lens ----------------------------------------------------------------------------------------------
  if (v3)
    paper.define('Signs pressed', [
      { key: 'n', label: 'Sign', hint: 'its place on the tablet' },
      { key: 'glyph', label: 'Looks like', predict: false },
      { key: 'reading', label: 'Reading', hint: 'how it is read here' },
      { key: 'word', label: 'Word', hint: 'what the word reads as', predict: false },
      { key: 'wedges', label: 'Wedges' },
      { key: 'clay', label: 'Clay', hint: 'wet clay takes a wedge; stiff or dry clay does not' },
    ]);
  else
    paper.define('Tokens', [
      { key: 'n', label: 'Token', hint: 'counted out one at a time' },
      { key: 'kind', label: 'Stands for' },
      { key: 'outside', label: 'Pressed outside', hint: 'marks on the envelope so far (v2)' },
      { key: 'inside', label: 'Inside', hint: 'tokens sealed in so far' },
      { key: 'envelope', label: 'Envelope' },
    ]);
  const envState = () => (envelope.broken ? 'broken' : envelope.closed ? 'sealed' : 'open');

  // ---- the courier -----------------------------------------------------------------------------------------------
  const advanceTo = (n: number) => {
    const d = Math.min(n, chars.length) - sentChars;
    if (d > 0) {
      courier.advance(d);
      sentChars += d;
    }
  };
  const recordEncode = () => {
    if (v3) courier.record('encode', 'person', 'the scribe, with a reed stylus', tablet!.translit() || '(nothing yet)');
    else
      courier.record(
        'encode',
        'person',
        'the trader, counting out tokens',
        tokensIn ? tally(envelope.tokens).map((t) => readCount(t.kind, t.n)).join(', ') + ' in tokens' : 'no tokens yet',
      );
  };

  // ---- the hand: one token, or one wedge --------------------------------------------------------------------------
  const finishEncoding = () => {
    if (phase !== 'encoding') return;
    phase = 'encoded';
    encodedAt = sim.now;
    // everything the message said has gone into the clay (or could not be said in it)
    advanceTo(chars.length);
    if (nothingToSay())
      courier.record('encode', 'person', v3 ? 'the scribe' : 'the trader', v3 ? 'no word here can be written in these signs' : 'nothing in it is a count of goods: tokens cannot say it');
    changed.emit();
  };

  const work = (): boolean => {
    refresh();
    if (phase !== 'encoding' || sim.now < busyUntil) return false;
    if (nothingToSay()) {
      finishEncoding();
      return false;
    }
    firstWorkAt ??= sim.now;
    if (!v3) {
      const kind = tokenPlan[tokensIn];
      const dur = cfg.tokenTime + (version === 'v2' ? IMPRESS_TIME : 0);
      busyUntil = sim.now + dur;
      working.set(true);
      const t0 = sim.now;
      if (version === 'v2') sim.after(IMPRESS_TIME, () => envelope.impress(kind), 'a token pressed into the outside');
      sim.after(
        dur,
        () => {
          envelope.enclose(kind);
          tokensIn++;
          working.set(false);
          handTrack.mark(t0, sim.now, kind === 'sheep' ? '◎' : kind === 'grain' ? '▲' : kind === 'oil' ? '⬮' : '◆', 0);
          paper.row({ n: tokensIn, kind: readCount(kind, 1), outside: version === 'v2' ? envelope.outsideTokens.length : 'none', inside: envelope.tokens.length, envelope: envState() });
          recordEncode();
          if (tokensIn >= tokenPlan.length) finishEncoding();
          changed.emit();
          if (holding) work();
        },
        'a token goes into the envelope',
      );
      changed.emit();
      return true;
    }
    // v3: a wedge of the sign under way
    const tb = tablet!;
    if (!tb.takesSigns) return false;
    const step = signPlan[signsDone];
    if (wedgesInSign === 0) {
      if (step.word !== (signsDone > 0 ? signPlan[signsDone - 1].word : -1)) tb.beginWord(words[step.word].word!);
      tb.beginSign(step.use, tb.words.length - 1);
    }
    const t0 = sim.now;
    busyUntil = sim.now + cfg.wedgeTime;
    working.set(true);
    stylus.wedge(() => {
      tb.wedge();
      wedgesInSign++;
      working.set(false);
      handTrack.mark(t0, sim.now, '▼', 0);
      if (wedgesInSign >= step.use.sign.wedges) {
        wedgesInSign = 0;
        signsDone++;
        const word = words[step.word];
        paper.row({ n: signsDone, glyph: step.use.sign.glyph, reading: step.use.value, word: word.word?.reading ?? '', wedges: step.use.sign.wedges, clay: tb.state() });
        handTrack.mark(sim.now - cfg.wedgeTime * step.use.sign.wedges, sim.now, step.use.value, 1);
        const lastOfWord = signsDone >= signPlan.length || signPlan[signsDone].word !== step.word;
        if (lastOfWord) {
          handTrack.mark(sim.now - cfg.wedgeTime * 4, sim.now, word.word?.reading ?? '', 2);
          advanceTo(wordEnds[step.word]);
          recordEncode();
        }
        if (signsDone >= signPlan.length) finishEncoding();
      }
      changed.emit();
      if (holding) work();
    });
    changed.emit();
    return true;
  };

  // ---- closing and sealing ---------------------------------------------------------------------------------------
  const seal = (): boolean => {
    if (phase !== 'encoded' || nothingToSay()) return false;
    phase = 'closing';
    working.set(true);
    const t0 = sim.now;
    if (v3) envelope.wrap(tablet!);
    changed.emit();
    sim.after(
      CLOSE_TIME,
      () => {
        if (v3) envelope.address(`ana ${ROUTE.to}`); // a-na ur: "to Ur" (real cases named the person)
        sim.after(
          SEAL_TIME,
          () => {
            envelope.close('your seal');
            working.set(false);
            phase = 'sealed';
            handTrack.mark(t0, sim.now, 'sealed', 2);
            if (!v3) paper.row({ n: '', kind: 'the envelope closed and sealed', outside: envelope.outsideTokens.length || 'a seal only', inside: envelope.tokens.length, envelope: envState() });
            else paper.row({ n: '', glyph: '', reading: 'the case closed', word: 'address and seal', wedges: '', clay: tablet!.state() });
            courier.record('send', 'person', 'you, sealing it and giving it to a messenger', v3 ? 'a tablet in a sealed clay case, addressed' : 'a sealed clay envelope' + (version === 'v2' ? ' with the tokens pressed on its outside' : ''));
            changed.emit();
          },
          'the seal is rolled over the clay',
        );
      },
      v3 ? 'the case is wrapped round the tablet' : 'the envelope is closed over the tokens',
    );
    return true;
  };

  // ---- the road --------------------------------------------------------------------------------------------------------
  const send = (): boolean => {
    if (phase !== 'sealed' || !envelope.sealed) return false;
    phase = 'handing';
    changed.emit();
    sim.after(
      HANDOFF_TIME,
      () => {
        const by: CarrierMode = cfg.carrier;
        const departsAt = sim.now;
        const arrivesAt = departsAt + travelTime(ROUTE.km, by);
        journey = { from: ROUTE.from, to: ROUTE.to, km: ROUTE.km, by, departsAt, arrivesAt };
        phase = 'on the road';
        road.send({ t0: departsAt, t1: arrivesAt, from: ROUTE.from, to: ROUTE.to, label: v3 ? 'a sealed letter' : 'a sealed envelope', detail: `${ROUTE.km} km ${by === 'foot' ? 'on foot' : 'with a donkey'}` });
        const form = v3 ? 'a clay tablet in its sealed case' : 'a sealed clay envelope';
        courier.record('carry', 'person', by === 'foot' ? 'a messenger on foot' : 'a messenger with a donkey', `${form}, ${ROUTE.km} km`);
        courier.record('route', 'person', 'the messenger', `the road from ${ROUTE.from} to ${ROUTE.to}`);
        courier.record('hold', 'person', 'the messenger', `${form}, in his bag`);
        changed.emit();
        sim.at(arrivesAt, arrive, 'the messenger reaches Ur');
      },
      'the messenger sets out',
    );
    return true;
  };

  const arrive = () => {
    deliveredAt = sim.now;
    arrivedWhole = envelope.sealed;
    phase = 'arrived';
    courier.record('deliver', 'person', 'the messenger', `${v3 ? 'the letter' : 'the envelope'}, handed to the trader at Ur${arrivedWhole ? ', unbroken' : ''}`);
    if (version === 'v2') outsideRead = decodeTokens(envelope.outsideTokens.map((k) => ({ char: '', code: k })));
    changed.emit();
    sim.after(
      OPEN_DELAY,
      () => {
        phase = 'opening';
        envelope.break('the trader at Ur');
        changed.emit();
        const reading = v3 ? tablet!.readBack() : decodeTokens(envelope.tokens.map((k) => ({ char: '', code: k })));
        const n = v3 ? tablet!.signs.length : envelope.tokens.length;
        sim.after(
          BREAK_TIME + (v3 ? READ_TIME : COUNT_TIME) * n,
          () => {
            readAtFarEnd = reading;
            if (version === 'v2') checked = envelope.outsideMatchesInside();
            phase = 'read';
            const before = courier.message?.received ?? '';
            if (reading) courier.receive((before && !before.endsWith(' ') ? ' ' : '') + reading);
            courier.record(
              'decode',
              'person',
              v3 ? 'a scribe at Ur, reading the signs' : 'the trader at Ur, counting the tokens',
              v3 ? `${tablet!.translit()} → "${reading}"` : reading ? `${reading}${version === 'v2' ? (checked ? ' (the outside matched)' : ' (the outside did NOT match)') : ''}` : 'an empty envelope',
            );
            courier.record('understand', 'person', 'the trader at Ur', reading || '(nothing)');
            changed.emit();
          },
          v3 ? 'the scribe at Ur reads the tablet' : 'the trader at Ur counts the tokens',
        );
      },
      'the trader at Ur breaks the envelope',
    );
  };

  const breakHere = (): boolean => {
    if (!envelope.closed || envelope.broken || phase === 'on the road' || phase === 'handing') return false;
    if (deliveredAt !== null) return false;
    envelope.break('you');
    phase = 'broken early';
    if (version === 'v2') checked = envelope.outsideMatchesInside();
    changed.emit();
    return true;
  };

  // ---- auto: the people do it all ------------------------------------------------------------------------------------
  let auto = false;
  const doAll = () => {
    if (auto) return;
    auto = true;
    const tick = () => {
      if (phase === 'encoding') {
        if (nothingToSay()) {
          finishEncoding();
          sim.after(ms(1), tick);
          return;
        }
        if (sim.now >= busyUntil && work()) {
          sim.at(busyUntil, tick, 'the hand goes on');
          return;
        }
        if (v3 && tablet && !tablet.takesSigns) return; // the clay dried before it was finished
        sim.after(ms(100), tick);
        return;
      }
      if (phase === 'encoded') {
        if (nothingToSay()) return;
        seal();
        sim.after(CLOSE_TIME + SEAL_TIME + ms(1), tick);
        return;
      }
      if (phase === 'sealed') send();
    };
    tick();
  };

  const does: Record<Step, Doer> = {
    write: 'none', // the message was written before it came to the clay
    encode: 'person', // the trader's tokens, the scribe's wedges
    send: 'person', // sealed, and given to a messenger
    carry: 'person', // the messenger walks it
    route: 'person', // the messenger finds the way
    hold: 'person', // the messenger keeps it on the road
    deliver: 'person', // and hands it over
    decode: 'person', // broken open; the tokens counted, the signs read
    understand: 'person', // the trader at Ur
    reply: 'none', // a reply would be another tablet, carried the same way back
  };
  const adapter: StationAdapter = {
    does,
    code: v3 ? 'cuneiform signs (Old Babylonian syllables, Sumerian word signs)' : version === 'v2' ? 'clay tokens, pressed on the envelope' : 'clay tokens',
    encode: v3 ? encodeCuneiform : encodeTokens,
    decode: v3 ? decodeCuneiform : decodeTokens,
    carry: (opts = {}) => {
      if (firstWorkAt === null) planLimit = opts.maxChars;
      refresh();
      doAll();
    },
  };

  return {
    adapter,
    version,
    get config() {
      return cfg;
    },
    configure(patch) {
      Object.assign(cfg, patch);
      if (patch.wedgeTime) stylus.wedgeTime = patch.wedgeTime;
      changed.emit();
    },
    changed,
    stylus,
    envelope,
    tablet,
    tokenPlan,
    get tokensIn() {
      return tokensIn;
    },
    signPlan,
    get signsDone() {
      return signsDone;
    },
    words,
    get phase() {
      return phase;
    },
    working,
    get journey() {
      return journey;
    },
    get deliveredAt() {
      return deliveredAt;
    },
    get arrivedWhole() {
      return arrivedWhole;
    },
    get readAtFarEnd() {
      return readAtFarEnd;
    },
    get outsideRead() {
      return outsideRead;
    },
    get checked() {
      return checked;
    },
    work,
    refresh,
    hold(on) {
      holding = on;
      if (on) work();
    },
    seal,
    send,
    breakHere,
    doAll,
    stats: () => ({
      wedges: tablet ? tablet.wedgesPressed : 0,
      signs: signsDone,
      tokens: tokensIn,
      writing: firstWorkAt !== null && encodedAt !== null ? encodedAt - firstWorkAt : null,
      road: journey ? journey.arrivesAt - journey.departsAt : null,
    }),
    state: () => ({
      version,
      phase,
      ...(v3
        ? { signs: `${signsDone} of ${signPlan.length}`, tablet: tablet!.inspect().clay, reads: tablet!.readBack() || '(nothing yet)' }
        : { tokens: `${tokensIn} of ${tokenPlan.length}`, outside: envelope.outsideTokens.length, inside: envelope.tokens.length }),
      envelope: envState(),
      messenger: journey ? (deliveredAt !== null ? 'delivered' : 'on the road') : 'waiting',
      'read at Ur': readAtFarEnd ?? '—',
    }),
    dispose() {
      stylus.dispose();
      envelope.dispose();
      tablet?.dispose();
      changed.clear();
    },
  };
}

export const M2_CODE_SOURCES = CUNEIFORM_SOURCES;
