/**
 * A machine's store: a row of fixed-width words, with every change announced
 * (who changed it and when), so the Wire and Inside lenses can show memory
 * changing and tests can watch it. Words are plain numbers, up to 53 bits.
 *
 *   const store = new WordMemory('store', 32, 32);       // the Baby: 32 words of 32 bits
 *   store.write(26, -262143, 'STO 26');                    // masked to 32 bits, announced
 *   store.changed.on((c) => console.log(c.addr, c.before, c.after, c.by));
 */
import { Emitter } from '../../core/emitter';
import { mask, signed } from './bits';

export interface MemChange {
  memory: string;
  addr: number;
  before: number;
  after: number;
  /** What changed it: 'STO 26', 'switches', 'tape', 'load', 'clear'. */
  by: string;
}

export class WordMemory {
  readonly words: number[];
  readonly changed = new Emitter<MemChange>();
  /** Bumped on every change (views redraw when it moves). */
  version = 0;
  /** Words actually fitted (reads above it give 0, writes are lost): EDSAC ran with half its tanks. */
  installed: number;

  constructor(
    readonly name: string,
    readonly size: number,
    readonly bits: number,
  ) {
    this.words = new Array<number>(size).fill(0);
    this.installed = size;
  }

  /** The word at `addr` (addresses wrap at the store's size, as only the address digits decoded count). */
  read(addr: number): number {
    const a = this.wrap(addr);
    return a < this.installed ? this.words[a] : 0;
  }

  /** The word read as two's complement. */
  readSigned(addr: number): number {
    return signed(this.read(addr), this.bits);
  }

  /** Write a word (masked to the word length). Returns the value stored. */
  write(addr: number, value: number, by = ''): number {
    const a = this.wrap(addr);
    if (a >= this.installed) return 0;
    const v = mask(value, this.bits);
    const before = this.words[a];
    if (before === v) return v;
    this.words[a] = v;
    this.version++;
    if (this.changed.size) this.changed.emit({ memory: this.name, addr: a, before, after: v, by });
    return v;
  }

  /** Put a list of words in, from `at`. */
  load(values: readonly number[], at = 0, by = 'load'): void {
    values.forEach((v, i) => this.write(at + i, v, by));
  }

  clear(by = 'clear'): void {
    for (let a = 0; a < this.size; a++) this.write(a, 0, by);
  }

  /** A copy of every word. */
  snapshot(): number[] {
    return this.words.slice();
  }

  wrap(addr: number): number {
    const n = this.size;
    return ((addr % n) + n) % n;
  }
}
