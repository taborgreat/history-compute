/**
 * The disks a Unix machine kept its files and its swapped processes on, with
 * their real timing, and the buffer cache in front of them.
 *
 * A transfer waits for the arm to move to the cylinder (none on a fixed-head
 * disk), then for the right sector to come round (uniformly up to one
 * revolution), then moves its words one after another. Requests are served
 * one at a time, in the order they came (Unix's disk queues were first come,
 * first served in V6). The head position, the request being served and the
 * queue are there for the view.
 *
 * Figures (DEC PDP-11 Peripherals Handbooks, 1972 and 1973):
 *  - RF11/RS11 fixed-head disk: 262,144 words a platter (1,024 256-word
 *    blocks), 1800 rpm (33.3 ms a turn), 16 µs a word. The First Edition's
 *    root, /bin and swap space lived on it.
 *  - RK03: 203 cylinders, 1,228,800 words, 1500 rpm (40 ms), 11.1 µs a word,
 *    one track 15 ms, an average move 70 ms.
 *  - RK05: the same pack and geometry; one track 10 ms, average 50 ms,
 *    maximum 85 ms.
 *  - RP03: 406 cylinders of 20 tracks of 10 sectors, 2400 rpm, 7.5 µs a
 *    word; one track 7.5 ms, average 29 ms, maximum 55 ms.
 *  - RP06 (on the VAX-11/780): 815 cylinders, 19 surfaces, 3600 rpm
 *    (8.33 ms average latency), 806,000 bytes a second, one track 6 ms,
 *    28.5 ms average access (VAX-11/780 Hardware User's Guide, 1979).
 * Seek time between those quoted points is drawn as a + b·√d, fitted to
 * each drive's one-track, average and maximum figures (an approximation).
 */
import { Emitter } from '../../core/emitter';
import type { Rng } from '../../core/rng';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import type { SwapDevice } from '../timeshare';

/** Bytes in a Unix block (one 256-word sector on these drives). */
export const BSIZE = 512;

export interface DiskSpec {
  id: string;
  /** 'RK05 cartridge disk' */
  name: string;
  /** 512-byte blocks. */
  blocks: number;
  /** Cylinders (1 for a fixed-head disk). */
  cylinders: number;
  blocksPerCylinder: number;
  /** One revolution, µs. */
  rotation: Time;
  /** Transfer time per 16-bit word, µs. */
  perWord: Time;
  /** Time to move the arm d cylinders (0 when d is 0, and always on a fixed-head disk). */
  seek(d: number): Time;
  describe: string;
}

const sqrtSeek = (a: number, b: number) => (d: number) => (d <= 0 ? 0 : ms(a + b * Math.sqrt(d)));

export const RF11: DiskSpec = {
  id: 'rf0',
  name: 'RF11/RS11 fixed-head disk',
  blocks: 1024,
  cylinders: 1,
  blocksPerCylinder: 1024,
  rotation: ms(33.33),
  perWord: 16,
  seek: () => 0,
  describe: 'a head over every track: no arm to move; waits up to 33 ms for the disk to turn, then 16 µs a word',
};

export const RK03: DiskSpec = {
  id: 'rk0',
  name: 'RK03 disk cartridge drive',
  blocks: 4872,
  cylinders: 203,
  blocksPerCylinder: 24,
  rotation: ms(40),
  perWord: 11.1,
  seek: sqrtSeek(7.35, 7.65),
  describe: 'the arm moves in 15 ms to the next track, 70 ms on average; up to 40 ms for the disk to turn; 11.1 µs a word',
};

export const RK05: DiskSpec = {
  id: 'rk0',
  name: 'RK05 disk cartridge drive',
  blocks: 4872,
  cylinders: 203,
  blocksPerCylinder: 24,
  rotation: ms(40),
  perWord: 11.1,
  seek: sqrtSeek(4.32, 5.68),
  describe: 'the arm moves in 10 ms to the next track, 50 ms on average, 85 ms at most; up to 40 ms for the disk to turn; 11.1 µs a word',
};

export const RP03: DiskSpec = {
  id: 'rp0',
  name: 'RP03 disk pack drive',
  blocks: 406 * 200,
  cylinders: 406,
  blocksPerCylinder: 200,
  rotation: ms(25),
  perWord: 7.5,
  seek: sqrtSeek(5.0, 2.49),
  describe: 'the arm moves in 7.5 ms to the next cylinder, 29 ms on average, 55 ms at most; up to 25 ms for the pack to turn; 7.5 µs a word',
};

export const RP06: DiskSpec = {
  id: 'hp0',
  name: 'RP06 disk pack drive',
  blocks: 815 * 19 * 22,
  cylinders: 815,
  blocksPerCylinder: 19 * 22,
  rotation: ms(16.67),
  perWord: 2.48,
  seek: sqrtSeek(5.1, 0.9),
  describe: 'the arm moves in 6 ms to the next cylinder, about 20 ms on average; 8.3 ms average wait for the pack to turn; 806,000 bytes a second',
};

export interface DiskRequest {
  /** First block and how many. */
  block: number;
  count: number;
  write: boolean;
  /** 'swap out pid 12', 'read /bin/ls' */
  what: string;
  done?: () => void;
}

export interface DiskOp extends DiskRequest {
  t0: Time;
  t1: Time;
  cylinder: number;
}

/** One drive: a queue of requests served one at a time. */
export class Disk {
  /** The arm's cylinder now (it moves to the next request's cylinder when that one starts). */
  head = 0;
  /** The arm's cylinder before the move under way (for drawing it travelling). */
  headFrom = 0;
  readonly queue: DiskRequest[] = [];
  current: DiskOp | null = null;
  /** Transfers done, and the time spent on them. */
  ops = 0;
  busyTime = 0;
  readonly started = new Emitter<DiskOp>();
  readonly finished = new Emitter<DiskOp>();
  private handle: EventHandle | null = null;

  constructor(
    readonly sim: Sim,
    readonly spec: DiskSpec,
    /** The drive's unit name ('rk0'). */
    readonly name = spec.id,
  ) {}

  cylinderOf(block: number): number {
    return Math.min(this.spec.cylinders - 1, Math.floor(block / this.spec.blocksPerCylinder));
  }

  /** How long a transfer of `count` blocks at `block` would take from where the arm is now (random rotational wait). */
  timeFor(block: number, count: number, rng: Rng, from = this.head): Time {
    const cyl = this.cylinderOf(block);
    return this.spec.seek(Math.abs(cyl - from)) + rng.range(0, this.spec.rotation) + count * 256 * this.spec.perWord;
  }

  get busy(): boolean {
    return this.current !== null;
  }

  /** Queue a transfer; `done` when it is over. */
  request(r: DiskRequest): void {
    this.queue.push(r);
    if (!this.current) this.next();
  }

  private next(): void {
    const r = this.queue.shift();
    if (!r) {
      this.current = null;
      return;
    }
    const cyl = this.cylinderOf(r.block);
    const t = this.timeFor(r.block, Math.max(1, r.count), this.sim.rng);
    const op: DiskOp = { ...r, t0: this.sim.now, t1: this.sim.now + t, cylinder: cyl };
    this.headFrom = this.head;
    this.head = cyl;
    this.current = op;
    this.started.emit(op);
    this.handle = this.sim.at(
      op.t1,
      () => {
        this.handle = null;
        this.ops++;
        this.busyTime += op.t1 - op.t0;
        this.current = null;
        this.finished.emit(op);
        r.done?.();
        if (!this.current) this.next();
      },
      `${this.name}: ${r.what}`,
    );
  }

  dispose(): void {
    this.sim.cancel(this.handle);
    this.queue.length = 0;
    this.started.clear();
    this.finished.clear();
  }
}

/**
 * The buffer cache: the last few blocks read or written, kept in core so a
 * second look costs no transfer (V6 had 15 buffers of 512 bytes, NBUF; V7
 * 29). Least recently used goes first.
 */
export class BufferCache {
  private readonly lru = new Map<string, true>();
  hits = 0;
  misses = 0;

  constructor(readonly size: number) {}

  private key(dev: string, block: number): string {
    return `${dev}:${block}`;
  }

  has(dev: string, block: number): boolean {
    const k = this.key(dev, block);
    if (!this.lru.has(k)) return false;
    this.lru.delete(k);
    this.lru.set(k, true);
    return true;
  }

  add(dev: string, block: number): void {
    const k = this.key(dev, block);
    this.lru.delete(k);
    this.lru.set(k, true);
    while (this.lru.size > this.size) this.lru.delete(this.lru.keys().next().value as string);
  }

  drop(dev: string, block: number): void {
    this.lru.delete(this.key(dev, block));
  }
}

/**
 * A disk as timeshare's core models see a swap device: the time to move a
 * process's words, from an average arm position (the core model's plan is
 * an estimate; the kernel's real swaps go through the drive's queue).
 */
export function swapDeviceOf(disk: Disk, swapBlock: number): SwapDevice {
  const spec = disk.spec;
  return {
    id: spec.id,
    name: spec.name,
    capacity: Infinity,
    perWord: spec.perWord,
    transfer(words: number, rng: Rng): Time {
      if (words <= 0) return 0;
      return disk.timeFor(swapBlock, Math.ceil(words / 256), rng, Math.floor(spec.cylinders / 3));
    },
    describe: spec.describe,
  };
}
