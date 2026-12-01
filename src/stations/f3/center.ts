/**
 * F3's computing centre, about 1960, headless: an IBM 704 run closed shop in
 * batch, with an IBM 1401 beside it printing the 704's output tape on a 1403.
 *
 *   in-tray      decks handed in at the window wait for the operator
 *   collection   every half hour the operator carries the in-tray's decks to the
 *                704's card reader and stacks them behind the decks already there
 *   the 704      takes jobs one after another: the operator loads each (a minute),
 *                the reader (IBM 711, 250 cards a minute) reads the source deck,
 *                FORTRAN compiles it, and if there were no errors the object
 *                program runs (yours order by order on the 704 model, reading
 *                its data cards from the same reader); everything printed goes
 *                onto the output tape
 *   tape change  on the hour, the output tape is rewound and carried to the 1401,
 *                which prints it on the 1403 (600 lines a minute)
 *   filing       the printouts are torn apart and put in the pigeonholes with
 *                their decks (a minute a job)
 *
 * The other people's jobs are the Bench's own: their decks, machine times
 * and printouts are generated, not compiled and run.
 */
import { Emitter } from '../../core/emitter';
import { Rng } from '../../core/rng';
import type { EventHandle, Sim } from '../../core/sim';
import { hours, minutes, ms, sec, type Time } from '../../core/time';
import { CardReader, IBM_NINE_EDGE_FIRST, type PunchedCard } from '../../parts/punched-card';
import { LinePrinter, IBM_1403_MODEL_2 } from '../../parts/line-printer';
import { CpuRunner } from '../../systems/cpu/runner';
import { BCD_BLANK, bcdChar, bcdFromPunches } from '../../systems/cpu/machines/ibm704-bcd';
import { Ibm704 } from '../../systems/cpu/machines/ibm704';
import { col80, compileFortran, compileTime, FortranIo, loadObject, splitDeck, type CardSource704, type FortranError, type ObjectProgram704 } from '../../systems/cpu/machines/ibm704-fortran';

/** IBM 711 Model 2: 250 cards a minute, a 240 ms card cycle (704 Manual of Operation). */
export const READER_CARD_US: Time = ms(240);
/** The operator puts a deck in the reader, mounts the FORTRAN tape and starts the job (assumed). */
export const SETUP_US: Time = minutes(1);
/** The centre's limit on one job's running time; the operator stops a job that runs past it (assumed). */
export const RUN_LIMIT_US: Time = minutes(10);
/** The operator collects the in-tray every half hour; the output tape goes to the 1401 every hour (assumed). */
export const COLLECT_EVERY: Time = minutes(30);
export const TAPE_EVERY: Time = hours(1);
/** High-speed rewind of a reel: "nearly constant (about 1.2 minutes)" (704 manual). */
export const REWIND_US: Time = sec(72);
/** Walking a tape or a tray of decks across the machine room (assumed). */
export const WALK_US: Time = minutes(1);
/** Bursting one job's printout from the fanfold and filing it with its deck (assumed). */
export const FILE_US: Time = minutes(1);
/** A typical IBM 704 system rented for "$44,000 and up" a month (BRL survey, 1961); one shift is about 176 hours. */
export const RENT_PER_HOUR = 44_000 / 176;

export type JobStatus = 'in-tray' | 'hopper' | 'setup' | 'reading' | 'compiling' | 'running' | 'on-tape' | 'printing' | 'filed';

export interface Job {
  id: number;
  owner: string;
  title: string;
  mine: boolean;
  /** Your job's cards (others have only a count). */
  deck: PunchedCard[] | null;
  cards: number;
  status: JobStatus;
  handedIn: Time;
  collected?: Time;
  started?: Time;
  compiled?: Time;
  ended?: Time;
  printed?: Time;
  filed?: Time;
  /** 704 time the job used (reading, compiling, running). For others, the time it will take. */
  machineUs: Time;
  result?: 'ok' | 'errors' | 'end of file' | 'time limit' | 'stopped';
  errors?: FortranError[];
  /** The printout: lines with their carriage-control character first. */
  printout: string[];
  /** Orders the 704 obeyed for this job (yours only). */
  instructions?: number;
  object?: ObjectProgram704;
  /** The source program as the reader read it (the FORTRAN cards, after the control cards). */
  source?: string[];
  /** Cards of the deck before the first FORTRAN card (the control cards), to number errors by the deck. */
  sourceOffset?: number;
  /** For the other people's jobs: what their printout will hold (made when the job ends, once it has its number). */
  gen?: { statements: number; lines: number; seed: number };
}

export interface PlaceMove {
  /** Where the person is (or is going), and since when. */
  at: Place;
  from: Place;
  t0: Time;
  t1: Time;
  doing: string;
}

export type Place = 'window' | 'reader' | 'console' | 'tapes' | '1401' | 'pigeonholes';

/** Colleagues whose decks are in the queue (the Bench's own). */
const COLLEAGUES: [string, string][] = [
  ['R. ALLEN', 'WING LOADS'],
  ['M. BAKER', 'BEAM DEFLECTION TABLE'],
  ['J. COHEN', 'NEUTRON DIFFUSION'],
  ['S. DAVIS', 'ORBIT OF A PROBE'],
  ['P. EVANS', 'PAYROLL TEST'],
  ['L. FISHER', 'HEAT FLOW IN A SLAB'],
  ['T. GRANT', 'BRIDGE TRUSS'],
  ['K. HALL', 'MATRIX INVERSE 40 X 40'],
  ['B. IRVING', 'TIDE TABLES'],
  ['N. JONES', 'REACTOR SHIELDING'],
  ['C. KING', 'LEAST SQUARES FIT'],
  ['D. LEWIS', 'GEAR TOOTH STRESS'],
  ['E. MOORE', 'INVENTORY SIMULATION'],
  ['F. NASH', 'RANDOM WALK TEST'],
  ['G. OWEN', 'CHANNEL FLOW'],
  ['H. PRICE', 'STAR CATALOGUE REDUCTION'],
  ['A. QUINN', 'LINEAR PROGRAM'],
  ['V. ROSS', 'BOILER EFFICIENCY'],
];

export interface CenterOptions {
  /** Decks already waiting in the reader's hopper at the start (the morning's backlog). */
  backlog?: number;
  /** Mean minutes between other people's decks being handed in. */
  arrivalMinutes?: number;
  /** Your name on the job card. */
  you?: string;
}

/** The card reader as the 704's input-output library sees it: one card at a time, on request. */
export class Reader711 implements CardSource704 {
  readonly wake = new Emitter<void>();
  readonly reader: CardReader;
  private queue: PunchedCard[] = [];
  private waiting: PunchedCard | null = null;
  private feeding = false;
  private nextCycle = 0;
  /** Cards read since the job began. */
  read = 0;

  constructor(private readonly sim: Sim) {
    this.reader = new CardReader(sim, { mode: 'row-by-row', senseUs: READER_CARD_US, cycleUs: READER_CARD_US, rowOrder: IBM_NINE_EDGE_FIRST });
  }

  load(cards: PunchedCard[]): void {
    this.queue = [...cards];
    this.waiting = null;
    this.read = 0;
  }

  get left(): number {
    return this.queue.length + (this.waiting ? 1 : 0) + (this.feeding ? 1 : 0);
  }

  get ready(): boolean {
    return this.waiting !== null;
  }

  get exhausted(): boolean {
    return !this.waiting && !this.feeding && this.queue.length === 0;
  }

  request(): void {
    if (this.waiting || this.feeding) return;
    const card = this.queue.shift();
    if (!card) {
      this.wake.emit();
      return;
    }
    this.feeding = true;
    const start = Math.max(this.sim.now, this.nextCycle);
    this.nextCycle = start + READER_CARD_US;
    this.sim.at(start, () => {
      // read() brings the card on under the brushes (the reader's travel) as it senses it
      this.reader.read(card, () => {
        this.feeding = false;
        this.waiting = card;
        this.read++;
        this.wake.emit();
      });
    }, 'the reader feeds a card');
  }

  take(): (readonly number[])[] | null {
    const c = this.waiting;
    this.waiting = null;
    if (!c) return null;
    return Array.from({ length: 80 }, (_, i) => c.ibmColumn(i));
  }

  /** Throw away whatever is left (the operator clears the hopper between jobs). */
  clear(): PunchedCard[] {
    const rest = [...(this.waiting ? [this.waiting] : []), ...this.queue];
    this.queue = [];
    this.waiting = null;
    return rest;
  }

  dispose(): void {
    this.reader.dispose();
    this.wake.clear();
  }
}

/** A card's 80 columns as the 704 reads them (BCD; an unknown punch reads as a blank). */
export function cardText704(card: PunchedCard): string {
  let s = '';
  for (let c = 0; c < 80; c++) s += bcdChar(bcdFromPunches(card.ibmColumn(c)) ?? BCD_BLANK);
  return s;
}

export class Center {
  readonly cpu = new Ibm704();
  readonly runner: CpuRunner<Ibm704>;
  readonly reader: Reader711;
  readonly printer: LinePrinter;
  readonly changed = new Emitter<void>();
  /** Every job, in the order handed in. */
  readonly jobs: Job[] = [];
  readonly inTray: Job[] = [];
  readonly hopper: Job[] = [];
  running: Job | null = null;
  /** Jobs whose output is on the tape on the 704 now. */
  tape: Job[] = [];
  /** Tapes waiting at, or printing on, the 1401. */
  readonly toPrint: Job[][] = [];
  printing: Job | null = null;
  /** Pigeonholes: printouts filed by owner. */
  readonly pigeonholes = new Map<string, Job[]>();
  /** The 704 operator and the 1401 clerk, and what each is doing. */
  operator: PlaceMove;
  clerk: PlaceMove;
  /** The 704's state, for the view and the Wire lens. */
  busyWith: Job | null = null;
  /** The 704's job steps (a log line per step, for the Wire lens and the HUD). */
  readonly log = new Emitter<{ t: Time; job: Job; what: string }>();
  private nextId = 1;
  private collectAt: EventHandle | null = null;
  private tapeAt: EventHandle | null = null;
  private clerkBusy = false;
  private limitAt: EventHandle | null = null;
  private io: FortranIo;
  private readonly offs: (() => void)[] = [];

  constructor(
    readonly sim: Sim,
    paper: ConstructorParameters<typeof CpuRunner>[2],
    readonly opts: CenterOptions = {},
  ) {
    this.runner = new CpuRunner(sim, this.cpu, paper);
    this.reader = new Reader711(sim);
    this.printer = new LinePrinter(sim, IBM_1403_MODEL_2);
    this.io = new FortranIo(this.reader, { write: (l) => this.running?.printout.push(l) });
    this.operator = { at: 'console', from: 'console', t0: 0, t1: 0, doing: 'at the 704 console' };
    this.clerk = { at: '1401', from: '1401', t0: 0, t1: 0, doing: 'at the 1401' };
    this.offs.push(this.runner.changed.on((s) => s === 'halted' && this.myRunEnded()));
    this.makeOthers();
    this.startNext();
  }

  // --- the day's other jobs ------------------------------------------------------------------------------
  private makeOthers(): void {
    const rng = this.sim.rng;
    const backlog = this.opts.backlog ?? 6;
    const mean = this.opts.arrivalMinutes ?? 11;
    let k = 0;
    const other = (t: Time): Job => {
      const [owner, title] = COLLEAGUES[k++ % COLLEAGUES.length];
      const statements = 20 + Math.floor(rng.next() * 160);
      const cards = statements + 10 + Math.floor(rng.next() * 200);
      const runMin = 1 + rng.next() * 9;
      const machineUs = SETUP_US + cards * READER_CARD_US + compileTime(statements) + minutes(runMin);
      const outLines = 30 + Math.floor(rng.next() * 240);
      return { id: 0, owner, title, mine: false, deck: null, cards, status: 'in-tray', handedIn: t, machineUs, printout: [], gen: { statements, lines: outLines, seed: rng.int(1 << 30) } };
    };
    for (let i = 0; i < backlog; i++) {
      const j = other(-minutes(20 * (backlog - i)));
      j.id = this.nextId++;
      j.status = 'hopper';
      j.collected = 0;
      this.jobs.push(j);
      this.hopper.push(j);
    }
    // the rest of the day's decks, handed in at the window through the day
    let t = minutes(3);
    while (t < hours(8)) {
      const j = other(t);
      const at = t;
      this.sim.at(at, () => this.handIn(j), `${j.owner} hands in a deck`);
      t += minutes(mean * (0.4 + rng.next() * 1.2));
    }
  }

  // --- the window and the operator ---------------------------------------------------------------------
  /** A deck handed in at the window. */
  handIn(job: Job): Job {
    job.id = this.nextId++;
    job.status = 'in-tray';
    job.handedIn = this.sim.now;
    this.jobs.push(job);
    this.inTray.push(job);
    this.scheduleCollection();
    this.changed.emit();
    return job;
  }

  /** The next collection: on the next half hour. */
  get nextCollection(): Time | null {
    return this.collectAt ? this.collectAt.t : null;
  }

  private scheduleCollection(): void {
    if (this.collectAt && !this.collectAt.cancelled) return;
    const t = Math.ceil((this.sim.now + 1) / COLLECT_EVERY) * COLLECT_EVERY;
    this.collectAt = this.sim.at(t, () => this.collect(), 'the operator collects the in-tray');
  }

  private collect(): void {
    this.collectAt = null;
    if (!this.inTray.length) return;
    const decks = this.inTray.splice(0, this.inTray.length);
    // the operator walks to the window, takes the tray, and carries it back to the reader
    this.move('operator', 'window', WALK_US / 2, 'walks to the window for the in-tray');
    this.sim.after(WALK_US / 2, () => {
      this.move('operator', 'reader', WALK_US / 2, `carries ${decks.length} deck${decks.length > 1 ? 's' : ''} to the card reader`);
      this.sim.after(WALK_US / 2, () => {
        for (const j of decks) {
          j.status = 'hopper';
          j.collected = this.sim.now;
          this.hopper.push(j);
        }
        this.move('operator', 'console', sec(10), 'back at the console');
        this.changed.emit();
        this.startNext();
      }, 'the decks go behind the others in the hopper');
    }, 'the operator takes the in-tray');
    this.changed.emit();
  }

  private move(who: 'operator' | 'clerk', to: Place, dur: Time, doing: string): void {
    const p = who === 'operator' ? this.operator : this.clerk;
    const next: PlaceMove = { at: to, from: p.at, t0: this.sim.now, t1: this.sim.now + dur, doing };
    if (who === 'operator') this.operator = next;
    else this.clerk = next;
  }

  // --- the 704, one job after another ------------------------------------------------------------------
  private startNext(): void {
    if (this.running || !this.hopper.length) return;
    const job = this.hopper.shift()!;
    this.running = job;
    this.busyWith = job;
    job.status = 'setup';
    job.started = this.sim.now;
    this.log.emit({ t: this.sim.now, job, what: `the operator loads JOB ${job.id} (${job.owner})` });
    this.changed.emit();
    if (job.mine) this.sim.after(SETUP_US, () => this.readMine(job), 'the operator starts the FORTRAN compiler');
    else {
      job.status = 'reading';
      this.sim.after(job.machineUs, () => this.finish(job, 'ok'), `JOB ${job.id} ends`);
    }
  }

  private readMine(job: Job): void {
    job.status = 'reading';
    this.reader.load(job.deck ?? []);
    this.log.emit({ t: this.sim.now, job, what: 'the reader reads the job card and the source deck' });
    this.changed.emit();
    const source: string[] = [];
    let read = 0;
    let sawJob = false;
    let sawFortran = false;
    const abandon = (why: string) => {
      job.printout.push(`1JOB ${job.id}  ${job.owner}`, `0*** ${why} ***`, '0THE OPERATOR PUTS THE DECK ASIDE. NOTHING COMPILED.');
      this.finish(job, 'errors');
    };
    const next = () => {
      if (this.reader.ready) {
        const cols = this.reader.take()!;
        const text = cols.map((p) => bcdChar(bcdFromPunches(p) ?? BCD_BLANK)).join('');
        read++;
        if (!sawFortran) {
          // the monitor's control cards: * JOB first, then * FORTRAN
          const word = text.slice(1, 72).trim().split(/\s+/)[0] ?? '';
          if (text[0] !== '*') return abandon(read === 1 ? 'NO * JOB CARD: THE MONITOR DOES NOT KNOW WHOSE DECK THIS IS' : 'NO * FORTRAN CARD BEFORE THE PROGRAM');
          if (word === 'JOB') sawJob = true;
          else if (word === 'FORTRAN') {
            if (!sawJob) return abandon('NO * JOB CARD BEFORE * FORTRAN');
            sawFortran = true;
            job.sourceOffset = read;
          } else return abandon(`A CONTROL CARD THE MONITOR DOES NOT KNOW: * ${word}`);
        } else {
          source.push(text);
          if (splitDeck(source).endCard !== null) return this.compileMine(job, source);
        }
      }
      if (this.reader.exhausted) return sawFortran ? this.compileMine(job, source) : abandon('THE DECK ENDED BEFORE ITS PROGRAM');
      this.reader.request();
    };
    const off = this.reader.wake.on(() => this.sim.after(0, () => (this.running === job && job.status === 'reading' ? next() : off())));
    this.offs.push(off);
    next();
  }

  private compileMine(job: Job, source: string[]): void {
    job.status = 'compiling';
    job.source = source;
    const obj = compileFortran(source, { coreWords: this.cpu.core.size });
    job.object = obj;
    // number errors by the card of the deck they are on
    job.errors = obj.errors.map((e) => ({ ...e, card: e.card + (job.sourceOffset ?? 0) }));
    this.log.emit({ t: this.sim.now, job, what: `FORTRAN compiles ${obj.statements} statements` });
    this.changed.emit();
    this.sim.after(compileTime(obj.statements), () => {
      job.compiled = this.sim.now;
      job.printout.push(...listing(job, source, obj, job.sourceOffset ?? 0));
      if (!obj.ok) {
        job.printout.push(`0JOB ABANDONED: ${obj.errors.length} ERROR${obj.errors.length > 1 ? 'S' : ''}. NO OBJECT PROGRAM, NOTHING RUN.`);
        return this.finish(job, 'errors');
      }
      job.printout.push(`0OBJECT PROGRAM: ${obj.instructions} INSTRUCTIONS, ${obj.words.length} WORDS FROM LOCATION ${obj.origin.toString(8)} OCTAL.`);
      // the monitor reads the next card: * DATA means run the program on the cards behind it
      const startRun = () => {
        job.printout.push('0OUTPUT:');
        job.status = 'running';
        this.log.emit({ t: this.sim.now, job, what: 'the object program runs' });
        loadObject(this.cpu, obj, this.io);
        this.runner.resetCount();
        this.runner.run();
      this.limitAt = this.sim.after(RUN_LIMIT_US, () => {
        if (this.running !== job || job.status !== 'running') return;
        this.runner.abort();
        this.cpu.halt('time limit');
        job.printout.push('0*** TIME LIMIT: THE OPERATOR STOPPED THE JOB ***');
        this.finish(job, 'time limit');
      }, 'the time limit');
        this.changed.emit();
      };
      const dataCard = () => {
        if (this.reader.ready) {
          const cols = this.reader.take()!;
          const text = cols.map((p) => bcdChar(bcdFromPunches(p) ?? BCD_BLANK)).join('');
          if (text[0] === '*' && text.slice(1, 72).trim().split(/\s+/)[0] === 'DATA') return startRun();
          job.printout.push('0*** NO * DATA CARD AFTER THE PROGRAM: COMPILED, NOT RUN ***');
          return this.finish(job, 'errors');
        }
        if (this.reader.exhausted) {
          job.printout.push('0*** NO * DATA CARD AFTER THE PROGRAM: COMPILED, NOT RUN ***');
          return this.finish(job, 'errors');
        }
        const off = this.reader.wake.on(() => {
          off();
          this.sim.after(0, dataCard);
        });
        this.offs.push(off);
        this.reader.request();
      };
      dataCard();
    }, 'FORTRAN finishes compiling');
  }

  private myRunEnded(): void {
    const job = this.running;
    if (!job || !job.mine || job.status !== 'running') return;
    this.sim.cancel(this.limitAt);
    job.instructions = this.runner.count;
    const reason = this.cpu.haltReason ?? '';
    let result: Job['result'] = 'ok';
    if (/END OF FILE/.test(reason)) {
      result = 'end of file';
      job.printout.push(`0*** ${reason.toUpperCase()} ***`);
    } else if (!/halt and proceed/.test(reason)) {
      result = 'stopped';
      job.printout.push(`0*** THE 704 STOPPED: ${reason.toUpperCase()} ***`);
    }
    this.finish(job, result);
  }

  private finish(job: Job, result: NonNullable<Job['result']>): void {
    if (this.running !== job) return;
    job.result = result;
    job.ended = this.sim.now;
    if (job.mine) {
      job.machineUs = this.sim.now - (job.started ?? this.sim.now);
      this.reader.clear();
      job.printout.push(`0END OF JOB ${job.id}.  704 TIME ${fmtMin(job.machineUs)}.  ${job.instructions ?? 0} ORDERS OBEYED.`);
    } else if (job.gen) job.printout = otherPrintout(job, job.gen.statements, job.gen.lines, new Rng(job.gen.seed));
    job.status = 'on-tape';
    this.tape.push(job);
    this.running = null;
    this.busyWith = null;
    this.log.emit({ t: this.sim.now, job, what: `JOB ${job.id} ends (${result}); its printout is on the output tape` });
    this.scheduleTapeChange();
    this.changed.emit();
    this.startNext();
  }

  // --- the output tape, the 1401 and the pigeonholes -----------------------------------------------------
  get nextTapeChange(): Time | null {
    return this.tapeAt ? this.tapeAt.t : null;
  }

  private scheduleTapeChange(): void {
    if (this.tapeAt && !this.tapeAt.cancelled) return;
    const t = Math.ceil((this.sim.now + 1) / TAPE_EVERY) * TAPE_EVERY;
    this.tapeAt = this.sim.at(t, () => this.changeTape(), 'the output tape goes to the 1401');
  }

  private changeTape(): void {
    this.tapeAt = null;
    if (!this.tape.length) return;
    const batch = this.tape.splice(0, this.tape.length);
    this.log.emit({ t: this.sim.now, job: batch[0], what: `the output tape (${batch.length} jobs) is rewound and carried to the 1401` });
    this.sim.after(REWIND_US + WALK_US, () => {
      this.toPrint.push(batch);
      this.printTapes();
    }, 'the tape is mounted on the 1401');
    this.changed.emit();
  }

  private printTapes(): void {
    if (this.clerkBusy) return;
    const batch = this.toPrint.shift();
    if (!batch) return;
    this.clerkBusy = true;
    this.move('clerk', '1401', sec(5), 'prints the output tape on the 1403');
    let i = 0;
    const one = () => {
      const job = batch[i++];
      if (!job) return this.fileBatch(batch);
      job.status = 'printing';
      this.printing = job;
      this.changed.emit();
      const lines = job.printout;
      lines.forEach((l, k) =>
        this.printer.printControlled(l, {
          tag: `job ${job.id}`,
          done: k === lines.length - 1 ? () => ((job.printed = this.sim.now), this.changed.emit(), one()) : undefined,
        }),
      );
      if (!lines.length) one();
    };
    one();
  }

  private fileBatch(batch: Job[]): void {
    this.printing = null;
    this.move('clerk', 'pigeonholes', WALK_US / 2, 'tears the printouts apart and files them');
    batch.forEach((job, k) => {
      this.sim.after(WALK_US / 2 + FILE_US * (k + 1), () => {
        job.status = 'filed';
        job.filed = this.sim.now;
        const hole = this.pigeonholes.get(job.owner) ?? [];
        hole.push(job);
        this.pigeonholes.set(job.owner, hole);
        // the others come for their printouts in their own time (20 to 80 minutes; assumed)
        if (!job.mine)
          this.sim.after(minutes(20 + this.sim.rng.next() * 60), () => {
            const h = this.pigeonholes.get(job.owner);
            const i = h?.indexOf(job) ?? -1;
            if (h && i >= 0) h.splice(i, 1);
            this.changed.emit();
          }, `${job.owner} collects a printout`);
        this.changed.emit();
      }, `JOB ${job.id} goes in ${job.owner}'s pigeonhole`);
    });
    this.sim.after(WALK_US / 2 + FILE_US * batch.length + WALK_US / 2, () => {
      this.clerkBusy = false;
      this.move('clerk', '1401', WALK_US / 2, 'back at the 1401');
      this.printTapes();
    }, 'the clerk goes back to the 1401');
  }

  /** The decks ahead of a job in the hopper (and the one running). */
  ahead(job: Job): number {
    const i = this.hopper.indexOf(job);
    if (i >= 0) return i + (this.running ? 1 : 0);
    if (this.inTray.includes(job)) return this.hopper.length + (this.running ? 1 : 0);
    return 0;
  }

  dispose(): void {
    for (const o of this.offs) o();
    this.sim.cancel(this.collectAt);
    this.sim.cancel(this.tapeAt);
    this.sim.cancel(this.limitAt);
    this.runner.dispose();
    this.reader.dispose();
    this.printer.dispose();
    this.io.dispose();
    this.changed.clear();
    this.log.clear();
  }
}

function fmtMin(t: Time): string {
  const m = Math.floor(t / 6e7);
  const s = Math.round((t - m * 6e7) / 1e6);
  return `${m} MIN ${String(s).padStart(2, '0')} S`;
}

/** Your job's listing: a banner, the source cards as the reader read them (numbered as cards of the deck), errors under the cards they were found on. */
export function listing(job: Job, source: string[], obj: ObjectProgram704, offset = 0): string[] {
  const out: string[] = [];
  out.push(`1JOB ${String(job.id).padEnd(4)}  ${job.owner.padEnd(16)}  ${job.title}`);
  out.push(' ');
  out.push(` FORTRAN SOURCE PROGRAM, ${source.length} CARDS.`);
  out.push(' ');
  const byCard = new Map<number, FortranError[]>();
  for (const e of obj.errors) byCard.set(e.card, [...(byCard.get(e.card) ?? []), e]);
  source.forEach((text, i) => {
    out.push(`  ${String(i + 1 + offset).padStart(4)}   ${col80(text).slice(0, 72).replace(/\s+$/, '')}`);
    for (const e of byCard.get(i) ?? []) out.push(`         *** ERROR IN CARD ${i + 1 + offset}: ${e.message} ***`);
  });
  for (const e of obj.errors) if (e.card >= source.length) out.push(`         *** ERROR: ${e.message} ***`);
  return out;
}

function otherPrintout(job: Job, statements: number, lines: number, rng: Rng): string[] {
  const out = [`1JOB ${String(job.id).padEnd(4)}  ${job.owner.padEnd(16)}  ${job.title}`, ` FORTRAN SOURCE PROGRAM, ${statements} STATEMENTS.`, '0OUTPUT:'];
  for (let i = 0; i < lines; i++) {
    const a = rng.range(-100, 100).toFixed(4);
    const b = rng.range(0, 2).toExponential(4).toUpperCase().replace('E+', 'E ');
    out.push(` ${String(i + 1).padStart(5)}  ${a.padStart(12)}  ${b.padStart(14)}`);
  }
  return out;
}
