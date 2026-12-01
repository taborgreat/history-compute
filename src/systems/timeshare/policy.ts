/**
 * Scheduling policies: who runs next, and for how long.
 *
 * CTSS's multi-level priority queue (Corbató, Merwin-Daggett and Daley 1962;
 * as implemented in CTSS system version 1A3, Saltzer, CTSS Technical Notes,
 * MAC-TR-16, 1965, pp. 26–31 and the listing of SCHEDL on pp. 42–49):
 *
 *  1. Users who are "working" or "waiting command" are kept in queues, one per
 *     priority level, numbered from 0 (MAXLVL = 8: nine levels).
 *  2. All users at level j run before any at level j+1.
 *  3. A user at level j may run 2^j quanta (TRUN = QUANTM x 2^j; QUANTM = 30
 *     sixtieths of a second, so level 2 runs 2 s, level 3 runs 4 s).
 *  4. A user who runs his 2^j quanta without finishing moves to level j+1.
 *  5. A user who waits QNTWAT (3600 sixtieths, 60 s) without running moves up
 *     to level j-1.
 *  6. A user starts at a level that depends on his program's length (LEVELF):
 *     FULLVL = 3 for 4096 words (FULLEN) or more, otherwise
 *     EMPLVL + ILOG2(LEN / (FULLEN / 2^(FULLVL-EMPLVL))) with EMPLVL = 2, so
 *     the time to load him is a fixed fraction of the time he may run.
 *  7. At the end of a clock burst a newcomer with higher priority preempts the
 *     running user if the running user has already run longer than the
 *     newcomer would be allowed to (PREMPT).
 *
 * The 1961 experimental system (Corbató et al. 1962) ran "a simple
 * round-robin": at the end of each quantum, waiting commands first, then the
 * working programs in turn, and the background job when there were none.
 */
import { ms, sec, type Time } from '../../core/time';

/** What a policy needs to know about a user. */
export interface Queued {
  readonly id: number;
  readonly label: string;
  /** Priority level (CTSS: 0 highest). */
  level: number;
  /** Size of the program, words. */
  words: number;
  /** When it last ran. */
  lastRan: Time;
  /** When it came to its present level. */
  levelSince: Time;
}

export type EnterReason = 'command' | 'resume' | 'preempted';

export interface QueueView<Q extends Queued = Queued> {
  level: number;
  /** 'level 2: 2 s', 'waiting commands' */
  label: string;
  members: Q[];
}

export interface SchedulingPolicy<Q extends Queued = Queued> {
  readonly name: string;
  /** Its parameters, as the people who ran it wrote them, for the Code lens. */
  readonly params: Record<string, string | number>;
  /** A new command (waiting command), a program back from an input or output wait, or one preempted. */
  enter(s: Q, why: EnterReason, now: Time): void;
  /** Off the queues: it blocked, finished, quit or logged out. */
  remove(s: Q): void;
  /** Who would run next (left on the queues). */
  peek(): Q | null;
  /** Take it off the queues: it is about to run. */
  take(s: Q): void;
  /** How long it may run in this burst, µs of processor time. */
  allotment(s: Q): Time;
  /** It ran its whole allotment without finishing. */
  expired(s: Q, now: Time): void;
  /** At a clock interrupt: should `candidate` (waiting) preempt `running`, which has run `ran` in this burst? */
  preempts(candidate: Q, running: Q, ran: Time): boolean;
  /** At a clock interrupt (aging). */
  tick(now: Time): void;
  /** The queues, highest priority first. */
  queues(): QueueView<Q>[];
  /** Is it on the queues? */
  has(s: Q): boolean;
}

export interface CtssParams {
  /** QUANTM: the shortest time the algorithm ever runs a user. */
  quantum: Time;
  /** MINLVL and MAXLVL. */
  minLevel: number;
  maxLevel: number;
  /** FULLEN, FULLVL, EMPLVL: the entry level by program length. */
  fullLength: number;
  fullLevel: number;
  emptyLevel: number;
  /** QNTWAT: waiting this long without running raises a user one level. */
  ageAfter: Time;
}

/** CTSS 1A3's parameters (Saltzer 1965, p. 42): QUANTM 30/60 s, MAXLVL 8, FULLEN 4096, FULLVL 3, EMPLVL 2, QNTWAT 60 s. */
export const CTSS_1965: CtssParams = {
  quantum: ms(500),
  minLevel: 0,
  maxLevel: 8,
  fullLength: 4096,
  fullLevel: 3,
  emptyLevel: 2,
  ageAfter: sec(60),
};

/** Integer log base 2 (ILOG2.): the position of the highest one bit; 0 for 0 and 1. */
export function ilog2(n: number): number {
  let k = 0;
  let v = Math.floor(n);
  while (v > 1) {
    v = Math.floor(v / 2);
    k++;
  }
  return k;
}

export class CtssMultiLevel<Q extends Queued = Queued> implements SchedulingPolicy<Q> {
  readonly name = 'CTSS multi-level priority queue';
  readonly p: CtssParams;
  private readonly levels: Q[][];

  constructor(p: Partial<CtssParams> = {}) {
    this.p = { ...CTSS_1965, ...p };
    this.levels = Array.from({ length: this.p.maxLevel + 1 }, () => []);
  }

  get params(): Record<string, string | number> {
    const p = this.p;
    return {
      'QUANTM (quantum)': `${p.quantum / 1000} ms`,
      'MINLVL, MAXLVL': `${p.minLevel}, ${p.maxLevel}`,
      'FULLEN (words)': p.fullLength,
      'FULLVL, EMPLVL': `${p.fullLevel}, ${p.emptyLevel}`,
      'QNTWAT (aging)': `${p.ageAfter / 1e6} s`,
    };
  }

  /** LEVELF: the entry level for a program of `words` words. */
  levelFor(words: number): number {
    const p = this.p;
    if (words >= p.fullLength) return p.fullLevel;
    const l = p.emptyLevel + ilog2(Math.floor(words / (p.fullLength / 2 ** (p.fullLevel - p.emptyLevel))));
    return Math.max(p.minLevel, Math.min(p.maxLevel, l));
  }

  /** TRUN: run time at a level. */
  runTime(level: number): Time {
    return this.p.quantum * 2 ** level;
  }

  enter(s: Q, why: EnterReason, now: Time): void {
    this.remove(s);
    if (why === 'preempted') {
      this.levels[s.level].unshift(s);
      return;
    }
    s.level = this.levelFor(s.words);
    s.levelSince = now;
    this.levels[s.level].push(s);
  }

  remove(s: Q): void {
    for (const q of this.levels) {
      const i = q.indexOf(s);
      if (i >= 0) q.splice(i, 1);
    }
  }

  has(s: Q): boolean {
    return this.levels.some((q) => q.includes(s));
  }

  peek(): Q | null {
    for (const q of this.levels) if (q.length) return q[0];
    return null;
  }

  take(s: Q): void {
    this.remove(s);
  }

  allotment(s: Q): Time {
    return this.runTime(s.level);
  }

  expired(s: Q, now: Time): void {
    this.remove(s);
    s.level = Math.min(this.p.maxLevel, s.level + 1);
    s.levelSince = now;
    this.levels[s.level].push(s);
  }

  preempts(candidate: Q, running: Q, ran: Time): boolean {
    return candidate.level < running.level && this.runTime(candidate.level) < ran;
  }

  tick(now: Time): void {
    for (let l = this.p.minLevel + 1; l < this.levels.length; l++) {
      for (const s of [...this.levels[l]]) {
        if (now - Math.max(s.lastRan, s.levelSince) < this.p.ageAfter) continue;
        this.remove(s);
        s.level = l - 1;
        s.levelSince = now;
        this.levels[l - 1].push(s);
      }
    }
  }

  queues(): QueueView<Q>[] {
    return this.levels.map((members, level) => ({ level, label: `level ${level}: ${fmtSec(this.runTime(level))}`, members: [...members] }));
  }
}

export interface RoundRobinParams {
  /** The burst every program gets in its turn. */
  quantum: Time;
}

/** The 1961 experimental system: waiting commands first, then a simple round-robin of working programs. */
export class ExperimentalRoundRobin<Q extends Queued = Queued> implements SchedulingPolicy<Q> {
  readonly name = 'round-robin, waiting commands first (1961)';
  readonly p: RoundRobinParams;
  private readonly commands: Q[] = [];
  private readonly working: Q[] = [];

  constructor(p: Partial<RoundRobinParams> = {}) {
    this.p = { quantum: ms(200), ...p };
  }

  get params(): Record<string, string | number> {
    return { quantum: `${this.p.quantum / 1000} ms`, order: 'waiting commands, then working programs in turn, then the background' };
  }

  enter(s: Q, why: EnterReason, now: Time): void {
    this.remove(s);
    s.levelSince = now;
    if (why === 'command') {
      s.level = 0;
      this.commands.push(s);
    } else if (why === 'preempted') {
      s.level = 1;
      this.working.unshift(s);
    } else {
      s.level = 1;
      this.working.push(s);
    }
  }

  remove(s: Q): void {
    for (const q of [this.commands, this.working]) {
      const i = q.indexOf(s);
      if (i >= 0) q.splice(i, 1);
    }
  }

  has(s: Q): boolean {
    return this.commands.includes(s) || this.working.includes(s);
  }

  peek(): Q | null {
    return this.commands[0] ?? this.working[0] ?? null;
  }

  take(s: Q): void {
    this.remove(s);
  }

  allotment(): Time {
    return this.p.quantum;
  }

  expired(s: Q, now: Time): void {
    this.remove(s);
    s.level = 1;
    s.levelSince = now;
    this.working.push(s);
  }

  /** Nothing breaks into a quantum: waiting commands start when it ends. */
  preempts(): boolean {
    return false;
  }

  tick(): void {}

  queues(): QueueView<Q>[] {
    return [
      { level: 0, label: 'waiting commands', members: [...this.commands] },
      { level: 1, label: `working: ${fmtSec(this.p.quantum)} each in turn`, members: [...this.working] },
    ];
  }
}

function fmtSec(t: Time): string {
  return t >= 1e6 ? `${+(t / 1e6).toFixed(1)} s` : `${Math.round(t / 1000)} ms`;
}
