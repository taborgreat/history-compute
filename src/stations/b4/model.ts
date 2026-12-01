/**
 * B4 · the crossbar switch: the headless machine. The office (office.ts) is
 * the crossbar, the registers, the marker and the junctors; here are the
 * people (you, your friend, and eight others who all call at rush hour), the
 * auto-caller, the lenses and the shared message.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter, type Unsub } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { formatDuration, formatTimeOfDay, ms, sec, type Time } from '../../core/time';
import { FRIEND, PACE, SUBSCRIBERS, YOU, type LineState } from './common';
import { Office, twoOfFive, type MarkerJob } from './office';
import { carryWords, decodeVoice, encodeVoice, Speaker } from './voice';

export interface RushStats {
  /** When rush hour began, and calls the marker has set up since (connected, busy and vacant). */
  startedAt: Time | null;
  callsSetUp: number;
  connected: number;
  busy: number;
  /** Most rows (calls) standing in the grid at once. */
  maxRows: number;
  /** The marker's busy time, its jobs, and its time per job, µs. */
  markerBusy: Time;
  markerPerCall: Time;
  /** The registers' busy time, µs. */
  registerBusy: Time;
  /** Longest wait for dial tone, µs. */
  longestDialToneWait: Time;
}

export interface CrossbarModel extends StationModel {
  readonly office: Office;
  readonly changed: Emitter<void>;
  readonly you: Speaker;
  /** Your line's state, as you would hear it. */
  readonly phase: LineState;
  readonly reachedFriend: boolean;
  readonly rushOn: boolean;
  lineState(v: number): LineState;
  lift(): void;
  hang(): void;
  toggleReceiver(): void;
  dialDigit(d: number): void;
  dialNumber(n: string): void;
  speakMessage(opts?: { maxChars?: number }): void;
  callFriend(opts?: { maxChars?: number; hangUpAfter?: boolean }): void;
  readonly calling: boolean;
  /** Rush hour: the eight others start calling one another. */
  startRush(): void;
  stopRush(): void;
  /** Rewire the marker's translator: give a number to a vertical (the Code lens). */
  rewire(number: string, vertical: number): void;
  stats(): RushStats;
  clock(t?: Time): string;
}

/** As at B1 and B3: the transmitter encodes, you send by speaking, the receiver decodes. */
const DOES: Record<Step, Doer> = {
  write: 'none',
  encode: 'machine',
  send: 'person',
  carry: 'machine',
  route: 'machine', // the register, the marker and the crossbar: no operator
  hold: 'none',
  deliver: 'machine',
  decode: 'machine',
  understand: 'person',
  reply: 'person',
};

/** A person at one of the ten telephones. */
interface Person {
  v: number;
  /** Answering a ringing telephone. */
  answering: EventHandle | null;
  /** A call they are making: the number, what they are waiting for, since when. */
  call: { number: string; stage: 'lifted' | 'dialling' | 'waiting' | 'talking' | 'done'; since: Time; talkFor: Time } | null;
  next: EventHandle | null;
  calls: number;
  hangingUp: boolean;
  /** They lifted the receiver to answer a call (and hang up when it is over). */
  answered: boolean;
}

export function createCrossbarModel(ctx: ModelContext): CrossbarModel {
  const { sim, courier, wire, paper, params } = ctx;
  if (sim.clockStart === null) sim.clockStart = 17;
  if (sim.dateStart === null) sim.dateStart = 'A crossbar office · 1938';
  const office = new Office(sim, { registers: typeof params.registers === 'number' ? params.registers : undefined });
  const changed = new Emitter<void>();
  const offs: Unsub[] = [];
  const timers = new Set<EventHandle>();
  const later = (dt: Time, fn: () => void, label: string): EventHandle => {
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
  const lines = office.lines;
  const yours = lines[YOU];
  const friends = lines[FRIEND];
  const rand = (a: Time, b: Time) => a + Math.round(sim.rng.next() * (b - a));

  // ---- what each line hears ------------------------------------------------------------------------------------------
  const lineState = (v: number): LineState => {
    const line = lines[v];
    if (!line.set.offHook) {
      const j = office.junctorOf(v);
      return j && j.called === v && j.mode === 'ringing' ? 'ringing' : 'idle';
    }
    const reg = office.registerOf(v);
    if (reg) return reg.state === 'dial tone' ? 'dial tone' : reg.state === 'dialling' ? 'dialling' : 'waiting for the marker';
    const j = office.junctorOf(v);
    if (j) {
      if (j.mode === 'busy tone') return 'busy tone';
      if (j.mode === 'ringing') return j.calling === v ? 'ringing them' : 'ringing';
      return 'talking';
    }
    return office.waiting.includes(v) || line.L.side === 'front' ? 'waiting for dial tone' : 'idle';
  };
  const canHear = () => lineState(YOU) === 'talking' && office.junctorOf(YOU)?.called === FRIEND && friends.set.offHook;

  // ---- you and your friend speaking ---------------------------------------------------------------------------------------
  const yourVoice = new Speaker(sim, 'you', canHear);
  const friendVoice = new Speaker(sim, 'your friend', canHear);
  let yourJob: MarkerJob | null = null;
  const route = () => ({
    who: 'a register, the marker and the crossbar switch',
    form: yourJob && yourJob.row !== null ? `dialled 47 into register ${yourJob.register + 1}; the marker took row ${yourJob.row}: crosspoints (${yourJob.row}, ${YOU}) and (${yourJob.row}, ${FRIEND})` : 'dialled 47',
  });
  offs.push(carryWords(courier, yourVoice, route));

  // ---- the people --------------------------------------------------------------------------------------------------------------
  const people: Person[] = lines.map((l) => ({ v: l.vertical, answering: null, call: null, next: null, calls: 0, hangingUp: false, answered: false }));
  let rushOn = false;
  let rushStartedAt: Time | null = null;
  const others = people.filter((p) => p.v !== YOU && p.v !== FRIEND);
  // answering: anyone whose bell rings comes to the telephone after a few seconds (you answer by hand)
  for (const p of people) {
    if (p.v === YOU) continue;
    const set = lines[p.v].set;
    set.ringer?.struck.on(() => {
      if (p.answering || set.offHook || p.call) return;
      p.answering = later(
        rand(PACE.answerMin, PACE.answerMax),
        () => {
          p.answering = null;
          if (lineState(p.v) !== 'ringing') return;
          set.hook.lift();
          p.answered = true;
          if (p.v === FRIEND) later(ms(500), () => canHear() && friendVoice.say('Hello?'), 'your friend says hello');
          changed.emit();
        },
        `${lines[p.v].who} comes to the telephone`,
      );
    });
  }
  // the others' calls at rush hour
  const placeCall = (p: Person) => {
    p.next = null;
    if (!rushOn) return;
    const line = lines[p.v];
    if (line.set.offHook || lineState(p.v) !== 'idle') {
      p.next = later(sec(5), () => placeCall(p), 'trying again later');
      return;
    }
    const callees = others.filter((q) => q.v !== p.v);
    const to = callees[Math.floor(sim.rng.next() * callees.length)];
    p.call = { number: lines[to.v].number, stage: 'lifted', since: sim.now, talkFor: rand(PACE.talkMin, PACE.talkMax) };
    p.calls++;
    line.set.hook.lift();
    changed.emit();
  };
  const scheduleNext = (p: Person, min: Time, max: Time) => {
    if (!rushOn) return;
    p.next = later(rand(min, max), () => placeCall(p), `${lines[p.v].who} makes a call`);
  };
  const hangUp = (p: Person) => {
    const line = lines[p.v];
    if (line.set.offHook) line.set.hook.hang();
    if (p.call) {
      p.call = null;
      scheduleNext(p, PACE.betweenCallsMin, PACE.betweenCallsMax);
    }
  };
  // every change in the office: each person reacts to what they hear
  const react = () => {
    for (const p of people) {
      if (p.v === YOU) continue;
      const line = lines[p.v];
      const st = lineState(p.v);
      const c = p.call;
      if (c) {
        const waited = sim.now - c.since;
        if (c.stage === 'lifted' && st === 'dial tone') {
          c.stage = 'dialling';
          c.since = sim.now;
          later(rand(ms(500), ms(1200)), () => p.call === c && line.dial.dialNumber(c.number), `${line.who} dials`);
        } else if (c.stage === 'dialling' && (st === 'ringing them' || st === 'busy tone' || st === 'talking')) {
          c.stage = 'waiting';
          c.since = sim.now;
          if (st === 'busy tone') later(PACE.busyHangUp, () => p.call === c && hangUp(p), `${line.who} hears busy`);
          else later(PACE.giveUp, () => p.call === c && c.stage === 'waiting' && hangUp(p), `${line.who} gives up`);
        }
        if (c.stage === 'waiting' && st === 'talking') {
          c.stage = 'talking';
          c.since = sim.now;
          later(c.talkFor, () => p.call === c && hangUp(p), `${line.who} says goodbye`);
        }
        void waited;
      } else if (p.answered && line.set.offHook && !office.junctorOf(p.v) && !p.hangingUp) {
        // the call they answered is over: hang up
        p.hangingUp = true;
        later(
          sec(1),
          () => {
            p.hangingUp = false;
            if (!p.call && !office.junctorOf(p.v) && line.set.offHook) {
              line.set.hook.hang();
              p.answered = false;
            }
          },
          `${line.who} hangs up`,
        );
      }
    }
    changed.emit();
  };
  offs.push(office.changed.on(react));
  const startRush = () => {
    if (rushOn) return;
    rushOn = true;
    rushStartedAt ??= sim.now;
    for (const p of others) scheduleNext(p, sec(1), PACE.firstCallWithin);
    changed.emit();
  };
  const stopRush = () => {
    rushOn = false;
    for (const p of others) {
      sim.cancel(p.next);
      p.next = null;
    }
    changed.emit();
  };

  // ---- your hands ------------------------------------------------------------------------------------------------------------
  const lift = () => {
    if (yours.set.offHook) return;
    yours.set.hook.lift();
    yourJob = null;
    changed.emit();
  };
  const hang = () => {
    if (!yours.set.offHook) return;
    yourVoice.stop();
    yours.set.hook.hang();
    changed.emit();
  };
  const pending: number[] = [];
  const dialDigit = (d: number) => {
    if (!Number.isInteger(d) || d < 0 || d > 9) return;
    if (yours.dial.state === 'rest' && !pending.length) yours.dial.pull(d);
    else pending.push(d);
  };
  offs.push(yours.dial.finished.on(() => pending.length && later(0, () => yours.dial.pull(pending.shift()!), 'your finger was waiting in the next hole')));
  const speakMessage = (opts: { maxChars?: number } = {}) => {
    if (!canHear() || yourVoice.speaking) return;
    const rest = Array.from(courier.remaining());
    if (!rest.length) return;
    yourVoice.say(rest.slice(0, Math.min(opts.maxChars ?? Infinity, rest.length)).join(''));
    changed.emit();
  };
  let reachedFriend = false;
  offs.push(
    office.setUp.on((job) => {
      if (job.from === YOU) {
        yourJob = job;
        if (job.to === FRIEND && job.test === 'idle') reachedFriend = true;
      }
    }),
  );

  // ---- the auto-caller (you, making the call as people did) ------------------------------------------------------------------
  let auto: { maxChars?: number; hangUpAfter: boolean; stage: string; since: Time; tries: number } | null = null;
  let autoTick: (() => void) | null = null;
  const stopAuto = () => {
    autoTick?.();
    autoTick = null;
    auto = null;
  };
  const step = () => {
    const a = auto;
    if (!a) return;
    const st = lineState(YOU);
    const waited = sim.now - a.since;
    const go = (s: string) => {
      a.stage = s;
      a.since = sim.now;
    };
    switch (a.stage) {
      case 'start':
        if (canHear()) return go('answered');
        if (yours.set.offHook && st !== 'dial tone' && st !== 'waiting for dial tone') {
          hang();
          return go('hung');
        }
        if (!yours.set.offHook) lift();
        return go('lifted');
      case 'hung':
        if (waited > sec(1)) go('start');
        return;
      case 'lifted':
        if (st === 'dial tone' && waited >= PACE.beforeDialling) {
          yours.dial.dialNumber(friends.number);
          go('dialling');
        } else if (waited > sec(60)) go('busy');
        return;
      case 'dialling':
        if (st === 'busy tone') return go('busy');
        if (canHear()) return go('answered');
        if (waited > sec(40)) go('busy');
        return;
      case 'answered':
        if (waited >= PACE.afterHello && !friendVoice.speaking) {
          speakMessage({ maxChars: a.maxChars });
          go('speaking');
        }
        return;
      case 'speaking':
        if (!canHear()) return go('start');
        if (yourVoice.speaking) return;
        if (a.hangUpAfter && courier.allSent) return go('goodbye');
        return stopAuto();
      case 'goodbye':
        if (waited >= PACE.beforeHangUp) {
          hang();
          stopAuto();
        }
        return;
      case 'busy':
        if (waited < PACE.busyHangUp) return;
        hang();
        a.tries++;
        if (a.tries >= 4) return stopAuto();
        return go('retry');
      case 'retry':
        if (waited > sec(10)) go('start');
        return;
    }
  };
  const callFriend = (opts: { maxChars?: number; hangUpAfter?: boolean } = {}) => {
    if (courier.allSent && !opts.maxChars) return;
    if (auto) {
      auto.maxChars = opts.maxChars;
      return;
    }
    auto = { maxChars: opts.maxChars, hangUpAfter: opts.hangUpAfter ?? true, stage: 'start', since: sim.now, tries: 0 };
    autoTick = sim.every(ms(50), step, 'you, making the call', 0);
  };

  // ---- the Wire lens -------------------------------------------------------------------------------------------------------------
  wire.span = sec(10);
  const yourLine = wire.track({ id: 'line', label: 'Your line', kind: 'digital', high: 'made', low: 'broken', color: '#ffb347' });
  offs.push(yourLine.bind(yours.made));
  office.registers.forEach((r) => {
    const t = wire.track({ id: `reg${r.index}`, label: `Register ${r.index + 1}`, kind: 'digital', high: 'in use', low: 'free', color: '#6fd3ff' });
    offs.push(t.bind(r.busy));
  });
  const markerTrack = wire.track({ id: 'marker', label: 'The marker', kind: 'digital', high: 'deciding', low: 'free', color: '#ff8a5a' });
  offs.push(markerTrack.bind(office.markerBusy));
  const rowsTrack = wire.track({ id: 'rows', label: 'Calls standing in the grid (rows in use)', kind: 'analog', min: 0, max: 10, unit: 'rows', color: '#7ee081' });
  rowsTrack.push(0);
  offs.push(office.changed.on(() => rowsTrack.push(office.rowsInUse)));
  const seq = wire.sequence({ id: 'steps', label: 'Your call, step by step', lanes: ['Your telephone', 'Register', 'Marker', 'Crossbar', 'Junctor', 'Your friend'] });
  // your line's breaks while dialling, and the digits as the register stores them
  let digitStart: Time | null = null;
  offs.push(
    yours.dial.pulse.on((p) => {
      digitStart ??= p.t0;
      yourLine.mark(p.t0, p.t1, `${p.n}`, 0);
    }),
    yours.dial.finished.on((f) => {
      if (digitStart !== null) yourLine.mark(digitStart, f.t, `${f.digit}`, 1);
      digitStart = null;
    }),
  );

  // ---- the Paper lens: one row per call the marker sets up -----------------------------------------------------------------------
  paper.define('The marker’s calls', [
    { key: 'n', label: 'Call', predict: false },
    { key: 'from', label: 'From', hint: 'the calling line: its number and its vertical', predict: false },
    { key: 'dialled', label: 'Dialled', hint: 'the two digits the register stored (2-out-of-5 relays)' },
    { key: 'to', label: 'Vertical', hint: 'the translator turns the number into the called line’s vertical' },
    { key: 'test', label: 'Line', hint: 'the called line tested: idle, busy, or no such number' },
    { key: 'inUse', label: 'Rows in use', hint: 'rows already holding calls when the marker looked' },
    { key: 'row', label: 'Row taken', hint: 'the first free row, in the marker’s fixed order' },
    { key: 'xp', label: 'Crosspoints', hint: 'row,vertical of each crosspoint closed' },
    { key: 'marker', label: 'Marker time', predict: false },
    { key: 'register', label: 'Register time', predict: false },
  ]);
  offs.push(
    office.setUp.on((job) => {
      const from = lines[job.from];
      paper.row({
        n: job.n,
        from: `${from.number} (v${job.from})`,
        dialled: `${job.dialled} = ${job.dialled
          .split('')
          .map((d) => twoOfFive(+d).join('+'))
          .join(' ')}`,
        to: job.to === null ? '—' : job.to,
        test: job.test ?? '',
        inUse: job.rowsInUse.length ? job.rowsInUse.join(' ') : 'none',
        row: job.row ?? '—',
        xp: job.row === null ? '—' : job.test === 'idle' ? `${job.row},${job.from} ${job.row},${job.to}` : `${job.row},${job.from} (busy tone)`,
        marker: formatDuration((job.t1 ?? sim.now) - job.t0),
        register: formatDuration(job.t0 - job.registerSince),
      });
      // the sequence lens, for your calls
      if (job.from !== YOU) return;
      const t = job.t0;
      seq.send({ t0: job.registerSince, t1: job.registerSince + ms(80), from: 'Your telephone', to: 'Register', label: 'off hook: a register bridges on (dial tone)' });
      seq.send({ t0: job.registerSince + ms(400), t1: t - ms(10), from: 'Your telephone', to: 'Register', label: `dial pulses: ${job.dialled}` });
      seq.send({ t0: t, t1: t + ms(50), from: 'Register', to: 'Marker', label: `two digits stored: ${job.dialled}` });
      if (job.row !== null) {
        seq.send({ t0: t + ms(100), t1: t + ms(130), from: 'Marker', to: 'Crossbar', label: `select magnet, row ${job.row}` });
        seq.send({ t0: t + ms(135), t1: t + ms(170), from: 'Marker', to: 'Crossbar', label: job.test === 'idle' ? `hold magnets ${job.from} and ${job.to}` : `hold magnet ${job.from}` });
        seq.send({ t0: t + ms(200), t1: (job.t1 ?? t) - ms(5), from: 'Marker', to: 'Junctor', label: job.test === 'idle' ? 'the call is yours; register and marker free' : 'busy tone' });
        if (job.test === 'idle') seq.send({ t0: job.t1 ?? t, t1: (job.t1 ?? t) + ms(300), from: 'Junctor', to: 'Your friend', label: 'ringing' });
      }
    }),
  );

  // ---- stats ---------------------------------------------------------------------------------------------------------------------
  let dialToneWait: Time = 0;
  const waitStart = new Map<number, Time>();
  offs.push(
    office.changed.on(() => {
      for (const l of lines) {
        const st = lineState(l.vertical);
        if (st === 'waiting for dial tone') {
          if (!waitStart.has(l.vertical)) waitStart.set(l.vertical, sim.now);
        } else if (waitStart.has(l.vertical)) {
          if (st === 'dial tone') dialToneWait = Math.max(dialToneWait, sim.now - waitStart.get(l.vertical)!);
          waitStart.delete(l.vertical);
        }
      }
    }),
  );
  const stats = (): RushStats => {
    const since = rushStartedAt ?? 0;
    const jobs = office.marker.jobs.filter((j) => j.t0 >= since);
    const busyFor = jobs.reduce((s, j) => s + ((j.t1 ?? sim.now) - j.t0), 0);
    return {
      startedAt: rushStartedAt,
      callsSetUp: jobs.length,
      connected: jobs.filter((j) => j.test === 'idle').length,
      busy: jobs.filter((j) => j.test !== 'idle').length,
      maxRows: office.maxRows,
      markerBusy: busyFor,
      markerPerCall: jobs.length ? busyFor / jobs.length : 0,
      registerBusy: office.registers.reduce((s, r) => s + r.busyFor + (r.state !== 'idle' ? sim.now - r.since : 0), 0),
      longestDialToneWait: dialToneWait,
    };
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'Spoken words: the voice itself, carried as a wave',
    encode: encodeVoice,
    decode: decodeVoice,
    carry: (opts) => {
      if (canHear() && !auto) return speakMessage({ maxChars: opts?.maxChars });
      callFriend({ maxChars: opts?.maxChars, hangUpAfter: true });
    },
  };
  const clock = (t: Time = sim.now) => formatTimeOfDay(sim.timeOfDay(t) ?? 0);

  return {
    adapter,
    office,
    changed,
    you: yourVoice,
    get phase() {
      return lineState(YOU);
    },
    get reachedFriend() {
      return reachedFriend;
    },
    get rushOn() {
      return rushOn;
    },
    get calling() {
      return auto !== null;
    },
    lineState,
    lift,
    hang,
    toggleReceiver: () => (yours.set.offHook ? hang() : lift()),
    dialDigit,
    dialNumber: (n) => yours.dial.dialNumber(n),
    speakMessage,
    callFriend,
    startRush,
    stopRush,
    rewire: (number, vertical) => {
      for (const [n, v] of office.translator) if (v === vertical && n !== number) office.translator.delete(n);
      office.translator.set(number, vertical);
      changed.emit();
    },
    stats,
    clock,
    state: () => {
      const s = stats();
      return {
        time: clock(),
        'your line': lineState(YOU),
        'your friend’s number': friends.number,
        reachedFriend,
        'rush hour': rushOn ? 'on' : 'not yet',
        'rows in use': office.rowsInUse,
        'most rows at once': s.maxRows,
        'calls set up': s.callsSetUp,
        'marker busy': formatDuration(s.markerBusy),
        'marker per call': formatDuration(s.markerPerCall),
        registers: office.registers.map((r) => r.state).join(', '),
        marker: office.marker.busy ? `busy (${office.marker.step})` : 'free',
        'words said': yourVoice.wordsSaid,
        sent: courier.message?.sent ?? 0,
        subscribers: SUBSCRIBERS.length,
      };
    },
    dispose() {
      stopAuto();
      stopRush();
      for (const h of timers) sim.cancel(h);
      for (const off of offs) off();
      yourVoice.dispose();
      friendVoice.dispose();
      office.dispose();
      changed.clear();
    },
  };
}
