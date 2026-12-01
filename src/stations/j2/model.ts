/**
 * J2 · The UV-erasable EPROM (1971), headless: Intel's 1702A (eprom.ts), a
 * PROM programmer that burns it by the data sheet's scheme (programmer.ts), a
 * UV eraser with a timer (eraser.ts), and the board it runs in: an 8008 that
 * prints the chip's start-up banner on a Teletype Model 33 (board.ts). An
 * engineer carries the chip between them (engineer.ts).
 *
 * The message: burned into the chip as the board's start-up banner, after the
 * small program that prints it. 7-bit ASCII, capitals (the Model 33's 1963
 * code), as much as fits in the 256 bytes; what does not fit is said, and
 * stays to be carried on. Then the chip goes into the board and RESET prints it.
 *
 * A fresh bench: the chip holds an old banner and sits in the board.
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step, Unit } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { PaperValue } from '../../core/paper';
import { ms, sec, type Time } from '../../core/time';
import { PaperSheets, trimTrack } from '../../systems/cpu/trace';
import { traceModel33 } from '../../systems/terminal/wire';
import { BannerBoard, bannerAt, bannerImage, bannerText, type BannerImage } from './board';
import { CELLS, Eprom1702A, WORDS } from './eprom';
import { ENGINEER_TIMES, Engineer, type Place } from './engineer';
import { ERASE_DOSE, recommendedTimer, UvEraser, UV_LAMPS } from './eraser';
import { PROGRAM_SPEC, PromProgrammer } from './programmer';

export type { Place };

/** The banner the chip holds when the bench opens (programmed before the session: the bench's own text). */
export const OLD_BANNER = 'BENCH BOARD V1 READY';

export type Where = Place | 'hand';

export interface J2Stats {
  /** Minutes the chip has spent under the lamp, and its total dose (W·s/cm²). */
  uvMinutes: number;
  dose: number;
  /** Times the chip was found fully erased (every bit 0) after the lamp went off. */
  erasedBlank: number;
  burns: number;
  burnsOk: number;
  /** Minutes the programmer spent burning. */
  burnMinutes: number;
  /** Characters of the current message burned and verified (0 if not). */
  messageChars: number;
  /** The current message's banner came out on the Teletype. */
  messagePrinted: boolean;
  /** Each banner the board printed, as text. */
  banners: string[];
  /** The Teletype's paper. */
  printed: string;
  /** The text that did not fit on the chip, last time the message was made into a banner. */
  overflow: string;
  where: Where;
  /** Minutes from the first thing the engineer did to the last banner printed (null before). */
  changeMinutes: number | null;
}

export interface J2Model extends StationModel {
  readonly chip: Eprom1702A;
  readonly programmer: PromProgrammer;
  readonly eraser: UvEraser;
  readonly board: BannerBoard;
  readonly engineer: Engineer;
  readonly changed: Emitter<void>;
  /** Where the chip is now. */
  readonly where: Where;
  /** Where it is going while the engineer carries it. */
  readonly goingTo: Place | null;
  /** The image in the programmer: the program and the banner. */
  readonly banner: BannerImage;
  /** Where the banner text came from: the message, or typed in the Code lens. */
  readonly bannerFrom: 'message' | 'typed';
  /** The banner from the message's remaining text. */
  useMessage(maxChars?: number): BannerImage;
  /** A banner of your own (the Code lens). */
  setBannerText(text: string): BannerImage;
  /** The engineer carries the chip to `to`. False (with why) if it can't go now. */
  moveChip(to: Place): { ok: boolean; why?: string };
  /** BURN on the programmer. `force` burns over bits already 1 (a patch: it can only add 1s). */
  burn(opts?: { force?: boolean }): { ok: boolean; why?: string };
  stopBurn(): void;
  /** The eraser's timer and START (default: the recommended dose for the lamp, rounded up to the half minute). */
  erase(duration?: Time): { ok: boolean; why?: string };
  stopErase(): void;
  setLamp(id: string): void;
  /** RESET on the board. */
  resetBoard(): { ok: boolean; why?: string };
  /** The engineer does the whole change: erase if needed, burn the message, put it in the board, RESET. */
  changeBanner(opts?: { maxChars?: number }): void;
  /** A fast clock: the 8008 runs ahead between events and writes no Paper rows. */
  setFast(on: boolean): void;
  stats(): J2Stats;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written before it came to the bench
  encode: 'machine', // the text into 7-bit ASCII bytes, then the programmer turns the 1s into charge
  send: 'machine', // the programmer burns it in: 32 loops of 3 ms pulses at −48 V
  carry: 'person', // the engineer carries the chip from the programmer to the board
  route: 'none',
  hold: 'machine', // the floating gates hold it, power or no power
  deliver: 'machine', // at RESET the 8008 sends it, bit by bit, to the Teletype
  decode: 'machine', // the Teletype prints the codes as letters
  understand: 'person', // whoever switches the machine on reads it
  reply: 'none',
};

/** ASCII as burned for the Model 33: capitals (1963), a new line as CR LF. */
export function encodeBanner(text: string): Unit[] {
  const out: Unit[] = [];
  for (const ch of text) {
    if (ch === '\n') {
      out.push({ char: '', code: '0x0D', bits: [1, 0, 1, 1, 0, 0, 0], kind: 'control' }, { char: '\n', code: '0x0A', bits: [0, 1, 0, 1, 0, 0, 0], kind: 'control' });
      continue;
    }
    out.push(...encodeAscii(ch, { version: 1963 }).filter((u) => u.code !== '0x00'));
  }
  return out;
}

export function decodeBanner(units: Unit[]): string {
  const codes = units.map((u) => parseInt(u.code, 16)).filter((c) => c !== 0x0d);
  return decodeAscii(codes, { version: 1963 });
}

export function createJ2(ctx: ModelContext): J2Model {
  const { sim, courier, wire, paper } = ctx;
  sim.calendar = { year: 1972, month: 3, day: 6 };
  sim.clockStart = 9.5;
  const changed = new Emitter<void>();
  const offs: (() => void)[] = [];
  const chip = new Eprom1702A(sim, '1702A');
  const programmer = new PromProgrammer(sim);
  const eraser = new UvEraser(sim);
  const board = new BannerBoard(sim);
  const engineer = new Engineer(sim);
  const tty = board.tty;

  // the chip as it came to the bench: the old banner, in the board
  chip.programAtOnce(bannerImage(OLD_BANNER).image);
  let where: Where = 'board';
  let goingTo: Place | null = null;
  board.insert(chip);

  // ---- the banner in the programmer ---------------------------------------------------------------------------
  let banner: BannerImage = bannerImage('');
  let bannerFrom: 'message' | 'typed' = 'message';
  const setBuffer = () => {
    programmer.buffer = banner.image.slice();
    changed.emit();
  };
  const useMessage = (maxChars = Infinity) => {
    banner = bannerImage(courier.remaining(), maxChars);
    bannerFrom = 'message';
    lastOverflow = banner.overflow;
    setBuffer();
    return banner;
  };
  let lastOverflow = '';
  useMessage();

  // ---- the message on its way --------------------------------------------------------------------------------
  let messageChars = 0; // characters of the message verified on the chip
  let messageText = ''; // their text
  let messageBanner = ''; // the banner as the chip holds it (capitals, new lines)
  let messagePrinted = false;
  let firstTouch: Time | null = null;
  let lastBannerAt: Time | null = null;
  const touch = () => {
    if (firstTouch === null) firstTouch = sim.now;
  };

  // ---- the Paper lens: a fresh sheet for each activity ------------------------------------------------------------
  const sheets = new PaperSheets(paper, 4000);
  let sheet: 'program' | 'uv' | 'board' | null = null;
  let fast = false;
  const defineSheet = (s: 'program' | 'uv' | 'board') => {
    if (sheet === s) return;
    sheet = s;
    if (s === 'program')
      sheets.define('Programming the 1702A: one row per loop over all 256 words', [
        { key: 'loop', label: 'loop', hint: 'Each loop pulses every word once: 32 are needed' },
        { key: 'time', label: 'time', hint: 'Since BURN was pressed', predict: false },
        { key: 'pulse', label: 'each pulse', hint: 'VDD and the program pin to −48 V, VGG to −35 V, for 3 ms; one word every 15 ms' },
        { key: 'ones', label: 'bits at 1', hint: 'How many of the 2048 bits read 1 now' },
        { key: 'right', label: 'words right', hint: 'Words that already read back as the pattern' },
        { key: 'note', label: 'notes', predict: false },
      ]);
    else if (s === 'uv')
      sheets.define('Under the UV lamp: one row per half minute', [
        { key: 'min', label: 'minutes', hint: 'Since the lamp went on' },
        { key: 'dose', label: 'dose', hint: 'W·s/cm² at 2537 Å, all told' },
        { key: 'ones', label: 'bits at 1', hint: 'How many of the 2048 bits still read 1' },
        { key: 'charge', label: 'most charge left', hint: 'On any gate, as a share of a fully programmed one' },
        { key: 'note', label: 'notes', predict: false },
      ]);
    else
      sheets.define('The 8008 board: one row per instruction (the delay loop as one row)', [
        { key: 'at', label: 'at', hint: 'Where the instruction is (hex)' },
        { key: 'instr', label: 'instruction', hint: 'In the 8008’s own mnemonics' },
        { key: 'states', label: 'states', hint: '4 µs each at 500 kHz' },
        { key: 'a', label: 'A' },
        { key: 'b', label: 'B' },
        { key: 'c', label: 'C', hint: 'The bits of the character still to send' },
        { key: 'd', label: 'D', hint: 'Data units still to send' },
        { key: 'line', label: 'line', hint: 'Port 8 bit 0: mark (current) or space' },
        { key: 'note', label: 'notes', predict: false },
      ]);
  };
  const row = (values: Record<string, PaperValue>, note?: string) => sheets.row(values, note);

  // ---- the Wire lens -----------------------------------------------------------------------------------------------
  wire.span = sec(1.2);
  const vdd = wire.track({ id: 'vdd', label: 'Programmer: VDD and VGG (pulsed to −48 V and −35 V)', kind: 'analog', unit: 'V', min: -50, max: 2, color: '#ffb347' });
  vdd.push(0, 0);
  const pulseTrack = wire.track({ id: 'pulse', label: 'Programmer: program pulse (word:data under it)', kind: 'digital', high: '−48 V', low: '0 V', color: '#ff8a65' });
  pulseTrack.push(0, 0);
  const lampTrack = wire.track({ id: 'uv', label: 'UV lamp over the window (2537 Å)', kind: 'digital', high: 'on', low: 'off', color: '#b388ff' });
  lampTrack.push(0, 0);
  offs.push(traceModel33(wire, tty, { host: 'the 8008 board', bytes: false }));
  const printedLog = wire.bytes({ id: 'printed', label: 'Characters the Teletype received from the board' });
  let wireN = 0;

  // ---- the programmer ------------------------------------------------------------------------------------------------
  let burns = 0;
  let burnsOk = 0;
  let burnUs = 0;
  let burnImage: BannerImage | null = null;
  let burnFrom: 'message' | 'typed' = 'message';
  offs.push(
    programmer.pulsed.on((p) => {
      vdd.push(PROGRAM_SPEC.VDD, p.t0);
      vdd.push(0, p.t1);
      pulseTrack.push(1, p.t0);
      pulseTrack.push(0, p.t1);
      pulseTrack.mark(p.t0, p.t1 + ms(11), `${p.addr.toString(16).toUpperCase().padStart(2, '0')}:${p.data.toString(16).toUpperCase().padStart(2, '0')}`, 0);
      if (p.addr === 0) pulseTrack.mark(p.t0, p.t0 + WORDS * PROGRAM_SPEC.periodUs, `loop ${p.loop} of ${PROGRAM_SPEC.loops}`, 2);
      if (++wireN > 2000) {
        wireN = 0;
        trimTrack(vdd);
        trimTrack(pulseTrack);
      }
    }),
  );
  offs.push(
    programmer.loopDone.on(({ loop }) => {
      defineSheet('program');
      const words = chip.readAll();
      let right = 0;
      for (let a = 0; a < WORDS; a++) if (words[a] === programmer.buffer[a]) right++;
      row(
        { loop, time: `${((sim.now - (programmer.startedAt ?? 0)) / 1e6).toFixed(1)} s`, pulse: `256 words × 3 ms at −48 V (VGG −35 V)`, ones: chip.ones(), right },
        loop === 1 ? 'every word gets a pulse each loop; only the 1 bits take on charge' : right === WORDS && loop < PROGRAM_SPEC.loops ? 'it would read back right now, but the margin needs all 32 loops' : undefined,
      );
      changed.emit();
    }),
  );
  offs.push(
    programmer.finished.on(({ ok, errors }) => {
      burnUs += sim.now - (programmer.startedAt ?? sim.now);
      if (ok) burnsOk++;
      defineSheet('program');
      row({ loop: 'verify', time: `${((sim.now - (programmer.startedAt ?? 0)) / 1e6).toFixed(1)} s`, pulse: 'read mode: VDD −9 V', ones: chip.ones(), right: WORDS - errors.length }, ok ? 'every word reads back as the pattern' : `${errors.length} words wrong: first at ${errors[0].addr.toString(16).toUpperCase()}H (wanted ${errors[0].want.toString(16).toUpperCase()}H, reads ${errors[0].got.toString(16).toUpperCase()}H)`);
      const img = burnImage;
      if (ok && img && burnFrom === 'message' && img.used > 0) {
        const rest = courier.remaining();
        if (rest.startsWith(img.fitted) && messageText !== img.fitted) {
          courier.advance(img.used);
          messageChars = img.used;
          messageText = img.fitted;
          messageBanner = bannerText(img.image);
          messagePrinted = false;
          courier.record('send', 'machine', 'the PROM programmer: 32 loops of 3 ms pulses at −48 V', `burned into words ${bannerAt().toString(16).toUpperCase()}H–${(bannerAt() + img.bytes.length - 1).toString(16).toUpperCase()}H and verified${img.overflow ? `; ${[...img.overflow].length} characters did not fit` : ''}`);
          courier.record('hold', 'machine', 'the 1702A’s floating gates', `${chip.ones()} of 2048 gates charged: the program and “${img.fitted}”`);
        }
      }
      changed.emit();
    }),
  );
  offs.push(programmer.changed.on(() => changed.emit()));

  // ---- the eraser -----------------------------------------------------------------------------------------------------
  let erasedBlank = 0;
  let uvStart: Time | null = null;
  offs.push(
    eraser.switched.on(({ on, t, why }) => {
      lampTrack.push(on ? 1 : 0, t);
      if (on) {
        uvStart = t;
        defineSheet('uv');
        row({ min: 0, dose: chip.dose().toFixed(2), ones: chip.ones(), charge: `${Math.round(chip.maxCharge() * 100)} %` }, `${eraser.lamp.name}, ${eraser.lamp.uwPerCm2.toLocaleString('en-GB')} µW/cm² an inch from the window; the timer set for ${(eraser.setFor / 6e7).toFixed(1)} min`);
      } else {
        if (uvStart !== null) lampTrack.mark(uvStart, t, `${((t - uvStart) / 6e7).toFixed(1)} min`, 1);
        uvStart = null;
        if (eraser.drawer && eraser.drawer.blank()) erasedBlank++;
        defineSheet('uv');
        row({ min: '', dose: chip.dose().toFixed(2), ones: chip.ones(), charge: `${Math.round(chip.maxCharge() * 100)} %` }, `the lamp goes off: ${why}${chip.blank() ? ' (every bit reads 0)' : ''}`);
      }
      changed.emit();
    }),
  );
  offs.push(
    eraser.ticked.on(({ t, dose, ones, maxCharge }) => {
      if (!eraser.on || uvStart === null) return;
      defineSheet('uv');
      const m = (t - uvStart) / 6e7;
      row({ min: m.toFixed(1), dose: dose.toFixed(2), ones, charge: `${Math.round(maxCharge * 100)} %` }, ones === 0 && dose < ERASE_DOSE ? 'every bit reads 0 already; the rest of the dose is the guardband' : undefined);
      changed.emit();
    }),
  );
  offs.push(eraser.changed.on(() => changed.emit()));

  // ---- the board ------------------------------------------------------------------------------------------------------
  // the delay loop's instructions as one row
  let loopRun: { at: number; n: number; states: number } | null = null;
  offs.push(
    board.runner.cycle.on((rec) => {
      if (fast || sheet !== 'board') return;
      const isLoop = rec.decoded.op === 'DCB' || (rec.decoded.op === 'JFZ' && rec.decoded.addr !== undefined && rec.decoded.addr === rec.pc - 1);
      const m = board.cpu;
      const h2 = (v: number) => v.toString(16).toUpperCase().padStart(2, '0');
      const states = Math.round((rec.t1 - rec.t0) / 4);
      if (isLoop) {
        if (!loopRun) loopRun = { at: rec.pc, n: 0, states: 0 };
        loopRun.states += states;
        if (rec.decoded.op === 'DCB') loopRun.n++;
        return;
      }
      if (loopRun) {
        row({ at: loopRun.at.toString(16).toUpperCase().padStart(4, '0'), instr: `DCB, JFZ ×${loopRun.n}`, states: loopRun.states, a: h2(m.r[0]), b: h2(m.r[1]), c: h2(m.r[2]), d: h2(m.r[3]), line: board.port8 & 1 ? 'mark' : 'space' }, `the delay: ${(loopRun.states * 4) / 1000} ms`);
        loopRun = null;
      }
      row({ at: rec.pc.toString(16).toUpperCase().padStart(4, '0'), instr: rec.decoded.text, states, a: h2(m.r[0]), b: h2(m.r[1]), c: h2(m.r[2]), d: h2(m.r[3]), line: board.port8 & 1 ? 'mark' : 'space' }, rec.decoded.op === 'OUT' ? (board.port8 & 1 ? 'mark on the line' : 'space on the line') : rec.note);
    }),
  );

  // what the Teletype prints after RESET: CR LF, the banner, CR LF
  let rx = -1; // characters received since RESET
  let rxBanner = '';
  let resetBanner: string | null = null; // the banner as the chip held it at RESET
  const banners: string[] = [];
  offs.push(
    tty.received.on((c) => {
      printedLog.push(c.code, 'rx', c.start);
      if (rx < 0) return;
      rx++;
      const code = c.code;
      if (rx <= 2) return; // the program's CR LF before the banner
      if (resetBanner === null) return;
      const n = rxBanner.replace(/\r/g, '').length;
      const want = resetBanner.length;
      if (n < want) {
        const ch = code === 0x0d ? '\r' : code === 0x0a ? '\n' : String.fromCharCode(code);
        rxBanner += ch;
        const plain = rxBanner.replace(/\r/g, '');
        // the message's characters reach the far end as the Teletype prints them
        if (messageBanner && resetBanner === messageBanner && ch !== '\r') {
          courier.receive(ch === '\n' ? '\n' : decodeAscii([code], { version: 1963 }));
          courier.record('decode', 'machine', 'the Teletype Model 33', plain);
        }
        if (plain.length >= want) {
          banners.push(plain);
          lastBannerAt = sim.now;
          if (messageBanner && plain === messageBanner) {
            messagePrinted = true;
            courier.record('understand', 'person', 'whoever switches the board on', plain);
          }
        }
        changed.emit();
      }
    }),
  );

  // ---- moving the chip ------------------------------------------------------------------------------------------------
  const leave = (from: Place) => {
    if (from === 'programmer') programmer.socket = null;
    else if (from === 'eraser') eraser.setDrawer(null);
    else if (from === 'board') board.insert(null);
  };
  const arrive = (to: Place) => {
    where = to;
    goingTo = null;
    if (to === 'programmer') programmer.socket = chip;
    else if (to === 'eraser') eraser.setDrawer(chip);
    else if (to === 'board') {
      board.insert(chip);
      if (messageBanner && bannerText(chip.readAll()) === messageBanner)
        courier.record('carry', 'person', 'the engineer', 'the chip, carried from the programmer and pressed into the board’s PROM socket');
    }
    changed.emit();
  };
  const PLACE_NAME: Record<Place, string> = { programmer: 'the programmer', eraser: 'the eraser', board: 'the board', bench: 'the bench' };
  const moveChip = (to: Place): { ok: boolean; why?: string } => {
    if (where === to && !goingTo) return { ok: false, why: `The chip is already in ${PLACE_NAME[to]}.` };
    if (goingTo) return { ok: false, why: 'The engineer is carrying it already.' };
    if (where === 'programmer' && programmer.busy) return { ok: false, why: 'The programmer is burning it: stop it first (the chip would be left half programmed).' };
    touch();
    const from = where as Place;
    goingTo = to;
    // the eraser's interlock: the lamp goes off the moment the drawer opens
    if (from === 'eraser' && eraser.on) eraser.stop('the drawer is opened');
    const outWords = from === 'eraser' ? 'opens the drawer (the lamp goes off) and takes the chip out' : from === 'bench' ? 'picks up the chip' : `lifts the chip out of ${PLACE_NAME[from]}`;
    engineer.act(ENGINEER_TIMES.takeOut, outWords, from, () => {
      leave(from);
      where = 'hand';
      changed.emit();
    });
    engineer.act(ENGINEER_TIMES.carry, `carries it to ${PLACE_NAME[to]}`, to);
    engineer.act(ENGINEER_TIMES.putIn, to === 'eraser' ? 'lays it window up in the drawer and closes it' : to === 'bench' ? 'puts it down on the bench' : `presses it into ${to === 'board' ? 'the board’s PROM socket' : 'the ZIF socket and closes the lever'}`, to, () => arrive(to));
    changed.emit();
    return { ok: true };
  };

  // ---- the controls ------------------------------------------------------------------------------------------------------
  const burn = (opts: { force?: boolean } = {}): { ok: boolean; why?: string } => {
    if (where !== 'programmer') return { ok: false, why: 'Put the chip in the programmer’s socket first.' };
    if (programmer.busy) return { ok: false, why: 'It is burning already.' };
    const extra = programmer.notBlankFor();
    if (extra && !opts.force) return { ok: false, why: `Not blank: ${extra} bits already read 1 where the new pattern needs 0. Programming can only add charge: erase the chip under UV first.` };
    touch();
    burnImage = { ...banner, image: banner.image.slice() };
    burnFrom = bannerFrom;
    burns++;
    defineSheet('program');
    row({ loop: 0, time: '0 s', pulse: 'blank check', ones: chip.ones(), right: '' }, extra ? `${extra} bits already 1: burning over them (a patch)` : 'the chip reads blank where it must');
    if (bannerFrom === 'message' && banner.used > 0)
      courier.record('encode', 'machine', 'the programmer’s buffer: 7-bit ASCII', banner.bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' '));
    programmer.start();
    return { ok: true };
  };
  const erase = (duration?: Time): { ok: boolean; why?: string } => {
    if (eraser.on) return { ok: false, why: 'The lamp is on already.' };
    touch();
    if (where !== 'eraser') {
      // switching it on empty is allowed (but does nothing for the chip)
      eraser.start(duration ?? recommendedTimer(eraser.lamp));
      return { ok: true, why: 'The drawer is empty: the lamp lights nothing.' };
    }
    eraser.start(duration ?? recommendedTimer(eraser.lamp));
    return { ok: true };
  };
  const resetBoard = (): { ok: boolean; why?: string } => {
    touch();
    defineSheet('board');
    rx = 0;
    rxBanner = '';
    const words = board.socket ? board.socket.readAll() : null;
    resetBanner = words ? bannerText(words) : null;
    if (words && messageBanner && resetBanner === messageBanner)
      courier.record('deliver', 'machine', 'the 8008 board, at RESET', 'each character sent a unit at a time on output port 8: 110 baud, timed by the program');
    board.reset();
    return { ok: true, why: board.socket ? undefined : 'The socket is empty: the 8008 reads FFH (HLT) and stops.' };
  };

  const changeBanner = (opts: { maxChars?: number } = {}) => {
    if (engineer.busy) return;
    const img = useMessage(opts.maxChars);
    if (!img.used) return;
    const needsErase = () => {
      const w = chip.readAll();
      for (let a = 0; a < WORDS; a++) if (w[a] & ~img.image[a] & 0xff) return true;
      return false;
    };
    if (needsErase()) {
      if (where !== 'eraser') moveChip('eraser');
      engineer.act(ENGINEER_TIMES.setTimer, `sets the timer for ${(recommendedTimer(eraser.lamp) / 6e7).toFixed(1)} minutes and switches the lamp on`, 'eraser', () => {
        if (!eraser.on) eraser.start();
      });
      engineer.waitFor(() => !eraser.on, 'waits for the timer: the UV light drains the charge', 'eraser');
    }
    engineer.then(() => {
      if (where !== 'programmer') moveChip('programmer');
      engineer.act(ENGINEER_TIMES.button, 'presses BURN', 'programmer', () => {
        const r = burn({ force: true });
        if (!r.ok) engineer.cancel();
      });
      engineer.waitFor(() => !programmer.busy, 'waits while it burns: 32 loops over the chip', 'programmer');
      engineer.then(() => {
        if (programmer.state !== 'done') return;
        moveChip('board');
        engineer.act(ENGINEER_TIMES.button, 'presses RESET', 'board', () => resetBoard());
      });
    });
    changed.emit();
  };

  offs.push(engineer.changed.on(() => changed.emit()));
  offs.push(board.changed.on(() => changed.emit()));

  // ---- the adapter ---------------------------------------------------------------------------------------------------------
  const adapter: StationAdapter = {
    does: DOES,
    code: 'ASCII (7 bits, the 1963 capitals), burned as charge on the 1702A’s gates',
    encode: encodeBanner,
    decode: decodeBanner,
    carry: (opts) => changeBanner({ maxChars: opts?.maxChars }),
  };

  const model: J2Model = {
    chip,
    programmer,
    eraser,
    board,
    engineer,
    changed,
    adapter,
    get where() {
      return where;
    },
    get goingTo() {
      return goingTo;
    },
    get banner() {
      return banner;
    },
    get bannerFrom() {
      return bannerFrom;
    },
    useMessage,
    setBannerText(text) {
      banner = bannerImage(text);
      bannerFrom = 'typed';
      setBuffer();
      return banner;
    },
    moveChip,
    burn,
    stopBurn() {
      programmer.stop();
      changed.emit();
    },
    erase,
    stopErase() {
      eraser.stop('STOP is pressed');
    },
    setLamp(id) {
      eraser.setLamp(id);
      changed.emit();
    },
    resetBoard,
    changeBanner,
    setFast(on) {
      fast = on;
      board.runner.ahead = on ? ms(4) : 0;
    },
    stats() {
      return {
        uvMinutes: eraser.exposure() / 6e7,
        dose: chip.dose(),
        erasedBlank,
        burns,
        burnsOk,
        burnMinutes: (burnUs + (programmer.busy && programmer.startedAt !== null ? sim.now - programmer.startedAt : 0)) / 6e7,
        messageChars,
        messagePrinted,
        banners: banners.slice(),
        printed: tty.paperText(),
        overflow: lastOverflow,
        where,
        changeMinutes: firstTouch !== null && lastBannerAt !== null ? (lastBannerAt - firstTouch) / 6e7 : null,
      };
    },
    state() {
      return {
        where,
        goingTo,
        engineer: engineer.doing,
        programmer: programmer.state,
        loop: programmer.loop,
        word: programmer.addr,
        lamp: eraser.lamp.id,
        uv: eraser.on,
        uvLeft: Math.round(eraser.remaining() / 1e6),
        dose: +chip.dose().toFixed(3),
        ones: chip.ones(),
        blank: chip.blank(),
        board: board.runner.state,
        banner: bannerText(chip.readAll()),
        buffer: banner.fitted,
        overflow: lastOverflow,
        printed: tty.paperText(),
        cells: CELLS,
      };
    },
    dispose() {
      for (const o of offs) o();
      engineer.dispose();
      programmer.dispose();
      eraser.dispose();
      board.dispose();
      changed.clear();
    },
  };
  // the board's Paper sheet to start with
  defineSheet('board');
  return model;
}
