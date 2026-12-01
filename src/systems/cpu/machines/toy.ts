/**
 * TOY: the smallest machine that shows the pattern (see ../README.md). Not a
 * historical machine: 8-bit words, 32 of them; an accumulator; six orders in
 * the top three digits and an address in the low five; 10 µs an order.
 *
 *   0 LOAD a   A ← [a]        3 JUMP a  PC ← a
 *   1 ADD a    A ← A + [a]    4 JNEG a  if A < 0, PC ← a
 *   2 STORE a  [a] ← A        7 HALT
 */
import { Emitter } from '../../../core/emitter';
import type { PaperColumn, PaperValue } from '../../../core/paper';
import { mask, signed } from '../bits';
import { WordMemory } from '../memory';
import type { CycleRecord, Decoded, Executed, Machine, MemWrite, Preview, RegisterSpec } from '../types';

const OPS = ['LOAD', 'ADD', 'STORE', 'JUMP', 'JNEG', '?', '?', 'HALT'] as const;
export const TOY_ORDER_US = 10;

export function toyWord(op: (typeof OPS)[number], addr = 0): number {
  return (OPS.indexOf(op) << 5) | (addr & 31);
}

export function decodeToy(word: number): Decoded {
  const op = OPS[(word >> 5) & 7];
  const addr = word & 31;
  return { op, text: op === 'HALT' ? 'HALT' : `${op} ${addr}`, addr: op === 'HALT' ? undefined : addr };
}

export class Toy implements Machine {
  readonly name = 'TOY';
  readonly memory = new WordMemory('memory', 32, 8);
  readonly memories = [this.memory];
  readonly registers: RegisterSpec[] = [
    { id: 'A', label: 'Accumulator', bits: 8 },
    { id: 'PC', label: 'Program counter', bits: 5 },
  ];
  readonly changed = new Emitter<void>();
  A = 0;
  PC = 0;
  halted = false;

  get haltReason(): string | null {
    return this.halted ? 'HALT' : null;
  }

  reg(id: string): number {
    return id === 'A' ? this.A : this.PC;
  }

  preview(): Preview | null {
    if (this.halted) return null;
    const word = this.memory.read(this.PC);
    const decoded = decodeToy(word);
    return {
      pc: this.PC,
      word,
      decoded,
      duration: TOY_ORDER_US,
      phases: [
        { name: 'fetch', kind: 'fetch', at: 0, dur: 4, addr: this.PC },
        { name: 'decode', kind: 'decode', at: 4, dur: 2 },
        { name: 'execute', kind: 'execute', at: 6, dur: 4, addr: decoded.addr },
      ],
    };
  }

  execute(): Executed {
    const pc = this.PC;
    const word = this.memory.read(pc);
    const decoded = decodeToy(word);
    const a = decoded.addr ?? 0;
    const A0 = this.A;
    const writes: MemWrite[] = [];
    this.PC = (pc + 1) & 31;
    switch (decoded.op) {
      case 'LOAD': this.A = this.memory.read(a); break;
      case 'ADD': this.A = mask(this.A + this.memory.read(a), 8); break;
      case 'STORE': {
        const before = this.memory.read(a);
        this.memory.write(a, this.A, decoded.text);
        writes.push({ memory: 'memory', addr: a, before, after: this.A });
        break;
      }
      case 'JUMP': this.PC = a; break;
      case 'JNEG': if (signed(this.A, 8) < 0) this.PC = a; break;
      case 'HALT': this.halted = true; break;
    }
    const regs = this.A !== A0 ? [{ id: 'A', before: A0, after: this.A }] : [];
    return { pc, word, decoded, regs, writes, halt: this.halted ? 'stop' : undefined };
  }

  resume(): void {
    this.halted = false;
    this.changed.emit();
  }

  paperColumns(): PaperColumn[] {
    return [
      { key: 'pc', label: 'PC' },
      { key: 'order', label: 'instruction' },
      { key: 'a', label: 'A' },
      { key: 'mem', label: 'memory changed' },
    ];
  }

  paperRow(rec: CycleRecord): Record<string, PaperValue> {
    const w = rec.writes[0];
    return { pc: rec.pc, order: rec.decoded.text, a: signed(this.A, 8), mem: w ? `${w.addr} ← ${w.after}` : '' };
  }
}
