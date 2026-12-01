/**
 * Cutting a message into numbered pieces, and putting them back in order at
 * the far end. Pieces may come by different paths, out of order, and twice
 * (a copy sent again after a lost confirmation): the receiver holds the early
 * ones, hands on each piece once its turn comes, and throws repeats away by
 * their number.
 */

/** Cut text into pieces of at most `size` characters (whole code points). */
export function cutText(text: string, size: number): string[] {
  const chars = Array.from(text);
  const n = Math.max(1, Math.floor(size));
  const out: string[] = [];
  for (let i = 0; i < chars.length; i += n) out.push(chars.slice(i, i + n).join(''));
  return out;
}

export class Reassembler<T> {
  /** The next number to hand on. */
  next: number;
  /** Pieces that came early, waiting for the ones before them. */
  readonly held = new Map<number, T>();
  /** Repeats thrown away, and pieces that came before their turn. */
  duplicates = 0;
  early = 0;
  /** The order the pieces came in (numbers). */
  readonly arrivals: number[] = [];

  constructor(
    /** How many pieces make the whole (null if not known). */
    readonly total: number | null = null,
    first = 0,
  ) {
    this.next = first;
  }

  /** Take piece `seq`. Returns the pieces that can now be handed on, in order, and whether it was a repeat. */
  accept(seq: number, data: T): { duplicate: boolean; ready: T[] } {
    this.arrivals.push(seq);
    if (seq < this.next || this.held.has(seq)) {
      this.duplicates++;
      return { duplicate: true, ready: [] };
    }
    if (seq > this.next) this.early++;
    this.held.set(seq, data);
    const ready: T[] = [];
    while (this.held.has(this.next)) {
      ready.push(this.held.get(this.next)!);
      this.held.delete(this.next);
      this.next++;
    }
    return { duplicate: false, ready };
  }

  /** Every piece handed on. */
  get complete(): boolean {
    return this.total !== null && this.next >= this.total;
  }

  /** Numbers still missing before the last one held (or before the total). */
  missing(): number[] {
    const top = this.total ?? Math.max(this.next, ...[...this.held.keys()].map((k) => k + 1));
    const out: number[] = [];
    for (let i = this.next; i < top; i++) if (!this.held.has(i)) out.push(i);
    return out;
  }

  /** Did any piece arrive before one with a lower number? */
  get outOfOrder(): boolean {
    for (let i = 1; i < this.arrivals.length; i++) if (this.arrivals[i] < this.arrivals[i - 1]) return true;
    return false;
  }
}
