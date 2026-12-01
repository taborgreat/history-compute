/**
 * The magnetic disk file (born at E4: IBM's 350 Disk Storage for the 305 RAMAC,
 * 1956; reused by G5's Unix disk and Z's disks). Headless, on the sim clock;
 * the records are magnetized spots on its tracks (magnetic recording, the
 * carried part, src/parts/memory: MagneticTrack).
 *
 * The rule:
 *  1. Fifty disks, 24 inches across, turn together on one shaft at 1,200 rpm
 *     (one turn in 50 ms). Each face has 100 tracks in its outer five inches.
 *  2. One access arm, forked, carries a head to each side of a disk. To reach
 *     another disk it must pull right out of the stack, ride up or down to the
 *     new disk, lock there, and slide in to the track; on the same disk it only
 *     slides in or out. Then the heads are brought to the surface.
 *  3. A track holds ten 100-character records, five on the top face and five
 *     on the bottom, each a fifth of a turn: once the arm is there, wait for
 *     the record to come round under the head (up to a whole turn), and read it
 *     as it passes (10 ms).
 *  4. A record is rewritten in place: read it, let the disk turn once, write it
 *     back on the same spot. Nothing else on the disk is touched.
 *  The address is five digits: disk (00–49, top to bottom), track (00–99,
 *  outside in), record (0–4 on top, 5–9 underneath): 12345 is disk 12, track 34,
 *  record 5. 50,000 records of 100 characters: 5 million characters.
 *
 *   const f = new DiskFile(sim);
 *   f.read(12345, (op) => op.text) · f.write(12345, text) · f.update(addr, (old) => new)
 *   f.arm (disk, track, as they move) · f.angle() · f.state · f.lastOp · f.seekTime(from, to)
 *
 * The arm's motions (the bench's model): each motion is a clutch taking 20 ms to
 * bite, a run at constant acceleration (and up to the drive cable's 100 in/s),
 * 20 ms for the clutch to let go; the carriage locks at a disk in 25 ms; locking
 * at the track and bringing the heads to the surface takes 80 ms (Dickinson,
 * 1956). Tracks are 1/20 inch apart; the disks 0.41 inch (Dickinson's 32 inches
 * from the inner track of the bottom disk to that of the top). The two
 * accelerations are fitted to IBM's seek curves (the 650 RAMAC manual): a
 * change of 25 tracks about 175–225 ms, of 50 tracks 200–250 ms; one disk about
 * 400 ms, 25 disks 600 ms, 37 disks 650 ms; the longest about 0.8 s.
 */
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { MagneticTrack } from '../memory/magnetic-recording';
import { ramacChar, ramacSpots } from './ramac-code';

/** How a character is recorded along a track: its spots, in order. The 305's is the default; a later file gives its own. */
export interface DiskCode {
  name: string;
  places: number;
  spots(ch: string): number[] | null;
  char(spots: readonly number[]): string | null;
}

/** The 305's: 0, X, 1, 2, 4, 8 and the check. */
export const RAMAC_DISK_CODE: DiskCode = { name: 'the 305’s code', places: 7, spots: ramacSpots, char: ramacChar };

export interface DiskFileSpec {
  name: string;
  disks: number;
  tracks: number;
  /** Records on each face of a track, and characters in a record. */
  recordsPerFace: number;
  recordChars: number;
  /** Places recorded for each character (0, X, 1, 2, 4, 8, check). */
  charPlaces: number;
  rpm: number;
  diameterIn: number;
  /** The recording band: the outer five inches. */
  bandIn: number;
  trackPitchIn: number;
  diskPitchIn: number;
  /** From track 00 out to clear of the disks, in. */
  clearIn: number;
  /** The drive cable's top speed, in/s; the arm's and the carriage's accelerations, in/s². */
  topIps: number;
  armAccel: number;
  carriageAccel: number;
  clutchMs: number;
  diskDetentMs: number;
  trackDetentMs: number;
  /**
   * 'one-arm' (the 350): one arm for the whole stack, out, up or down, in. 'comb': a head on every
   * face, moving in and out together, so only the track changes (as on later disk packs).
   */
  access?: 'one-arm' | 'comb';
  /** How a character is recorded (default the 305's). */
  code?: DiskCode;
  source: string;
}

export const IBM_350: DiskFileSpec = {
  name: 'IBM 350 Disk Storage',
  disks: 50,
  tracks: 100,
  recordsPerFace: 5,
  recordChars: 100,
  charPlaces: 7,
  rpm: 1200,
  diameterIn: 24,
  bandIn: 5,
  trackPitchIn: 0.05,
  diskPitchIn: 0.408,
  clearIn: 1,
  topIps: 100,
  armAccel: 1654,
  carriageAccel: 551,
  clutchMs: 20,
  diskDetentMs: 25,
  trackDetentMs: 80,
  source: 'IBM 305 RAMAC Manual of Operation (22-6264-1, 1957); W. E. Dickinson, “The Access Mechanism for the 350 Random Access Memory” (IBM, 1956); IBM 650 RAMAC Manual of Operation (22-6270), the seek-time curves',
};

export interface DiskAddress {
  disk: number;
  track: number;
  /** 0–4 on the top face, 5–9 underneath. */
  record: number;
}

export function parseAddress(a: number): DiskAddress {
  return { disk: Math.floor(a / 1000), track: Math.floor(a / 10) % 100, record: a % 10 };
}
export function addressOf(d: DiskAddress): number {
  return d.disk * 1000 + d.track * 10 + d.record;
}
export function fmtAddress(a: number): string {
  return String(a).padStart(5, '0');
}

export type DiskState = 'idle' | 'arm out' | 'to the disk' | 'locking at the disk' | 'arm in' | 'heads down' | 'waiting for the record' | 'reading' | 'writing' | 'waiting a turn';

export interface DiskOp {
  kind: 'read' | 'write' | 'update';
  address: number;
  requestedAt: Time;
  /** The arm's moves: how long, disks and tracks crossed. */
  seek: Time;
  disksMoved: number;
  tracksMoved: number;
  /** Waiting for the record to come round under the head. */
  latency: Time;
  doneAt: Time;
  /** Read: what was there; write and update: what is there now. */
  text: string;
  /** Update: what was there before. */
  before?: string;
  note: string;
}

interface Job {
  kind: 'read' | 'write' | 'update';
  address: number;
  text?: string;
  change?: (old: string) => string;
  requestedAt: Time;
  done?: (op: DiskOp) => void;
}

/** One record's place on the disk: its cells (the 305's: 700, seven places a character, in order). */
export class DiskSector {
  readonly track: MagneticTrack;
  constructor(
    readonly chars: number,
    readonly code: DiskCode = RAMAC_DISK_CODE,
  ) {
    this.track = new MagneticTrack(chars * code.places);
  }
  write(text: string): void {
    const a = Array.from(text);
    const P = this.code.places;
    const blank = this.code.spots(' ')!;
    for (let i = 0; i < this.chars; i++) (this.code.spots(a[i] ?? ' ') ?? blank).forEach((b, k) => this.track.write(i * P + k, b));
  }
  text(): string {
    const P = this.code.places;
    let s = '';
    for (let i = 0; i < this.chars; i++) s += this.code.char(Array.from({ length: P }, (_, k) => this.track.bit(i * P + k))) ?? ' ';
    return s;
  }
}

export interface ArmPosition {
  /** Disk the carriage is at (0 top … 49 bottom), fractional while moving. */
  disk: number;
  /** Track the heads are over (0 outside … 99 inside); negative: out of the stack. */
  track: number;
  /** Heads on the surface. */
  loaded: boolean;
}

/** IBM's 350 disk file: its disks, its arm, and the records on them, one order at a time. */
export class DiskFile {
  readonly name: string;
  readonly spec: DiskFileSpec;
  /** The carriage's disk and the arm's track, moving. */
  readonly vert: Motion;
  readonly rad: Motion;
  loaded = true;
  state: DiskState = 'idle';
  /** The record being read or written now. */
  active: number | null = null;
  /** The address the arm is going to, or is at. */
  target: DiskAddress;
  readonly done = new Emitter<DiskOp>();
  readonly changed = new Emitter<void>();
  /** Bumped when any record is written. */
  version = 0;
  lastOp: DiskOp | null = null;
  private readonly sectors = new Map<number, DiskSector>();
  private queue: Job[] = [];
  private current: Job | null = null;
  private handles: EventHandle[] = [];
  private readonly t0: Time;

  constructor(
    readonly sim: Sim,
    o: { name?: string; spec?: DiskFileSpec } = {},
  ) {
    this.name = o.name ?? 'disk file';
    this.spec = o.spec ?? IBM_350;
    this.vert = new Motion(sim, 0);
    this.rad = new Motion(sim, 0);
    this.target = { disk: 0, track: 0, record: 0 };
    this.t0 = sim.now;
  }

  /** One turn, µs. */
  get turn(): Time {
    return 60e6 / this.spec.rpm;
  }
  /** The disks' turn now, 0–1 (0: record 0's start under the head). */
  angle(t: Time = this.sim.now): number {
    const u = (t - this.t0) / this.turn;
    return u - Math.floor(u);
  }
  /** A record's time to pass the head, µs. */
  get recordTime(): Time {
    return this.turn / this.spec.recordsPerFace;
  }
  get arm(): ArmPosition {
    return { disk: this.vert.at(), track: this.rad.at(), loaded: this.loaded };
  }
  get busy(): boolean {
    return this.current !== null;
  }
  /** Characters the file holds: 50 disks × 100 tracks × 10 records × 100. */
  get capacity(): number {
    const s = this.spec;
    return s.disks * s.tracks * 2 * s.recordsPerFace * s.recordChars;
  }

  /** What a record holds now (spaces if never written). */
  peek(address: number): string {
    return this.sectors.get(address)?.text() ?? ' '.repeat(this.spec.recordChars);
  }
  /** Was anything ever written there? */
  has(address: number): boolean {
    return this.sectors.has(address);
  }
  /** Fill records directly (a file loaded before the bench starts). */
  fill(records: Iterable<[number, string]>): void {
    for (const [a, text] of records) this.sector(a).write(text);
    this.version++;
    this.changed.emit();
  }
  /** The magnetized cells of a record, for a view (null if never written). */
  cells(address: number): MagneticTrack | null {
    return this.sectors.get(address)?.track ?? null;
  }

  private sector(a: number): DiskSector {
    let s = this.sectors.get(a);
    if (!s) this.sectors.set(a, (s = new DiskSector(this.spec.recordChars, this.spec.code)));
    return s;
  }

  read(address: number, done?: (op: DiskOp) => void): void {
    this.enqueue({ kind: 'read', address, requestedAt: this.sim.now, done });
  }
  write(address: number, text: string, done?: (op: DiskOp) => void): void {
    this.enqueue({ kind: 'write', address, text, requestedAt: this.sim.now, done });
  }
  /** Read a record, change it, and write it back in place one turn later. */
  update(address: number, change: (old: string) => string, done?: (op: DiskOp) => void): void {
    this.enqueue({ kind: 'update', address, change, requestedAt: this.sim.now, done });
  }

  // --- the arm ---------------------------------------------------------------------------------------------------------

  /** A run of d inches from rest to rest at this acceleration (and the cable's top speed), µs. */
  private runTime(d: number, accel: number): Time {
    if (d <= 0) return 0;
    const V = this.spec.topIps;
    const s = d < (V * V) / accel ? 2 * Math.sqrt(d / accel) : V / accel + d / V;
    return s * 1e6;
  }
  /** One motion: the clutch bites, the run, the clutch lets go. */
  private motionTime(d: number, accel: number): Time {
    return d > 0 ? ms(this.spec.clutchMs) * 2 + this.runTime(d, accel) : 0;
  }
  /** The arm's whole move from one address to another, µs, as the 350 makes it. */
  seekTime(from: { disk: number; track: number }, to: { disk: number; track: number }): Time {
    const s = this.spec;
    if (from.disk === to.disk || s.access === 'comb') {
      const d = Math.abs(to.track - from.track) * s.trackPitchIn;
      return d > 0 ? this.motionTime(d, s.armAccel) + ms(s.trackDetentMs) : 0;
    }
    const out = s.clearIn + Math.max(0, from.track) * s.trackPitchIn;
    const vert = Math.abs(to.disk - from.disk) * s.diskPitchIn;
    const inn = s.clearIn + to.track * s.trackPitchIn;
    return this.motionTime(out, s.armAccel) + this.motionTime(vert, s.carriageAccel) + ms(s.diskDetentMs) + this.motionTime(inn, s.armAccel) + ms(s.trackDetentMs);
  }

  /** µs until a record's start comes under the head, from time t. */
  latencyAt(record: number, t: Time): Time {
    const slot = (record % this.spec.recordsPerFace) / this.spec.recordsPerFace;
    let d = slot - this.angle(t);
    if (d < 0) d += 1;
    return d * this.turn;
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
  private setState(st: DiskState): void {
    this.state = st;
    this.changed.emit();
  }

  /** Schedule one motion of a Motion from a to b starting at t: clutch, run (speed up, run, slow), clutch. Returns its end. */
  private moveAxis(m: Motion, from: number, to: number, unitIn: number, accel: number, t: Time, label: string): Time {
    if (from === to) return t;
    const s = this.spec;
    const d = Math.abs(to - from) * unitIn;
    const V = s.topIps;
    const run = this.runTime(d, accel);
    const tStart = t + ms(s.clutchMs);
    const dir = Math.sign(to - from);
    const go = (target: number, dt: Time, ease: 'in' | 'out' | 'linear') => () => {
      m.go(target, dt, ease);
      this.changed.emit();
    };
    if (d < (V * V) / accel) {
      const mid = from + (to - from) / 2;
      this.later(tStart, go(mid, run / 2, 'in'), `${this.name}: ${label}`);
      this.later(tStart + run / 2, go(to, run / 2, 'out'), `${this.name}: ${label}, slowing`);
    } else {
      const ta = (V / accel) * 1e6;
      const ramp = (V * V) / (2 * accel) / unitIn; // in units
      this.later(tStart, go(from + dir * ramp, ta, 'in'), `${this.name}: ${label}`);
      this.later(tStart + ta, go(to - dir * ramp, run - 2 * ta, 'linear'), `${this.name}: ${label}, at speed`);
      this.later(tStart + run - ta, go(to, ta, 'out'), `${this.name}: ${label}, slowing`);
    }
    this.later(tStart + run, () => this.changed.emit(), `${this.name}: ${label}, stopped`);
    return tStart + run + ms(s.clutchMs);
  }

  private begin(j: Job): void {
    const s = this.spec;
    const now = this.sim.now;
    const to = parseAddress(j.address);
    const from = { disk: Math.round(this.vert.at()), track: Math.round(this.rad.at()) };
    this.target = to;
    const seek = this.seekTime(from, to);
    let t = now;
    const tracksPerIn = 1 / s.trackPitchIn;
    const outTrack = -s.clearIn * tracksPerIn;
    if (from.disk !== to.disk && this.spec.access !== 'comb') {
      this.loaded = false;
      this.setState('arm out');
      t = this.moveAxis(this.rad, from.track, outTrack, s.trackPitchIn, s.armAccel, t, 'the arm comes out of the stack');
      this.later(t, () => this.setState('to the disk'), `${this.name}: the carriage moves`);
      t = this.moveAxis(this.vert, from.disk, to.disk, s.diskPitchIn, s.carriageAccel, t, `the carriage rides to disk ${to.disk}`);
      this.later(t, () => this.setState('locking at the disk'), `${this.name}: the detent`);
      t += ms(s.diskDetentMs);
      this.later(t, () => this.setState('arm in'), `${this.name}: the arm goes in`);
      t = this.moveAxis(this.rad, outTrack, to.track, s.trackPitchIn, s.armAccel, t, `the arm slides in to track ${to.track}`);
      this.later(t, () => this.setState('heads down'), `${this.name}: the heads come to the surface`);
      t += ms(s.trackDetentMs);
    } else if (from.track !== to.track) {
      this.loaded = false;
      this.setState('arm in');
      t = this.moveAxis(this.rad, from.track, to.track, s.trackPitchIn, s.armAccel, t, `the arm moves to track ${to.track}`);
      this.later(t, () => this.setState('heads down'), `${this.name}: the heads come to the surface`);
      t += ms(s.trackDetentMs);
    }
    // the arm is there: wait for the record to come round, then read or write it as it passes
    const arrived = t;
    const latency = this.latencyAt(to.record, arrived);
    const tRec = arrived + latency;
    this.later(arrived, () => {
      this.loaded = true;
      this.setState('waiting for the record');
    }, `${this.name}: the heads are on track ${to.track}`);
    this.later(tRec, () => {
      this.active = j.address;
      this.setState(j.kind === 'write' ? 'writing' : 'reading');
    }, `${this.name}: record ${fmtAddress(j.address)} comes under the head`);
    const tEnd = tRec + this.recordTime;
    const comb = this.spec.access === 'comb';
    if (comb) this.later(t, () => this.vert.set(to.disk), `${this.name}: the head for disk ${to.disk} is chosen`);
    const moved = { disksMoved: comb ? 0 : Math.abs(to.disk - from.disk), tracksMoved: from.disk === to.disk || comb ? Math.abs(to.track - from.track) : to.track };
    if (j.kind === 'update') {
      let before = '';
      this.later(tEnd, () => {
        before = this.peek(j.address);
        this.setState('waiting a turn');
      }, `${this.name}: record ${fmtAddress(j.address)} read; it turns once more`);
      const tW = tRec + this.turn;
      this.later(tW, () => this.setState('writing'), `${this.name}: record ${fmtAddress(j.address)} comes round again`);
      this.later(tW + this.recordTime, () => {
        const text = j.change!(before);
        this.sector(j.address).write(text);
        this.version++;
        this.finish({ kind: 'update', address: j.address, requestedAt: j.requestedAt, seek, ...moved, latency, doneAt: this.sim.now, text: this.peek(j.address), before, note: `rewrote ${fmtAddress(j.address)} in place, one turn after reading it` });
      }, `${this.name}: record ${fmtAddress(j.address)} rewritten`);
      return;
    }
    this.later(tEnd, () => {
      if (j.kind === 'write') {
        this.sector(j.address).write(j.text ?? '');
        this.version++;
      }
      const text = this.peek(j.address);
      const what = j.kind === 'write' ? 'wrote' : 'read';
      this.finish({
        kind: j.kind,
        address: j.address,
        requestedAt: j.requestedAt,
        seek,
        ...moved,
        latency,
        doneAt: this.sim.now,
        text,
        note: `${what} ${fmtAddress(j.address)}: ${seek ? `the arm moved ${moved.disksMoved ? `${moved.disksMoved} disk${moved.disksMoved > 1 ? 's' : ''} and ` : ''}${moved.tracksMoved} tracks in ${(seek / 1000).toFixed(0)} ms, ` : 'the arm was there, '}then ${(latency / 1000).toFixed(1)} ms for the record to come round`,
      });
    }, `${this.name}: record ${fmtAddress(j.address)} has passed the head`);
  }

  private finish(op: DiskOp): void {
    const j = this.current;
    this.current = null;
    this.active = null;
    this.state = 'idle';
    this.lastOp = op;
    this.done.emit(op);
    j?.done?.(op);
    if (!this.current) this.next();
  }

  /** For the Inside card. */
  card(): Record<string, string | number | boolean> {
    const a = this.arm;
    return {
      file: this.spec.name,
      disks: `${this.spec.disks}, ${this.spec.diameterIn} in across, ${this.spec.rpm} rpm (one turn in ${(this.turn / 1000).toFixed(0)} ms)`,
      arm: a.track < 0 ? `out of the stack, at disk ${a.disk.toFixed(1)}` : `disk ${a.disk.toFixed(0)}, track ${a.track.toFixed(0)}${a.loaded ? ', heads on the surface' : ''}`,
      doing: this.state,
      'going to': fmtAddress(addressOf(this.target)),
      holds: `${(this.capacity / 1e6).toFixed(0)} million characters: 50,000 records of 100`,
    };
  }

  dispose(): void {
    for (const h of this.handles) this.sim.cancel(h);
    this.handles = [];
    this.queue = [];
    this.current = null;
    this.done.clear();
    this.changed.clear();
  }
}
