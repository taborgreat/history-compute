/**
 * B3 · the Strowger exchange and the rotary dial: the headless machine.
 *
 *   exchange.ts  the circuits for each version (push buttons; the dial and a
 *                connector; banks of selectors)
 *   voice.ts     the message as a voice, word by word
 *   model.ts     your hands and your friend's (lift, dial, tap the hook, press
 *                the buttons, crank, speak, answer), the auto-caller, the
 *                Paper and Wire lenses, and the shared message
 *
 * Nothing here moves a switch directly: hands open and close contacts, and the
 * circuits, relays and magnets do the rest.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter, type Unsub } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { boolSignal, type Signal } from '../../core/signal';
import { formatDuration, formatTimeOfDay, ms, sec, type Time } from '../../core/time';
import type { ConnectorRelaySet } from '../../parts/selector/circuits';
import { StrowgerSwitch, type SelectorStep } from '../../parts/selector/model';
import { BUSY_LINE, FRIEND, PACE, pulsesFor, type B3Version, type CallPhase } from './common';
import { buildExchange, type Exchange } from './exchange';
import { carryWords, decodeVoice, encodeVoice, Speaker } from './voice';

/** A digit as it left your telephone: by the dial, by taps on the hook, or by a push button. */
export interface SentDigit {
  id: number;
  /** The digit meant (null for taps on the hook made one at a time by hand). */
  digit: number | null;
  by: 'dial' | 'hook' | 'buttons';
  /** Breaks sent so far. */
  pulses: number;
  t0: Time;
  t1: Time;
  /** It began while the switch was still holding the train before it: the two ran together. */
  merged: boolean;
  /** v1: the push button pressed. */
  key?: 'tens' | 'units' | 'release';
}

/** A train of steps as a switch counted it (between its series relay pulling up and falling back). */
export interface TrainRecord {
  switch: string;
  motion: 'vertical' | 'rotary';
  steps: number;
  t0: Time;
  t1: Time | null;
  /** The digits you sent whose pulses went into it. */
  sent: number[];
}

export interface CallStats {
  /** When you lifted the receiver for this call, when the switch reached your friend, when they answered, when you hung up. */
  liftedAt: Time | null;
  throughAt: Time | null;
  answeredAt: Time | null;
  hungUpAt: Time | null;
  /** How long the switches were held off normal, and how long they were moving, µs. */
  heldFor: Time;
  movingFor: Time;
  wordsSaid: number;
  talkingFor: Time;
  /** Every switch stroke this run, up and round. */
  strokes: number;
}

export interface ExchangeModel extends StationModel {
  readonly version: B3Version;
  readonly ex: Exchange;
  /** Your friend's number as dialled. */
  readonly friendNumber: string;
  readonly phase: CallPhase;
  readonly changed: Emitter<void>;
  readonly you: Speaker;
  readonly friendVoice: Speaker;
  readonly sentDigits: SentDigit[];
  readonly trains: TrainRecord[];
  /** Digits that ran into the digit before them. */
  readonly merges: number;
  /** The switch reached your friend's line (and rang it) at least once. */
  readonly reachedFriend: boolean;
  /** Lift the receiver, or hang it up. */
  lift(): void;
  hang(): void;
  toggleReceiver(): void;
  /** Your finger on the hook with the receiver off: down breaks the line (a tap). */
  pressHook(down: boolean): void;
  /** Tap a number on the hook: each digit as that many taps, about nine a second, with `pauseUs` between digits. */
  tapNumber(number: string, pauseUs?: Time): void;
  /** A finger in a hole: winds the dial and lets go (waits if the plate is still running home). */
  dialDigit(d: number): void;
  dialNumber(n: string): void;
  /** v1: a push button down or up; or pressed n times at a person's pace. */
  key(k: 'tens' | 'units' | 'release', down: boolean): void;
  press(k: 'tens' | 'units' | 'release', times?: number): void;
  /** v1: turn the magneto's crank (ringing whatever line the wiper rests on). */
  crank(on: boolean): void;
  /** Say the rest of the message (or the next `maxChars` characters) if your friend is on the line. */
  speakMessage(opts?: { maxChars?: number }): void;
  /** The whole call, as a person makes it: lift, dial (or press the buttons and ring), wait, speak. */
  callFriend(opts?: { maxChars?: number; hangUpAfter?: boolean }): void;
  readonly calling: boolean;
  /** The connector your call is on now (v2, v3), if any. */
  yourConnector(): ConnectorRelaySet | null;
  stats(): CallStats;
  clock(t?: Time): string;
}

/** As at B1 (the telephone): the transmitter encodes, you send by speaking, the receiver decodes. */
const DOES: Record<Step, Doer> = {
  write: 'none', // nothing is written: you say it
  encode: 'machine', // your carbon transmitter turns the sound into a varying current
  send: 'person', // you speak into the mouthpiece
  carry: 'machine', // the line, through the switches' wipers
  route: 'machine', // the dial's pulses step the switches to the line: no operator
  hold: 'none', // nothing keeps it anywhere
  deliver: 'machine', // the receiver puts the sound at your friend's ear
  decode: 'machine', // the receiver turns the current back into sound
  understand: 'person', // your friend, by ear
  reply: 'person', // they can answer at once, on the same circuit
};

const DATES: Record<B3Version, string> = {
  v1: 'La Porte, Indiana · 1892',
  v2: 'A town exchange · about 1910',
  v3: 'A city exchange · about 1910',
};

export function createExchangeModel(ctx: ModelContext): ExchangeModel {
  const { sim, courier, wire, paper } = ctx;
  const version = ((ctx.version as B3Version | null) ?? 'v2') as B3Version;
  if (sim.clockStart === null) sim.clockStart = 19.5;
  if (sim.dateStart === null) sim.dateStart = DATES[version];
  const ex = buildExchange(sim, version);
  const changed = new Emitter<void>();
  const offs: Unsub[] = [];
  const timers = new Set<EventHandle>();
  const later = (dt: Time, fn: () => void, label: string) => {
    const h = sim.after(
      dt,
      () => {
        timers.delete(h);
        fn();
      },
      label,
    );
    timers.add(h);
    return h;
  };
  const friendNumber = FRIEND[version];
  const friendLocal = friendNumber.slice(-2);
  const you = ex.you;
  const friend = ex.friend;

  // ---- whose switch is taking the pulses, and the call's state ------------------------------------------------
  const yourConnector = (): ConnectorRelaySet | null => {
    if (version === 'v2') return ex.connectors[0];
    if (version !== 'v3' || !ex.first) return null;
    const gs = ex.first;
    if (gs.H.side !== 'front') return null;
    const w = gs.sw.wipers();
    return w && w.level === 2 ? (ex.connectors[w.contact - 1] ?? null) : null;
  };
  /** The switch the next pulse will reach, and its series relays. */
  const receiving = (): { sw: StrowgerSwitch; C: { side: string } | null; D: { side: string } | null; name: string } | null => {
    if (version === 'v1') return { sw: ex.direct!, C: null, D: null, name: 'your switch' };
    const c = yourConnector();
    if (c) return { sw: c.sw, C: c.C, D: c.D, name: c.name };
    if (ex.first) return { sw: ex.first.sw, C: ex.first.C, D: null, name: ex.first.name };
    return null;
  };
  const onFriend = (): boolean => {
    if (version === 'v1') {
      const w = ex.direct!.wipers();
      return !!w && StrowgerSwitch.digits(w.level, w.contact) === friendLocal;
    }
    const c = yourConnector();
    return !!c && c.through.value && c.line === friendLocal;
  };
  let tapping = false;
  const phase = (): CallPhase => {
    if (!you.offHook) return 'on hook';
    if (version === 'v1') {
      const d = ex.direct!;
      const on = onFriend();
      if (on && friend.offHook) return 'talking';
      if (you.generator?.turning) return 'ringing';
      if (!d.normal) return on ? 'waiting' : 'dialling';
      return 'off hook';
    }
    const gs = ex.first;
    if (gs?.allBusy.value) return 'busy';
    const c = yourConnector();
    if (c) {
      if (c.busyTone.value) return 'busy';
      if (c.through.value) return c.line === friendLocal && friend.offHook && ex.friendLine!.F.side === 'front' ? 'talking' : 'ringing';
      return 'dialling';
    }
    if (gs && !gs.sw.normal) return gs.C.side === 'front' || gs.sw.level === 0 ? 'dialling' : 'hunting';
    if (ex.dial?.busy || tapping) return 'dialling';
    return 'off hook';
  };
  const canHear = () => phase() === 'talking';

  // ---- your line on the Wire lens (v2, v3: the loop; v1 has a wire for each button, below) ----------------------------
  wire.span = sec(4);
  const line = version === 'v1' ? null : wire.track({ id: 'line', label: 'Your line', kind: 'digital', high: 'made', low: 'broken', color: '#ffb347' });
  if (line) offs.push(line.bind(ex.lineMade));

  // ---- the people: you and your friend, speaking ----------------------------------------------------------------
  const yourVoice = new Speaker(sim, 'you', canHear);
  const friendVoice = new Speaker(sim, 'your friend', canHear);
  const routeWho = () =>
    version === 'v1'
      ? { who: 'the Strowger switch, stepped by your push buttons', form: `tens button ×${pulsesFor(+friendLocal[0])}, units ×${pulsesFor(+friendLocal[1])}: level ${pulsesFor(+friendLocal[0])}, contact ${pulsesFor(+friendLocal[1])}` }
      : version === 'v2'
        ? { who: 'the connector, stepped by the dial’s pulses', form: `dialled ${friendNumber}: level ${pulsesFor(+friendLocal[0])}, contact ${pulsesFor(+friendLocal[1])}` }
        : { who: 'the first selector and a connector, stepped by the dial’s pulses', form: `dialled ${friendNumber}: level 2, a free trunk, then level ${pulsesFor(+friendLocal[0])}, contact ${pulsesFor(+friendLocal[1])}` };
  offs.push(carryWords(courier, yourVoice, { route: routeWho }));

  // ---- your friend: hears the bell, comes to the telephone, answers; hangs up when the line goes dead -------------------
  let answering: EventHandle | null = null;
  let answeredAt: Time | null = null;
  let throughAt: Time | null = null;
  /** The switches your calls have used (for the wall's numbers). */
  const used = new Set<StrowgerSwitch>();
  const friendAnswer = () => {
    if (answering || friend.offHook) return;
    const span = PACE.answerMax - PACE.answerMin;
    const delay = PACE.answerMin + Math.round(sim.rng.next() * span);
    answering = later(
      delay,
      () => {
        answering = null;
        friend.hook.lift();
        changed.emit();
        later(ms(500), () => canHear() && friendVoice.say('Hello?'), 'your friend says hello');
      },
      'your friend lifts the receiver',
    );
  };
  if (friend.ringer) offs.push(friend.ringer.struck.on(() => friendAnswer()));
  let lastTalking = false;
  let friendHangingUp = false;
  const watchCall = () => {
    const talking = phase() === 'talking';
    if (talking && !lastTalking) {
      answeredAt = sim.now;
      courier.record('route', 'machine', routeWho().who, routeWho().form);
    }
    lastTalking = talking;
    // the line has gone dead under your friend: they hang up
    if (friend.offHook && !onFriend() && !friendHangingUp) {
      friendHangingUp = true;
      later(
        sec(1),
        () => {
          friendHangingUp = false;
          if (!onFriend()) friend.hook.hang();
        },
        'your friend hangs up',
      );
    }
  };

  // ---- the digits you send, and the trains the switches count ------------------------------------------------------------
  const sentDigits: SentDigit[] = [];
  const trains: TrainRecord[] = [];
  let merges = 0;
  let current: SentDigit | null = null;
  let nextId = 1;
  let lastBreakEnd: Time | null = null;
  let reachedFriend = false;
  const startDigit = (digit: number | null, by: SentDigit['by']): SentDigit => {
    const r = receiving();
    // a new digit that begins while the switch still holds the last train (its series relay up) runs into it
    const held = !!r && ((r.C?.side === 'front' && !r.sw.wipers()) || r.D?.side === 'front');
    const d: SentDigit = { id: nextId++, digit, by, pulses: 0, t0: sim.now, t1: sim.now, merged: held && sentDigits.length > 0 };
    if (d.merged) merges++;
    // the pause before it, on the Wire lens
    if (lastBreakEnd !== null && line) line.mark(lastBreakEnd, sim.now, `pause ${formatDuration(sim.now - lastBreakEnd)}${d.merged ? ' — too short!' : ''}`, 2, d.merged ? '#ff5a5a' : undefined);
    sentDigits.push(d);
    if (sentDigits.length > 200) sentDigits.splice(0, sentDigits.length - 200);
    current = d;
    changed.emit();
    return d;
  };
  const endDigit = () => {
    if (!current) return;
    const d = current;
    current = null;
    if (line && d.pulses > 0) line.mark(d.t0, d.t1, d.digit === null ? `${d.pulses} taps` : `${d.digit}`, 1, d.merged ? '#ff5a5a' : undefined);
  };

  // the dial's breaks
  if (ex.dial) {
    const dial = ex.dial;
    let dialDigitNow: SentDigit | null = null;
    offs.push(
      dial.contact.on((c) => {
        if (c.value) return;
        if (!dialDigitNow) dialDigitNow = startDigit(dial.digit, 'dial');
        dialDigitNow.pulses++;
      }),
      dial.pulse.on((p) => {
        if (dialDigitNow) dialDigitNow.t1 = p.t1;
        lastBreakEnd = p.t1;
        line?.mark(p.t0, p.t1, `${p.n}`, 0);
      }),
      dial.finished.on(() => {
        if (dialDigitNow && current === dialDigitNow) endDigit();
        dialDigitNow = null;
      }),
    );
  }

  // ---- your hands ----------------------------------------------------------------------------------------------------------
  let liftedAt: Time | null = null;
  let hungUpAt: Time | null = null;
  const lift = () => {
    if (you.offHook) return;
    you.hook.lift();
    liftedAt = sim.now;
    hungUpAt = null;
    throughAt = null;
    answeredAt = null;
    changed.emit();
  };
  const hang = () => {
    if (!you.offHook) return;
    yourVoice.stop();
    you.hook.hang();
    hungUpAt = sim.now;
    endDigit();
    changed.emit();
  };
  // taps on the hook
  let manualTapEnd: Time | null = null;
  const pressHook = (down: boolean) => {
    if (!ex.hookFinger || !you.offHook) return;
    if (down) {
      // a new group of taps by hand starts after a clear pause
      if (!current || current.by !== 'hook' || (manualTapEnd !== null && sim.now - manualTapEnd > ms(400))) {
        endDigit();
        startDigit(null, 'hook');
      }
      current!.pulses++;
      ex.hookFinger.set(false);
      line?.mark(sim.now, sim.now + PACE.tapBreak, `${current!.pulses}`, 0);
    } else {
      ex.hookFinger.set(true);
      manualTapEnd = lastBreakEnd = sim.now;
      if (current) current.t1 = sim.now;
    }
    changed.emit();
  };
  let tapQueue: EventHandle[] = [];
  const tapNumber = (number: string, pauseUs: Time = ms(600)) => {
    if (!ex.hookFinger || !you.offHook || tapping) return;
    const digits = Array.from(number).filter((c) => c >= '0' && c <= '9').map(Number);
    if (!digits.length) return;
    tapping = true;
    let t = 0;
    for (const [i, d] of digits.entries()) {
      if (i > 0) t += pauseUs;
      const n = pulsesFor(d);
      const startAt = t;
      tapQueue.push(
        later(
          startAt,
          () => {
            endDigit();
            startDigit(d, 'hook');
          },
          `your finger taps ${d}`,
        ),
      );
      for (let k = 0; k < n; k++) {
        const b = t;
        tapQueue.push(
          later(
            b,
            () => {
              if (!current) return;
              current.pulses++;
              ex.hookFinger!.set(false);
              line?.mark(sim.now, sim.now + PACE.tapBreak, `${current.pulses}`, 0);
            },
            'a tap: the hook goes down',
          ),
        );
        tapQueue.push(
          later(
            b + PACE.tapBreak,
            () => {
              ex.hookFinger!.set(true);
              lastBreakEnd = sim.now;
              if (current) current.t1 = sim.now;
            },
            'the hook comes up',
          ),
        );
        t += PACE.tapBreak + (k < n - 1 ? PACE.tapMake : 0);
      }
    }
    tapQueue.push(
      later(
        t + ms(10),
        () => {
          endDigit();
          tapping = false;
          tapQueue = [];
          changed.emit();
        },
        'the last tap',
      ),
    );
    changed.emit();
  };
  // the dial: a finger waits in the next hole if the plate is still running home
  const pendingDigits: number[] = [];
  const dialDigit = (d: number) => {
    const dial = ex.dial;
    if (!dial || !Number.isInteger(d) || d < 0 || d > 9) return;
    if (dial.state === 'rest' && !pendingDigits.length) dial.pull(d);
    else pendingDigits.push(d);
  };
  if (ex.dial) offs.push(ex.dial.finished.on(() => pendingDigits.length && later(0, () => ex.dial!.pull(pendingDigits.shift()!), 'your finger was waiting in the next hole')));
  const dialNumber = (n: string) => ex.dial?.dialNumber(n);
  // v1: the push buttons
  const keyCount: Record<'tens' | 'units' | 'release', number> = { tens: 0, units: 0, release: 0 };
  let lastKey: 'tens' | 'units' | 'release' | null = null;
  const key = (k: 'tens' | 'units' | 'release', down: boolean) => {
    const keys = ex.keys;
    if (!keys) return;
    if (down) {
      if (lastKey !== k) {
        endDigit();
        startDigit(null, 'buttons').key = k;
        keyCount[k] = 0;
      }
      lastKey = k;
      keyCount[k]++;
      if (current) current.pulses++;
    } else lastBreakEnd = sim.now;
    keys[k].set(down);
    changed.emit();
  };
  const press = (k: 'tens' | 'units' | 'release', times = 1) => {
    let t = 0;
    for (let i = 0; i < times; i++) {
      later(t, () => key(k, true), `you press the ${k} button`);
      later(t + PACE.keyDown, () => key(k, false), `you let go of the ${k} button`);
      t += PACE.keyDown + PACE.keyUp;
    }
  };
  const crank = (on: boolean) => {
    you.generator?.turn(on);
    changed.emit();
  };

  // ---- speaking ------------------------------------------------------------------------------------------------------------
  const speakMessage = (opts: { maxChars?: number } = {}) => {
    if (phase() !== 'talking' || yourVoice.speaking) return;
    const rest = Array.from(courier.remaining());
    if (!rest.length) return;
    const n = Math.min(opts.maxChars ?? Infinity, rest.length);
    yourVoice.say(rest.slice(0, n).join(''));
    changed.emit();
  };

  // ---- the auto-caller: you, making the call as people did --------------------------------------------------------------------
  let auto: { maxChars?: number; hangUpAfter: boolean; stage: string; since: Time; tries: number; spoke: boolean } | null = null;
  let autoTick: (() => void) | null = null;
  const stopAuto = () => {
    autoTick?.();
    autoTick = null;
    auto = null;
  };
  const autoStep = () => {
    const a = auto;
    if (!a) return;
    const p = phase();
    const go = (stage: string) => {
      a.stage = stage;
      a.since = sim.now;
    };
    const waited = sim.now - a.since;
    switch (a.stage) {
      case 'start':
        if (p === 'talking') return go('speak');
        if (!you.offHook) {
          // a switch still standing from an earlier call (v1: the release button not pressed) is sent home first
          if (version === 'v1' && !ex.direct!.normal) {
            press('release');
            return go('releasing');
          }
          lift();
          return go('lifted');
        }
        // off hook already: a fresh line goes straight to dialling; anything else, hang up and start again
        if (p === 'off hook' && (version !== 'v1' || ex.direct!.normal)) return go('lifted');
        hang();
        return go('hung');
      case 'releasing':
        if (waited > ms(700)) go('start');
        return;
      case 'hung':
        if (waited > sec(1)) go('start');
        return;
      case 'lifted':
        if (waited < PACE.beforeDialling) return;
        if (version === 'v1') {
          const t = pulsesFor(+friendLocal[0]);
          const u = pulsesFor(+friendLocal[1]);
          press('tens', t);
          later((PACE.keyDown + PACE.keyUp) * t + PACE.keyBetween, () => press('units', u), 'you go on to the units button');
        } else dialNumber(friendNumber);
        return go('dialling');
      case 'dialling':
        if (p === 'busy') return go('busy');
        if (version === 'v1') {
          if (onFriend() && !tapping) {
            crank(true);
            return go('cranking');
          }
          return;
        }
        if (p === 'ringing') return go('ringing');
        if (p === 'talking') return go('answered');
        if (waited > sec(30)) return go('busy');
        return;
      case 'cranking':
        if (waited >= PACE.crank) {
          crank(false);
          go('ringing');
        }
        return;
      case 'ringing':
        if (p === 'talking') return go('answered');
        if (p === 'busy') return go('busy');
        if (waited > PACE.giveUp) {
          if (version === 'v1') {
            crank(true);
            return go('cranking');
          }
          return go('busy');
        }
        return;
      case 'answered':
        if (waited >= PACE.afterHello && !friendVoice.speaking) {
          speakMessage({ maxChars: a.maxChars });
          a.spoke = true;
          go('speak');
        }
        return;
      case 'speak':
        if (p !== 'talking') return go('start');
        if (!a.spoke) {
          speakMessage({ maxChars: a.maxChars });
          a.spoke = true;
          return;
        }
        if (yourVoice.speaking) return;
        if (a.hangUpAfter && courier.allSent) return go('goodbye');
        stopAuto();
        return;
      case 'goodbye':
        if (waited < PACE.beforeHangUp) return;
        hang();
        if (version === 'v1') press('release');
        stopAuto();
        changed.emit();
        return;
      case 'busy':
        if (waited < PACE.busyHangUp) return;
        hang();
        if (version === 'v1') press('release');
        a.tries++;
        if (a.tries >= 4) return stopAuto();
        return go('retry');
      case 'retry':
        if (waited > sec(15)) go('start');
        return;
    }
  };
  const callFriend = (opts: { maxChars?: number; hangUpAfter?: boolean } = {}) => {
    if (courier.allSent && !opts.maxChars) return;
    if (auto) {
      auto.maxChars = opts.maxChars;
      auto.hangUpAfter = opts.hangUpAfter ?? auto.hangUpAfter;
      return;
    }
    auto = { maxChars: opts.maxChars, hangUpAfter: opts.hangUpAfter ?? true, stage: 'start', since: sim.now, tries: 0, spoke: false };
    autoTick = sim.every(ms(50), autoStep, 'you, making the call', 0);
  };

  // ---- the Wire lens ------------------------------------------------------------------------------------------------------------
  if (version === 'v1') {
    const w = ex.wires!;
    const keyTrack = (id: string, label: string, f: () => number) => {
      const t = wire.track({ id, label, kind: 'digital', high: 'pressed', low: 'open', color: '#ffb347' });
      t.push(false);
      offs.push(ex.loop.solved.on(() => t.push(Math.abs(f()) > 0.05)));
      return t;
    };
    keyTrack('tens', 'Tens wire (vertical magnet)', w.tens);
    keyTrack('units', 'Units wire (rotary magnet)', w.units);
    keyTrack('release', 'Release wire', w.release);
  }
  const relayTrack = (id: string, label: string, sig: Signal<boolean>, color: string) => {
    const t = wire.track({ id, label, kind: 'digital', high: 'up', low: 'back', color });
    offs.push(t.bind(sig));
    return t;
  };
  if (ex.first) {
    relayTrack('gsC', 'First selector: series relay C', ex.first.C.operated, '#6fd3ff');
    const hunt = wire.track({ id: 'hunt', label: 'First selector: rotary magnet (hunting)', kind: 'digital', high: 'step', low: '', color: '#c9a2ff' });
    offs.push(hunt.bind(ex.first.sw.rotary.magnet.operated));
    relayTrack('gsH', 'First selector: switching relay H', ex.first.H.operated, '#7ee081');
  }
  const mainConnector = version === 'v2' ? ex.connectors[0] : null;
  if (ex.connectors.length) {
    const tag = version === 'v3' ? 'Connector: ' : '';
    // the connectors held by other callers never pulse, so the OR of every connector's relay is your connector's
    const anyUp = (pick: (c: ConnectorRelaySet) => Signal<boolean>, name: string) => {
      const sig = boolSignal(sim, name, false);
      const set = () => sig.set(ex.connectors.some((c) => pick(c).value));
      for (const c of ex.connectors) offs.push(pick(c).on(set));
      return sig;
    };
    relayTrack('C', `${tag}series relay C (vertical train)`, anyUp((c) => c.C.operated, 'connector C'), '#6fd3ff');
    relayTrack('D', `${tag}rotary series relay D (rotary train)`, anyUp((c) => c.D.operated, 'connector D'), '#9d7bff');
    if (mainConnector) {
      const vm = wire.track({ id: 'vm', label: 'Vertical magnet', kind: 'digital', high: 'step', low: '', color: '#ffb347' });
      offs.push(vm.bind(mainConnector.sw.vertical.magnet.operated));
      const rm = wire.track({ id: 'rm', label: 'Rotary magnet', kind: 'digital', high: 'step', low: '', color: '#ffb347' });
      offs.push(rm.bind(mainConnector.sw.rotary.magnet.operated));
    }
  }
  if (ex.friendLine) {
    const ring = wire.track({ id: 'ring', label: 'Ringing your friend', kind: 'digital', high: 'ringing', low: '', color: '#7ee081' });
    offs.push(ring.bind(ex.friendLine.machine.ringing));
  } else if (you.generator) {
    const ring = wire.track({ id: 'ring', label: 'Your magneto (ringing)', kind: 'digital', high: 'ringing', low: '', color: '#7ee081' });
    ring.push(false);
    offs.push(you.generator.turned.on((on) => ring.push(on)));
  }
  const talk = wire.track({ id: 'talk', label: 'Talking', kind: 'digital', high: 'voice', low: '', color: '#e9dfb9' });
  talk.push(false);
  offs.push(
    yourVoice.word.on((w) => {
      talk.push(true, w.t0);
      talk.push(false, w.t1);
      talk.mark(w.t0, w.t1, w.text.trim(), 1);
    }),
  );

  // the trains each switch counted, marked under its series relay
  const trainOpen = new Map<string, TrainRecord>();
  const watchTrain = (name: string, motion: 'vertical' | 'rotary', sig: Signal<boolean>, sw: StrowgerSwitch, trackId: string) => {
    offs.push(
      sig.on((c) => {
        const key = `${name}:${motion}`;
        if (c.value) {
          const tr: TrainRecord = { switch: name, motion, steps: 0, t0: c.t, t1: null, sent: [] };
          trains.push(tr);
          if (trains.length > 200) trains.splice(0, trains.length - 200);
          trainOpen.set(key, tr);
        } else {
          const tr = trainOpen.get(key);
          if (!tr) return;
          trainOpen.delete(key);
          tr.t1 = c.t;
          const t = wire.tracks.find((x) => x.def.id === trackId);
          t?.mark(tr.t0, c.t, `${tr.steps} ${motion === 'vertical' ? `up: level ${sw.level}` : `round: contact ${sw.position}`}${tr.sent.length > 1 ? ' (two digits run together)' : ''}`, 1, tr.sent.length > 1 ? '#ff5a5a' : undefined);
          changed.emit();
        }
      }),
    );
    offs.push(
      sw.stepped.on((s) => {
        if (s.motion !== motion) return;
        const tr = trainOpen.get(`${name}:${motion}`);
        if (!tr) return;
        if (s.moved) tr.steps++;
        const id = current?.id ?? sentDigits[sentDigits.length - 1]?.id;
        if (id !== undefined && !tr.sent.includes(id)) tr.sent.push(id);
      }),
    );
  };
  if (ex.first) watchTrain(ex.first.name, 'vertical', ex.first.C.operated, ex.first.sw, 'gsC');
  for (const c of ex.connectors) {
    watchTrain(c.name, 'vertical', c.C.operated, c.sw, 'C');
    watchTrain(c.name, 'rotary', c.D.operated, c.sw, 'D');
  }

  // ---- the Paper lens: one row per pulse --------------------------------------------------------------------------------------------
  paper.define(version === 'v1' ? 'Button presses' : 'Dial pulses', [
    { key: 'digit', label: version === 'v1' ? 'Button' : 'Digit', hint: version === 'v1' ? 'the push button pressed' : 'the digit leaving your telephone (dial or hook)' },
    { key: 'pulse', label: version === 'v1' ? 'Press' : 'Pulse', hint: 'which pulse of that digit (a break in the line)' },
    { key: 'switch', label: 'Switch', hint: 'the switch the pulse reached', predict: false },
    { key: 'magnet', label: 'Magnet', hint: 'which magnet stepped the shaft' },
    { key: 'level', label: 'Level', hint: 'the shaft’s level after the step (0 at normal)' },
    { key: 'pos', label: 'Position', hint: 'the wipers’ rotary step after the step (0: clear of the bank)' },
    ...(version === 'v1' ? [] : [{ key: 'series', label: 'Series relay', hint: 'C for the vertical train, D for the rotary: up through a train, back in the pause' }]),
    { key: 'note', label: 'Note', predict: false },
  ]);
  const stepRow = (name: string, sw: StrowgerSwitch, s: SelectorStep, series: () => string, hunting: () => boolean) => {
    const hunt = hunting();
    const d = current ?? sentDigits[sentDigits.length - 1] ?? null;
    let note = '';
    if (!s.moved) note = s.motion === 'vertical' ? (sw.position > 0 ? 'wipers in the bank: cannot rise' : 'top level: no higher') : 'last step: no further';
    else if (hunt) {
      const w = sw.wipers();
      note = w ? (ex.first?.pFree.closed ? `trunk ${w.contact} free: H stops it here` : `trunk ${w.contact} busy or not fitted: on`) : 'the 11th step: every trunk busy';
    } else if (d?.merged && d.pulses === 1 && s.motion === 'vertical') note = 'C still up from the last digit: it runs on';
    else if (d?.merged && d.pulses === 1) note = 'D still up from the last digit: it runs on';
    if (!note && s.moved) {
      const w = sw.wipers();
      if (w && s.motion === 'rotary') note = `on line ${StrowgerSwitch.digits(w.level, w.contact)}`;
    }
    paper.row({
      digit: hunt ? '—' : version === 'v1' ? (lastKey ?? '') : d ? (d.digit ?? 'tap') : '',
      pulse: hunt ? 'hunting' : version === 'v1' ? (lastKey ? keyCount[lastKey] : '') : d ? d.pulses : '',
      switch: name,
      magnet: hunt ? 'rotary (by itself)' : s.motion,
      level: s.level,
      pos: s.position,
      series: series(),
      note,
    });
  };
  const up = (r: { side: string } | null) => (r ? (r.side === 'front' ? 'up' : 'back') : '');
  if (ex.direct) offs.push(ex.direct.stepped.on((s) => stepRow('your switch', ex.direct!, s, () => '', () => false)));
  if (ex.first) {
    const gs = ex.first;
    offs.push(gs.sw.stepped.on((s) => stepRow(gs.name, gs.sw, s, () => up(gs.C), () => s.motion === 'rotary')));
  }
  for (const c of ex.connectors) {
    offs.push(c.sw.stepped.on((s) => stepRow(c.name, c.sw, s, () => (s.motion === 'vertical' ? `C ${up(c.C)}` : `D ${up(c.D)}`), () => false)));
  }

  // ---- watching the call ------------------------------------------------------------------------------------------------------------
  const watch = () => {
    watchCall();
    const on = onFriend();
    if (on && throughAt === null) throughAt = sim.now;
    if (on) reachedFriend = true;
    const r = receiving();
    if (r && !r.sw.normal && you.offHook) used.add(r.sw);
    changed.emit();
  };
  for (const sw of ex.train()) offs.push(sw.stepped.on(watch), sw.restored.on(watch));
  for (const c of ex.connectors) offs.push(c.T.operated.on(watch), c.BY.operated.on(watch));
  if (ex.friendLine) offs.push(ex.friendLine.F.operated.on(watch));
  offs.push(friend.hook.changed.on(watch), you.hook.changed.on(watch));
  if (ex.first) offs.push(ex.first.H.operated.on(watch), ex.first.allBusy.on(watch));

  // ---- stats for the wall --------------------------------------------------------------------------------------------------------------
  // a stroke: the armature out and back (about 25 ms); a release: about 0.12 s spinning home and dropping
  const STROKE = ms(25);
  const stats = (): CallStats => {
    let held = 0;
    let moving = 0;
    let strokes = 0;
    for (const sw of used) {
      strokes += sw.verticalSteps + sw.rotarySteps;
      moving += (sw.verticalSteps + sw.rotarySteps) * STROKE + sw.releases * ms(120);
      if (sw.offNormalAt !== null) held += (sw.normal && sw.homeAt !== null && sw.homeAt >= sw.offNormalAt ? sw.homeAt : sim.now) - sw.offNormalAt;
    }
    return {
      liftedAt,
      throughAt,
      answeredAt,
      hungUpAt,
      heldFor: held,
      movingFor: moving,
      wordsSaid: yourVoice.wordsSaid,
      talkingFor: yourVoice.talkingSince !== null ? (hungUpAt ?? sim.now) - yourVoice.talkingSince : 0,
      strokes,
    };
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'Spoken words: the voice itself, carried as a wave',
    encode: encodeVoice,
    decode: decodeVoice,
    carry: (opts) => {
      if (phase() === 'talking' && !auto) {
        speakMessage({ maxChars: opts?.maxChars });
        return;
      }
      callFriend({ maxChars: opts?.maxChars, hangUpAfter: true });
    },
  };

  const clock = (t: Time = sim.now) => formatTimeOfDay(sim.timeOfDay(t) ?? 0);

  return {
    adapter,
    version,
    ex,
    friendNumber,
    get phase() {
      return phase();
    },
    changed,
    you: yourVoice,
    friendVoice,
    sentDigits,
    trains,
    get merges() {
      return merges;
    },
    get reachedFriend() {
      return reachedFriend;
    },
    get calling() {
      return auto !== null;
    },
    lift,
    hang,
    toggleReceiver: () => (you.offHook ? hang() : lift()),
    pressHook,
    tapNumber,
    dialDigit,
    dialNumber: (n) => dialNumber(n),
    key,
    press,
    crank,
    speakMessage,
    callFriend,
    yourConnector,
    stats,
    clock,
    state: () => {
      const s = stats();
      const sw = receiving()?.sw ?? null;
      const w = sw?.wipers();
      return {
        version,
        time: clock(),
        call: phase(),
        'your friend’s number': friendNumber,
        'busy line': BUSY_LINE,
        level: sw?.level ?? 0,
        position: sw?.position ?? 0,
        wipers: w ? StrowgerSwitch.digits(w.level, w.contact) : '—',
        reachedFriend,
        merges,
        'digits sent': sentDigits.map((d) => (d.digit === null ? `(${d.pulses} taps)` : String(d.digit))).join(' '),
        'words said': s.wordsSaid,
        'switch strokes': s.strokes,
        sent: courier.message?.sent ?? 0,
      };
    },
    dispose() {
      stopAuto();
      for (const h of timers) sim.cancel(h);
      for (const off of offs) off();
      yourVoice.dispose();
      friendVoice.dispose();
      ex.dispose();
      changed.clear();
    },
  };
}
