/**
 * The magnetic tape drive (born at E4: UNIVAC's UNISERVO, 1951; reused by F3's
 * batch tapes). Headless, on the sim clock, the tape's surface on magnetic
 * recording (the carried part, src/parts/memory: MagneticTrack).
 *
 * The rule:
 *  1. A reel of tape (the UNISERVO's was metal: phosphor bronze, half an inch
 *     wide) runs past a head with one coil per channel. Each character is one
 *     line across the tape: seven channels carry its code (with its check
 *     pulse), the eighth, the sprocket, has a pulse in every line. 128 lines
 *     to the inch, at 100 inches a second.
 *  2. Data goes in BLOCKS of 720 characters (60 words of 12), 5.625 inches of
 *     tape, with 2.4 inches of blank tape between blocks: the tape stops in the
 *     gap after every block and must speed up again before the next.
 *  3. There are no addresses on a tape: the only block the drive can read is
 *     the one next to the head. To reach block 149 you read past 0 to 148, one
 *     after another. It can read backward too; turning round takes 0.6 s.
 *  4. Writing starts where the last writing stopped: the erase head clears the
 *     tape ahead of the write head, so a block written in the middle of a tape
 *     leaves nothing readable after it. To change one record you copy the whole
 *     tape onto a new one, changing it on the way.
 *  5. Rewinding runs the tape back onto its reel at 100 inches a second.
 *
 *   const d = new TapeDrive(sim, { name: 'Uniservo 1' });
 *   d.load(reel);  d.readForward((b) => …);  d.write(text, done);  d.rewind(done);
 *   d.position() (inches, along the tape) · d.speed() · d.state · d.headBlock() · d.op · d.changed
 *
 * The bits: each block is eight MagneticTracks (one per channel), two cells a
 * line: a 1 is a patch magnetized one way, then back to the erase polarity
 * (Welsh and Lukoff: the heads "record at all times in the erase polarity,
 * except when significant digits occur"), so the read head feels two flux
 * changes for each pulse.
 */
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { MagneticTrack } from '../memory/magnetic-recording';
import { univacCheck, univacChar, univacCodeOf } from './univac-code';

/**
 * How a character is recorded across the tape: one pulse (1) or none (0) in each channel of a line.
 * UNIVAC's is the default; another drive (an IBM 7-track tape for F3) gives its own.
 */
export interface TapeCode {
  name: string;
  channels: number;
  /** The line for a character (null if the code lacks it). */
  line(ch: string): number[] | null;
  /** The character a line stands for (null if it does not check, or the code lacks it). */
  char(line: readonly number[]): string | null;
}

/** UNIVAC's: the sprocket, the check pulse, two zone pulses, four excess-three. */
export const UNIVAC_TAPE_CODE: TapeCode = {
  name: 'UNIVAC code',
  channels: 8,
  line(ch) {
    const code6 = univacCodeOf(ch);
    if (code6 === null) return null;
    return [1, univacCheck(code6), ...Array.from({ length: 6 }, (_, k) => (code6 >> (5 - k)) & 1)];
  },
  char(p) {
    const code6 = p.slice(2).reduce((v, b) => v * 2 + b, 0);
    const ok = p[0] === 1 && p.slice(1).reduce((x, b) => x + b, 0) % 2 === 1;
    return ok ? univacChar(code6) : null;
  },
};

export interface TapeDriveSpec {
  /** 'UNISERVO I' */
  name: string;
  /** Tape speed reading and writing, in/s. */
  ips: number;
  /** Lines (characters) to the inch. */
  density: number;
  /** Characters in a block. */
  blockChars: number;
  /** Blank tape between blocks, in. */
  gapInches: number;
  /** From the order to the tape moving (the drive's relays), ms; speeding up and slowing down, ms. */
  startDelayMs: number;
  accelMs: number;
  /** At full speed after a block's last character before slowing (the stop initiation delay), ms. */
  stopDelayMs: number;
  decelMs: number;
  /** Turning the tape round, ms. */
  reverseMs: number;
  /** Rewinding, in/s. */
  rewindIps: number;
  /** The leader passing the head before the first block, in (1.5 s at 100 in/s). */
  leaderInches: number;
  /** The longest reel: feet, and blocks it holds. */
  reelFeet: number;
  reelBlocks: number;
  /** Tape thickness, in (for the reels' size), and the reel's hub radius, in. */
  thicknessIn: number;
  hubIn: number;
  channels: number;
  /** How a character is recorded across the tape (default UNIVAC's). */
  code?: TapeCode;
  source: string;
}

/**
 * UNIVAC I's UNISERVO (1951): 100 in/s, 128 lines an inch, blocks of 720
 * characters with 2.4 in between (Welsh and Lukoff 1952; the 1954 manual
 * rounds them to "about 6 inches" and "2.5 inches"); the capstan up to speed in
 * 10 ms and stopped in 10 ms (Welsh and Lukoff); a stop initiation delay of
 * 10 ms and turning round in 600 ms (the 1954 manual and the 1103A tape
 * system's figures); the longest reel 1,500 ft, 2,000 blocks (1954 manual);
 * rewinding about three minutes for a full reel (1103A: 100 in/s). The 10 ms
 * from the order to the tape moving is the bench's, so that block after block
 * comes at the effective 7,200 characters a second quoted for the UNISERVO.
 */
export const UNISERVO_I: TapeDriveSpec = {
  name: 'UNISERVO I',
  ips: 100,
  density: 128,
  blockChars: 720,
  gapInches: 2.4,
  startDelayMs: 10,
  accelMs: 10,
  stopDelayMs: 10,
  decelMs: 10,
  reverseMs: 600,
  rewindIps: 100,
  leaderInches: 150,
  reelFeet: 1500,
  reelBlocks: 2000,
  thicknessIn: 0.001,
  hubIn: 2,
  channels: 8,
  source: 'Welsh and Lukoff, “The Uniservo — Tape Reader and Recorder” (1952); UNIVAC I Manual of Operations (1954); UNIVAC 1103A Magnetic Tape System, Preliminary Information (1956)',
};

/** One block on the tape: a channel of magnetized cells for each track across it (UNIVAC's: sprocket, check, two zone, four excess-three). */
export class TapeBlock {
  readonly tracks: MagneticTrack[];
  constructor(
    readonly chars: number,
    readonly code: TapeCode = UNIVAC_TAPE_CODE,
  ) {
    this.tracks = Array.from({ length: code.channels }, () => new MagneticTrack(chars * 2));
  }
  /** Record a character's line, return-to-zero (two cells a line: the pulse, then the erase polarity). */
  writeLine(i: number, pulses: readonly number[]): void {
    pulses.forEach((p, ch) => {
      this.tracks[ch].write(2 * i, p);
      this.tracks[ch].write(2 * i + 1, 0);
    });
  }
  /** Read a line back from the cells. */
  readLine(i: number): number[] {
    return this.tracks.map((t) => t.bit(2 * i));
  }
  /** The block's text, as read from its magnetization (a line that does not check reads as a space). */
  text(): string {
    let s = '';
    for (let i = 0; i < this.chars; i++) s += this.code.char(this.readLine(i)) ?? ' ';
    return s;
  }
  /** Write text into a block (padded with spaces; characters the code lacks become spaces). */
  static of(text: string, chars: number, code: TapeCode = UNIVAC_TAPE_CODE): TapeBlock {
    const b = new TapeBlock(chars, code);
    const a = Array.from(text);
    const blank = code.line(' ')!;
    for (let i = 0; i < chars; i++) b.writeLine(i, code.line(a[i] ?? ' ') ?? blank);
    return b;
  }
}

/** A reel of tape: its blocks, in order from the leader. */
export class TapeReel {
  readonly blocks: TapeBlock[] = [];
  /** Bumped on every write. */
  version = 0;
  constructor(
    readonly label: string,
    readonly spec: TapeDriveSpec = UNISERVO_I,
  ) {}
  /** Inches of tape from the first block's start to the end of the last block written. */
  get usedInches(): number {
    const n = this.blocks.length;
    return n ? n * this.pitch - this.spec.gapInches : 0;
  }
  get blockInches(): number {
    return this.spec.blockChars / this.spec.density;
  }
  get pitch(): number {
    return this.blockInches + this.spec.gapInches;
  }
  /** Where block k starts, in from the first block's start. */
  blockStart(k: number): number {
    return k * this.pitch;
  }
  /** Fill the reel with blocks of text (as a tape prepared elsewhere: the bench's archive). */
  static of(label: string, texts: string[], spec: TapeDriveSpec = UNISERVO_I): TapeReel {
    const r = new TapeReel(label, spec);
    for (const t of texts) r.blocks.push(TapeBlock.of(t, spec.blockChars, spec.code));
    r.version++;
    return r;
  }
}

export type TapeState = 'stopped' | 'starting' | 'reading' | 'writing' | 'stopping' | 'reversing' | 'rewinding' | 'leader';

export interface TapeOp {
  kind: 'read' | 'write' | 'rewind';
  /** +1 forward, −1 backward. */
  dir: 1 | -1;
  /** The block read or written. */
  block: number | null;
  requestedAt: Time;
  /** The block's first character under the head, and its last (read and write). */
  startedAt: Time;
  doneAt: Time;
  /** What came off the tape (read), or what went on (write). */
  text: string;
  /** The tape reached its end (nothing more to read). */
  end?: boolean;
  note: string;
}

export interface TapeDriveOptions {
  name?: string;
  spec?: TapeDriveSpec;
  reel?: TapeReel | null;
}

interface Job {
  kind: 'read' | 'write' | 'rewind';
  dir: 1 | -1;
  text: string;
  requestedAt: Time;
  done?: (op: TapeOp) => void;
}

/** One tape drive: a reel on it, a head, and the motions of the tape past the head, one order at a time. */
export class TapeDrive {
  readonly name: string;
  readonly spec: TapeDriveSpec;
  reel: TapeReel | null;
  /** The tape's position under the head, in from the first block's start (negative: the leader). */
  readonly pos: Motion;
  /** What the tape is doing now. */
  state: TapeState = 'stopped';
  /** The last direction it moved: the next order the other way must turn it round first. */
  dir: 1 | -1 = 1;
  /** The block under the head now, while reading or writing. */
  activeBlock: number | null = null;
  /** The block whose first character is the next the head would meet going forward. */
  nextBlock = 0;
  /** Every order as it finishes. */
  readonly done = new Emitter<TapeOp>();
  /** Anything a view draws changed. */
  readonly changed = new Emitter<void>();
  /** Blocks read and written since loading. */
  blocksRead = 0;
  blocksWritten = 0;
  private queue: Job[] = [];
  private current: Job | null = null;
  private handles: EventHandle[] = [];

  constructor(
    readonly sim: Sim,
    o: TapeDriveOptions = {},
  ) {
    this.name = o.name ?? 'Uniservo';
    this.spec = o.spec ?? UNISERVO_I;
    this.reel = o.reel ?? null;
    this.pos = new Motion(sim, -this.spec.leaderInches);
  }

  /** Mount a reel, rewound: the leader at the head ("first block condition"). */
  load(reel: TapeReel | null): void {
    this.cancel();
    this.reel = reel;
    this.pos.set(-this.spec.leaderInches);
    this.nextBlock = 0;
    this.dir = 1;
    this.state = 'stopped';
    this.changed.emit();
  }

  position(t: Time = this.sim.now): number {
    return this.pos.at(t);
  }
  /** Tape speed now, in/s (signed). */
  speed(t: Time = this.sim.now): number {
    const dt = 100;
    return ((this.pos.at(t + dt) - this.pos.at(t)) / dt) * 1e6;
  }
  get busy(): boolean {
    return this.current !== null;
  }
  /** At the start of the tape (rewound). */
  get atStart(): boolean {
    return this.nextBlock === 0 && this.position() <= -this.spec.leaderInches + 1e-6;
  }
  /** The block nearest the head (for a view's counter). */
  headBlock(t: Time = this.sim.now): number {
    const r = this.reel;
    if (!r) return 0;
    return Math.max(0, Math.floor((this.position(t) + r.spec.gapInches / 2) / r.pitch));
  }
  /** µs to move dx inches from rest to rest (accelerating, running, slowing). */
  private moveTime(dx: number): Time {
    const v = this.spec.ips / 1e6; // in/µs
    const ta = ms(this.spec.accelMs);
    const td = ms(this.spec.decelMs);
    const ramp = (v * (ta + td)) / 2;
    return ta + td + Math.max(0, Math.abs(dx) - ramp) / v;
  }

  readForward(done?: (op: TapeOp) => void): void {
    this.enqueue({ kind: 'read', dir: 1, text: '', requestedAt: this.sim.now, done });
  }
  readBackward(done?: (op: TapeOp) => void): void {
    this.enqueue({ kind: 'read', dir: -1, text: '', requestedAt: this.sim.now, done });
  }
  /** Write a block at the next block's place (forward only); everything after it is erased. */
  write(text: string, done?: (op: TapeOp) => void): void {
    this.enqueue({ kind: 'write', dir: 1, text, requestedAt: this.sim.now, done });
  }
  rewind(done?: (op: TapeOp) => void): void {
    this.enqueue({ kind: 'rewind', dir: -1, text: '', requestedAt: this.sim.now, done });
  }

  /** µs from rest to the end of reading or writing the next block forward (as the drive would take it now). */
  blockTime(): Time {
    const s = this.spec;
    const r = this.reel;
    if (!r) return 0;
    const v = s.ips / 1e6;
    return ms(s.startDelayMs) + ms(s.accelMs) + ms(s.decelMs) + (r.pitch - (v * (ms(s.accelMs) + ms(s.decelMs))) / 2) / v;
  }

  private enqueue(j: Job): void {
    this.queue.push(j);
    if (!this.current) this.next();
  }

  private next(): void {
    const j = this.queue.shift() ?? null;
    this.current = j;
    if (j) this.begin(j);
    this.changed.emit();
  }

  private later(t: Time, fn: () => void, label: string): void {
    const h = this.sim.at(t, () => {
      this.handles = this.handles.filter((x) => x !== h);
      fn();
    }, label);
    this.handles.push(h);
  }

  private finish(op: TapeOp): void {
    const j = this.current;
    this.current = null;
    this.activeBlock = null;
    this.state = 'stopped';
    this.done.emit(op);
    j?.done?.(op);
    if (!this.current) this.next();
  }

  private begin(j: Job): void {
    const s = this.spec;
    const r = this.reel;
    const now = this.sim.now;
    const v = s.ips / 1e6;
    if (!r) {
      this.finish({ kind: j.kind, dir: j.dir, block: null, requestedAt: j.requestedAt, startedAt: now, doneAt: now, text: '', end: true, note: 'no reel on the drive' });
      return;
    }
    if (j.kind === 'rewind') {
      const from = this.position();
      const to = -s.leaderInches;
      const dur = Math.abs(from - to) / (s.rewindIps / 1e6);
      this.state = 'rewinding';
      this.pos.go(to, dur, 'linear');
      this.dir = -1;
      this.changed.emit();
      this.later(now + dur, () => {
        this.nextBlock = 0;
        this.dir = 1;
        this.finish({ kind: 'rewind', dir: -1, block: null, requestedAt: j.requestedAt, startedAt: now, doneAt: this.sim.now, text: '', note: `rewound ${(Math.abs(from - to) / 12).toFixed(0)} ft in ${((this.sim.now - now) / 1e6).toFixed(1)} s` });
      }, `${this.name}: rewound`);
      return;
    }
    // turning round first, if the last motion was the other way
    let t = now;
    if (j.dir !== this.dir && !(j.dir === 1 && this.position() <= -s.leaderInches + 1e-6)) {
      this.state = 'reversing';
      t += ms(s.reverseMs);
    }
    this.dir = j.dir;
    const k = j.dir === 1 ? this.nextBlock : this.nextBlock - 1;
    const have = j.kind === 'write' ? k <= r.blocks.length : k >= 0 && k < r.blocks.length;
    if (!have || k > s.reelBlocks - 1) {
      // nothing there: the tape runs on a little and the drive reports the end
      this.later(t, () => this.finish({ kind: j.kind, dir: j.dir, block: null, requestedAt: j.requestedAt, startedAt: t, doneAt: this.sim.now, text: '', end: true, note: k < 0 ? 'at the start of the tape: nothing to read backward' : 'past the last block written: nothing more on this tape' }), `${this.name}: the end of the recorded tape`);
      return;
    }
    const start = r.blockStart(k);
    const end = start + r.blockInches;
    const from = this.position();
    // run from here past the block, on at speed for the stop delay, then slow to rest
    const stopRun = v * ms(s.stopDelayMs);
    const accelRun = (v * ms(s.accelMs)) / 2;
    const decelRun = (v * ms(s.decelMs)) / 2;
    const restAt = j.dir === 1 ? end + stopRun + decelRun : start - stopRun - decelRun;
    const t0 = t + ms(s.startDelayMs);
    const dist = Math.abs(restAt - from);
    const dur = this.moveTime(dist);
    // when the block's first and last characters pass the head (on the running part of the motion)
    const near = j.dir === 1 ? start : end;
    const far = j.dir === 1 ? end : start;
    const tNear = t0 + ms(s.accelMs) + Math.max(0, Math.abs(near - from) - accelRun) / v;
    const tFar = tNear + Math.abs(far - near) / v;
    // the motion: speeding up (constant acceleration), running, slowing to rest
    const ta = ms(s.accelMs);
    const td = ms(s.decelMs);
    const cruise = dur - ta - td;
    this.later(t0, () => {
      this.state = this.position() < 0 ? 'leader' : 'starting';
      this.pos.go(from + j.dir * accelRun, ta, 'in');
      this.changed.emit();
    }, `${this.name}: the capstan starts`);
    this.later(t0 + ta, () => {
      this.pos.go(restAt - j.dir * decelRun, cruise, 'linear');
      this.changed.emit();
    }, `${this.name}: up to speed`);
    this.later(t0 + ta + cruise, () => {
      this.pos.go(restAt, td, 'out');
      this.changed.emit();
    }, `${this.name}: slowing`);
    this.later(tNear, () => {
      this.state = j.kind === 'write' ? 'writing' : 'reading';
      this.activeBlock = k;
      this.changed.emit();
    }, `${this.name}: block ${k} reaches the head`);
    this.later(tFar, () => {
      this.state = 'stopping';
      this.changed.emit();
    }, `${this.name}: block ${k} has passed the head`);
    this.later(t0 + dur, () => {
      let text: string;
      if (j.kind === 'write') {
        r.blocks.length = k; // the erase head has cleared everything after
        r.blocks.push(TapeBlock.of(j.text, s.blockChars, s.code));
        r.version++;
        text = r.blocks[k].text();
        this.blocksWritten++;
      } else {
        text = r.blocks[k].text();
        this.blocksRead++;
      }
      this.nextBlock = j.dir === 1 ? k + 1 : k;
      this.finish({
        kind: j.kind,
        dir: j.dir,
        block: k,
        requestedAt: j.requestedAt,
        startedAt: tNear,
        doneAt: this.sim.now,
        text,
        note: `${j.kind === 'write' ? 'wrote' : 'read'} block ${k}${j.dir === -1 ? ' backward' : ''} in ${((this.sim.now - j.requestedAt) / 1000).toFixed(1)} ms`,
      });
    }, `${this.name}: stopped after block ${k}`);
  }

  /** Abandon what is under way and queued; the tape stops where it is. */
  cancel(): void {
    for (const h of this.handles) this.sim.cancel(h);
    this.handles = [];
    this.queue = [];
    this.current = null;
    this.activeBlock = null;
    this.pos.set(this.position());
    this.state = 'stopped';
  }

  /** The tape on the left (supply) and right (take-up) reels, in: what has passed the head is on the right. */
  reelLengths(): { left: number; right: number } {
    const total = this.spec.reelFeet * 12;
    const passed = Math.max(0, Math.min(total, this.position() + this.spec.leaderInches));
    return { left: total - passed, right: passed };
  }
  /** A reel's turn, radians, with this much tape on it (θ = 2π(r − r₀)/t). */
  reelAngle(lengthIn: number): number {
    const s = this.spec;
    const r = Math.sqrt(s.hubIn * s.hubIn + (lengthIn * s.thicknessIn) / Math.PI);
    return (2 * Math.PI * (r - s.hubIn)) / s.thicknessIn;
  }
  /** A reel's radius with this much tape on it, in. */
  reelRadius(lengthIn: number): number {
    const s = this.spec;
    return Math.sqrt(s.hubIn * s.hubIn + (lengthIn * s.thicknessIn) / Math.PI);
  }

  card(): Record<string, string | number | boolean> {
    const r = this.reel;
    return {
      drive: `${this.name} (${this.spec.name})`,
      reel: r ? r.label : 'none',
      doing: this.state,
      'under the head': this.position() < 0 ? 'the leader' : `block ${this.headBlock()}${this.activeBlock !== null ? ' (passing now)' : ''}`,
      'tape speed': `${Math.abs(this.speed()).toFixed(0)} in/s`,
      'blocks on the reel': r ? r.blocks.length : 0,
      'read / written': `${this.blocksRead} / ${this.blocksWritten}`,
    };
  }

  dispose(): void {
    this.cancel();
    this.done.clear();
    this.changed.clear();
  }
}
