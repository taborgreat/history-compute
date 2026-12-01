/**
 * Core memory for user programs, and what must move before a program can run.
 *
 * Two arrangements, as CTSS had them:
 *
 *  - SingleImageCore (the 1961 experimental system on the 709): "only one user
 *    was kept in core memory at a time" (Corbató, Daggett and Daley 1962).
 *    Changing users dumps the whole of the old program and loads the whole of
 *    the new one; the 709 did the two at once on two tape channels.
 *
 *  - OnionSkinCore (CTSS in service, 1963–): every program is loaded at
 *    location zero of B-core, and only as much of the programs already there
 *    is dumped as the next one needs. "The earlier user is therefore split into
 *    two parts, the one part on the drum memory, and the other part in core
 *    memory" (Saltzer, CTSS Technical Notes, 1965). A program whose top part
 *    is still in core needs only its missing bottom part brought back. Dumping
 *    and loading are not overlapped with computing, nor with each other; each
 *    swap also moves about 500 words of machine conditions and file status
 *    each way, and at most four programs may be partly dumped (Scherr 1965).
 */
import type { Rng } from '../../core/rng';
import type { Time } from '../../core/time';
import type { SwapDevice } from './devices';

/** A program's core image as the core models see it. */
export interface Image {
  readonly id: number;
  readonly label: string;
  /** Size of the image, words (0: no image). */
  words: number;
  /** Words [0, low) are not in core (they are on `device`, or still in the command files for a fresh command). */
  low: number;
  /** Where the part not in core is kept. Null: nowhere yet (a fresh command, read from the command files). */
  device: SwapDevice | null;
  /** When it last ran (for choosing which partly dumped program to dump completely). */
  lastRan: Time;
}

export interface Transfer {
  image: Image;
  dir: 'dump' | 'load';
  words: number;
  device: SwapDevice;
  /** Including any machine-status words that went with it. */
  time: Time;
  /** 'program' (its words) or 'status' (machine conditions and file status). */
  what: 'program' | 'status';
}

export interface SwapPlan {
  next: Image;
  transfers: Transfer[];
  /** How long the processor waits for all of it. */
  time: Time;
}

export interface CoreModel {
  /** 'whole': several whole programs in core at once, each swapped whole (Unix on a machine with memory management). */
  readonly kind: 'single' | 'onion-skin' | 'whole';
  /** Words of core for user programs. */
  readonly size: number;
  /** What must move for `next` to run, with timings drawn from `rng`. Nothing changes until `commit`. */
  plan(next: Image, all: readonly Image[], prev: Image | null, rng: Rng): SwapPlan;
  /** Carry the plan out (the swap is over). */
  commit(plan: SwapPlan): void;
  /** The program ended and its core image is scrapped (or a new command replaces it). */
  release(img: Image): void;
  /** Resident parts, for drawing: [lo, hi) of core held by each image. */
  map(all: readonly Image[]): { image: Image; lo: number; hi: number }[];
  /** Words held on each device by dumped programs. */
  used(all: readonly Image[]): Map<SwapDevice, number>;
}

export interface CoreOptions {
  /** Words of core for user programs. */
  size: number;
  /** Where dumped programs go, in order of preference (a drum, then the disk when it is full). */
  swapTo: SwapDevice[];
  /** Where fresh command programs are read from. */
  commands: SwapDevice;
  /** Machine-status words moved with every dump and every load (CTSS: about 500). */
  statusWords?: number;
}

function resident(img: Image): number {
  return Math.max(0, img.words - img.low);
}

function usedOn(all: readonly Image[]): Map<SwapDevice, number> {
  const m = new Map<SwapDevice, number>();
  for (const i of all) if (i.device && i.low > 0) m.set(i.device, (m.get(i.device) ?? 0) + Math.min(i.low, i.words));
  return m;
}

/** The device a further `words` of this image will be dumped to. */
function dumpDevice(img: Image, words: number, opts: CoreOptions, used: Map<SwapDevice, number>): SwapDevice {
  if (img.device && img.low > 0) return img.device; // the rest of it goes where the first part went
  for (const d of opts.swapTo) if ((used.get(d) ?? 0) + words <= d.capacity) return d;
  return opts.swapTo[opts.swapTo.length - 1];
}

/** One user program in core at a time (the 1961 system). */
export class SingleImageCore implements CoreModel {
  readonly kind = 'single' as const;
  readonly size: number;
  constructor(
    private readonly opts: CoreOptions & { overlap?: boolean },
  ) {
    this.size = opts.size;
  }

  plan(next: Image, all: readonly Image[], _prev: Image | null, rng: Rng): SwapPlan {
    const transfers: Transfer[] = [];
    const used = usedOn(all);
    for (const u of all) {
      if (u === next || resident(u) === 0) continue;
      const d = dumpDevice(u, resident(u), this.opts, used);
      transfers.push({ image: u, dir: 'dump', words: resident(u), device: d, time: d.transfer(resident(u), rng), what: 'program' });
    }
    if (next.low > 0) {
      const d = next.device ?? this.opts.commands;
      const w = Math.min(next.low, next.words);
      transfers.push({ image: next, dir: 'load', words: w, device: d, time: d.transfer(w, rng), what: 'program' });
    }
    const dumps = transfers.filter((t) => t.dir === 'dump').reduce((a, t) => a + t.time, 0);
    const loads = transfers.filter((t) => t.dir === 'load').reduce((a, t) => a + t.time, 0);
    // two tape channels: the old program is written out while the new one is read in
    const time = this.opts.overlap ? Math.max(dumps, loads) : dumps + loads;
    return { next, transfers, time };
  }

  commit(plan: SwapPlan): void {
    for (const t of plan.transfers) {
      if (t.dir === 'dump') {
        if (!(t.image.device && t.image.low > 0)) t.image.device = t.device;
        t.image.low = t.image.words;
      } else t.image.low = 0;
    }
  }

  release(img: Image): void {
    img.words = 0;
    img.low = 0;
    img.device = null;
  }

  map(all: readonly Image[]): { image: Image; lo: number; hi: number }[] {
    return all.filter((i) => resident(i) > 0).map((i) => ({ image: i, lo: 0, hi: i.words }));
  }

  used(all: readonly Image[]): Map<SwapDevice, number> {
    return usedOn(all);
  }
}

/** CTSS's "onion skin": dump only as much of the others as the next program needs. */
export class OnionSkinCore implements CoreModel {
  readonly kind = 'onion-skin' as const;
  readonly size: number;
  /** At most this many programs may be partly in core and partly dumped (Scherr 1965: four). */
  readonly maxSplit: number;
  constructor(
    private readonly opts: CoreOptions & { maxSplit?: number },
  ) {
    this.size = opts.size;
    this.maxSplit = opts.maxSplit ?? 4;
  }

  plan(next: Image, all: readonly Image[], prev: Image | null, rng: Rng): SwapPlan {
    const transfers: Transfer[] = [];
    const used = usedOn(all);
    const S = Math.min(next.words, this.size);
    // what each other program would keep in core: everything above the new program's top
    const keepLow = new Map<Image, number>();
    for (const u of all) {
      if (u === next || resident(u) === 0) continue;
      const newLow = Math.max(u.low, Math.min(S, u.words));
      keepLow.set(u, newLow);
    }
    // no more than maxSplit programs left partly in core: dump the ones that ran longest ago completely
    const split = [...keepLow.entries()].filter(([u, low]) => low > 0 && low < u.words).sort((a, b) => b[0].lastRan - a[0].lastRan);
    for (const [u] of split.slice(this.maxSplit)) keepLow.set(u, u.words);
    for (const [u, low] of keepLow) {
      const w = low - u.low;
      if (w <= 0) continue;
      const d = dumpDevice(u, w, this.opts, used);
      used.set(d, (used.get(d) ?? 0) + w);
      transfers.push({ image: u, dir: 'dump', words: w, device: d, time: d.transfer(w, rng), what: 'program' });
    }
    const status = this.opts.statusWords ?? 0;
    const drum = this.opts.swapTo[0];
    if (status > 0 && prev && prev !== next && prev.words > 0) {
      transfers.push({ image: prev, dir: 'dump', words: status, device: drum, time: drum.transfer(status, rng), what: 'status' });
    }
    if (next.low > 0) {
      const d = next.device ?? this.opts.commands;
      const w = Math.min(next.low, next.words);
      transfers.push({ image: next, dir: 'load', words: w, device: d, time: d.transfer(w, rng), what: 'program' });
    }
    if (status > 0 && prev !== next && transfers.length) {
      transfers.push({ image: next, dir: 'load', words: status, device: drum, time: drum.transfer(status, rng), what: 'status' });
    }
    const time = transfers.reduce((a, t) => a + t.time, 0);
    return { next, transfers, time };
  }

  commit(plan: SwapPlan): void {
    for (const t of plan.transfers) {
      if (t.what !== 'program') continue;
      if (t.dir === 'dump') {
        if (!(t.image.device && t.image.low > 0)) t.image.device = t.device;
        t.image.low = Math.min(t.image.words, t.image.low + t.words);
      } else t.image.low = 0;
    }
    plan.next.low = 0;
  }

  release(img: Image): void {
    img.words = 0;
    img.low = 0;
    img.device = null;
  }

  map(all: readonly Image[]): { image: Image; lo: number; hi: number }[] {
    return all
      .filter((i) => resident(i) > 0)
      .map((i) => ({ image: i, lo: i.low, hi: i.words }))
      .sort((a, b) => a.lo - b.lo);
  }

  used(all: readonly Image[]): Map<SwapDevice, number> {
    return usedOn(all);
  }
}

/**
 * A machine whose core holds every user's program at once (or whose paging is
 * not being modelled): nothing is ever swapped. For benches where sharing the
 * processor matters but swapping doesn't (G4's Multics), name it in the Then
 * panel.
 */
export class ResidentCore implements CoreModel {
  readonly kind = 'single' as const;
  constructor(readonly size: number) {}
  plan(next: Image): SwapPlan {
    return { next, transfers: [], time: 0 };
  }
  commit(plan: SwapPlan): void {
    plan.next.low = 0;
  }
  release(img: Image): void {
    img.words = 0;
    img.low = 0;
    img.device = null;
  }
  map(all: readonly Image[]): { image: Image; lo: number; hi: number }[] {
    let at = 0;
    return all
      .filter((i) => i.words > 0)
      .map((i) => {
        const m = { image: i, lo: at, hi: at + i.words };
        at += i.words;
        return m;
      });
  }
  used(): Map<SwapDevice, number> {
    return new Map();
  }
}
