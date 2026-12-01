/**
 * B1 · the telephone (1876): the headless machine.
 *
 *   the talking circuit (one loop):
 *   battery + ── your hook ── your transmitter ── your receiver ── the line ──
 *       your friend's hook ── transmitter ── receiver ── earth (or the second wire) ── battery −
 *
 *   the ringing circuit:  your hand generator ── the line ── your friend's bell
 *
 * Both circuits are on the solver. The voice is computed sample by sample, at
 * 8,000 samples a second, in blocks of 10 ms: the sound at each mouthpiece
 * moves its transmitter's diaphragm, the carbon's resistance follows, and the
 * one loop's current is I = (V + the noise picked up on the line) / (the sum of
 * every resistance in it), the same law the solver uses. Both receivers carry
 * that current and turn its changes back into sound. At each block's end the
 * transmitters' resistances go into the solver, so the Inside lens's currents
 * are the solver's.
 *
 * Nothing holds the message: if your friend's receiver is on the hook, the loop
 * is open, no current flows, and what you say goes nowhere.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import { Circuit, type Resistor } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import { numSignal, type Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { createBattery, type CellBattery } from '../../parts/battery/model';
import { OnePoleHigh, powerDb } from '../../parts/telephone/dsp';
import { WaveFeed } from '../../parts/telephone/feed';
import { LINE_KINDS, LineNoise, type LineKind } from '../../parts/telephone/line';
import { createTelephoneSet, type TelephoneSet } from '../../parts/telephone/model';
import { catchChance, VOICES } from '../../parts/telephone/speech';
import { addHeard, sampleAt, SoundFifo, SoundRing, Talker, timeOfSample, type Utterance, type WordEvent } from '../../parts/telephone/talk';
import {
  buildAdapter,
  DEFAULTS,
  FRIEND,
  fmtMa,
  LECLANCHE,
  LIMITS,
  MIC_PASCALS,
  REPLY,
  RING_MIN,
  RING_OFF,
  RING_ON,
  RINGS_BEFORE_GIVING_UP,
  spokenWords,
  TEST_PHRASE,
  type B1Config,
} from './common';

export type FriendState = 'out' | 'at home' | 'coming to the phone' | 'on the line' | 'going out';

export interface CallStats {
  /** Crank turns of at least half a second. */
  rings: number;
  ringsWhileOut: number;
  ringSecondsWhileOut: number;
  /** Times your friend came to the telephone. */
  answered: number;
  /** Words of the message you said that went onto the line, and what became of them. */
  messageWords: number;
  messageWordsCaught: number;
  messageWordsLost: number;
  /** Words of the message said with no circuit to carry them. */
  wordsIntoDeadLine: number;
  /** "What was that?" */
  repeats: number;
  messageStartedAt: Time | null;
  messageEndedAt: Time | null;
  /** Calls that ended with your friend hearing all of the message. */
  calls: number;
  /** Last time you rang with nobody home, and when you then hung up. */
  lastUnansweredAt: Time | null;
}

export interface WordReport {
  t: Time;
  text: string;
  wentOut: boolean;
  caught: boolean | null;
  snrDb: number | null;
  voiceMa: number;
  noiseMa: number;
  ohmsLow: number;
  ohmsHigh: number;
  repeat: number;
}

export interface TelephoneLineModel extends StationModel {
  readonly sim: Sim;
  readonly config: Readonly<B1Config>;
  configure(patch: Partial<B1Config>): void;
  readonly changed: Emitter<void>;
  readonly kind: LineKind;
  readonly loop: Circuit;
  readonly ringing: Circuit;
  readonly battery: CellBattery;
  /** The line's resistance in the talking circuit (both wires, or one and the earth). */
  readonly line: Resistor;
  readonly ringLine: Resistor;
  readonly you: TelephoneSet;
  readonly friend: TelephoneSet;
  readonly talkerYou: Talker;
  readonly talkerFriend: Talker;
  readonly friendState: FriendState;
  readonly friendChanged: Emitter<FriendState>;
  readonly stats: CallStats;
  /** What your friend has caught in this visit, word by word. */
  readonly heardWords: WordReport[];
  /** The line current, A (each 10 ms). */
  readonly lineCurrent: Signal<number>;
  /** Sound out of your friend's earpiece (relative: 1 is what 1 mA of voice current gives), for the view to play. */
  readonly earpiece: SoundRing;
  /** Your microphone at the mouthpiece, at VOICE_RATE (about −1…1). */
  pushMic(samples: ArrayLike<number>): void;
  readonly micBacklog: number;
  /** Is the talking circuit closed (both receivers off the hook)? */
  readonly loopClosed: boolean;
  lift(): void;
  hang(): void;
  toggleHook(): void;
  /** Turn the crank (true) or stop (false). */
  crank(on: boolean): void;
  /** Say the rest of the message into the mouthpiece now (lifting the receiver first). */
  sayMessage(): void;
  /** The test voice: "Mister Watson, come here, I want to see you." */
  testVoice(): void;
  /** Make the whole call: lift, ring, wait, say the message, goodbye, hang up. */
  callAndTell(): void;
  stopAuto(): void;
  readonly autoRunning: boolean;
  /** The mission: after a call, your friend goes out. */
  leavesAfterCall: boolean;
  /** Steady current with both receivers off the hook, A. */
  workingCurrent(): number;
  /** About how much noise current the line puts through the loop, A rms. */
  noiseCurrent(): number;
}

const BLOCK: Time = ms(10);

export function createTelephoneLine(ctx: ModelContext): TelephoneLineModel {
  const { sim, courier, wire, paper } = ctx;
  const p = ctx.params;
  const cfg: B1Config = { ...DEFAULTS };
  if (typeof p.miles === 'number') cfg.miles = p.miles;
  if (typeof p.cells === 'number') cfg.cells = p.cells;
  if (typeof p.rate === 'number') cfg.rate = p.rate;
  if (typeof p.friendHome === 'boolean') cfg.friendHome = p.friendHome;
  if (typeof p.line === 'string' && p.line in LINE_KINDS) cfg.line = p.line as B1Config['line'];
  clampConfig(cfg);
  const changed = new Emitter<void>();
  const friendChanged = new Emitter<FriendState>();
  let kind = LINE_KINDS[cfg.line];

  // ---- the circuits ---------------------------------------------------------------------
  const loop = new Circuit(sim, 'the talking circuit');
  const bPlus = loop.node('battery +');
  const yourEnd = loop.node('the line, your end');
  const farEnd = loop.node('the line, far end');
  const battery = createBattery(loop, bPlus, loop.gnd, { cells: cfg.cells, cell: LECLANCHE, name: 'your battery' });
  const ringing = new Circuit(sim, 'the ringing circuit');
  const rYou = ringing.node('the line, your end');
  const rFar = ringing.node('the line, far end');
  const you = createTelephoneSet(sim, { name: 'your telephone', talk: { circuit: loop, a: bPlus, b: yourEnd }, ring: { circuit: ringing, a: rYou, b: ringing.gnd }, magneto: true });
  const lineOhms = () => Math.max(0.05, kind.loopOhmsPerMile * cfg.miles);
  const line = loop.resistor('the line', yourEnd, farEnd, lineOhms());
  const friend = createTelephoneSet(sim, { name: 'your friend’s telephone', talk: { circuit: loop, a: farEnd, b: loop.gnd }, ring: { circuit: ringing, a: rFar, b: ringing.gnd }, magneto: true });
  const ringLine = ringing.resistor('the line (ringing)', rYou, rFar, lineOhms());

  // ---- the people at each end -------------------------------------------------------------------
  const talkerYou = new Talker(sim, 'you', VOICES.man, { rate: cfg.rate });
  const talkerFriend = new Talker(sim, 'your friend', VOICES.woman, { rate: cfg.rate });
  const noise = new LineNoise(sim.rng, { miles: cfg.miles, kind, startSample: sampleAt(sim.now) });
  const mic = new SoundFifo(3);
  const earpiece = new SoundRing(2);
  const lineCurrent = numSignal(sim, 'line current', 0);
  const stats: CallStats = {
    rings: 0,
    ringsWhileOut: 0,
    ringSecondsWhileOut: 0,
    answered: 0,
    messageWords: 0,
    messageWordsCaught: 0,
    messageWordsLost: 0,
    wordsIntoDeadLine: 0,
    repeats: 0,
    messageStartedAt: null,
    messageEndedAt: null,
    calls: 0,
    lastUnansweredAt: null,
  };
  const heardWords: WordReport[] = [];
  let friendState: FriendState = cfg.friendHome ? 'at home' : 'out';
  let leavesAfterCall = false;
  let talkedThisCall = false;

  // ---- the Wire lens ---------------------------------------------------------------------------------
  wire.span = sec(3);
  const mouthTrack = wire.track({ id: 'mouth', label: 'Your mouthpiece', kind: 'analog', unit: 'Pa', min: -7, max: 7, interp: 'linear', color: '#c9a2ff' });
  const lineTrack = wire.track({ id: 'line', label: 'Line current', kind: 'analog', unit: 'mA', min: 0, max: 100, interp: 'linear', color: '#ffb347' });
  const voiceTrack = wire.track({ id: 'voice', label: 'Voice + noise', kind: 'analog', unit: 'mA', min: -2, max: 2, interp: 'linear', color: '#ffd27a' });
  const earTrack = wire.track({ id: 'ear', label: 'Friend’s earpiece', kind: 'analog', unit: 'relative', min: -4, max: 4, interp: 'linear', color: '#7ee081' });
  const ringTrack = wire.track({ id: 'ring', label: 'Ringing current', kind: 'analog', unit: 'mA', min: -80, max: 80, interp: 'linear', color: '#6fd3ff' });
  const feeds = { mouth: new WaveFeed(mouthTrack), line: new WaveFeed(lineTrack, 1000), voice: new WaveFeed(voiceTrack, 1000), ear: new WaveFeed(earTrack), ring: new WaveFeed(ringTrack, 1000) };
  const scaleLine = () => {
    const mA = workingCurrent() * 1000;
    lineTrack.def.max = Math.max(5, Math.ceil(mA * 1.7));
    const v = Math.max(0.2, Math.round(mA * 0.05 * 10) / 10);
    voiceTrack.def.min = -v;
    voiceTrack.def.max = v;
  };

  // ---- the Paper lens: one row per thing that happens, one per word said ---------------------------------
  paper.define('The call, step by step', [
    { key: 'what', label: 'What happens', predict: false },
    { key: 'you', label: 'Your receiver', hint: 'on the hook or off' },
    { key: 'friend', label: 'Friend’s receiver', hint: 'on the hook or off' },
    { key: 'loop', label: 'Circuit', hint: 'closed only when both receivers are off the hook' },
    { key: 'mA', label: 'Line mA', hint: 'the steady current, milliamperes' },
    { key: 'ohms', label: 'Transmitter Ω', hint: 'its resistance at rest, or its swing while the word was said', predict: false },
    { key: 'voice', label: 'Voice mA', hint: 'voice current at your friend’s receiver, rms', predict: false },
    { key: 'noise', label: 'Noise mA', hint: 'noise current from the line, rms', predict: false },
    { key: 'snr', label: 'Voice/noise dB', predict: false },
    { key: 'heard', label: 'Friend heard', predict: false },
  ]);
  const row = (what: string, extra: Partial<Record<'ohms' | 'voice' | 'noise' | 'snr' | 'heard', string | number>> = {}) =>
    paper.row({
      what,
      you: you.offHook ? 'off' : 'on',
      friend: friend.offHook ? 'off' : 'on',
      loop: loopClosed() ? 'closed' : 'open',
      mA: loopClosed() ? +(workingCurrent() * 1000).toFixed(1) : 0,
      ohms: extra.ohms ?? you.transmitter.preset.ohms,
      voice: extra.voice ?? '',
      noise: extra.noise ?? '',
      snr: extra.snr ?? '',
      heard: extra.heard ?? '',
    });

  // ---- figures ------------------------------------------------------------------------------------------
  const loopClosed = () => you.talkContact.closed && friend.talkContact.closed;
  function restOhms(): number {
    return battery.ohms + line.ohms + you.receiver.preset.ohms + friend.receiver.preset.ohms;
  }
  function workingCurrent(): number {
    return battery.volts / (restOhms() + you.transmitter.preset.ohms + friend.transmitter.preset.ohms);
  }
  function noiseCurrent(): number {
    return noise.roughRms() / (restOhms() + you.transmitter.preset.ohms + friend.transmitter.preset.ohms);
  }

  // ---- the clock of sound: a block of 80 samples every 10 ms, while anything is live ---------------------------
  let clock: EventHandle | null = null;
  let processed = sampleAt(sim.now);
  const hpVoiceYou = new OnePoleHigh(250);
  const hpVoiceFriend = new OnePoleHigh(250);
  const hpNoise = new OnePoleHigh(250);
  let committedY = you.transmitter.ohms;
  let committedF = friend.transmitter.ohms;
  /** When the microphone last sent sound (it streams in small packets: keep the clock running between them). */
  let micAt: Time | null = null;
  const micLive = () => mic.length > 0 || (micAt !== null && sim.now - micAt < ms(250));
  // an open loop with nothing said into it is static: the clock of sound rests until something moves
  const live = () => loopClosed() || !!you.generator?.turning || talkerYou.busy || talkerFriend.busy || micLive();
  const wake = () => {
    if (clock) return;
    processed = Math.max(processed, sampleAt(sim.now));
    // the traces held still while the clock rested: say so, so they don't ramp across the gap
    const t = sim.now;
    for (const f of Object.values(feeds)) f.put(0, t);
    clock = sim.at((Math.floor(sim.now / BLOCK) + 1) * BLOCK, block, 'the line: 10 ms of sound');
  };
  const block = () => {
    clock = null;
    const end = sampleAt(sim.now);
    const V = battery.volts;
    const rest = restOhms();
    const r0y = you.transmitter.preset.ohms;
    const r0f = friend.transmitter.preset.ohms;
    const I0 = V / (rest + r0y + r0f);
    const closed = loopClosed();
    const gen = you.generator!;
    const ringOhms = gen.preset.ohms + ringLine.ohms + (friend.ringer?.preset.ohms ?? 1000);
    let iSum = 0;
    for (let n = processed; n < end; n++) {
      const pY = talkerYou.pressure(n) + mic.next() * MIC_PASCALS;
      const pF = talkerFriend.pressure(n);
      const rY = you.transmitter.step(pY);
      const rF = friend.transmitter.step(pF);
      const en = noise.next(n);
      let i = 0;
      let vY = 0;
      let vF = 0;
      let iN = 0;
      if (closed) {
        const R = rest + rY + rF;
        i = (V + en) / R;
        vY = V / (rest + rY + r0f) - I0;
        vF = V / (rest + r0y + rF) - I0;
        iN = en / R;
      }
      const ear = friend.receiver.step(i);
      you.receiver.step(i);
      earpiece.write(ear);
      const fy = hpVoiceYou.step(vY);
      const ff = hpVoiceFriend.step(vF);
      const fn = hpNoise.step(iN);
      if (closed) {
        const wy = talkerYou.voicing(n);
        if (wy) addHeard(wy, 'friend', fy, fn);
        const wf = talkerFriend.voicing(n);
        if (wf) addHeard(wf, 'you', ff, fn);
      }
      const iRing = gen.turning ? gen.emfAt(timeOfSample(n)) / ringOhms : 0;
      feeds.mouth.add(pY, n);
      feeds.line.add(i, n);
      feeds.voice.add(closed ? i - I0 : 0, n);
      feeds.ear.add(ear, n);
      feeds.ring.add(iRing, n);
      iSum += i;
    }
    const count = end - processed;
    processed = end;
    // the transmitters' resistance into the solver (only when it moved)
    if (Math.abs(you.transmitter.ohms - committedY) > 0.05) {
      you.transmitter.commit();
      committedY = you.transmitter.ohms;
    }
    if (Math.abs(friend.transmitter.ohms - committedF) > 0.05) {
      friend.transmitter.commit();
      committedF = friend.transmitter.ohms;
    }
    lineCurrent.set(count > 0 ? iSum / count : 0);
    for (const e of talkerYou.finished()) {
      judge(e, 'friend');
      talkerYou.deliver(e);
    }
    for (const e of talkerFriend.finished()) {
      judge(e, 'you');
      talkerFriend.deliver(e);
    }
    if (live()) clock = sim.at(sim.now + BLOCK, block, 'the line: 10 ms of sound');
    else settle();
  };
  /** Everything at rest: the transmitters' diaphragms still, the traces flat. */
  const settle = () => {
    you.transmitter.rest();
    friend.transmitter.rest();
    committedY = you.transmitter.ohms;
    committedF = friend.transmitter.ohms;
    lineCurrent.set(0);
    const t = sim.now;
    for (const f of Object.values(feeds)) f.put(0, t);
  };

  // ---- judging each word: did it go onto the line, and did the listener catch it? ------------------------------
  function judge(e: WordEvent, listener: 'friend' | 'you'): void {
    const len = e.s1 - e.s0;
    const h = e.heard.get(listener);
    e.wentOut = len === 0 ? loopClosed() : !!h && h.n >= len * 0.5;
    const ear = listener === 'friend' ? friend.receiver : you.receiver;
    const listening = listener === 'friend' ? friendState === 'on the line' : you.offHook;
    let caught = false;
    let snr: number | null = null;
    let voiceRms = 0;
    let noiseRms = 0;
    if (e.wentOut && listening) {
      if (len === 0 || !h) caught = true;
      else {
        voiceRms = Math.sqrt(h.voice / h.n);
        noiseRms = Math.sqrt(h.noise / h.n);
        snr = powerDb(h.voice, h.noise);
        caught = ear.audible(voiceRms) && sim.rng.next() < catchChance(snr);
      }
    }
    e.caught = new Map([[listener, caught]]);
    if (listener === 'friend' && e.word.syllables > 0) {
      const tx = you.transmitter;
      const rep: WordReport = {
        t: sim.now,
        text: e.word.text,
        wentOut: e.wentOut,
        caught: e.wentOut && listening ? caught : null,
        snrDb: snr,
        voiceMa: voiceRms * 1000,
        noiseMa: noiseRms * 1000,
        ohmsLow: tx.low,
        ohmsHigh: tx.high,
        repeat: e.repeat,
      };
      heardWords.push(rep);
      if (heardWords.length > 2000) heardWords.splice(0, heardWords.length - 2000);
      row(`you say “${e.word.text}”${e.repeat ? ' (again)' : ''}`, {
        ohms: `${tx.low.toFixed(0)}–${tx.high.toFixed(0)}`,
        voice: e.wentOut ? +rep.voiceMa.toFixed(3) : '',
        noise: e.wentOut ? +rep.noiseMa.toFixed(3) : '',
        snr: snr !== null ? +snr.toFixed(1) : '',
        heard: !e.wentOut ? 'nothing: no circuit' : !listening ? 'no one listening' : caught ? e.word.text : '…',
      });
      const mark = e.wentOut ? (caught ? e.word.text : '…') : '';
      mouthTrack.mark(timeOfSample(e.s0), timeOfSample(Math.max(e.s1, e.s0 + 1)), e.word.text, 1);
      if (mark) earTrack.mark(timeOfSample(e.s0), timeOfSample(Math.max(e.s1, e.s0 + 1)), mark, 1, caught ? undefined : '#ff6b6b');
      tx.resetSpan();
    }
  }

  // ---- your friend ------------------------------------------------------------------------------------------------
  let friendTimer: EventHandle | null = null;
  let patienceTimer: EventHandle | null = null;
  let lastFromYou: Time = sim.now;
  let greeted = false;
  const setFriend = (s: FriendState) => {
    if (s === friendState) return;
    friendState = s;
    friendChanged.emit(s);
  };
  const clearFriendTimer = () => {
    sim.cancel(friendTimer);
    friendTimer = null;
  };
  friend.ringer!.struck.on(() => {
    if (friendState !== 'at home' || friendTimer) return;
    friendTimer = sim.after(
      FRIEND.hears,
      () => {
        setFriend('coming to the phone');
        friendTimer = sim.after(
          FRIEND.walks,
          () => {
            friendTimer = null;
            friendAnswers();
          },
          'your friend reaches the telephone',
        );
      },
      'your friend hears the bell',
    );
  });
  const friendAnswers = () => {
    friend.hook.lift();
    stats.answered++;
    talkedThisCall = false;
    greeted = false;
    setFriend('on the line');
    row('your friend lifts the receiver');
    wake();
    lastFromYou = sim.now;
    talkerFriend.say('Hello?', { tag: 'hello', delay: FRIEND.speaks, onDone: () => (greeted = true) });
    armPatience();
  };
  const armPatience = () => {
    sim.cancel(patienceTimer);
    patienceTimer = sim.after(
      sec(5),
      () => {
        patienceTimer = null;
        if (friendState !== 'on the line') return;
        if (talkerYou.busy || sim.now - lastFromYou < FRIEND.patience) return armPatience();
        talkerFriend.say('Hello? Is anyone there?', { tag: 'hello', onDone: () => friendHangsUp() });
      },
      'your friend listens',
    );
  };
  const friendHangsUp = () => {
    clearFriendTimer();
    sim.cancel(patienceTimer);
    patienceTimer = null;
    if (!friend.offHook) return;
    talkerFriend.stop();
    friend.hook.hang();
    row('your friend hangs up');
    if (talkedThisCall) stats.calls++;
    if (leavesAfterCall && talkedThisCall) {
      setFriend('going out');
      friendTimer = sim.after(
        FRIEND.leaves,
        () => {
          friendTimer = null;
          setFriend('out');
          cfg.friendHome = false;
          changed.emit();
        },
        'your friend goes out',
      );
    } else setFriend(cfg.friendHome ? 'at home' : 'out');
  };
  you.hook.changed.on((off) => {
    row(off ? 'you lift your receiver' : 'you hang up');
    if (off) {
      you.receiver.settle(0);
      wake();
    } else {
      talkerYou.stop();
      if (friendState === 'on the line') {
        clearFriendTimer();
        friendTimer = sim.after(FRIEND.hangsUp, () => friendHangsUp(), 'the line goes dead: your friend hangs up');
      }
    }
    changed.emit();
  });

  // ---- the crank -----------------------------------------------------------------------------------------------------
  let crankFrom: Time | null = null;
  you.generator!.turned.on((on) => {
    if (on) {
      crankFrom = sim.now;
      wake();
      return;
    }
    const dur = crankFrom === null ? 0 : sim.now - crankFrom;
    crankFrom = null;
    if (dur < RING_MIN) return;
    stats.rings++;
    const out = friendState === 'out' || friendState === 'going out';
    if (out) {
      stats.ringsWhileOut++;
      stats.ringSecondsWhileOut += dur / 1e6;
      stats.lastUnansweredAt = sim.now;
    }
    row(`you ring (${(dur / 1e6).toFixed(1)} s): ${friend.ringer!.strikes} strikes of the bell so far`);
  });

  // ---- the message: said word by word, going out only while the circuit is closed -------------------------------------
  let spokenThisVisit = '';
  let caughtThisVisit = '';
  const recordSent = () => {
    const tx = you.transmitter;
    courier.record('send', 'person', 'you', `spoken: “${spokenThisVisit.trim()}”`);
    courier.record('encode', 'machine', 'the carbon transmitter', `${fmtMa(workingCurrent())} rising and falling with your voice (the carbon ${tx.low.toFixed(0)}–${tx.high.toFixed(0)} Ω)`);
    courier.record('carry', 'machine', 'the line', `a continuous wave of current on ${cfg.miles} miles of ${kind.short}`);
  };
  const recordHeard = () => {
    courier.record('deliver', 'machine', 'your friend’s receiver', 'the sound, at your friend’s ear');
    courier.record('decode', 'machine', 'your friend’s receiver', 'the varying current back into sound');
    courier.record('understand', 'person', 'your friend', caughtThisVisit);
  };
  const onMessageWord = (e: WordEvent) => {
    const w = e.word;
    if (e.repeat === 0) {
      if (!e.wentOut) {
        if (w.syllables > 0) stats.wordsIntoDeadLine++;
        return;
      }
      courier.advance(w.chars);
      spokenThisVisit += w.text + w.sep;
      if (w.syllables > 0) stats.messageWords++;
      lastFromYou = sim.now;
      recordSent();
    } else if (!e.wentOut) return;
    const caught = e.caught?.get('friend') ?? false;
    if (caught) {
      courier.receive(w.text + w.sep);
      caughtThisVisit += w.text + w.sep;
      if (w.syllables > 0) stats.messageWordsCaught++;
      recordHeard();
    } else if (e.repeat < 1 && friendState === 'on the line') {
      stats.repeats++;
      talkerFriend.say('What was that?', { tag: 'what' });
      talkerYou.repeat(e, ms(1100));
    } else if (friendState === 'on the line') {
      courier.receive('…' + w.sep);
      caughtThisVisit += '…' + w.sep;
      stats.messageWordsLost++;
      recordHeard();
    }
  };
  const sayChunk = (chunk: string, then?: (u: Utterance) => void): Utterance => {
    const go = () =>
      talkerYou.say(chunk, {
        tag: 'message',
        onStart: (u) => {
          stats.messageStartedAt ??= sim.now;
          // whitespace before the first word: a pause, heard as one
          if (u.lead && loopClosed()) {
            courier.advance(Array.from(u.lead).length);
            spokenThisVisit += u.lead;
            if (friendState === 'on the line') {
              courier.receive(u.lead);
              caughtThisVisit += u.lead;
            }
          }
        },
        onWord: onMessageWord,
        onDone: (u) => {
          stats.messageEndedAt = sim.now;
          if (spokenThisVisit) talkedThisCall = true;
          // the whole message heard: your friend answers at once, on the same wire
          if (courier.allSent && friendState === 'on the line' && caughtThisVisit) {
            talkerFriend.say(REPLY, {
              tag: 'reply',
              delay: ms(700),
              onDone: () => courier.record('reply', 'person', 'your friend', REPLY, 'said back at once, on the same wire; nothing keeps it'),
            });
          }
          then?.(u);
        },
      });
    if (!you.offHook) {
      you.hook.lift();
      const u = go();
      return u;
    }
    return go();
  };

  // ---- the auto-caller: lift, ring, wait for an answer, say it, say goodbye, hang up ---------------------------------------
  let autoTimers: EventHandle[] = [];
  let autoRunning = false;
  const later = (dt: Time, fn: () => void, label: string) => {
    const h = sim.after(dt, () => {
      autoTimers = autoTimers.filter((x) => x !== h);
      if (autoRunning) fn();
    }, label);
    autoTimers.push(h);
  };
  const stopAuto = () => {
    autoRunning = false;
    for (const h of autoTimers) sim.cancel(h);
    autoTimers = [];
    if (you.generator!.turning) you.generator!.turn(false);
  };
  const auto = (chunk: string, last: boolean) => {
    stopAuto();
    autoRunning = true;
    let rings = 0;
    const speak = () => {
      talkerYou.stop();
      sayChunk(chunk, () => {
        if (!autoRunning) return;
        if (last && friendState === 'on the line') {
          // wait for the reply, then goodbye
          const wait = () => {
            if (talkerFriend.busy) return later(ms(300), wait, 'you listen to your friend');
            talkerYou.say('Goodbye.', { tag: 'goodbye', delay: ms(400), onDone: () => later(ms(600), finish, 'you hang up') });
          };
          later(ms(900), wait, 'you listen to your friend');
        } else later(sec(1), finish, 'you hang up');
      });
    };
    const finish = () => {
      you.hook.hang();
      autoRunning = false;
    };
    const ready = () => friendState === 'on the line' && greeted && !talkerFriend.busy;
    const waitForHello = () => {
      if (ready()) return speak();
      if (friendState === 'coming to the phone' || friendState === 'on the line') return later(ms(250), waitForHello, 'you wait for your friend');
      if (rings >= RINGS_BEFORE_GIVING_UP) return later(ms(500), finish, 'no answer: you hang up');
      ring();
    };
    const ring = () => {
      rings++;
      you.generator!.turn(true);
      later(RING_ON, () => {
        you.generator!.turn(false);
        later(friendState === 'at home' ? ms(300) : RING_OFF, waitForHello, 'you wait for an answer');
      }, 'you stop cranking');
    };
    if (!you.offHook) you.hook.lift();
    later(ms(400), () => (ready() ? speak() : friendState === 'on the line' ? waitForHello() : ring()), 'you put the receiver to your ear');
  };

  const carry = (opts?: { maxChars?: number }) => {
    const rest = Array.from(courier.remaining());
    if (!rest.length) return;
    const n = Math.min(opts?.maxChars ?? Infinity, rest.length);
    auto(rest.slice(0, n).join(''), n >= rest.length);
  };
  const adapter = buildAdapter(carry);

  // ---- settings ------------------------------------------------------------------------------------------------------
  const configure = (patch: Partial<B1Config>) => {
    const before = { ...cfg };
    Object.assign(cfg, patch);
    clampConfig(cfg);
    kind = LINE_KINDS[cfg.line];
    if (cfg.miles !== before.miles || cfg.line !== before.line) {
      line.setOhms(lineOhms());
      ringLine.setOhms(lineOhms());
      noise.miles = cfg.miles;
      noise.kind = kind;
    }
    if (cfg.cells !== before.cells) battery.setCells(cfg.cells);
    if (cfg.rate !== before.rate) talkerYou.rate = talkerFriend.rate = cfg.rate;
    if (cfg.friendHome !== before.friendHome) {
      if (!cfg.friendHome && friendState !== 'out') {
        if (friend.offHook) friendHangsUp();
        clearFriendTimer();
        setFriend('out');
      } else if (cfg.friendHome && friendState === 'out') setFriend('at home');
    }
    scaleLine();
    changed.emit();
  };
  scaleLine();

  const state = (): Record<string, unknown> => ({
    'your receiver': you.offHook ? 'off the hook' : 'on the hook',
    'your friend': friendState,
    'friend’s receiver': friend.offHook ? 'off the hook' : 'on the hook',
    circuit: loopClosed() ? 'closed' : 'open',
    line: `${cfg.miles} miles, ${kind.short}`,
    'line resistance (Ω)': Math.round(line.ohms),
    battery: `${cfg.cells} Leclanché cells, ${battery.volts.toFixed(1)} V`,
    'line current (mA)': +(lineCurrent.value * 1000).toFixed(2),
    'working current (mA)': +(workingCurrent() * 1000).toFixed(1),
    rings: stats.rings,
    'words said': stats.messageWords,
    'words heard': stats.messageWordsCaught,
    'words lost': stats.messageWordsLost,
    'said into a dead line': stats.wordsIntoDeadLine,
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
    get kind() {
      return kind;
    },
    loop,
    ringing,
    battery,
    line,
    ringLine,
    you,
    friend,
    talkerYou,
    talkerFriend,
    get friendState() {
      return friendState;
    },
    friendChanged,
    stats,
    heardWords,
    lineCurrent,
    earpiece,
    pushMic(samples) {
      mic.push(samples);
      micAt = sim.now;
      if (mic.length) wake();
    },
    get micBacklog() {
      return mic.length;
    },
    get loopClosed() {
      return loopClosed();
    },
    lift() {
      stopAuto();
      you.hook.lift();
    },
    hang() {
      stopAuto();
      you.hook.hang();
    },
    toggleHook() {
      stopAuto();
      you.hook.set(!you.offHook);
    },
    crank(on) {
      if (autoRunning) stopAuto();
      you.generator!.turn(on);
    },
    sayMessage() {
      stopAuto();
      const rest = courier.remaining();
      if (!rest) return;
      talkerYou.stop();
      sayChunk(rest);
    },
    testVoice() {
      if (!you.offHook) you.hook.lift();
      talkerYou.say(TEST_PHRASE, { tag: 'test' });
      wake();
    },
    callAndTell: () => carry(),
    stopAuto,
    get autoRunning() {
      return autoRunning;
    },
    get leavesAfterCall() {
      return leavesAfterCall;
    },
    set leavesAfterCall(v: boolean) {
      leavesAfterCall = v;
    },
    workingCurrent,
    noiseCurrent,
    state,
    dispose() {
      stopAuto();
      sim.cancel(clock);
      sim.cancel(friendTimer);
      sim.cancel(patienceTimer);
      talkerYou.dispose();
      talkerFriend.dispose();
      you.dispose();
      friend.dispose();
      changed.clear();
      friendChanged.clear();
    },
  };
}

function clampConfig(c: B1Config): void {
  c.miles = Math.min(LIMITS.miles[1], Math.max(LIMITS.miles[0], Math.round(c.miles * 10) / 10));
  c.cells = Math.min(LIMITS.cells[1], Math.max(LIMITS.cells[0], Math.round(c.cells)));
  c.rate = Math.min(LIMITS.rate[1], Math.max(LIMITS.rate[0], c.rate));
  if (!(c.line in LINE_KINDS)) c.line = DEFAULTS.line;
}

/** The words of a text a person would say (for missions and walls). */
export { spokenWords };
