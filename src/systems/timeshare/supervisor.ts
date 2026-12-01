/**
 * The time-sharing supervisor, headless, on the sim clock (born at G3, CTSS;
 * reused by G5's Unix and the 1986 lab). Many users at many terminals share
 * one processor and one core memory:
 *
 *  - Each user's terminal line is attached here (a TerminalPort from the
 *    terminal system). Characters arrive on the line; the supervisor takes
 *    them at each clock interrupt, builds lines, and on a RETURN either starts
 *    a command (the user was at command level) or gives the line to the
 *    program waiting for it.
 *  - A clock interrupts the processor every `clockPeriod` (CTSS: 200 ms). At
 *    each interrupt the supervisor reads the consoles, wakes programs whose
 *    output has drained, ages the queues, and lets the scheduling policy
 *    preempt the running program.
 *  - To run a program its core image must be in core: the core model says
 *    what must be dumped and loaded, and the devices how long it takes. The
 *    processor waits through the swap (CTSS did not overlap them).
 *  - A program that waits for its slow terminal (a line to be typed, its
 *    output to be printed) is not scheduled until it can go on.
 *  - Every user's processor time and swap time are counted, for the ready
 *    message and the load figures.
 *
 * The system on top (G3's CTSS commands, G4's Multics commands, G5's shell)
 * supplies `command(session, line)`, which turns a command line into a job.
 * See README.md.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import type { PortChar, TerminalPort } from '../terminal/line';
import type { CoreModel, Image, SwapPlan, Transfer } from './core';
import type { SwapDevice } from './devices';
import { Job, type JobSpec } from './job';
import type { Queued, SchedulingPolicy } from './policy';

/** A user's status, as CTSS numbered them (Saltzer 1965, App. 4.A). */
export type SessionState = 'dead' | 'dormant' | 'working' | 'waiting-command' | 'input-wait' | 'output-wait';
export const STATE_NUMBER: Record<SessionState, number> = { dead: 0, dormant: 1, working: 2, 'waiting-command': 3, 'input-wait': 4, 'output-wait': 5 };
/** Short names for tables. */
export const STATE_SHORT: Record<SessionState, string> = { dead: 'dead', dormant: 'dormant', working: 'ready', 'waiting-command': 'cmd', 'input-wait': 'in-wait', 'output-wait': 'out-wait' };

export interface ConsoleOptions {
  /** The system sends each character back as it arrives (full duplex). Default false: the terminal prints its own typing. */
  echo?: boolean;
  /** Turn the characters typed into the line the program reads (erase, kill, case escapes). Default: as typed. */
  canonical?(typed: string): string;
  /** Turn a program's text into what this terminal can print (capitals, escapes). Default: as written. */
  render?(text: string): string;
  /** Sent for '\n' in output. Default CR LF. */
  newline?: string;
  /** BREAK pushes that quit a running program (CTSS: two). Default 2. */
  breaksToQuit?: number;
}

/** One user's terminal as the supervisor sees it. */
export class Console {
  /** Characters the line has received that the supervisor hasn't taken yet. */
  readonly pending: PortChar[] = [];
  /** The line being typed, as received. */
  typed = '';
  /** Complete lines, waiting to be read. */
  readonly lines: string[] = [];
  /** Echo is suppressed while a password is read. */
  echoOff = false;
  /** BREAK pushes since the running program started. */
  breaks = 0;
  lastBreak = -Infinity;
  /** Characters typed and printed through this console. */
  charsIn = 0;
  charsOut = 0;
  private lastIn = -1;

  constructor(
    readonly port: TerminalPort,
    readonly opts: ConsoleOptions,
  ) {}

  /** Characters in the line's output buffer (queued and going out). */
  get buffered(): number {
    return this.port.queued + (this.port.idle ? 0 : 1);
  }

  /** Text as this terminal prints it, with its line ends. */
  render(text: string): string {
    const t = this.opts.render ? this.opts.render(text) : text;
    return t.replace(/\r?\n/g, this.opts.newline ?? '\r\n');
  }

  /** @internal a character arrived on the line (the line hardware's buffer). */
  receive(c: PortChar): void {
    this.pending.push(c);
    this.charsIn++;
    if (this.opts.echo && !this.echoOff && !c.framingError) {
      if (c.code === 0x0a && this.lastIn === 0x0d) {
        /* the RETURN already went back as CR LF */
      } else if (c.code === 0x0d) this.port.send('\r\n');
      else if (c.code >= 0x20 && c.code < 0x7f) this.port.send(c.code);
    }
    this.lastIn = c.code;
  }
}

/** One user's place in the system: a line and whoever is logged in on it, or a user with no terminal on the bench. */
export class Session implements Image, Queued {
  /** Who is logged in ('M1416 3711'), or null. */
  user: string | null = null;
  /** The system's own per-user data (directories, working directory, account names). */
  data: Record<string, unknown> = {};
  state: SessionState = 'dead';
  job: Job | null = null;
  /** A program stopped by a quit or left dormant, which START or RESUME can continue. */
  dormantJob: Job | null = null;
  // Image
  words = 0;
  low = 0;
  device: SwapDevice | null = null;
  lastRan = -Infinity;
  // Queued
  level = 0;
  levelSince = 0;
  /** Processor and swap time charged since the last ready message, µs. */
  cpu = 0;
  swap = 0;
  /** Since login. */
  cpuTotal = 0;
  swapTotal = 0;
  loginAt: Time | null = null;
  /** Commands run, and their timings, newest last (kept to 200). */
  readonly history: JobRecord[] = [];
  /** Swap time charged to the job now running. */
  jobSwap = 0;
  /** When it entered its present state. */
  since = 0;

  constructor(
    readonly id: number,
    readonly label: string,
    readonly console: Console | null,
    /** A colour for the Inside view. */
    public color: string,
    /** A user with no terminal on the bench (the load). */
    readonly synthetic = false,
  ) {}

  /** At command level: nothing running or waiting to run. */
  get atCommandLevel(): boolean {
    return this.state === 'dead' || this.state === 'dormant';
  }
}

/** One command, from being accepted to its end. */
export interface JobRecord {
  session: number;
  name: string;
  accepted: Time;
  ended: Time;
  /** Processor time it had, µs (with the supervisor's overhead). */
  cpu: Time;
  /** Swap time charged to it. */
  swap: Time;
  how: 'dead' | 'dormant' | 'quit';
}

/**
 * A stretch of the processor's time, for the Inside view's bars. Generic in
 * who ran (`S`): the supervisor's sessions here, a Unix kernel's processes in
 * src/systems/unix (whose timeline has the same shape).
 */
export interface Segment<S = Session> {
  t0: Time;
  t1: Time;
  kind: 'run' | 'swap' | 'idle';
  session: S | null;
  /** For a swap: what moved. */
  transfers?: Transfer[];
}

export interface TickInfo {
  n: number;
  t: Time;
  running: Session | null;
  swapping: Session | null;
}

export interface SupervisorOptions {
  name?: string;
  core: CoreModel;
  policy: SchedulingPolicy<Session>;
  /** The clock interrupt. CTSS: every 200 ms. */
  clockPeriod?: Time;
  /** The supervisor's share of the processor: a base fraction plus a fraction per logged-in user. */
  overhead?: { base: number; perUser: number };
  /** A background batch job that runs whenever no user is ready (CTSS's FMS background). */
  background?: { label: string; words: number } | null;
  /** Each console's output buffer, characters: a program waits (output wait) when it is full, and runs again when it drains below `resume`. */
  outputBuffer?: { chars: number; resume: number };
  /** Messages the supervisor types at command level. */
  messages?: {
    /** When a command line is accepted ('W 1315.1', 'WAIT,'). */
    accepted?(s: Session, line: string): string | null;
    /** When a program ends and the user is back at command level ('R .016+.033', 'READY.'). */
    ready?(s: Session, how: 'dead' | 'dormant' | 'quit'): string | null;
  };
  /** The command level: a line typed there. Return a job to run, or null for nothing. */
  command?(s: Session, line: string): JobSpec | null;
}

type Cpu =
  | { kind: 'idle'; since: Time }
  | { kind: 'swap'; session: Session; since: Time; plan: SwapPlan; event: EventHandle }
  | { kind: 'run'; session: Session; since: Time; allot: Time; used: Time; segStart: Time; rate: number; event: EventHandle | null };

const PALETTE = ['#e8b04a', '#5fb0e0', '#79d08a', '#e07a9a', '#b392f0', '#e0915a', '#58c8b8', '#c8c860'];

export class Supervisor {
  readonly name: string;
  readonly sessions: Session[] = [];
  readonly background: Session | null;
  readonly core: CoreModel;
  readonly policy: SchedulingPolicy<Session>;
  readonly clockPeriod: Time;
  readonly opts: SupervisorOptions;
  /** The processor's time, newest last (kept to 4000 segments). */
  readonly timeline: Segment[] = [];
  /** Every command finished, newest last (kept to 2000). */
  readonly records: JobRecord[] = [];
  /** Clock interrupts so far. */
  ticks = 0;
  /** Processor time used by users, by swapping, idle, µs, since the start. */
  busyTime = 0;
  swapTime = 0;

  readonly ticked = new Emitter<TickInfo>();
  readonly swapped = new Emitter<{ plan: SwapPlan; t0: Time; t1: Time }>();
  readonly finished = new Emitter<JobRecord>();
  readonly stateChanged = new Emitter<{ s: Session; from: SessionState; to: SessionState }>();
  readonly changed = new Emitter<void>();

  private cpu: Cpu;
  private clock: EventHandle | null = null;
  private disposed = false;
  private readonly offs: (() => void)[] = [];
  private readonly timers = new Set<EventHandle>();
  private lastRunning: Session | null = null;
  private nextId = 1;

  constructor(
    readonly sim: Sim,
    opts: SupervisorOptions,
  ) {
    this.opts = opts;
    this.name = opts.name ?? 'the supervisor';
    this.core = opts.core;
    this.policy = opts.policy;
    this.clockPeriod = opts.clockPeriod ?? ms(200);
    this.cpu = { kind: 'idle', since: sim.now };
    if (opts.background) {
      const bg = new Session(0, opts.background.label, null, '#8a8f98', true);
      bg.user = 'background';
      bg.words = opts.background.words;
      bg.low = 0; // the machine was running before the bench opened: the background job is in core
      bg.state = 'working';
      this.background = bg;
    } else this.background = null;
  }

  /**
   * The clock interrupt comes every `clockPeriod`, on that grid, for as long
   * as the machine runs. It is simulated only while it can change something
   * (a program to run or preempt, characters to take from a line); while
   * every user sits at command level it is left out, which changes nothing.
   */
  private armClock(): void {
    if (this.clock || this.disposed) return;
    const p = this.clockPeriod;
    const at = (Math.floor(this.sim.now / p + 1e-9) + 1) * p;
    this.clock = this.sim.at(
      at,
      () => {
        this.clock = null;
        this.tick();
        if (this.needsClock()) this.armClock();
      },
      'the clock interrupts the processor',
    );
  }

  private needsClock(): boolean {
    const c = this.cpu;
    if (c.kind === 'swap' || (c.kind === 'run' && c.session !== this.background)) return true;
    for (const s of this.sessions) {
      if (s.job) return true;
      const con = s.console;
      if (con && (con.pending.length || con.lines.length)) return true;
    }
    return false;
  }

  // ---- terminals and users ---------------------------------------------------------------------------------

  /** Attach a terminal line. Returns its session (nobody logged in yet). */
  attach(port: TerminalPort, opts: ConsoleOptions & { label?: string; color?: string } = {}): Session {
    const id = this.nextId++;
    const con = new Console(port, opts);
    const s = new Session(id, opts.label ?? port.name, con, opts.color ?? PALETTE[(id - 1) % PALETTE.length]);
    this.offs.push(
      port.received.on((c) => {
        con.receive(c);
        this.armClock();
      }),
    );
    this.sessions.push(s);
    this.changed.emit();
    return s;
  }

  /** A user with no terminal on the bench (the load: people elsewhere on campus). */
  addUser(label: string, color = '#9aa3ad'): Session {
    const s = new Session(this.nextId++, label, null, color, true);
    this.sessions.push(s);
    this.changed.emit();
    return s;
  }

  /** Take a user away (a load user leaving). Their program is stopped. */
  removeUser(s: Session): void {
    this.logout(s);
    const i = this.sessions.indexOf(s);
    if (i >= 0) this.sessions.splice(i, 1);
    this.changed.emit();
  }

  /** Log a user in on a session. */
  login(s: Session, user: string): void {
    s.user = user;
    s.loginAt = this.sim.now;
    s.cpuTotal = 0;
    s.swapTotal = 0;
    this.changed.emit();
  }

  /** Log the user out: any program is stopped and its core image scrapped. */
  logout(s: Session): void {
    this.stopJob(s);
    s.dormantJob = null;
    this.core.release(s);
    s.user = null;
    s.loginAt = null;
    s.data = {};
    this.setState(s, 'dead');
    this.changed.emit();
  }

  /** Users logged in (the background aside). */
  get loggedIn(): Session[] {
    return this.sessions.filter((s) => s.user !== null);
  }

  /** The supervisor types on a user's terminal (its own messages: not held by the output buffer). */
  say(s: Session, text: string): void {
    const c = s.console;
    if (!c || !c.port.terminalOnLine) return;
    const out = c.render(text);
    c.charsOut += out.length;
    c.port.send(out);
  }

  /** Start a job for a user at command level, as if its command line had just been typed. */
  startJob(s: Session, spec: JobSpec): void {
    if (s.job) this.stopJob(s);
    if (spec.from === 'image' && s.words > 0) {
      /* the program in the user's own core image (START, RESUME): it stays where it is, in core or dumped */
    } else {
      this.core.release(s);
      s.words = spec.words;
      s.low = spec.words; // not in core: it comes from the command files
      s.device = null;
    }
    s.dormantJob = null;
    s.job = new Job(spec, this.sim.now);
    s.jobSwap = 0;
    if (s.console) s.console.breaks = 0;
    this.setState(s, 'waiting-command');
    this.policy.enter(s, 'command', this.sim.now);
    this.armClock();
    this.dispatch();
  }

  /** What the processor is doing now. */
  get running(): Session | null {
    return this.cpu.kind === 'run' ? this.cpu.session : null;
  }

  get swapping(): Session | null {
    return this.cpu.kind === 'swap' ? this.cpu.session : null;
  }

  /** The swap under way, if any. */
  get swap(): { plan: SwapPlan; since: Time; until: Time } | null {
    return this.cpu.kind === 'swap' ? { plan: this.cpu.plan, since: this.cpu.since, until: this.cpu.event.t } : null;
  }

  /** The supervisor's share of the processor now. */
  get overhead(): number {
    const o = this.opts.overhead ?? { base: 0, perUser: 0 };
    return Math.min(0.5, o.base + o.perUser * this.loggedIn.length);
  }

  /** Every core image (the users and the background). */
  images(): Session[] {
    return this.background ? [...this.sessions, this.background] : [...this.sessions];
  }

  /** Users ready to run (working or waiting command), the running one included. */
  get readyCount(): number {
    return this.sessions.filter((s) => s.state === 'working' || s.state === 'waiting-command').length;
  }

  /** Fraction of the processor in each use since `from` (default: the last 60 s). */
  utilization(from = this.sim.now - 60e6): { run: number; swap: number; idle: number; background: number } {
    const now = this.sim.now;
    let run = 0;
    let swap = 0;
    let bg = 0;
    const segs = [...this.timeline, ...this.openSegment()];
    for (const g of segs) {
      const a = Math.max(from, g.t0);
      const b = Math.min(now, g.t1);
      if (b <= a) continue;
      if (g.kind === 'run') {
        if (g.session === this.background) bg += b - a;
        else run += b - a;
      } else if (g.kind === 'swap') swap += b - a;
    }
    const span = Math.max(1, now - Math.max(from, 0));
    return { run: run / span, swap: swap / span, background: bg / span, idle: Math.max(0, 1 - (run + swap + bg) / span) };
  }

  /** The segment in progress (for drawing up to now). */
  openSegment(): Segment[] {
    const now = this.sim.now;
    const c = this.cpu;
    if (c.kind === 'idle') return [{ t0: c.since, t1: now, kind: 'idle', session: null }];
    if (c.kind === 'swap') return [{ t0: c.since, t1: now, kind: 'swap', session: c.session, transfers: c.plan.transfers }];
    return [{ t0: c.since, t1: now, kind: 'run', session: c.session }];
  }

  dispose(): void {
    this.disposed = true;
    this.sim.cancel(this.clock);
    for (const off of this.offs) off();
    for (const h of this.timers) this.sim.cancel(h);
    if (this.cpu.kind === 'swap') this.sim.cancel(this.cpu.event);
    if (this.cpu.kind === 'run') this.sim.cancel(this.cpu.event);
    for (const s of this.sessions) s.job?.stop();
    this.ticked.clear();
    this.swapped.clear();
    this.finished.clear();
    this.stateChanged.clear();
    this.changed.clear();
  }

  // ---- the clock interrupt -------------------------------------------------------------------------------

  private tick(): void {
    this.ticks++;
    const now = this.sim.now;
    for (const s of this.sessions) if (s.console) this.scan(s);
    const buf = this.opts.outputBuffer ?? { chars: 216, resume: 72 };
    for (const s of this.sessions) {
      if (s.state === 'output-wait' && s.console && s.console.buffered <= buf.resume) this.unblock(s);
      if (s.state === 'output-wait' && s.console && !s.console.port.terminalOnLine) this.unblock(s);
    }
    this.policy.tick(now);
    const c = this.cpu;
    if (c.kind === 'run') {
      const cand = this.policy.peek();
      if (cand) {
        if (c.session === this.background) this.preempt();
        else {
          const ran = c.used + (c.event ? now - c.segStart : 0);
          if (this.policy.preempts(cand, c.session, ran)) this.preempt();
        }
      }
    }
    this.dispatch();
    this.ticked.emit({ n: Math.round(now / this.clockPeriod), t: now, running: this.running, swapping: this.swapping });
  }

  /** Take the characters a console's line has received: build lines, and act on each RETURN. */
  private scan(s: Session): void {
    const con = s.console!;
    if (!con.pending.length) return;
    const chars = con.pending.splice(0, con.pending.length);
    for (const c of chars) {
      if (c.framingError) {
        // the line held open: one push of BREAK (its several frames count once)
        if (c.t - con.lastBreak > ms(400)) this.breakPushed(s);
        con.lastBreak = c.t;
        continue;
      }
      const code = c.code;
      if (code === 0x0d) {
        const line = con.opts.canonical ? con.opts.canonical(con.typed) : con.typed;
        con.typed = '';
        con.lines.push(line);
        this.lineDone(s);
      } else if (code === 0x0a || code === 0x00 || code === 0x7f) {
        /* LINE FEED, blank tape and RUB OUT carry nothing */
      } else if (code >= 0x20 && code < 0x7f) con.typed += String.fromCharCode(code);
    }
  }

  private breakPushed(s: Session): void {
    const con = s.console!;
    if (s.atCommandLevel) {
      con.typed = '';
      return;
    }
    con.breaks++;
    if (con.breaks >= (con.opts.breaksToQuit ?? 2)) this.quit(s);
  }

  /** A complete line: start a command, or wake the program waiting for it, or keep it for later. */
  private lineDone(s: Session): void {
    const con = s.console!;
    if (s.state === 'input-wait' && s.job?.op.op === 'read') {
      con.echoOff = false;
      this.unblock(s);
      return;
    }
    if (s.atCommandLevel && !s.job) {
      const line = con.lines.shift()!;
      this.commandLine(s, line);
    }
  }

  private commandLine(s: Session, line: string): void {
    if (!line.trim()) return;
    const spec = this.opts.command?.(s, line) ?? null;
    if (!spec) return;
    const w = this.opts.messages?.accepted?.(s, line);
    if (w) this.say(s, w);
    this.startJob(s, spec);
  }

  // ---- dispatching -------------------------------------------------------------------------------------------

  private dispatch(): void {
    if (this.cpu.kind !== 'idle') return;
    let next: Session | null = this.policy.peek();
    if (next) this.policy.take(next);
    else if (this.background) next = this.background;
    else return;
    const plan = this.core.plan(next, this.images(), this.lastRunning, this.sim.rng);
    if (plan.time > 0) {
      this.closeSegment();
      const s = next;
      const t0 = this.sim.now;
      const event = this.sim.after(
        plan.time,
        () => {
          this.core.commit(plan);
          this.chargeSwap(plan);
          this.timeline.push({ t0, t1: this.sim.now, kind: 'swap', session: s, transfers: plan.transfers });
          this.trimTimeline();
          this.swapTime += this.sim.now - t0;
          this.swapped.emit({ plan, t0, t1: this.sim.now });
          this.cpu = { kind: 'idle', since: this.sim.now };
          if (s === this.background || s.state === 'working' || s.state === 'waiting-command') this.startRun(s);
          else this.dispatch();
        },
        `swapping ${s.label} into core`,
      );
      this.cpu = { kind: 'swap', session: s, since: t0, plan, event };
      this.changed.emit();
      return;
    }
    this.startRun(next);
  }

  /**
   * CTSS's charging rules (Saltzer 1965, simplified): a user pays for his own
   * load and his own dump; the background never pays, and the user who
   * displaces it pays for its dump up to 3 seconds (BGMAX).
   */
  private chargeSwap(plan: SwapPlan): void {
    const pay = (who: Session, t: Time) => {
      who.swap += t;
      who.swapTotal += t;
      if (who.job) who.jobSwap += t;
    };
    let bgBudget = sec(3);
    const next = plan.next as Session;
    for (const t of plan.transfers) {
      const who = t.image as Session;
      if (who !== this.background) pay(who, t.time);
      else if (next !== this.background) {
        const share = Math.min(bgBudget, t.time);
        bgBudget -= share;
        pay(next, share);
      }
    }
  }

  private startRun(s: Session): void {
    this.closeSegment();
    const allot = s === this.background ? Infinity : this.policy.allotment(s);
    this.cpu = { kind: 'run', session: s, since: this.sim.now, allot, used: 0, segStart: this.sim.now, rate: 1, event: null };
    s.lastRan = this.sim.now;
    this.lastRunning = s;
    if (s.state === 'waiting-command') this.setState(s, 'working');
    this.changed.emit();
    this.proceed();
  }

  /** The running program goes on: its instant operations, then a stretch of computing. */
  private proceed(): void {
    const c = this.cpu;
    if (c.kind !== 'run') return;
    const s = c.session;
    if (s === this.background) {
      c.rate = 1 - this.overhead;
      c.segStart = this.sim.now;
      c.event = null; // runs until something else is ready (the next clock interrupt preempts it)
      return;
    }
    for (let guard = 0; guard < 10_000; guard++) {
      const job = s.job;
      if (!job) return this.endRun();
      const op = job.op;
      if (op.op === 'compute') {
        if (job.left <= 0.5) {
          job.advance(undefined);
          continue;
        }
        const allowLeft = c.allot - c.used;
        if (allowLeft <= 0.5) {
          this.policy.expired(s, this.sim.now);
          return this.endRun();
        }
        c.rate = 1 - this.overhead;
        const dt = Math.min(job.left / c.rate, allowLeft);
        c.segStart = this.sim.now;
        c.event = this.sim.after(dt, () => this.segmentEnd(), `${s.label} computes`);
        return;
      }
      if (op.op === 'print') {
        if (this.output(s, job)) {
          job.advance(undefined);
          continue;
        }
        this.setState(s, 'output-wait');
        return this.endRun();
      }
      if (op.op === 'read') {
        const con = s.console;
        if (con && con.lines.length) {
          const line = con.lines.shift()!;
          con.echoOff = false;
          job.advance(line);
          continue;
        }
        if (con && op.echo === false) con.echoOff = true;
        if (!con) {
          // a user with no terminal reads an empty line
          job.advance('');
          continue;
        }
        this.setState(s, 'input-wait');
        return this.endRun();
      }
      if (op.op === 'pause') {
        this.setState(s, 'input-wait');
        const h = this.sim.after(
          op.time,
          () => {
            this.timers.delete(h);
            if (s.job !== job || s.state !== 'input-wait') return;
            job.advance(undefined);
            this.unblock(s);
          },
          `${s.label} at the console`,
        );
        this.timers.add(h);
        return this.endRun();
      }
      // exit
      this.finish(s, op.dormant ? 'dormant' : 'dead');
      return this.endRun();
    }
  }

  private segmentEnd(): void {
    const c = this.cpu;
    if (c.kind !== 'run' || !c.event) return;
    const s = c.session;
    this.account(c);
    c.event = null;
    const job = s.job;
    if (!job) return this.endRun();
    if (job.left <= 0.5) {
      job.left = 0;
      job.advance(undefined);
      this.proceed();
      return;
    }
    // the allotment is used up
    this.policy.expired(s, this.sim.now);
    this.endRun();
  }

  /** Count the processor time of the stretch just run. */
  private account(c: Extract<Cpu, { kind: 'run' }>): void {
    const el = this.sim.now - c.segStart;
    if (el <= 0) return;
    const s = c.session;
    c.used += el;
    s.cpu += el;
    s.cpuTotal += el;
    this.busyTime += el;
    const job = s.job;
    if (job && s !== this.background) {
      job.cpu += el;
      job.left = Math.max(0, job.left - el * c.rate);
    }
    c.segStart = this.sim.now;
  }

  /** The running program gives up the processor (blocked, finished, expired or preempted). */
  private endRun(): void {
    const c = this.cpu;
    if (c.kind === 'run') {
      if (c.event) {
        this.sim.cancel(c.event);
        this.account(c);
        c.event = null;
      } else if (c.session === this.background) this.account(c);
      this.closeSegment();
      this.cpu = { kind: 'idle', since: this.sim.now };
    }
    this.changed.emit();
    this.dispatch();
  }

  private preempt(): void {
    const c = this.cpu;
    if (c.kind !== 'run') return;
    const s = c.session;
    if (c.event) {
      this.sim.cancel(c.event);
      this.account(c);
      c.event = null;
    } else if (s === this.background) this.account(c);
    this.closeSegment();
    this.cpu = { kind: 'idle', since: this.sim.now };
    if (s !== this.background && s.job) this.policy.enter(s, 'preempted', this.sim.now);
    this.changed.emit();
    this.dispatch();
  }

  private closeSegment(): void {
    const now = this.sim.now;
    const c = this.cpu;
    if (c.kind === 'idle' && now > c.since) this.timeline.push({ t0: c.since, t1: now, kind: 'idle', session: null });
    if (c.kind === 'run' && now > c.since) this.timeline.push({ t0: c.since, t1: now, kind: 'run', session: c.session });
    if (c.kind !== 'swap') this.trimTimeline();
    if (c.kind === 'run') c.since = now;
    if (c.kind === 'idle') c.since = now;
  }

  private trimTimeline(): void {
    if (this.timeline.length > 6000) this.timeline.splice(0, this.timeline.length - 4000);
  }

  // ---- output, waits, endings ------------------------------------------------------------------------------

  /** Give a print operation's text to the terminal's buffer. True if it all went. */
  private output(s: Session, job: Job): boolean {
    const con = s.console;
    if (!con) {
      job.pendingOut = '';
      return true;
    }
    if (!con.port.terminalOnLine) {
      job.pendingOut = '';
      return true;
    }
    const cap = (this.opts.outputBuffer ?? { chars: 216, resume: 72 }).chars;
    const room = cap - con.buffered;
    if (room <= 0) return false;
    const text = con.render(job.pendingOut);
    // the rendered text may be longer than the source (CR LF, escapes): send the part that fits, keep the rest
    if (text.length <= room) {
      con.port.send(text);
      con.charsOut += text.length;
      job.pendingOut = '';
      return true;
    }
    // split the source so its rendering fits
    let n = job.pendingOut.length;
    while (n > 0 && con.render(job.pendingOut.slice(0, n)).length > room) n = Math.floor(n * 0.75);
    if (n <= 0) return false;
    const part = con.render(job.pendingOut.slice(0, n));
    con.port.send(part);
    con.charsOut += part.length;
    job.pendingOut = job.pendingOut.slice(n);
    return job.pendingOut.length === 0;
  }

  private unblock(s: Session): void {
    if (s.state !== 'input-wait' && s.state !== 'output-wait') return;
    this.setState(s, 'working');
    this.policy.enter(s, 'resume', this.sim.now);
    this.armClock();
    this.dispatch();
  }

  private finish(s: Session, how: 'dead' | 'dormant' | 'quit'): void {
    const job = s.job;
    if (!job) return;
    job.done = true;
    const rec: JobRecord = { session: s.id, name: job.name, accepted: job.started, ended: this.sim.now, cpu: job.cpu, swap: s.jobSwap, how };
    s.history.push(rec);
    if (s.history.length > 200) s.history.shift();
    this.records.push(rec);
    if (this.records.length > 3000) this.records.splice(0, this.records.length - 2000);
    this.policy.remove(s);
    s.job = null;
    if (how === 'dead') {
      this.core.release(s);
      s.dormantJob = null;
    } else s.dormantJob = job;
    this.setState(s, how === 'quit' ? 'dormant' : how);
    if (s.console) s.console.echoOff = false;
    const r = this.opts.messages?.ready?.(s, how);
    if (r) this.say(s, r);
    s.cpu = 0;
    s.swap = 0;
    this.finished.emit(rec);
    // lines typed while it ran: the next is a command
    const con = s.console;
    if (con && con.lines.length && s.user !== null) {
      const h = this.sim.after(
        1,
        () => {
          this.timers.delete(h);
          if (s.atCommandLevel && !s.job && con.lines.length) this.commandLine(s, con.lines.shift()!);
        },
        'the next command typed ahead',
      );
      this.timers.add(h);
    }
  }

  /** The quit signal: the running program stops (dormant) and the user is back at command level. */
  quit(s: Session): void {
    if (!s.job) return;
    if (this.running === s) {
      const c = this.cpu as Extract<Cpu, { kind: 'run' }>;
      if (c.event) {
        this.sim.cancel(c.event);
        this.account(c);
        c.event = null;
      }
      this.closeSegment();
      this.cpu = { kind: 'idle', since: this.sim.now };
    }
    s.console?.port.flush();
    s.job.stop();
    this.finish(s, 'quit');
    this.dispatch();
  }

  /** Stop a user's program without a ready message (logout). */
  private stopJob(s: Session): void {
    if (!s.job) return;
    if (this.running === s) {
      const c = this.cpu as Extract<Cpu, { kind: 'run' }>;
      if (c.event) this.sim.cancel(c.event);
      this.account(c);
      this.closeSegment();
      this.cpu = { kind: 'idle', since: this.sim.now };
      this.dispatch();
    }
    this.policy.remove(s);
    s.job.stop();
    s.job = null;
  }

  private setState(s: Session, to: SessionState): void {
    const from = s.state;
    if (from === to) return;
    s.state = to;
    s.since = this.sim.now;
    this.stateChanged.emit({ s, from, to });
  }
}
