/**
 * The load: users elsewhere on campus, sharing the same machine. Each one
 * thinks at the console, types a command, waits for it, thinks again. Their
 * habits come from Allan Scherr's measurements of CTSS (An Analysis of
 * Time-Shared Computer Systems, MAC-TR-18, June 1965), taken over 47 periods
 * of normal operation in 1964–65:
 *
 *  - the console part of an interaction ("think time"): mean 35.2 seconds
 *  - processor time per interaction: mean 0.88 s of the 7094, median below
 *    0.05 s ("Typically, a program receives control of the processor for about
 *    two to four seconds at a time")
 *  - program size: mean 6,300 words, median about 1,500
 *  - interactions per command: 2.8 on average
 *  - about 10 users evenings and weekends, nearly 28 in prime time
 *
 * The shapes of the distributions are simplified (named in each function);
 * the means are Scherr's.
 */
import type { Rng } from '../../core/rng';
import { sec, type Time } from '../../core/time';
import { compute, exit, pause, type JobSpec, type Program } from './job';
import type { Session, Supervisor } from './supervisor';

export interface InteractionModel {
  readonly name: string;
  /** The console part of an interaction: the person reading, thinking, typing. */
  think(rng: Rng): Time;
  /** Processor time for one interaction, µs of the machine's own time. */
  cpu(rng: Rng): Time;
  /** Size of the command's program, words. */
  words(rng: Rng): number;
  /** Interactions in one command. */
  interactions(rng: Rng): number;
}

/** Scherr's CTSS users, 1964–65. */
export const SCHERR_1965: InteractionModel = {
  name: 'CTSS users, 1964–65 (Scherr)',
  // exponential with Scherr's mean (his measured curve had more very short thinks and a bump near 7 s)
  think: (rng) => -sec(35.2) * Math.log(1 - rng.next()),
  // a mixture matching his mean (0.88 s) and median (below 0.05 s): most interactions are tiny, a few are long
  cpu: (rng) => (rng.chance(0.6) ? -sec(0.02) * Math.log(1 - rng.next()) : -sec(2.17) * Math.log(1 - rng.next())),
  // log-normal with his median (1,500 words) and mean (6,300), no bigger than B-core
  words: (rng) => Math.round(Math.min(32_768, Math.max(200, 1500 * Math.exp(1.69 * rng.normal())))),
  // geometric with his mean of 2.8
  interactions: (rng) => {
    let n = 1;
    while (rng.chance(1 - 1 / 2.8) && n < 20) n++;
    return n;
  },
};

/** A command as one of these users types it: a few interactions, thinking between them. */
export function* loadCommand(model: InteractionModel, rng: Rng, n: number): Program {
  for (let i = 0; i < n; i++) {
    yield compute(model.cpu(rng), 'an interaction');
    if (i < n - 1) yield pause(model.think(rng));
  }
  yield exit();
}

export interface LoadOptions {
  model?: InteractionModel;
  /** Label prefix ('user'). */
  prefix?: string;
  color?: string;
}

/** A crowd of users with no terminal on the bench, each following the interaction model. */
export class LoadUsers {
  readonly model: InteractionModel;
  readonly users: Session[] = [];
  private readonly offs: (() => void)[] = [];
  private readonly next = new Map<Session, ReturnType<Supervisor['sim']['after']>>();
  private serial = 0;

  constructor(
    private readonly sup: Supervisor,
    private readonly opts: LoadOptions = {},
  ) {
    this.model = opts.model ?? SCHERR_1965;
    this.offs.push(
      sup.finished.on((rec) => {
        const s = this.users.find((u) => u.id === rec.session);
        if (s) this.thinkThenType(s);
      }),
    );
  }

  get count(): number {
    return this.users.length;
  }

  /** Have exactly `n` of them logged in. New ones start thinking; leaving ones log out. */
  setCount(n: number): void {
    n = Math.max(0, Math.floor(n));
    while (this.users.length < n) {
      const s = this.sup.addUser(`${this.opts.prefix ?? 'user'} ${++this.serial}`, this.opts.color ?? '#9aa3ad');
      this.sup.login(s, s.label);
      this.users.push(s);
      this.thinkThenType(s);
    }
    while (this.users.length > n) {
      const s = this.users.pop()!;
      this.sup.sim.cancel(this.next.get(s));
      this.next.delete(s);
      this.sup.removeUser(s);
    }
  }

  private thinkThenType(s: Session): void {
    const sim = this.sup.sim;
    sim.cancel(this.next.get(s));
    const rng = sim.rng;
    const h = sim.after(
      this.model.think(rng),
      () => {
        this.next.delete(s);
        if (!this.users.includes(s)) return;
        const spec: JobSpec = { name: 'a command', words: this.model.words(rng), program: loadCommand(this.model, rng, this.model.interactions(rng)) };
        this.sup.startJob(s, spec);
      },
      `${s.label} thinks, then types a command`,
    );
    this.next.set(s, h);
  }

  dispose(): void {
    for (const off of this.offs) off();
    for (const h of this.next.values()) this.sup.sim.cancel(h);
    this.next.clear();
  }
}
