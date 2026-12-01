/**
 * J1's board, headless: the chip, its memories, a 4 × 4 key matrix, an
 * eight-digit display with a latch per digit, and a Teletype Model 33 on a
 * 20 mA line. The wiring for each chip is in programs.ts's header.
 *
 *   const b = createBoard(sim, '4004');
 *   b.load(programFor('4004', 'calculator'));
 *   b.reset(); b.runner.run();
 *   b.keypad.press(1, true) …
 */
import { Emitter } from '../../core/emitter';
import type { PaperRecorder } from '../../core/paper';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { I4004, I4004_CYCLE_US } from '../../systems/cpu/machines/i4004';
import { I8008, I8008_STATE_US } from '../../systems/cpu/machines/i8008';
import { I8080, I8080_STATE_US } from '../../systems/cpu/machines/i8080';
import type { IntelAsmResult } from '../../systems/cpu/machines/intel-asm';
import { CpuRunner } from '../../systems/cpu/runner';
import { Model33 } from '../../systems/terminal/model33';
import { Sio88 } from '../../systems/terminal/sio88';
import { assembleFor, type Chip, type J1Program } from './programs';

/** The key matrix: four columns driven one at a time, four rows read back. A key's code is column × 4 + row. */
export class Keypad {
  readonly down = new Set<number>();
  readonly changed = new Emitter<void>();
  /** Every key stroke (down), for the stats. */
  strokes = 0;

  press(code: number, down: boolean): void {
    if (code < 0 || code > 15) return;
    if (down === this.down.has(code)) return;
    if (down) {
      this.down.add(code);
      this.strokes++;
    } else this.down.delete(code);
    this.changed.emit();
  }

  /** The row lines that answer while these columns are driven (bit c: column c). */
  rows(columns: number): number {
    let r = 0;
    for (const k of this.down) if (columns & (1 << (k >> 2))) r |= 1 << (k & 3);
    return r;
  }
}

/** Eight digits, each with its own latch (loaded when its position is written), shown through a BCD-to-seven-segment decoder. */
export class Display {
  readonly digits = new Array<number>(8).fill(0);
  readonly changed = new Emitter<{ position: number; value: number; t: Time }>();
  /** Bumped on every latch (views redraw when it moves). */
  version = 0;
  writes = 0;

  constructor(private readonly sim: Sim) {}

  latch(position: number, value: number, t: Time = this.sim.now): void {
    const p = position & 7;
    this.digits[p] = value & 15;
    this.version++;
    this.writes++;
    this.changed.emit({ position: p, value: value & 15, t });
  }

  /** What it shows: leading zeros blanked (the decoders' ripple blanking), the units always lit; codes above 9 shown as '-'. */
  text(): string {
    let s = '';
    let lead = true;
    for (let p = 7; p >= 0; p--) {
      const d = this.digits[p];
      if (lead && d === 0 && p > 0) {
        s += ' ';
        continue;
      }
      lead = false;
      s += d <= 9 ? String(d) : '-';
    }
    return s;
  }

  /** The number shown. */
  value(): number {
    return Number(this.text().trim().replace(/-/g, '0')) || 0;
  }
}

export interface Board {
  readonly chip: Chip;
  readonly cpu: I4004 | I8008 | I8080;
  readonly runner: CpuRunner<I4004 | I8008 | I8080>;
  readonly keypad: Keypad;
  readonly display: Display;
  readonly tty: Model33;
  /** The 8080's UART (88-SIO wiring), or null. */
  readonly sio: Sio88 | null;
  /** The program in now, and its assembly. */
  program: J1Program | null;
  asm: IntelAsmResult | null;
  /** The key-column lines the program drives now. */
  columns(): number;
  /** Assemble and put a program in (the 4001s made to order; the 8008's and 8080's memory loaded by the bench). */
  load(p: J1Program, source?: string): IntelAsmResult;
  /** RESET: the chip starts again at 0000. */
  reset(): void;
  /** One instruction's time in µs at its simplest (for the HUD: 10.8, 20, 2). */
  readonly simplestUs: number;
  readonly changed: Emitter<void>;
  dispose(): void;
}

export function createBoard(sim: Sim, chip: Chip, opts: { paper?: PaperRecorder | null } = {}): Board {
  const keypad = new Keypad();
  const display = new Display(sim);
  const tty = new Model33(sim, { set: 'ASR', ascii: 1963, parity: 'even', duplex: 'full', name: 'the Teletype' });
  const changed = new Emitter<void>();
  const offs: (() => void)[] = [];
  let sio: Sio88 | null = null;
  let cpu: I4004 | I8008 | I8080;
  let cols = 0;
  // the Teletype's receive loop, driven bit by bit (4004, 8008): 1 = mark
  const line = tty.line.toTerminal;

  if (chip === '4004') {
    const c = new I4004();
    c.board = {
      romIn: (rc) => (rc === 0 ? keypad.rows(c.ramPort[0]) : 0),
      test: () => false,
      outside: (port) => port.kind === 'ram' && port.chip === 2,
    };
    offs.push(
      c.portWritten.on((w) => {
        if (w.kind === 'ram' && w.chip === 1) display.latch(w.value & 7, c.romPort[1], w.t);
        else if (w.kind === 'ram' && w.chip === 2) line.set((w.value & 1) === 1);
      }),
    );
    cpu = c;
  } else if (chip === '8008') {
    const c = new I8008();
    c.io = {
      in: (p) => (p === 0 ? keypad.rows(cols) : 0),
      out: (p, v) => {
        if (p === 8) line.set((v & 1) === 1);
        else if (p === 9) cols = v & 15;
        else if (p === 10) display.latch(v >> 4, v & 15, c.execTime);
      },
      outside: (p) => p === 8,
    };
    cpu = c;
  } else {
    const c = new I8080({ memoryBytes: 4096 });
    const s = new Sio88(sim, tty.port);
    sio = s;
    c.io = {
      in: (p) => (s.handles(p) ? s.in(p)! : p === 2 ? keypad.rows(cols) : 0xff),
      out: (p, v) => {
        if (s.handles(p)) s.out(p, v);
        else if (p === 2) cols = v & 15;
        else if (p === 3) display.latch(v >> 4, v & 15, c.execTime);
      },
      outside: (p) => p === s.dataPort,
    };
    cpu = c;
  }
  // the chip runs ahead of the clock between events (the model sets 0 when the clock is slow enough to follow it); lean records
  const runner = new CpuRunner(sim, cpu, { paper: opts.paper ?? undefined, rowsPerSheet: 3000, stepName: 'instruction', lean: true, ahead: ms(2) });
  offs.push(runner.changed.on(() => changed.emit()));

  const board: Board = {
    chip,
    cpu,
    runner,
    keypad,
    display,
    tty,
    sio,
    program: null,
    asm: null,
    simplestUs: chip === '4004' ? I4004_CYCLE_US : chip === '8008' ? 5 * I8008_STATE_US : 4 * I8080_STATE_US,
    changed,
    columns: () => (chip === '4004' ? (cpu as I4004).ramPort[0] : cols),
    load(p, source) {
      const asm = assembleFor(chip, source ?? p.source);
      runner.abort();
      const mem = chip === '4004' ? (cpu as I4004).rom : (cpu as I8008 | I8080).memory;
      if (!asm.errors.length) {
        // the program's memory: the 4004's ROMs as a set; the others' program area cleared, then loaded
        const top = chip === '4004' ? 4096 : 0x0800;
        for (let a = 0; a < top; a++) mem.write(a, 0, 'load');
        for (const b of asm.image) mem.write(b.addr, b.value, 'load');
      }
      board.program = p;
      board.asm = asm;
      changed.emit();
      return asm;
    },
    reset() {
      runner.abort();
      if (cpu instanceof I4004) cpu.reset();
      else if (cpu instanceof I8008) cpu.reset();
      else cpu.reset();
      cols = 0;
      runner.time = sim.now;
      runner.resetCount();
      changed.emit();
    },
    dispose() {
      for (const o of offs) o();
      runner.dispose();
      sio?.dispose();
      tty.dispose();
      changed.clear();
    },
  };
  return board;
}
