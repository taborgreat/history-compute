/**
 * The MITS Altair 8800 (1975), headless: an Intel 8080 at 2 MHz on the S-100
 * bus, memory boards, an 88-SIO serial board to a Teletype Model 33 ASR, and
 * the front panel (src/parts/front-panel: the same switches and lamps as F1's
 * PDP-8, in the Altair's style).
 *
 * The panel's lights show the bus: the sixteen address lights the address
 * lines, the eight data lights the data lines, the status lights the status
 * byte the 8080 puts out at the start of every machine cycle (MEMR INP M1 OUT
 * HLTA STACK WO̅ INTA; WO̅ is active low, so the WO light is lit for reads),
 * plus INTE (interrupts enabled), PROT (the memory addressed is protected),
 * WAIT (the processor is stopped) and HLDA. While it runs, each LED glows at
 * the share of the time its line is high: a loop that keeps reading from one
 * address shows that address.
 *
 * The switches (Altair 8800 Operator's Manual): sixteen address/data switches
 * (A15–A8 are also the sense switches, read by IN 0FFH); STOP/RUN, SINGLE
 * STEP, EXAMINE/EXAMINE NEXT, DEPOSIT/DEPOSIT NEXT, RESET/CLR,
 * PROTECT/UNPROTECT, AUX, AUX; and the power switch. Except STOP/RUN and
 * RESET, they work only while the machine is stopped.
 */
import { Emitter } from '../../core/emitter';
import type { PaperRecorder } from '../../core/paper';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { MomentaryKey, ToggleRow } from '../../parts/front-panel/model';
import { BUS_STATUS, I8080, type BusKind } from '../../systems/cpu/machines/i8080';
import { CpuRunner } from '../../systems/cpu/runner';
import { Model33 } from '../../systems/terminal/model33';
import { Sio88 } from '../../systems/terminal/sio88';

/** The status lights, left to right as on the panel. */
export const STATUS_LIGHTS = ['INTE', 'PROT', 'MEMR', 'INP', 'M1', 'OUT', 'HLTA', 'STACK', 'WO', 'INT'] as const;
/** The bit of the 8080's status byte behind each light (INTE and PROT are not from it). */
const STATUS_BIT: Record<string, number> = { MEMR: 7, INP: 6, M1: 5, OUT: 4, HLTA: 3, STACK: 2, WO: 1, INT: 0 };

export type AltairKeyId = 'stop-run' | 'single-step' | 'examine' | 'deposit' | 'reset-clr' | 'protect' | 'aux1' | 'aux2';

export const ALTAIR_KEYS: { id: AltairKeyId; up: string; down: string }[] = [
  { id: 'stop-run', up: 'STOP', down: 'RUN' },
  { id: 'single-step', up: 'SINGLE STEP', down: '' },
  { id: 'examine', up: 'EXAMINE', down: 'EXAMINE NEXT' },
  { id: 'deposit', up: 'DEPOSIT', down: 'DEPOSIT NEXT' },
  { id: 'reset-clr', up: 'RESET', down: 'CLR' },
  { id: 'protect', up: 'PROTECT', down: 'UNPROTECT' },
  { id: 'aux1', up: 'AUX', down: '' },
  { id: 'aux2', up: 'AUX', down: '' },
];

/** The lights show the bus averaged over the last 30 ms of the machine's time (as an eye sees LEDs), kept in 5 ms buckets. */
export const LIGHT_WINDOW: Time = ms(30);
const BUCKET: Time = ms(5);
const BUCKETS = 10;

/** The kit came with 256 bytes; BASIC needed a 4K board. */
export const KIT_MEMORY = 256;
export const BASIC_MEMORY = 4096;

export interface PanelStats {
  flips: number;
  deposits: number;
  examines: number;
  keyPresses: number;
  /** The first switch or key touched, µs (null before). */
  firstTouch: Time | null;
}

export interface LampDuty {
  /** A15 … A0, D7 … D0, the status lights (as STATUS_LIGHTS), each 0–1. */
  address: number[];
  data: number[];
  status: number[];
  wait: number;
  hlda: number;
}

export class Altair {
  readonly cpu: I8080;
  readonly runner: CpuRunner<I8080>;
  readonly tty: Model33;
  readonly sio: Sio88;
  /** The sixteen address/data switches: switch 0 (the leftmost) is A15. */
  readonly switches = new ToggleRow(16);
  readonly keys: Record<AltairKeyId, MomentaryKey>;
  /** Power: up is ON. */
  readonly power = new ToggleRow(1, 1);
  readonly changed = new Emitter<void>();
  /** Every panel action, for the Paper lens: 'EXAMINE 000100', 'DEPOSIT 041 at 000002'. */
  readonly acted = new Emitter<{ what: string; addr: number; data: number }>();
  /** 1K blocks of memory protected (PROTECT and UNPROTECT work on the block addressed). */
  readonly protectedBlocks = new Set<number>();
  readonly stats: PanelStats = { flips: 0, deposits: 0, examines: 0, keyPresses: 0, firstTouch: null };
  private readonly offs: (() => void)[] = [];
  // the bus, summed per value while the 8080 runs (the lights' glow): states at each address, data and status value
  private readonly hA = new Float64Array(65536);
  private readonly hD = new Float64Array(256);
  private readonly hS = new Float64Array(256);
  private tA: number[] = [];
  private tD: number[] = [];
  private tS: number[] = [];
  private total = 0;
  // the lights over the last LIGHT_WINDOW of the machine's time, kept in BUCKET-long buckets: per bucket,
  // each line's time lit (16 address, 8 data, 8 status) and the bucket's length, all in states
  private readonly buckets = Array.from({ length: BUCKETS }, () => ({ start: -1, lit: new Float64Array(32), total: 0 }));
  private bucketEnd = -1;
  private bucketI = 0;
  // the high address byte alone, for anything watching the lights besides the view (a mission, a test)
  private readonly hHi = new Float64Array(256);
  private hiTotal = 0;

  constructor(
    readonly sim: Sim,
    opts: { memoryBytes?: number; paper?: PaperRecorder | null } = {},
  ) {
    this.cpu = new I8080({ memoryBytes: opts.memoryBytes ?? BASIC_MEMORY });
    this.tty = new Model33(sim, { set: 'ASR', ascii: 1963, parity: 'even', duplex: 'full', name: 'the Altair’s Teletype' });
    this.sio = new Sio88(sim, this.tty.port);
    const cpu = this.cpu;
    cpu.io = {
      in: (p) => {
        if (this.sio.handles(p)) return this.sio.in(p)!;
        if (p === 0xff) return this.switches.value >> 8; // the sense switches
        return 0xff; // nothing answers: the bus floats high
      },
      out: (p, v) => {
        if (this.sio.handles(p)) this.sio.out(p, v);
      },
      outside: (p) => p === this.sio.dataPort,
    };
    cpu.writeProtect = (a) => this.protectedBlocks.has(a >> 10);
    cpu.busHook = (kind, addr, data, states) => this.onBus(kind, addr, data, states);
    // the 8080 runs ahead of the clock between events (the model sets 0 when the clock is slow enough to follow it); lean records
    this.runner = new CpuRunner(sim, cpu, { paper: opts.paper ?? undefined, rowsPerSheet: 3000, stepName: 'instruction', lean: true, ahead: ms(2) });
    this.keys = Object.fromEntries(ALTAIR_KEYS.map((k) => [k.id, new MomentaryKey(k.id, { directions: k.down ? ['up', 'down'] : ['up'], label: k.up, labelDown: k.down || undefined })])) as Record<AltairKeyId, MomentaryKey>;
    for (const k of ALTAIR_KEYS) this.offs.push(this.keys[k.id].pressed.on(({ dir }) => this.key(k.id, dir)));
    this.offs.push(
      this.switches.changed.on(() => {
        this.stats.flips++;
        this.touched();
        this.changed.emit();
      }),
    );
    this.offs.push(this.power.changed.on(() => this.setPower(this.power.isUp(0))));
    this.offs.push(this.runner.changed.on(() => this.changed.emit()));
    cpu.reset();
  }

  get running(): boolean {
    return this.runner.running;
  }

  get powered(): boolean {
    return this.power.isUp(0);
  }

  /** Is the memory at this address protected? */
  isProtected(a: number): boolean {
    return this.protectedBlocks.has((a & 0xffff) >> 10);
  }

  // ---- the panel ------------------------------------------------------------------------------------------

  /** A control switch worked (by a person at the panel, or the operator). */
  key(id: AltairKeyId, dir: 'up' | 'down'): void {
    if (!this.powered) return;
    this.stats.keyPresses++;
    this.touched();
    const cpu = this.cpu;
    const stopped = !this.runner.running;
    const show = (what: string) => {
      cpu.busAddr = cpu.PC;
      cpu.busData = cpu.peek(cpu.PC);
      cpu.busStatus = BUS_STATUS.fetch;
      this.acted.emit({ what, addr: cpu.PC, data: cpu.busData });
      this.changed.emit();
    };
    switch (id) {
      case 'stop-run':
        if (dir === 'up') {
          this.runner.stop();
          this.acted.emit({ what: 'STOP', addr: cpu.PC, data: cpu.peek(cpu.PC) });
        } else if (stopped && !cpu.halted) {
          this.runner.time = this.sim.now;
          this.runner.run();
          this.acted.emit({ what: 'RUN', addr: cpu.PC, data: cpu.peek(cpu.PC) });
        }
        this.changed.emit();
        return;
      case 'single-step':
        if (stopped && !cpu.halted) {
          this.runner.time = this.sim.now;
          this.runner.step();
        }
        return;
      case 'examine':
        if (!stopped) return;
        if (dir === 'up') cpu.PC = this.switches.value;
        else cpu.PC = (cpu.PC + 1) & 0xffff;
        this.stats.examines++;
        show(dir === 'up' ? 'EXAMINE' : 'EXAMINE NEXT');
        return;
      case 'deposit':
        if (!stopped) return;
        if (dir === 'down') cpu.PC = (cpu.PC + 1) & 0xffff;
        if (!this.isProtected(cpu.PC) && cpu.PC < cpu.memory.installed) {
          cpu.memory.write(cpu.PC, this.switches.value & 0xff, dir === 'up' ? 'DEPOSIT' : 'DEPOSIT NEXT');
          this.stats.deposits++;
        }
        show(dir === 'up' ? 'DEPOSIT' : 'DEPOSIT NEXT');
        return;
      case 'reset-clr':
        if (dir === 'up') {
          const was = this.runner.running;
          this.runner.abort();
          cpu.reset();
          if (was) this.runner.run();
          show('RESET');
        } else {
          // CLR: a clear signal to the I/O boards (the 88-SIO drops a character it holds)
          this.sio.rx = null;
          this.acted.emit({ what: 'CLR', addr: cpu.PC, data: cpu.peek(cpu.PC) });
        }
        return;
      case 'protect':
        if (!stopped) return;
        if (dir === 'up') this.protectedBlocks.add(cpu.PC >> 10);
        else this.protectedBlocks.delete(cpu.PC >> 10);
        show(dir === 'up' ? 'PROTECT' : 'UNPROTECT');
        return;
      default:
        return; // AUX: nothing fitted behind them
    }
  }

  /** Power off: the processor stops and the RAM forgets; on: the processor is reset and waits. */
  private setPower(on: boolean): void {
    this.runner.abort();
    if (!on) {
      this.cpu.memory.clear('power off');
      this.protectedBlocks.clear();
    }
    this.cpu.reset();
    this.changed.emit();
  }

  private touched(): void {
    if (this.stats.firstTouch === null) this.stats.firstTouch = this.sim.now;
  }

  // ---- the lights -------------------------------------------------------------------------------------------

  private onBus(kind: BusKind, addr: number, data: number, states: number): void {
    const t = this.cpu.execTime;
    if (t >= this.bucketEnd) this.closeBucket(t);
    if (this.hA[addr] === 0) this.tA.push(addr);
    this.hA[addr] += states;
    if (this.hD[data] === 0) this.tD.push(data);
    this.hD[data] += states;
    const s = BUS_STATUS[kind];
    if (this.hS[s] === 0) this.tS.push(s);
    this.hS[s] += states;
    this.total += states;
    this.hHi[addr >> 8] += states;
    this.hiTotal += states;
  }

  /** The eight high address lights' (A15 … A8) share of the time lit since the last call (null if the 8080 did nothing meanwhile). */
  highLights(): number[] | null {
    if (this.hiTotal === 0) return null;
    const out = new Array<number>(8).fill(0);
    for (let v = 1; v < 256; v++) {
      const w = this.hHi[v];
      if (!w) continue;
      for (let b = 0; b < 8; b++) if ((v >> (7 - b)) & 1) out[b] += w;
      this.hHi[v] = 0;
    }
    this.hHi[0] = 0;
    const t = this.hiTotal;
    this.hiTotal = 0;
    return out.map((x) => x / t);
  }

  /** Fold the bus so far into the current bucket and start the bucket `t` falls in. */
  private closeBucket(t: Time): void {
    if (this.total > 0) {
      const b = this.buckets[this.bucketI];
      b.lit.fill(0);
      for (const v of this.tA) {
        const w = this.hA[v];
        for (let i = 0; i < 16; i++) if ((v >> (15 - i)) & 1) b.lit[i] += w;
        this.hA[v] = 0;
      }
      for (const v of this.tD) {
        const w = this.hD[v];
        for (let i = 0; i < 8; i++) if ((v >> (7 - i)) & 1) b.lit[16 + i] += w;
        this.hD[v] = 0;
      }
      for (const v of this.tS) {
        const w = this.hS[v];
        for (let i = 0; i < 8; i++) if ((v >> (7 - i)) & 1) b.lit[24 + i] += w;
        this.hS[v] = 0;
      }
      b.total = this.total;
      b.start = this.bucketEnd - BUCKET;
      this.bucketI = (this.bucketI + 1) % BUCKETS;
      this.tA = [];
      this.tD = [];
      this.tS = [];
      this.total = 0;
    }
    this.bucketEnd = (Math.floor(t / BUCKET) + 1) * BUCKET;
  }

  /**
   * Each light's share of the time lit over the last LIGHT_WINDOW of the
   * machine's time: what an LED, which follows its line within microseconds,
   * shows to an eye that averages over a few hundredths of a second. While the
   * machine is stopped the lights show the bus as it stands.
   */
  lampDuty(): LampDuty {
    const cpu = this.cpu;
    const prot = this.isProtected(cpu.busAddr) ? 1 : 0;
    if (!this.powered) return { address: new Array(16).fill(0), data: new Array(8).fill(0), status: new Array(10).fill(0), wait: 0, hlda: 0 };
    const now = this.runner.time;
    if (!this.runner.running || now - (this.bucketEnd - BUCKET) > LIGHT_WINDOW * 2) {
      const status = STATUS_LIGHTS.map((n) => (n === 'INTE' ? cpu.inte : n === 'PROT' ? prot : (cpu.busStatus >> STATUS_BIT[n]) & 1));
      return {
        address: [...Array(16)].map((_, i) => (cpu.busAddr >> (15 - i)) & 1),
        data: [...Array(8)].map((_, i) => (cpu.busData >> (7 - i)) & 1),
        status,
        wait: this.runner.running ? 0 : 1,
        hlda: 0,
      };
    }
    // the finished buckets in the window, and the one being filled
    const lit = new Float64Array(32);
    let total = 0;
    for (const b of this.buckets) {
      if (b.start < 0 || b.start < now - LIGHT_WINDOW) continue;
      for (let i = 0; i < 32; i++) lit[i] += b.lit[i];
      total += b.total;
    }
    if (this.total > 0) {
      for (const v of this.tA) for (let i = 0; i < 16; i++) if ((v >> (15 - i)) & 1) lit[i] += this.hA[v];
      for (const v of this.tD) for (let i = 0; i < 8; i++) if ((v >> (7 - i)) & 1) lit[16 + i] += this.hD[v];
      for (const v of this.tS) for (let i = 0; i < 8; i++) if ((v >> (7 - i)) & 1) lit[24 + i] += this.hS[v];
      total += this.total;
    }
    if (total <= 0) total = 1;
    const sb = [...Array(8)].map((_, i) => lit[24 + i] / total); // D7 … D0
    return {
      address: [...Array(16)].map((_, i) => lit[i] / total),
      data: [...Array(8)].map((_, i) => lit[16 + i] / total),
      status: STATUS_LIGHTS.map((n) => (n === 'INTE' ? cpu.inte : n === 'PROT' ? prot : sb[7 - STATUS_BIT[n]])),
      wait: 0,
      hlda: 0,
    };
  }


  dispose(): void {
    for (const o of this.offs) o();
    this.runner.dispose();
    this.sio.dispose();
    this.tty.dispose();
    this.changed.clear();
    this.acted.clear();
  }
}
