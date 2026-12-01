/**
 * A PDP-8 set up as it was delivered: the machine (pdp8.ts) on the runner,
 * its operator console, and the Teletype Model 33 ASR from the terminal
 * system on its line (keyboard/reader and teleprinter/punch), with an
 * operator to work it, one Paper row per instruction (written by the runner:
 * the PDP-8 marks where its instructions end) and the Wire tracks.
 * F1 and F2 both build their bench on it (headless; the 3D is pdp8-view.ts).
 *
 *   const rig = new Pdp8Rig(ctx.sim, { wire: ctx.wire, paper: ctx.paper });
 *   rig.operator.toggleIn(0o7756, rimWords);
 *   rig.console.key('start');
 */
import { Emitter } from '../../../core/emitter';
import type { PaperRecorder } from '../../../core/paper';
import { boolSignal } from '../../../core/signal';
import type { Sim } from '../../../core/sim';
import { ms, sec, type Time } from '../../../core/time';
import type { WireRecorder, WireTrack } from '../../../core/wire';
import { Model33 } from '../../terminal/model33';
import { traceModel33 } from '../../terminal/wire';
import { CpuRunner } from '../runner';
import { trimTrack } from '../trace';
import { oct, Pdp8, Pdp8Console, PDP8_KEY_LABELS, STATE_NAMES, type Pdp8Key } from './pdp8';
import { Pdp8Operator } from './pdp8-operator';

/**
 * How much the traces record. 'full': every cycle on the Wire and every
 * instruction on the Paper, and wait loops run one instruction at a time;
 * 'instructions': Paper rows per instruction (runs of wait loops as one row);
 * 'quiet': nothing per instruction (the clock runs faster than anyone could read).
 */
export type Pdp8Detail = 'full' | 'instructions' | 'quiet';

export interface Pdp8RigOptions {
  wire?: WireRecorder | null;
  paper?: PaperRecorder | null;
  /** Prefix for the Wire tracks' labels. */
  prefix?: string;
  /** Start with the Teletype's punch on (off by default). */
  punchOn?: boolean;
}

/** A sim-clock detail level from how fast the clock runs (sim µs per wall second). */
export function pdp8DetailFor(simPerWall: number): Pdp8Detail {
  if (simPerWall <= 5e3) return 'full';
  if (simPerWall <= 2e8) return 'instructions';
  return 'quiet';
}

export class Pdp8Rig {
  readonly m: Pdp8;
  readonly runner: CpuRunner<Pdp8>;
  readonly console: Pdp8Console;
  readonly tty: Model33;
  readonly operator: Pdp8Operator;
  readonly changed = new Emitter<void>();
  detail: Pdp8Detail = 'instructions';
  /** Words put in by the bench's "at once" shortcut (not by switches or tape). */
  shortcutWords = 0;
  /** Words written into core by a program reading tape (the loader's DCA I). */
  tapeWords = 0;
  /** Characters the teleprinter printed (and the times). */
  readonly printed: { ch: string; t: Time }[] = [];
  private readonly offs: (() => void)[] = [];
  private cyclesTrack: WireTrack | null = null;
  private rowWindowUs: Time = ms(100);

  constructor(
    readonly sim: Sim,
    opts: Pdp8RigOptions = {},
  ) {
    this.m = new Pdp8(sim);
    // the Paper sheet: one row per instruction (the runner's), at most 300 in each window (a fast loop would bury the sheet)
    this.runner = new CpuRunner(sim, this.m, { paper: opts.paper ?? undefined, rowsPerSheet: 3000 });
    this.runner.rowLimit = { rows: 300, windowUs: this.rowWindowUs };
    this.console = new Pdp8Console(sim, this.m, this.runner);
    // DEC's Teletype: an ASR, full duplex, the eighth unit always marking (ASCII + 200), and its reader
    // "operated under program control" at START (F-85, Table 4): KCC and KRB let it feed each row
    this.tty = new Model33(sim, { set: 'ASR', ascii: 1963, parity: 'mark', duplex: 'full', readerControl: 'host', name: 'the PDP-8’s Teletype' });
    if (opts.punchOn) this.tty.setPunch(true);
    this.m.attachTeletype(this.tty.port);
    this.operator = new Pdp8Operator(sim, this.console, this.tty);
    this.offs.push(this.m.changed.on(() => this.changed.emit()));
    this.offs.push(this.runner.changed.on(() => this.changed.emit()));
    this.offs.push(this.operator.changed.on(() => this.changed.emit()));
    this.offs.push(
      this.tty.acted.on((c) => {
        if (c.action.kind === 'print') this.printed.push({ ch: c.action.ch!, t: this.sim.now });
        else if (c.action.kind === 'space') this.printed.push({ ch: ' ', t: this.sim.now });
        else if (c.action.kind === 'lf') this.printed.push({ ch: '\n', t: this.sim.now });
      }),
    );
    // a word stored by a loader reading tape (the RIM loader's DCA I 7776), changed or not
    this.offs.push(
      this.m.completed.on((ins) => {
        if (ins.word >> 9 === 3 && ins.word & 0o400 && this.tapeReading) this.tapeWords++;
      }),
    );

    // ---- the Paper sheet: the runner writes a row per instruction; the console's keys are steps too: a row for each key
    this.offs.push(
      this.console.pressed.on((k) => {
        const sheets = this.runner.sheets;
        if (!sheets || this.detail === 'quiet') return;
        if (!k.ok) {
          sheets.row({ instr: `${PDP8_KEY_LABELS[k.key]} (nothing happens)`, io: k.why ?? '' });
          return;
        }
        const m = this.m;
        const what: Record<Pdp8Key, () => [string, string, string]> = {
          'load-add': () => [`LOAD ADD`, '', `the switches (${oct(m.switches)}) into the PC`],
          dep: () => [`DEP`, `${oct(m.MA)} ← ${oct(m.MB)}`, `by hand, from the switches`],
          exam: () => [`EXAM`, '', `${oct(m.MA)} holds ${oct(m.MB)}`],
          start: () => [`START`, '', `run from ${oct(m.PC)}`],
          cont: () => [`CONT`, '', `go on from ${oct(m.PC)}`],
          stop: () => [`STOP`, '', 'RUN is cleared at the end of the cycle'],
        };
        const [instr, mem, io] = what[k.key]();
        sheets.row({ at: k.key === 'dep' || k.key === 'exam' ? oct(m.MA) : '', code: k.key === 'dep' ? oct(m.MB) : '', instr, cycles: '', ac: oct(m.AC), l: m.L, pc: oct(m.PC), mem, io });
      }),
    );

    // ---- the Wire lens ---------------------------------------------------------------------------------------
    const wire = opts.wire;
    if (wire) {
      const p = opts.prefix ?? '';
      wire.span = sec(1.2);
      this.offs.push(traceModel33(wire, this.tty, { prefix: p, host: 'the PDP-8' }));
      const kb = boolSignal(sim, 'keyboard flag');
      const tt = boolSignal(sim, 'teleprinter flag');
      const run = boolSignal(sim, 'RUN');
      wire.track({ id: 'kbflag', label: `${p}Keyboard/reader flag (a character is in)`, kind: 'digital', high: '1', low: '0', color: '#6fd3ff' }).bind(kb);
      wire.track({ id: 'ttflag', label: `${p}Teleprinter flag (ready for the next)`, kind: 'digital', high: '1', low: '0', color: '#7ee081' }).bind(tt);
      wire.track({ id: 'run', label: `${p}RUN`, kind: 'digital', high: 'running', low: 'stopped', color: '#ffb347' }).bind(run);
      this.offs.push(this.m.flags.on((f) => (kb.set(f.kb), tt.set(f.tt))));
      this.offs.push(this.m.changed.on(() => run.set(this.m.run)));
      this.offs.push(this.runner.changed.on(() => run.set(this.m.run)));
      this.cyclesTrack = wire.track({ id: 'cycles', label: `${p}Memory cycles (shown when the clock runs slowly)`, kind: 'digital', high: 'cycle', low: '' });
      this.cyclesTrack.push(0, 0);
      let n = 0;
      this.offs.push(
        this.runner.cycle.on((rec) => {
          if (this.detail !== 'full' || !this.cyclesTrack) return;
          const tr = this.cyclesTrack;
          const s = this.m.lastCycle?.state ?? 'F';
          tr.push(1, rec.t0);
          tr.push(0, rec.t1 - Math.min(0.15, (rec.t1 - rec.t0) * 0.1));
          tr.mark(rec.t0, rec.t1, s === 'INT' ? 'INT' : STATE_NAMES[s][0], 0);
          if (this.m.lastCycle?.ended) tr.mark(rec.t0, rec.t1, rec.decoded.text, 1);
          if (++n > 500) {
            n = 0;
            trimTrack(tr);
          }
        }),
      );
    }
  }

  /** True while the Teletype's reader is sending (for counting words that came in from tape). */
  get tapeReading(): boolean {
    const r = this.tty.reader;
    return !!r && (r.running || (r.tape !== null && r.position > 0 && r.position <= r.tape.length));
  }

  setDetail(d: Pdp8Detail, simPerWall?: number): void {
    // at most 300 Paper rows for every tenth of a second of wall time (a fast loop would bury the sheet)
    if (simPerWall !== undefined) this.rowWindowUs = Math.max(ms(100), 0.1 * simPerWall);
    this.runner.rowLimit = { rows: 300, windowUs: this.rowWindowUs };
    if (d === this.detail) return;
    this.detail = d;
    this.m.fastIdle = d !== 'full';
    this.runner.trace = d !== 'quiet';
  }

  /** Put words into core at once: the bench's shortcut (the real machine had only the switches and the loaders). */
  loadAtOnce(words: readonly { addr: number; value: number }[], by = 'put in at once (a shortcut)'): void {
    for (const w of words) this.m.core.write(w.addr, w.value, by);
    this.shortcutWords += words.length;
    this.changed.emit();
  }

  /** What the teleprinter has printed, as text. */
  printedText(): string {
    return this.printed.map((p) => p.ch).join('');
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.operator.dispose();
    this.runner.dispose();
    this.console.dispose();
    this.m.dispose();
    this.tty.dispose();
    this.changed.clear();
  }
}
