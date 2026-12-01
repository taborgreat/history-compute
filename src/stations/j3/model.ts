/**
 * J3 · the Altair 8800 (1975), headless: the machine (altair.ts), a person at
 * its panel and its Teletype (operator.ts), the bench's programs and the
 * BENCH BASIC tape (programs.ts, basic.ts).
 *
 * Two ways to make it print: toggle a program in by the switches (HELLO), or
 * toggle in the bootstrap loader, read BASIC from paper tape at ten rows a
 * second, and type PRINT "…" on the Teletype. The message goes the second
 * way: a person types it on the Teletype (its keyboard encodes, its
 * distributor sends), the 88-SIO takes it in, BASIC keeps the line in the
 * Altair's memory and prints it back, and the Teletype prints it.
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { boolSignal } from '../../core/signal';
import { ms, sec, type Time } from '../../core/time';
import { trimTrack } from '../../systems/cpu/trace';
import { traceModel33 } from '../../systems/terminal/wire';
import { Altair, BASIC_MEMORY, KIT_MEMORY } from './altair';
import { BASIC_BANNER, BASIC_PAGES, BASIC_PROMPT } from './basic';
import { AltairOperator } from './operator';
import { assembled, basicTape, loaderSource, oct, programById, type AltairProgram } from './programs';

export type J3Detail = 'full' | 'quiet';

export interface J3Stats {
  flips: number;
  deposits: number;
  examines: number;
  keyPresses: number;
  /** From the first switch touched to the first line HELLO on the paper (µs), or null. */
  helloAfter: Time | null;
  /** The HELLO line came from a program toggled in, or from BASIC. */
  helloBy: 'switches' | 'basic' | null;
  /** Bytes put in by the bench's shortcut (not the switches or the tape). */
  shortcutBytes: number;
  /** When BASIC came in from tape: from the reader's start to BASIC's prompt (µs). */
  basicLoadUs: Time | null;
  tapeRows: number;
  printed: string;
  instructions: number;
}

export interface J3Model extends StationModel {
  readonly altair: Altair;
  readonly operator: AltairOperator;
  readonly changed: Emitter<void>;
  /** The last program toggled in (or put in). */
  program: AltairProgram | null;
  /** The person toggles a program in by the switches, then RESET and RUN. */
  toggleIn(id: AltairProgram['id']): void;
  /** The bench's shortcut (not the machine's): every byte at once, then RESET and RUN. */
  putInAtOnce(id: AltairProgram['id']): void;
  /** The person: the loader by the switches (unless it is in), the BASIC tape in the reader, RESET, RUN, the reader to START; then BASIC answers. */
  loadBasic(then?: () => void): void;
  /** BASIC is in and waiting for a line. */
  readonly basicReady: boolean;
  /** The person types a line on the Teletype. */
  typeLine(text: string): void;
  setMemory(bytes: number): void;
  readonly memoryBytes: number;
  /** The brightest high address light (8 = A8 … 15 = A15), sampled every 40 ms while the 8080 runs. */
  readonly lightTrail: { t: Time; lit: number }[];
  /** The address lights have shown a light running from one end to the other and back. */
  lightsMoving(): boolean;
  /** A line of the paper says HELLO (cheap to ask after every event). */
  readonly hello: boolean;
  /** Carrying the message now. */
  readonly carrying: boolean;
  detail: J3Detail;
  setDetail(d: J3Detail): void;
  stats(): J3Stats;
}

/** The message by the switches (before BASIC is in): the bench's print program, the codes deposited one by one. */
const DOES_SWITCHES: Record<Step, Doer> = {
  write: 'none',
  encode: 'person', // the programmer looks up each letter's ASCII code (in octal)
  send: 'person', // the operator deposits each code by the switches
  carry: 'machine', // the program sends them through the 88-SIO down the 20 mA loop
  route: 'none',
  hold: 'machine', // the Altair's memory, a byte a letter
  deliver: 'none',
  decode: 'machine', // the Teletype prints them
  understand: 'person',
  reply: 'none',
};

/** The print program the message goes in behind (the bench's own): the codes from 000100 (octal), 00H at the end. */
export const PRINTER_SOURCE = `; Print the message deposited from 000100 (octal), 00H at the end (my own program).
        ORG 0
START:  LXI H,100Q
NEXT:   IN 0            ; the 88-SIO's status
        RLC             ; bit 7 (not ready) into the carry
        JC NEXT
        MOV A,M
        ORA A
        JZ DONE
        OUT 1           ; to the Teletype
        INX H
        JMP NEXT
DONE:   HLT
        END START
`;
export const PRINTER_MSG_AT = 0o100;

/** The message typed into BASIC (once BASIC is in). */
const DOES_BASIC: Record<Step, Doer> = {
  write: 'none', // written before it came to the Altair
  encode: 'machine', // the Teletype's keyboard sets the seven bits (and even parity) as the person types
  send: 'machine', // its distributor sends each character down the line
  carry: 'machine', // the 20 mA loop to the 88-SIO
  route: 'none',
  hold: 'machine', // BASIC keeps the line in the Altair's memory
  deliver: 'none', // the printout is beside the machine
  decode: 'machine', // the Teletype prints what BASIC's PRINT sends back
  understand: 'person',
  reply: 'none',
};

/** What can go inside BASIC's quotes: capitals (the Model 33's), no double quote (it would end the string), characters with a 1963 code. */
function typeable(ch: string): string {
  if (ch === '"') return "'";
  if (ch === '\n' || ch === '\r' || ch === '\t') return ' ';
  const u = encodeAscii(ch, { version: 1963 })[0];
  if (!u) return '';
  const c = parseInt(u.code, 16);
  return c >= 0x20 && c < 0x60 ? String.fromCharCode(c) : '';
}

export function createJ3(ctx: ModelContext): J3Model {
  const { sim, courier, wire, paper } = ctx;
  sim.calendar = { year: 1975, month: 4, day: 2 };
  sim.clockStart = 20.5;
  const altair = new Altair(sim, { paper });
  const { cpu, runner, tty, sio } = altair;
  const operator = new AltairOperator(sim, altair);
  const changed = new Emitter<void>();
  const offs: (() => void)[] = [];
  offs.push(altair.changed.on(() => changed.emit()));
  offs.push(operator.changed.on(() => changed.emit()));
  // 'full' until the first setDetail below makes it 'quiet' for real (starting at 'quiet', that first call returned
  // early and a headless Altair traced every instruction: a million Paper rows in a few seconds of lights)
  let detail: J3Detail = 'full';
  let shortcutBytes = 0;
  let program: AltairProgram | null = null;
  let memoryBytes = BASIC_MEMORY;

  // ---- the Paper lens: the panel's actions as rows too (octal, as the Altair's people wrote) ----------------
  offs.push(
    altair.acted.on((a) => {
      if (detail === 'quiet' && !operator.busy) return;
      paper.row({ at: oct(a.addr, 6), code: oct(a.data), instr: a.what, a: '', regs: '', flags: '', mem: a.what.startsWith('DEPOSIT') ? `${oct(a.addr, 6)} ← ${oct(a.data)}` : '' }, a.what.startsWith('EXAMINE') ? 'the lights show the address and the byte there' : a.what.startsWith('DEPOSIT') ? 'the switches A7–A0 into memory' : '');
    }),
  );

  // ---- the Wire lens ------------------------------------------------------------------------------------------
  wire.span = sec(1.2);
  offs.push(traceModel33(wire, tty, { host: 'the Altair (88-SIO)', selector: false }));
  const waitSig = boolSignal(sim, 'WAIT', true);
  wire.track({ id: 'wait', label: 'WAIT light (the processor stopped)', kind: 'digital', high: 'stopped', low: 'running', color: '#ff5a5a' }).bind(waitSig);
  offs.push(runner.changed.on(() => waitSig.set(!runner.running)));
  const rxSig = boolSignal(sim, '88-SIO: a character in', false);
  wire.track({ id: 'sio-in', label: '88-SIO status bit 0 low: a character has come in', kind: 'digital', high: 'waiting', low: 'none', color: '#6fd3ff' }).bind(rxSig);
  offs.push(sio.changed.on(() => rxSig.set(sio.rx !== null)));
  const instr = wire.track({ id: 'instructions', label: '8080: instructions (shown when the clock runs slowly)', kind: 'digital', high: 'cycle', low: '' });
  instr.push(0, 0);
  let nInstr = 0;
  let instrOff: (() => void) | null = null;
  const traceInstructions = (on: boolean) => {
    if (on && !instrOff)
      instrOff = runner.cycle.on((rec) => {
        instr.push(1, rec.t0);
        instr.push(0, rec.t1 - Math.min(0.1, (rec.t1 - rec.t0) * 0.08));
        instr.mark(rec.t0, rec.t1, rec.decoded.text, 1);
        if (++nInstr > 400) {
          nInstr = 0;
          trimTrack(instr);
        }
      });
    else if (!on && instrOff) {
      instrOff();
      instrOff = null;
    }
  };
  offs.push(() => traceInstructions(false));

  // ---- BASIC and the tape ------------------------------------------------------------------------------------
  let basicStartedAt: Time | null = null;
  let basicLoadUs: Time | null = null;
  let tapeRows = 0;
  offs.push(
    tty.sent.on((c) => {
      if (c.from === 'reader') tapeRows++;
    }),
  );
  const lastLine = () => {
    const lines = tty.paperText().split('\n');
    return lines[lines.length - 1] ?? '';
  };
  const basicReady = () => lastLine().trimEnd() === BASIC_PROMPT && tty.paperText().includes(BASIC_BANNER);
  offs.push(
    tty.acted.on(() => {
      if (basicStartedAt !== null && basicLoadUs === null && basicReady()) {
        basicLoadUs = sim.now - basicStartedAt;
        changed.emit();
      }
    }),
  );

  // ---- the lights, watched: which high address light is brightest, every 40 ms while it runs ----------------
  const lightTrail: { t: Time; lit: number }[] = [];
  let sampler: (() => void) | null = null;
  const sample = () => {
    const d = altair.highLights();
    if (!d) return;
    let best = 0;
    for (let b = 1; b < 8; b++) if (d[b] > d[best]) best = b;
    if (d[best] < 0.05) return;
    const lit = 15 - best;
    if (lightTrail.length && lightTrail[lightTrail.length - 1].lit === lit) return;
    lightTrail.push({ t: sim.now, lit });
    if (lightTrail.length > 400) lightTrail.splice(0, 200);
  };
  offs.push(
    runner.changed.on(() => {
      if (runner.running && !sampler) {
        altair.highLights();
        sampler = sim.every(ms(40), sample, 'the lights are looked at');
      } else if (!runner.running && sampler) {
        sampler();
        sampler = null;
      }
    }),
  );
  offs.push(() => sampler?.());
  const lightsMoving = () => {
    // a sweep from A8 to A15 one light at a time, then back
    const seq = lightTrail.map((x) => x.lit).join(',');
    return seq.includes('8,9,10,11,12,13,14,15,14,13,12,11,10,9,8');
  };

  // ---- HELLO on the paper -------------------------------------------------------------------------------------
  let helloAt: Time | null = null;
  let helloBy: 'switches' | 'basic' | null = null;
  offs.push(
    tty.acted.on((c) => {
      if (helloAt !== null || c.action.kind !== 'lf') return;
      // a line that is exactly HELLO (the program's output, not the echo of PRINT "HELLO")
      const lines = tty.paperText().split('\n');
      if (lines.some((l) => l.trim() === 'HELLO')) {
        helloAt = sim.now;
        helloBy = basicReady() || tty.paperText().includes(BASIC_BANNER) ? 'basic' : 'switches';
        changed.emit();
      }
    }),
  );

  // ---- the message ---------------------------------------------------------------------------------------------
  // One line at a time: the person types PRINT "…" (each character goes out as it is struck), BASIC echoes the
  // line, keeps it, runs it, and prints the text back: that is what the far end reads.
  interface Line {
    /** Each source character, what is typed for it ('' if nothing can be), and its place among the typed ones. */
    plan: { src: string; ch: string; idx: number }[];
    text: string;
    typed: number;
    advanced: number;
    phase: 'typing' | 'output';
    received: number;
  }
  let carrying = false;
  let left = 0;
  let line: Line | null = null;
  const PREFIX = 'PRINT "';

  const advanceUpTo = (m: number) => {
    const l = line!;
    while (l.advanced < l.plan.length && l.plan[l.advanced].idx < m) {
      courier.advance(1);
      left--;
      l.advanced++;
    }
  };

  const nextLine = () => {
    const rest = [...courier.remaining()].slice(0, Math.max(0, left));
    if (!rest.length) {
      carrying = false;
      line = null;
      courier.record('understand', 'person', 'your friend, reading the Teletype’s paper', courier.message?.received ?? '');
      changed.emit();
      return;
    }
    // a line of at most 56 characters inside PRINT "…"
    const plan: Line['plan'] = [];
    let n = 0;
    for (const src of rest) {
      const ch = typeable(src);
      if (n + ch.length > 56) break;
      plan.push({ src, ch, idx: ch ? n : n - 0.5 });
      n += ch.length;
    }
    const text = plan.map((q) => q.ch).join('');
    line = { plan, text, typed: 0, advanced: 0, phase: 'typing', received: 0 };
    advanceUpTo(0); // characters that cannot be typed at all, at the front
    courier.record('encode', 'machine', 'the Teletype’s keyboard, as the person types', `ASCII (1963), even parity: ${PREFIX}${text}"`);
    operator.type(`${PREFIX}${text}"\n`);
    changed.emit();
  };

  offs.push(
    tty.sent.on((c) => {
      if (!carrying || !line || c.from !== 'keyboard') return;
      line.typed++;
      const m = Math.min(line.text.length, Math.max(0, line.typed - PREFIX.length));
      const before = line.advanced;
      advanceUpTo(m);
      if (line.advanced > before) {
        courier.record('send', 'machine', 'the Teletype’s distributor, as each key is struck', '11 units a character at 110 baud');
        courier.record('carry', 'machine', 'the 20 mA current loop to the 88-SIO', 'start, 7 bits and parity, 2 stops: 100 ms a character');
      }
    }),
  );
  offs.push(
    tty.received.on((c) => {
      if (!carrying || !line) return;
      const l = line;
      if (l.phase === 'typing') {
        // BASIC echoes the person's RETURN as CR LF: its PRINT's output comes next
        if (c.code === 0x0a && l.typed >= PREFIX.length + l.text.length + 2) {
          l.phase = 'output';
          courier.record('hold', 'machine', 'BENCH BASIC, the line in the Altair’s memory', `${PREFIX}${l.text}"`);
        }
        return;
      }
      if (c.code === 0x0a) {
        // the end of PRINT's line
        advanceUpTo(Infinity);
        line = null;
        operator.waitFor(basicReady, 'BASIC’s prompt');
        operator.then(nextLine);
        return;
      }
      const ch = c.action.kind === 'print' ? c.action.ch! : c.action.kind === 'space' ? ' ' : '';
      if (!ch || l.received >= l.text.length) return;
      l.received++;
      courier.receive(ch);
      courier.record('decode', 'machine', 'the Teletype’s typing unit, printing what PRINT sends back', l.text.slice(0, l.received));
    }),
  );

  const carry = (opts: { maxChars?: number } = {}) => {
    if (carrying) return;
    const n = [...courier.remaining()].length;
    if (!n) return;
    carrying = true;
    left = Math.min(opts.maxChars ?? Infinity, n);
    if (basicReady()) nextLine();
    else bySwitches();
  };

  // the 1975 way, before BASIC: a print program and the message's codes, by the switches, a chunk at a time
  const printerBytes = () => assembled({ id: 'hello', title: '', source: PRINTER_SOURCE, at: 0 }).bytes;
  let chunk: { src: string; code: number | null }[] = [];
  let printedOfChunk = 0;
  let switchesRun = false;
  const bySwitches = () => {
    const rest = [...courier.remaining()].slice(0, Math.max(0, left));
    if (!rest.length) {
      carrying = false;
      courier.record('understand', 'person', 'your friend, reading the Teletype’s paper', courier.message?.received ?? '');
      changed.emit();
      return;
    }
    const room = Math.min(64, cpu.memory.installed - PRINTER_MSG_AT - 3);
    chunk = rest.slice(0, room).map((src) => {
      const ch = typeable(src);
      return { src, code: ch ? ch.charCodeAt(0) : null };
    });
    printedOfChunk = 0;
    const codes = chunk.filter((c) => c.code !== null).map((c) => c.code!);
    const bytes = [...codes, 0x0d, 0x0a, 0x00];
    program = programById('hello');
    operator.press('stop-run', 'up');
    const code = printerBytes();
    if (!code.every((b, i) => cpu.peek(i) === b)) operator.toggleIn(0, code);
    let k = 0;
    const sofar: string[] = [];
    // the codes one by one; each letter has gone out from here once it is in memory
    operator.depositAt(PRINTER_MSG_AT, bytes, (i) => {
      if (i >= codes.length) return;
      sofar.push(oct(codes[i]));
      while (k < chunk.length && chunk[k].code === null) {
        courier.advance(1);
        left--;
        k++;
      }
      courier.advance(1);
      left--;
      k++;
      courier.record('encode', 'person', 'the programmer, looking up each letter’s code in octal', sofar.slice(-20).join(' '));
      courier.record('send', 'person', 'the operator, depositing each code by the switches', `from ${oct(PRINTER_MSG_AT, 6)}: ${sofar.length} bytes`);
    });
    operator.then(() => {
      while (k < chunk.length) {
        courier.advance(1);
        left--;
        k++;
      }
      courier.record('hold', 'machine', 'the Altair’s memory', `${codes.length} bytes from ${oct(PRINTER_MSG_AT, 6)}, 00H at the end`);
      switchesRun = true;
    });
    operator.resetAndRun();
    operator.waitFor(() => cpu.halted, 'the program prints the message and halts');
    operator.then(() => {
      switchesRun = false;
      bySwitches();
    });
  };
  offs.push(
    tty.received.on((c) => {
      if (!carrying || !switchesRun) return;
      const ch = c.action.kind === 'print' ? c.action.ch! : c.action.kind === 'space' ? ' ' : '';
      if (!ch) return;
      const want = chunk.filter((x) => x.code !== null);
      if (printedOfChunk >= want.length) return;
      printedOfChunk++;
      courier.receive(ch);
      courier.record('carry', 'machine', 'the 88-SIO and the 20 mA loop to the Teletype', '11 units a character at 110 baud');
      courier.record('decode', 'machine', 'the Teletype’s typing unit', want.slice(0, printedOfChunk).map((x) => String.fromCharCode(x.code!)).join(''));
    }),
  );

  const adapter: StationAdapter = {
    get does() {
      return basicReady() ? DOES_BASIC : DOES_SWITCHES;
    },
    code: 'ASCII (1963) with even parity, the Model 33’s, through the 88-SIO',
    encode: (text) => encodeAscii(text, { version: 1963, parity: 'even' }),
    decode: (units) => decodeAscii(units, { version: 1963, parity: 'even' }),
    carry,
  };

  const loaderInMemory = () => {
    const { bytes } = assembled({ id: 'loader', title: '', source: loaderSource(BASIC_PAGES), at: 0 });
    return bytes.every((b, i) => cpu.peek(i) === b);
  };

  const model: J3Model = {
    altair,
    operator,
    changed,
    adapter,
    get program() {
      return program;
    },
    set program(p) {
      program = p;
    },
    get basicReady() {
      return basicReady();
    },
    lightTrail,
    lightsMoving,
    get hello() {
      return helloAt !== null;
    },
    get carrying() {
      return carrying;
    },
    get memoryBytes() {
      return memoryBytes;
    },
    get detail() {
      return detail;
    },
    set detail(d: J3Detail) {
      model.setDetail(d);
    },
    toggleIn(id) {
      const p = programById(id);
      program = p;
      const { bytes } = assembled(p);
      operator.press('stop-run', 'up');
      operator.toggleIn(p.at, bytes);
      if (id !== 'loader') operator.resetAndRun();
      changed.emit();
    },
    putInAtOnce(id) {
      const p = programById(id);
      program = p;
      const { bytes } = assembled(p);
      runner.stop();
      bytes.forEach((b, i) => cpu.memory.write(p.at + i, b, 'put in at once (a shortcut)'));
      shortcutBytes += bytes.length;
      if (id !== 'loader') {
        runner.abort();
        cpu.reset();
        runner.time = sim.now;
        runner.run();
      }
      changed.emit();
    },
    loadBasic(then) {
      if (memoryBytes < BASIC_MEMORY) model.setMemory(BASIC_MEMORY);
      if (!loaderInMemory()) {
        program = programById('loader');
        operator.press('stop-run', 'up');
        operator.toggleIn(0, assembled({ id: 'loader', title: '', source: loaderSource(BASIC_PAGES), at: 0 }).bytes);
      }
      operator.threadTape(basicTape());
      operator.resetAndRun();
      operator.then(() => (basicStartedAt = sim.now));
      operator.readerLever('start');
      operator.waitFor(() => basicReady(), 'BASIC comes in from the tape and answers');
      operator.readerLever('stop');
      if (then) operator.then(then);
      changed.emit();
    },
    typeLine(text) {
      operator.type(text.endsWith('\n') ? text : `${text}\n`);
    },
    setMemory(bytes) {
      memoryBytes = bytes === KIT_MEMORY ? KIT_MEMORY : BASIC_MEMORY;
      runner.abort();
      cpu.memory.installed = memoryBytes;
      changed.emit();
    },
    setDetail(d) {
      if (d === detail && runner.ahead !== ms(20)) return;
      detail = d;
      runner.trace = d === 'full';
      runner.ahead = d === 'full' ? 0 : ms(2);
      traceInstructions(d === 'full');
    },
    stats() {
      const s = altair.stats;
      return {
        flips: s.flips,
        deposits: s.deposits,
        examines: s.examines,
        keyPresses: s.keyPresses,
        helloAfter: helloAt !== null && s.firstTouch !== null ? helloAt - s.firstTouch : null,
        helloBy,
        shortcutBytes,
        basicLoadUs,
        tapeRows,
        printed: tty.paperText(),
        instructions: runner.count,
      };
    },
    state() {
      return {
        PC: oct(cpu.PC, 6),
        A: oct(cpu.A),
        running: runner.running,
        halted: cpu.halted,
        switches: oct(altair.switches.value, 6),
        memory: memoryBytes,
        program: program?.id ?? null,
        basicReady: basicReady(),
        printed: tty.paperText(),
        operator: operator.doing,
        carrying,
        hello: helloAt !== null,
      };
    },
    dispose() {
      for (const o of offs) o();
      operator.dispose();
      altair.dispose();
      changed.clear();
    },
  };
  model.setDetail('quiet');
  // no view yet: longer steps ahead (a view sets 2 ms, so its lights get every frame's bus)
  runner.ahead = ms(20);
  if (typeof ctx.params.memory === 'number') model.setMemory(ctx.params.memory);
  return model;
}
