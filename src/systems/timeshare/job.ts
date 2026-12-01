/**
 * A program as the time-sharing supervisor sees it: a core image of some size
 * and a stream of things it asks for. Programs are written as generators that
 * yield operations; the supervisor runs them only while they hold the
 * processor, so a program's work is spread over as many bursts as the
 * scheduler gives it, and stops whenever it waits for its terminal.
 *
 *   function* primes(): Program {
 *     yield compute(sec(1.2));              // 1.2 s of the machine's own time
 *     yield print('THERE ARE 1229 PRIMES BELOW 10000\n');
 *     const answer = yield read();          // waits (input wait) for a line
 *     yield exit();
 *   }
 *
 * Times are microseconds of the processor's own time (a program that needs
 * 1.2 s alone needs 1.2 s here, however long that takes in real time).
 */
import type { Time } from '../../core/time';

export type Op =
  /** Run on the processor for this much of its time. */
  | { op: 'compute'; cpu: Time; what?: string }
  /** Type text on the user's terminal ('\n' is a new line). Waits (output wait) while the buffers are full. */
  | { op: 'print'; text: string }
  /** Read the next line typed at the terminal (input wait until one is complete). Returns it without the RETURN. */
  | { op: 'read'; echo?: boolean }
  /** Stand idle for a while, as if waiting for the person (a synthetic user's "think time"). */
  | { op: 'pause'; time: Time }
  /** Finish: 'dead' (core image scrapped) or 'dormant' (kept, can be restarted or examined). */
  | { op: 'exit'; dormant?: boolean };

export type Program = Generator<Op, void, string | undefined>;

export const compute = (cpu: Time, what?: string): Op => ({ op: 'compute', cpu: Math.max(0, cpu), what });
export const print = (text: string): Op => ({ op: 'print', text });
export const read = (opts: { echo?: boolean } = {}): Op => ({ op: 'read', echo: opts.echo });
export const pause = (time: Time): Op => ({ op: 'pause', time: Math.max(0, time) });
export const exit = (opts: { dormant?: boolean } = {}): Op => ({ op: 'exit', dormant: opts.dormant });

/** What a system gives the supervisor to start a command. */
export interface JobSpec {
  /** The command or program's name ('LISTF', 'PRIMES'). */
  name: string;
  /** Size of its core image, words. */
  words: number;
  program: Program;
  /**
   * Where its core image comes from: a command program read from the system's
   * command files ('command', the default), or a program already in the
   * user's core image ('image': RESUME, START).
   */
  from?: 'command' | 'image';
}

/** A running program: its generator, the operation it is on, and its accounts. */
export class Job {
  readonly name: string;
  words: number;
  readonly from: 'command' | 'image';
  /** The operation the program is on now. */
  op: Op;
  /** Processor time still to run in the current compute operation, µs. */
  left = 0;
  /** Processor time this job has had, µs. */
  cpu = 0;
  /** Text of a print operation not yet taken by the terminal's buffers. */
  pendingOut = '';
  /** When the job was started (the command accepted). */
  readonly started: Time;
  done = false;
  private readonly gen: Program;

  constructor(spec: JobSpec, now: Time) {
    this.name = spec.name;
    this.words = spec.words;
    this.from = spec.from ?? 'command';
    this.gen = spec.program;
    this.started = now;
    this.op = { op: 'exit' };
    this.advance(undefined);
  }

  /** Move on to the program's next operation, passing it the result of the last (a line read). */
  advance(input: string | undefined): Op {
    const r = this.gen.next(input as string);
    this.op = r.done ? { op: 'exit' } : r.value;
    if (this.op.op === 'compute') this.left = this.op.cpu;
    if (this.op.op === 'print') this.pendingOut = this.op.text;
    return this.op;
  }

  /** Stop the program (a quit, a logout): its generator is closed. */
  stop(): void {
    this.done = true;
    try {
      this.gen.return();
    } catch {
      /* a program that throws on close is closed anyway */
    }
  }
}
