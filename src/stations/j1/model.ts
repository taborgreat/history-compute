/**
 * J1 · the microprocessor, headless. One board, three chips:
 *
 *  v1  the 4004 (1971): 4 bits, 10.8 µs an instruction cycle
 *  v2  the 8008 (1972): 8 bits, 20 µs for the simplest instruction
 *  v3  the 8080 (1974): 8 bits, 2 µs for the simplest (the Altair's chip)
 *
 * Each board has the same keys, display and Teletype (board.ts) and runs the
 * bench's own programs (programs.ts): an adding machine, the same idea on all
 * three, and a message printer, which is how the shared message goes out. The
 * chips run on the stored-program framework (src/systems/cpu) with real
 * instruction times.
 *
 * The message: the programmer writes the message's ASCII codes into the
 * program's data (the bench puts them into memory at once: the chip has no
 * way of its own to load them, which is the mission's wall); the chip's
 * program sends them to the Teletype (on the 4004 and 8008 bit by bit, timing
 * each unit itself; on the 8080 through a UART), and the Teletype prints them.
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step, Unit } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { boolSignal } from '../../core/signal';
import { ms, sec, type Time } from '../../core/time';
import type { CycleRecord } from '../../systems/cpu/types';
import { trimTrack } from '../../systems/cpu/trace';
import { I4004 } from '../../systems/cpu/machines/i4004';
import type { I8008 } from '../../systems/cpu/machines/i8008';
import type { I8080 } from '../../systems/cpu/machines/i8080';
import type { IntelAsmResult } from '../../systems/cpu/machines/intel-asm';
import { traceModel33 } from '../../systems/terminal/wire';
import { createBoard, type Board } from './board';
import { KEY_LEGENDS, programFor, type Chip, type J1Program, type ProgramId } from './programs';

export type J1Version = 'v1' | 'v2' | 'v3';
export type J1Detail = 'full' | 'quiet';

export const CHIP_OF: Record<J1Version, Chip> = { v1: '4004', v2: '8008', v3: '8080' };

export function versionOf(v: string | null): J1Version {
  return v === 'v1' || v === 'v2' ? v : v === 'v3' ? 'v3' : 'v1';
}

/** A person at the calculator's keys (assumed: a key held 120 ms, the next 300 ms later). */
export const KEY_HOLD_US: Time = ms(120);
export const KEY_PITCH_US: Time = ms(300);

export interface AddTiming {
  /** From the add routine's first instruction to its return. */
  us: Time;
  instructions: number;
  digits: number;
}

export interface J1Stats {
  instructions: number;
  keyStrokes: number;
  shown: string;
  printed: string;
  /** Bytes (or 4-bit characters) the bench put into the chip's memory for the message. */
  messageLoaded: number;
  /** The message program's own bytes put in. */
  programBytes: number;
  lastAdd: AddTiming | null;
  /** The message program was started on this chip (and when). */
  messageRuns: number;
}

export interface J1Model extends StationModel {
  readonly version: J1Version;
  readonly chip: Chip;
  readonly board: Board;
  readonly changed: Emitter<void>;
  readonly program: J1Program;
  /** The program's source (as edited in the Code lens). */
  source: string;
  detail: J1Detail;
  /** Put a program in (from the edited source, if given) and start the chip from 0000. */
  load(id: ProgramId, source?: string): IntelAsmResult;
  restart(): void;
  /** A calculator key: down or up (a person at the view, or the auto-operator). */
  press(code: number, down: boolean): void;
  /** The auto-operator presses keys ('1234+5678=') at a person's pace. */
  typeKeys(keys: string, then?: () => void): void;
  /** The last addition's time and instructions. */
  readonly lastAdd: AddTiming | null;
  setDetail(d: J1Detail): void;
  stats(): J1Stats;
  /** What the board is doing now, in words (for the HUD). */
  status: string;
}

const KEY_CODE: Record<string, number> = { '+': 10, '=': 11, C: 12, c: 12 };

/** The message as the programmer writes it for a Model 33: capitals (1963 ASCII), a new line as CR LF. */
function messageCodes(ch: string): number[] {
  if (ch === '\n') return [0x0d, 0x0a];
  const u = encodeAscii(ch, { version: 1963 })[0];
  return u ? [parseInt(u.code, 16)] : [];
}

function nibbleUnits(text: string): Unit[] {
  const out: Unit[] = [];
  for (const u of encodeAscii(text, { version: 1963 })) {
    const v = parseInt(u.code, 16);
    for (const [k, n] of [[0, v >> 4], [1, v & 15]] as const) out.push({ char: k === 0 ? u.char : '', code: n.toString(2).padStart(4, '0'), bits: [0, 1, 2, 3].map((b) => (n >> b) & 1), kind: u.kind });
  }
  return out;
}

function nibbleDecode(units: Unit[]): string {
  const codes: number[] = [];
  for (let i = 0; i + 1 < units.length; i += 2) codes.push((parseInt(units[i].code, 2) << 4) | parseInt(units[i + 1].code, 2));
  return decodeAscii(codes, { version: 1963 });
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written before it came to the bench
  encode: 'person', // the programmer writes the message's ASCII codes into the program's data
  send: 'machine', // the chip's program sends each character to the Teletype
  carry: 'machine', // the 20 mA line
  route: 'none',
  hold: 'machine', // the chip's RAM: 4-bit characters on the 4004, bytes on the 8008 and 8080
  deliver: 'none', // the printout is beside the board
  decode: 'machine', // the Teletype prints the letters from the codes
  understand: 'person',
  reply: 'none',
};

export function createJ1(ctx: ModelContext): J1Model {
  const { sim, courier, wire, paper } = ctx;
  const version = versionOf(ctx.version);
  const chip = CHIP_OF[version];
  sim.dateStart = version === 'v1' ? '1971' : version === 'v2' ? '1972' : '1974';
  const board = createBoard(sim, chip, { paper });
  const { runner, keypad, display, tty } = board;
  const cpu = board.cpu;
  const changed = new Emitter<void>();
  const offs: (() => void)[] = [];
  offs.push(board.changed.on(() => changed.emit()));
  offs.push(keypad.changed.on(() => changed.emit()));

  // ---- the add routine's time, measured from the run ------------------------------------------------------
  let addRange: [number, number] | null = null;
  let inAdd: { t0: Time; n: number } | null = null;
  let lastAdd: AddTiming | null = null;
  let addOff: (() => void) | null = null;
  const onAddCycle = (rec: CycleRecord) => {
    if (!addRange) return;
    const inside = rec.pc >= addRange[0] && rec.pc < addRange[1];
    if (!inside) return;
    if (!inAdd) inAdd = { t0: rec.t0, n: 0 };
    inAdd.n++;
    if (rec.decoded.op === 'BBL' || rec.decoded.op === 'RET') {
      lastAdd = { us: rec.t1 - inAdd.t0, instructions: inAdd.n, digits: 8 };
      inAdd = null;
      changed.emit();
    }
  };
  const findAdd = () => {
    const s = board.asm?.symbols;
    const a = s?.get('ADDXT');
    const b = s?.get('CLEAR');
    addRange = board.program?.id === 'calculator' && a !== undefined && b !== undefined ? [a, b] : null;
    inAdd = null;
    if (addRange && !addOff) addOff = runner.cycle.on(onAddCycle);
    else if (!addRange && addOff) {
      addOff();
      addOff = null;
    }
  };
  offs.push(() => addOff?.());

  // ---- the Wire lens ---------------------------------------------------------------------------------------------
  wire.span = sec(1.2);
  offs.push(traceModel33(wire, tty, { host: `the ${chip}`, selector: false }));
  const keysDown = boolSignal(sim, 'keys');
  const keyTrack = wire.track({ id: 'keys', label: 'Keys (a key down closes a column to a row)', kind: 'digital', high: 'down', low: 'up', color: '#ffb347' });
  keyTrack.bind(keysDown);
  let keyDownAt = 0;
  offs.push(
    keypad.changed.on(() => {
      const any = keypad.down.size > 0;
      if (any && !keysDown.value) keyDownAt = sim.now;
      if (!any && keysDown.value) keyTrack.mark(keyDownAt, sim.now, lastKey, 1);
      keysDown.set(any);
    }),
  );
  let lastKey = '';
  const dispTrack = wire.track({ id: 'display', label: 'Display: a digit latched', kind: 'digital', high: 'latch', low: '', color: '#7ee081' });
  dispTrack.push(0, 0);
  let sinceTrim = 0;
  offs.push(
    display.changed.on((w) => {
      dispTrack.push(1, w.t);
      dispTrack.push(0, w.t + 1);
      dispTrack.mark(w.t, w.t + ms(1), `${w.position}:${w.value}`, 1);
      if (++sinceTrim > 400) {
        sinceTrim = 0;
        trimTrack(dispTrack);
      }
    }),
  );
  const instrTrack = wire.track({ id: 'instructions', label: `${chip}: instructions (shown when the clock runs slowly)`, kind: 'digital', high: 'cycle', low: '' });
  instrTrack.push(0, 0);
  let detail: J1Detail = 'quiet';
  let instrN = 0;
  let instrOff: (() => void) | null = null;
  const traceInstructions = (on: boolean) => {
    if (on && !instrOff)
      instrOff = runner.cycle.on((rec) => {
        instrTrack.push(1, rec.t0);
        instrTrack.push(0, rec.t1 - Math.min(0.2, (rec.t1 - rec.t0) * 0.08));
        instrTrack.mark(rec.t0, rec.t1, rec.decoded.text, 1);
        if (++instrN > 400) {
          instrN = 0;
          trimTrack(instrTrack);
        }
      });
    else if (!on && instrOff) {
      instrOff();
      instrOff = null;
    }
  };
  offs.push(() => traceInstructions(false));

  // ---- the message ---------------------------------------------------------------------------------------------
  let carrying = false;
  let left = 0;
  let plan: { ch: string; codes: number[] }[] = [];
  let expect: number[] = []; // the codes still to arrive at the Teletype, in order, with their plan index (or −1 for CR LF framing)
  let expectItem: number[] = [];
  let printedSoFar = '';
  let messageLoaded = 0;
  let messageRuns = 0;
  const program = () => board.program ?? programFor(chip, 'calculator');

  const putMessage = (codes: number[]) => {
    const p = programFor(chip, 'message');
    if (cpu instanceof I4004) {
      // two 4-bit characters to a letter, from RAM 1 register 0; 00H at the end (or the end of chip 3)
      for (let i = 0; i < 192; i++) cpu.ram.write(p.messageAt! + i, 0, 'the bench');
      codes.forEach((c, i) => {
        cpu.ram.write(p.messageAt! + i * 2, c >> 4, 'the bench');
        cpu.ram.write(p.messageAt! + i * 2 + 1, c & 15, 'the bench');
      });
      messageLoaded = codes.length * 2;
    } else {
      const mem = (cpu as I8008 | I8080).memory;
      codes.forEach((c, i) => mem.write(p.messageAt! + i, c, 'the bench'));
      mem.write(p.messageAt! + codes.length, 0, 'the bench');
      messageLoaded = codes.length + 1;
    }
  };

  const runChunk = () => {
    const rest = [...courier.remaining()].slice(0, left);
    if (!rest.length) {
      carrying = false;
      model.status = 'printed';
      changed.emit();
      return;
    }
    const cap = programFor(chip, 'message').capacity!;
    plan = [];
    let n = 0;
    for (const ch of rest) {
      const codes = messageCodes(ch);
      if (n + codes.length > cap) break;
      plan.push({ ch, codes });
      n += codes.length;
    }
    if (board.program?.id !== 'message') model.load('message');
    const codes = plan.flatMap((p) => p.codes);
    putMessage(codes);
    expect = [0x0d, 0x0a, ...codes, 0x0d, 0x0a];
    expectItem = [-1, -1, ...plan.flatMap((p, i) => p.codes.map(() => i)), -2, -2];
    const hex = codes.map((c) => c.toString(16).toUpperCase().padStart(2, '0'));
    courier.record('encode', 'person', 'the programmer, writing the codes into the program’s data', chip === '4004' ? hex.map((h) => `${h[0]} ${h[1]}`).join(' · ') : hex.join(' '));
    courier.record('hold', 'machine', chip === '4004' ? 'the 4002 RAMs, two 4-bit characters a letter' : `the ${chip}’s RAM, a byte a letter`, `${codes.length} characters from ${(programFor(chip, 'message').messageAt ?? 0).toString(16).toUpperCase()}H`);
    // leading characters with no code are passed at once
    skipEmpty(0);
    messageRuns++;
    model.status = 'the message program sends the message';
    board.reset();
    runner.run();
    changed.emit();
  };

  let nextItem = 0;
  const skipEmpty = (from: number) => {
    nextItem = from;
    while (nextItem < plan.length && plan[nextItem].codes.length === 0) {
      courier.advance(1);
      left--;
      nextItem++;
    }
  };

  offs.push(
    tty.received.on((c) => {
      if (!carrying || !expect.length) return;
      if (c.code !== expect[0]) return; // not the program's (a stray code)
      expect.shift();
      const item = expectItem.shift()!;
      if (item >= 0) {
        const ch = c.action.kind === 'print' ? c.action.ch! : c.action.kind === 'space' ? ' ' : c.action.kind === 'lf' ? '\n' : '';
        if (ch) {
          printedSoFar += ch;
          courier.receive(ch);
        }
        if (expectItem[0] !== item) {
          // the last code of this letter has arrived: it has gone out
          courier.advance(1);
          left--;
          skipEmpty(item + 1);
          courier.record('send', 'machine', chip === '8080' ? 'the 8080’s program, OUT 1 to the UART' : `the ${chip}’s program, unit by unit on one output line`, chip === '8080' ? 'a byte to the UART for each letter' : 'start, 8 data units low bit first, 2 stop units: timed by counting instruction cycles');
          courier.record('carry', 'machine', 'the 20 mA current loop to the Teletype', '11 units a character at 110 baud: 100 ms');
          courier.record('decode', 'machine', 'the Teletype’s typing unit', printedSoFar.slice(-60));
        }
      } else if (item === -2 && !expect.length) {
        // the program's last line feed: this chunk is done
        if (left > 0 && courier.remaining().length) sim.after(ms(200), runChunk, 'the next part of the message');
        else {
          carrying = false;
          model.status = 'printed';
          courier.record('understand', 'person', 'your friend, reading the printout', courier.message?.received ?? printedSoFar);
          changed.emit();
        }
      }
    }),
  );

  const carry = (opts: { maxChars?: number } = {}) => {
    if (carrying) return;
    const n = [...courier.remaining()].length;
    if (!n) return;
    carrying = true;
    left = Math.min(opts.maxChars ?? Infinity, n);
    printedSoFar = '';
    runChunk();
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: chip === '4004' ? 'ASCII (1963), each letter as two 4-bit characters' : 'ASCII (1963), a byte a letter',
    encode: (text) => (chip === '4004' ? nibbleUnits(text) : encodeAscii(text, { version: 1963 })),
    decode: (units) => (chip === '4004' ? nibbleDecode(units) : decodeAscii(units, { version: 1963 })),
    carry,
  };

  // ---- the operator at the keys ---------------------------------------------------------------------------------------
  let typing: { t: Time; done: (() => void) | null } | null = null;

  const model: J1Model = {
    version,
    chip,
    board,
    changed,
    adapter,
    status: '',
    get program() {
      return program();
    },
    source: programFor(chip, 'calculator').source,
    get detail() {
      return detail;
    },
    set detail(d: J1Detail) {
      model.setDetail(d);
    },
    get lastAdd() {
      return lastAdd;
    },
    load(id, source) {
      const p = programFor(chip, id);
      const asm = board.load(p, source);
      model.source = source ?? p.source;
      findAdd();
      lastAdd = null;
      if (!asm.errors.length) model.restart();
      changed.emit();
      return asm;
    },
    restart() {
      board.reset();
      runner.run();
      model.status = board.program?.id === 'message' ? 'the message program runs' : 'the adding machine is waiting for a key';
      changed.emit();
    },
    press(code, down) {
      if (down) {
        lastKey = KEY_LEGENDS[code] ?? String(code);
        if (detail === 'full') paper.row({ instr: `key ${lastKey} down` }, 'a person presses a key: the next scan of its column finds it');
      }
      keypad.press(code, down);
    },
    typeKeys(keys, then) {
      let t = Math.max(sim.now, typing?.t ?? 0) + ms(50);
      for (const k of keys) {
        const code = KEY_CODE[k] ?? (/[0-9]/.test(k) ? Number(k) : -1);
        if (code < 0) continue;
        sim.at(t, () => model.press(code, true), `a person presses ${k}`);
        sim.at(t + KEY_HOLD_US, () => model.press(code, false), `and lets go of ${k}`);
        t += KEY_PITCH_US;
      }
      typing = { t, done: then ?? null };
      if (then) sim.at(t, then, 'the keys are pressed');
    },
    setDetail(d) {
      detail = d;
      runner.trace = d === 'full';
      runner.ahead = d === 'full' ? 0 : ms(2);
      traceInstructions(d === 'full');
    },
    stats() {
      return {
        instructions: runner.count,
        keyStrokes: keypad.strokes,
        shown: display.text(),
        printed: tty.paperText(),
        messageLoaded,
        programBytes: board.asm ? board.asm.image.length : 0,
        lastAdd,
        messageRuns,
      };
    },
    state() {
      return {
        version,
        chip,
        program: board.program?.id ?? null,
        PC: cpu.PC,
        A: chip === '8008' ? (cpu as I8008).r[0] : chip === '4004' ? (cpu as I4004).A : (cpu as I8080).A,
        running: runner.running,
        instructions: runner.count,
        display: display.text(),
        printed: tty.paperText(),
        keysDown: [...keypad.down],
        lastAddUs: lastAdd?.us ?? null,
        status: model.status,
        carrying,
      };
    },
    dispose() {
      for (const o of offs) o();
      board.dispose();
      changed.clear();
    },
  };
  model.setDetail('quiet');
  // a fresh bench: the adding machine in, running
  if (ctx.params.empty !== true) model.load('calculator');
  return model;
}
