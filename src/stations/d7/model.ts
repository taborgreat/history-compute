/**
 * D7 · ENIAC (1945): the headless bench.
 *
 * Four accumulators of ring counters (the flip-flop part), two constants of
 * the constant transmitter, two steppers of the master programmer, the
 * initiating unit and the printer with its card punch, joined by cables on a
 * board (the plugboard part). What ENIAC does is only what the cables and
 * switches say: the program is the wiring.
 *
 * The SET-UP SHEET (the plan) is what the programmers have drawn up; the six
 * of them make the machine match it, a cable or a switch at a time, on the sim
 * clock (the rewiring clock). Then the initiating pulse starts the run (the
 * run clock), and the punch turns out the table.
 *
 * The message: a question comes in on the Teletype from the Ballistic
 * Research Laboratory at Aberdeen; a messenger brings it to the ENIAC room;
 * the programmers read it, set ENIAC up to answer it and run it; the table it
 * punches goes back as the reply.
 */
import { usTtyCodec } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { minutes, sec, type Time } from '../../core/time';
import { ControlPanel, type HubId } from '../../parts/plugboard';
import { ADDITION_TIME, Eniac, OPENED_DECADE, type CardOut, type CycleRecord } from './eniac';
import { cloneSwitches, ENIAC_BOARD, setSwitch, type Switches } from './layout';
import { expectedTable, JOB_TIME, jobsBetween, PROGRAMMERS, SHEETS, SQUARES, type Job, type SetupSheet } from './setups';
import { createTeletype, type TeletypeLine } from './teletype';

/** A messenger carries the Teletype sheet to the ENIAC room; the programmers read the question (assumed). */
export const PEOPLE_TIMES = { deliver: minutes(3), read: minutes(5) };

export interface Worker {
  name: string;
  job: Job | null;
  /** When the job in hand began and will be done (sim time). */
  from: Time;
  until: Time;
  done: number;
}

export interface Clocks {
  /** The latest rewiring: from the first job taken to the last one done. */
  rewireStart: Time | null;
  rewireEnd: Time | null;
  rewireJobs: number;
  /** Person-time spent on it, µs. */
  rewirePersonTime: Time;
  /** The latest run: the initiating pulse to the last card. */
  runStart: Time | null;
  runEnd: Time | null;
  runCards: number;
}

export interface D7Model extends StationModel {
  readonly eniac: Eniac;
  /** The set-up sheet: what the programmers will make the machine into. */
  readonly plan: { panel: ControlPanel; switches: Switches; name: string };
  /** The machine's own cables (the panel in the board). */
  readonly wired: ControlPanel;
  readonly crew: Worker[];
  readonly clocks: Clocks;
  readonly teletype: TeletypeLine;
  /** Cards punched in the latest run. */
  readonly cards: CardOut[];
  /** The latest run's table, as [the second accumulator, the third] per card. */
  table(): [number, number][];
  /** Jobs still to do (not in anyone's hands). */
  jobs(): Job[];
  readonly rewiring: boolean;
  readonly running: boolean;
  readonly changed: Emitter<void>;
  /** The question on the bench has been read by the programmers. */
  readonly questionRead: boolean;
  /** Change the set-up sheet: a cable added or pulled, a switch set (the programmers then do it). */
  planWire(a: HubId, b: HubId, on: boolean): boolean;
  planSwitch(path: string, value: string): void;
  /** Take a whole sheet as the plan (the squares, the trajectory). */
  loadSheet(id: string): void;
  /** The initiating unit's buttons. */
  initiate(): void;
  initialClear(): void;
  /** Send the table back to Aberdeen as the reply. */
  sendAnswer(): boolean;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written at Aberdeen
  encode: 'machine', // the Teletype, from its keys
  send: 'machine',
  carry: 'machine', // the Teletype line
  route: 'none',
  hold: 'none',
  deliver: 'person', // a messenger brings the sheet to the ENIAC room
  decode: 'machine', // the Teletype prints it
  understand: 'person', // the programmers read the question
  reply: 'person', // the team sends the table back
};

export function createD7(ctx: ModelContext): D7Model {
  const { sim, courier, wire, paper, params } = ctx;
  if (sim.clockStart === null) sim.clockStart = 8.5;
  if (!sim.calendar) sim.calendar = { year: 1946, month: 1, day: 7 };
  const changed = new Emitter<void>();
  const start = (params.sheet as SetupSheet | undefined) ?? SQUARES;
  // the machine as it stands: wired for the first question
  const wired = new ControlPanel(ENIAC_BOARD, 'ENIAC’s cables', start.name);
  wired.load(start.wires);
  wired.laid = 0;
  // the opened decade's flip-flops are circuits (its Inside view shows them); the rest by their rule, the same
  // timings with no circuit to solve. `params.flipFlops: 'circuit'` solves every one (the tests compare the two).
  const allSolved = params.flipFlops === 'circuit';
  const eniac = new Eniac(sim, cloneSwitches(start.switches), wired, {
    rings: (acc, decade) => ({ solve: allSolved || (acc === OPENED_DECADE.acc && decade === OPENED_DECADE.decade) }),
  });
  const plan = { panel: wired.clone('the set-up sheet'), switches: cloneSwitches(start.switches), name: start.name };
  const teletype = createTeletype(sim, courier);
  const crew: Worker[] = PROGRAMMERS.map((name) => ({ name, job: null, from: 0, until: 0, done: 0 }));
  const clocks: Clocks = { rewireStart: null, rewireEnd: null, rewireJobs: 0, rewirePersonTime: 0, runStart: null, runEnd: null, runCards: 0 };
  let questionRead = false;
  const timers: EventHandle[] = [];
  const later = (dt: Time, fn: () => void, label: string) => timers.push(sim.after(dt, fn, label));

  // ---- the programmers make the machine match the sheet -------------------------------------------------------
  const pending = (): Job[] => {
    const all = jobsBetween({ wires: plan.panel.wires.map((w) => [w.a, w.b]), switches: plan.switches }, { wires: wired.wires.map((w) => [w.a, w.b]), switches: eniac.switches }, (h) => ENIAC_BOARD.hubName(h));
    const taken = new Set(crew.filter((w) => w.job).map((w) => w.job!.key));
    return all.filter((j) => !taken.has(j.key));
  };
  const apply = (job: Job) => {
    if (job.kind === 'switch') setSwitch(eniac.switches, job.path, job.value);
    else if (job.kind === 'plug') wired.connect(job.a, job.b);
    else {
      const w = wired.wires.find((x) => (x.a === job.a && x.b === job.b) || (x.a === job.b && x.b === job.a));
      if (w) wired.disconnect(w.id);
    }
  };
  // jobs done since the set-up was last checked, and the check under way
  let unchecked = 0;
  let check: EventHandle | null = null;
  const checkers = () => crew.filter((w) => w.name === 'Betty Jennings' || w.name === 'Betty Snyder');
  const startCheck = () => {
    if (!unchecked || check) return;
    const dur = unchecked * JOB_TIME.check;
    const job: Job = { kind: 'switch', path: '', value: '', key: 'check', what: `check the new set-up, one addition time at a time, against the hand-worked sheet (${unchecked} changes)`, time: dur };
    for (const w of checkers()) {
      w.job = job;
      w.from = sim.now;
      w.until = sim.now + dur;
    }
    check = sim.after(dur, () => {
      check = null;
      for (const w of checkers()) {
        w.job = null;
        w.done++;
      }
      clocks.rewirePersonTime += dur * 2;
      unchecked = 0;
      clocks.rewireEnd = sim.now;
      changed.emit();
    }, 'the programmers have checked the set-up');
    changed.emit();
  };
  const stopCheck = () => {
    if (!check) return;
    sim.cancel(check);
    check = null;
    for (const w of checkers()) if (w.job?.key === 'check') w.job = null;
  };
  const assign = () => {
    let todo = pending();
    if (todo.length) stopCheck();
    for (const w of crew) {
      if (w.job || !todo.length) continue;
      const job = todo.shift()!;
      if (clocks.rewireStart === null || clocks.rewireEnd !== null) {
        // a new rewiring begins
        clocks.rewireStart = sim.now;
        clocks.rewireEnd = null;
        clocks.rewireJobs = 0;
        clocks.rewirePersonTime = 0;
      }
      w.job = job;
      w.from = sim.now;
      w.until = sim.now + job.time;
      later(job.time, () => {
        // still wanted? (the sheet may have changed while it was being done)
        const still = jobsBetween({ wires: plan.panel.wires.map((x) => [x.a, x.b]), switches: plan.switches }, { wires: wired.wires.map((x) => [x.a, x.b]), switches: eniac.switches }, (h) => h).some((j) => j.key === job.key);
        if (still) {
          apply(job);
          unchecked++;
        }
        w.job = null;
        w.done++;
        clocks.rewireJobs++;
        clocks.rewirePersonTime += job.time;
        assign();
        // the last job done: the set-up is checked before it is used
        if (!crew.some((x) => x.job) && !pending().length) startCheck();
        changed.emit();
      }, `${w.name}: ${job.what}`);
      todo = pending();
    }
    changed.emit();
  };
  plan.panel.changed.on(() => assign());

  // ---- the run clock ----------------------------------------------------------------------------------------------
  let cards: CardOut[] = [];
  const runEnded = () => {
    if (clocks.runStart !== null && clocks.runEnd === null && !eniac.busy) {
      clocks.runEnd = eniac.lastActive ?? sim.now;
      changed.emit();
    }
  };
  eniac.cardPunched.on((c) => {
    cards.push(c);
    clocks.runCards = cards.length;
    changed.emit();
  });
  eniac.changed.on(() => {
    // the run is over when nothing more is on its way
    if (clocks.runStart !== null && clocks.runEnd === null && !eniac.busy) later(ADDITION_TIME * 3, runEnded, 'the run has ended');
  });

  // ---- the Wire lens -------------------------------------------------------------------------------------------------
  wire.span = sec(0.002);
  const seq = wire.sequence({ id: 'units', label: 'Program pulses and numbers between the units', lanes: ['Initiating', 'CT', 'MP', 'A1', 'A2', 'A3', 'A4', 'Printer'] });
  eniac.traffic.on((tr) => seq.send({ t0: tr.t0, t1: tr.t1, from: tr.from, to: tr.to, label: tr.label, color: tr.kind === 'digits' ? '#7ee081' : '#ffb347' }));
  const cpp = wire.track({ id: 'cpp', label: 'Cycling unit: central programming pulse (pulse time 17)', kind: 'digital', high: 'CPP', low: '', color: '#ffb347' });
  eniac.cycleDone.on((r) => {
    cpp.push(1, r.t + 170);
    cpp.push(0, r.t + 172);
  });
  const units = wire.track({ id: 'a3-units', label: 'Accumulator 3, units decade: the ring’s stage', kind: 'analog', min: 0, max: 9, unit: '', color: '#6fd3ff' });
  units.push(0);
  const a3u = eniac.acc[OPENED_DECADE.acc - 1].decades[OPENED_DECADE.decade];
  a3u.stepped.on((k) => units.push(k));
  const tens = wire.track({ id: 'a3-tens', label: 'Accumulator 3, tens decade', kind: 'analog', min: 0, max: 9, unit: '', color: '#9d7bff' });
  tens.push(0);
  eniac.acc[2].decades[1].stepped.on((k) => tens.push(k));
  const tty = wire.track({ id: 'teletype', label: 'The Teletype line from Aberdeen', kind: 'digital', high: 'mark', low: 'space', color: '#6fd3ff' });
  tty.bind(teletype.line);

  // ---- the Paper lens --------------------------------------------------------------------------------------------------
  paper.define('ENIAC: every addition time something happened', [
    { key: 'cycle', label: 'Addition time', hint: 'counted from the initiating pulse, 200 µs each', predict: false },
    { key: 'what', label: 'What the units did', predict: false },
    { key: 'a1', label: 'A1', hint: 'accumulator 1 after it' },
    { key: 'a2', label: 'A2', hint: 'accumulator 2 after it' },
    { key: 'a3', label: 'A3', hint: 'accumulator 3 after it' },
    { key: 'mp', label: 'Stepper A', hint: 'stage and count after it' },
    { key: 'out', label: 'Program pulses out (CPP)', predict: false },
  ]);
  let firstCycle = 0;
  const recordRow = (r: CycleRecord) => {
    // the accumulators have settled by the end of the addition time
    later(1, () => {
      const st = eniac.steppers.A;
      paper.row({
        cycle: r.cycle - firstCycle,
        what: r.what.join('; ') || '—',
        a1: eniac.acc[0].value,
        a2: eniac.acc[1].value,
        a3: eniac.acc[2].value,
        mp: `stage ${st.stage}, ${st.count}`,
        out: r.pulses.join(', '),
      });
    }, 'the paper row');
  };
  eniac.cycleDone.on(recordRow);

  // ---- the message ------------------------------------------------------------------------------------------------------
  teletype.done.on(() => {
    const finish = () => {
      if (teletype.busy) {
        later(sec(0.5), finish, 'the last characters print');
        return;
      }
      if (!courier.allSent) return;
      later(PEOPLE_TIMES.deliver, () => {
        courier.record('deliver', 'person', 'a messenger from the Teletype room', 'the Teletype sheet, to the ENIAC room');
        later(PEOPLE_TIMES.read, () => {
          questionRead = true;
          courier.record('understand', 'person', 'the programmers', teletype.text.trim() || (courier.message?.text ?? ''));
          changed.emit();
        }, 'the programmers read the question');
      }, 'the messenger brings the sheet');
    };
    finish();
  });

  const adapter: StationAdapter = {
    does: DOES,
    code: 'US Teletype (ITA2)',
    encode: (text) => usTtyCodec.encode(text),
    decode: (units) => usTtyCodec.decode(units),
    carry: (opts) => {
      if (teletype.typing) return;
      teletype.send(opts?.maxChars);
      changed.emit();
    },
  };

  const tableOf = (list: CardOut[]): [number, number][] => list.map((c) => [c.values[0] ?? 0, c.values[1] ?? 0]);

  return {
    adapter,
    eniac,
    plan,
    wired,
    crew,
    clocks,
    teletype,
    get cards() {
      return cards;
    },
    table: () => tableOf(cards),
    jobs: pending,
    get rewiring() {
      return crew.some((w) => w.job) || pending().length > 0;
    },
    get running() {
      return clocks.runStart !== null && clocks.runEnd === null;
    },
    changed,
    get questionRead() {
      return questionRead;
    },
    planWire(a, b, on) {
      if (a === b) return false;
      // the board refuses a program cable into a digit hub and the other way round (ENIAC_BOARD's canConnect)
      if (on) return !!plan.panel.connect(a, b);
      const w = plan.panel.wires.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
      return w ? plan.panel.disconnect(w.id) : false;
    },
    planSwitch(path, value) {
      setSwitch(plan.switches, path, value);
      assign();
    },
    loadSheet(id) {
      const s = SHEETS.find((x) => x.id === id);
      if (!s) return;
      plan.switches = cloneSwitches(s.switches);
      plan.name = s.name;
      plan.panel.load(s.wires);
      assign();
    },
    initiate() {
      if (eniac.busy) return;
      eniac.initialClear();
      cards = [];
      clocks.runCards = 0;
      clocks.runStart = sim.now;
      clocks.runEnd = null;
      firstCycle = Math.floor(sim.now / ADDITION_TIME) + 2;
      eniac.initiate();
      changed.emit();
    },
    initialClear() {
      eniac.initialClear();
    },
    sendAnswer() {
      if (!cards.length || clocks.runEnd === null) return false;
      const rows = tableOf(cards).map(([n, v]) => `${n} ${v}`).join(', ');
      courier.reply(`ENIAC TABLE: ${rows}.`, 'person', 'the ENIAC team');
      changed.emit();
      return true;
    },
    state() {
      const t = tableOf(cards);
      return {
        plan: plan.name,
        cables: wired.wires.length,
        'jobs left': pending().length + crew.filter((w) => w.job).length,
        rewiring: clocks.rewireStart !== null ? `${clocks.rewireJobs} jobs` : 'none yet',
        running: clocks.runStart !== null && clocks.runEnd === null,
        cards: cards.length,
        'last card': t.length ? `${t[t.length - 1][0]} ${t[t.length - 1][1]}` : '—',
        A1: eniac.acc[0].value,
        A2: eniac.acc[1].value,
        A3: eniac.acc[2].value,
        A4: eniac.acc[3].value,
        'stepper A': `stage ${eniac.steppers.A.stage}, count ${eniac.steppers.A.count}`,
      };
    },
    dispose() {
      for (const h of timers) sim.cancel(h);
      teletype.dispose();
      eniac.dispose();
      changed.clear();
    },
  };
}

export { expectedTable };
