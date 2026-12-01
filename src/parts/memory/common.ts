/**
 * What the four early memories share, so a bench can hold the same words in
 * each and compare them: read or write a word (each in its own real way and
 * time), queue accesses, lose power, and say what each access cost.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';

export type MemoryKind = 'delay-line' | 'williams' | 'drum' | 'core';

export interface MemoryAccess {
  op: 'read' | 'write';
  addr: number;
  /** Read: what came out. Write: what went in. */
  value: number;
  requestedAt: Time;
  /** When the access could begin: the word came round, the beat began, the cycle began. */
  startedAt: Time;
  doneAt: Time;
  /** Time spent waiting for the word (startedAt − requestedAt). */
  wait: Time;
  /** Plain words: 'word 17 came round after 0.61 ms'. */
  note: string;
}

export interface WordStoreModel {
  readonly kind: MemoryKind;
  readonly name: string;
  /** Words this store holds on the bench. */
  readonly words: number;
  /** Digits in a word. */
  readonly bits: number;
  readonly powered: boolean;
  /** An access is under way. */
  readonly busy: boolean;
  /** The access under way: when it was asked for, when the word is there to read, when it ends. */
  readonly active: ActiveAccess | null;
  /** What a word holds now, or null if it can't be read (lost, power off). */
  peek(addr: number): number | null;
  read(addr: number, done?: (a: MemoryAccess) => void): void;
  write(addr: number, value: number, done?: (a: MemoryAccess) => void): void;
  powerOff(): void;
  powerOn(): void;
  /** Every access as it finishes. */
  readonly accessed: Emitter<MemoryAccess>;
  /** The time a read of `addr` requested now would wait before it could begin. */
  waitFor(addr: number): Time;
  dispose(): void;
}

export interface ActiveAccess {
  op: 'read' | 'write';
  addr: number;
  requestedAt: Time;
  startsAt: Time;
  endsAt: Time;
}

interface Job {
  op: 'read' | 'write';
  addr: number;
  value: number;
  requestedAt: Time;
  done?: (a: MemoryAccess) => void;
}

/**
 * A FIFO of accesses: one at a time, each started when the store is free.
 * Subclasses implement `begin(job)`, which schedules the access and calls
 * `finish(access)` when it is done.
 */
export abstract class QueuedStore {
  readonly accessed = new Emitter<MemoryAccess>();
  /** Fires when anything a view draws changed (an access began or ended, power). */
  readonly changed = new Emitter<void>();
  protected queue: Job[] = [];
  protected current: Job | null = null;
  protected handles: EventHandle[] = [];
  /** The access under way, as the view should show it. */
  active: ActiveAccess | null = null;
  powered = true;

  constructor(protected readonly sim: Sim) {}

  get busy(): boolean {
    return this.current !== null;
  }

  read(addr: number, done?: (a: MemoryAccess) => void): void {
    this.enqueue({ op: 'read', addr, value: 0, requestedAt: this.sim.now, done });
  }

  write(addr: number, value: number, done?: (a: MemoryAccess) => void): void {
    this.enqueue({ op: 'write', addr, value, requestedAt: this.sim.now, done });
  }

  protected enqueue(j: Job): void {
    this.queue.push(j);
    if (!this.current) this.next();
  }

  protected next(): void {
    const j = this.queue.shift() ?? null;
    this.current = j;
    if (j && this.powered) this.begin(j);
    else if (j) this.current = null;
    this.changed.emit();
  }

  protected abstract begin(j: Job): void;

  protected finish(a: MemoryAccess): void {
    const j = this.current;
    this.current = null;
    this.active = null;
    this.accessed.emit(a);
    j?.done?.(a);
    // the callback may already have started the next access
    if (!this.current) this.next();
  }

  protected at(t: Time, fn: () => void, label: string): void {
    const h = this.sim.at(t, () => {
      this.handles = this.handles.filter((x) => x !== h);
      fn();
    }, label);
    this.handles.push(h);
  }

  /** Abandon what is under way and queued (power gone). */
  protected cancelAll(): void {
    for (const h of this.handles) this.sim.cancel(h);
    this.handles = [];
    this.queue = [];
    this.current = null;
    this.active = null;
  }

  dispose(): void {
    this.cancelAll();
    this.accessed.clear();
    this.changed.clear();
  }
}

export type { Job as MemoryJob };
