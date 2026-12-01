/**
 * The Teletype Model 33 (1963), headless, on the sim clock: the terminal that
 * time-sharing and Unix plug into. Born at A7; the same object at G3 and G5.
 *
 *   keyboard (the QWERTY part) ─▶ keyboard contacts ─┐
 *   tape reader (ASR)  ─▶ reader contacts ───────────┼─▶ distributor ─▶ line to the host
 *   answer-back drum   ─▶ drum contacts ─────────────┘       │ (half duplex / LOCAL: also ▼)
 *   line from the host ─▶ selector magnet ─▶ selector cams ─▶ blocking levers ─▶ codebars
 *        codebars ─▶ typewheel turned and lifted, hammer (or a function: CR, LF, bell…)
 *        codebars ─▶ tape punch (ASR): it punches everything the typing unit receives
 *
 * How it works (Bulletin 310B, 1968–74, sections 574-121, -122 and -124):
 *  - A key's lever sets eight pairs of keyboard codebars, and a universal
 *    lever trips the distributor clutch: a brush sweeps the distributor disc's
 *    segments and sends start, the eight units and two stops. The keys lock
 *    until it has gone round (§5.09, §5.13). SHIFT inverts the fifth unit,
 *    CTRL makes the seventh spacing (and blocks the keys whose sixth unit
 *    marks); the even-parity keyboard sets the eighth (§5.25–5.29).
 *  - The keyboard, the tape reader and the answer-back drum are wired in
 *    parallel to the distributor disc: one distributor sends for all three.
 *  - Receiving: a start unit releases the selector armature and trips the
 *    selector clutch; its cams sample the eight units one after another and
 *    set eight blocking levers; near the end the codebar clutch trips, the
 *    codebars sense the levers, and early in that cycle the function clutch
 *    trips: the typewheel is turned and lifted to the character, the hammer
 *    drives it against ribbon and paper, the carriage spaces. Functions (CR,
 *    LF, bell…) suppress both printing and spacing (574-122-100TC §4.18–4.90).
 *  - NO LOCAL PRINTING in full duplex: what prints is what comes back down the
 *    line. In half duplex (the factory wiring) and on LOCAL, the distributor
 *    and the selector are in one loop, so what you type prints as it goes.
 *  - The ASR's punch is driven from the typing unit's codebars, so it punches
 *    whatever passes through the typing unit (§3.05).
 *
 * Every simplification is named in the comments and in A7's Then panel.
 */
import { withAsciiParity } from '../../codes/ascii';
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import { charTime, SerialRx, SerialTx, unitTime } from '../../core/serial';
import { boolSignal, type Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { createCarriage, type Carriage, type CarriageSpec } from '../../parts/carriage';
import { createKeyboard, model33Layout, type Keyboard, type KeyDef, type ShiftKind } from '../../parts/keyboard';
import { PaperTape, TapePunch, TapeReader } from '../../parts/paper-tape';
import { MODEL33_LINE, TerminalLine, type TerminalPort } from './line';
import { model33Action, model33Name, typewheelSlot, typewheelTurn, type PrinterAction, type TypewheelSlot } from './typewheel';

export type Model33Set = 'KSR' | 'ASR';
/** The line switch: LINE (on the line), OFF (motor off), LOCAL (keyboard to printer, off the line). */
export type Model33Mode = 'line' | 'off' | 'local';
export type Duplex = 'full' | 'half';
/** The tape reader's control lever. AUTO exists only on readers with the automatic control (four positions). */
export type ReaderLever = 'start' | 'auto' | 'stop' | 'free';
export type SendSource = 'keyboard' | 'repeat' | 'reader' | 'answer-back';

export interface Model33Options {
  /** KSR: keyboard and printer. ASR: adds the eight-hole tape punch and reader. Default 'ASR'. */
  set?: Model33Set;
  /** The code the machine was built for: 1963 (↑ and ← on the typewheel, ALT MODE at 7/13) or 1967 (^ _, ESC at 1/11). Default 1963. */
  ascii?: 1963 | 1967;
  /** The keyboard's eighth unit: 'even' parity (as shipped) or always 'mark' (the nonparity keyboard). */
  parity?: 'even' | 'mark';
  /** 'full': prints only what comes back. 'half': the keyboard also prints as it sends (local copy). Default 'full'. */
  duplex?: Duplex;
  /** Where the carriage stops at the right margin. Default 72. */
  columns?: number;
  /** The answer-back drum's message (up to 19 characters after the suppressed first row); '' leaves it uncoded: blanks. */
  answerBack?: string;
  /**
   * The reader's control. 'manual' (the default): at START it sends the tape at
   * the line's full speed. 'auto': the four-position reader (START, AUTO, STOP,
   * FREE) that X-ON and X-OFF start and stop. 'host': "operated under program
   * control", as on the PDP-8 (Users Handbook F-85, Table 4): at START it sends
   * a row only when the host lets it (`port.readerAdvance()`: the PDP-8's KCC
   * and KRB) and holds the next row under the pins until then; the leave is
   * used up as the next character starts on the line.
   */
  readerControl?: 'manual' | 'auto' | 'host';
  /** 'auto': TAPE (DC2) and TAPE OFF (DC4) turn the punch on and off. Default 'manual'. */
  punchControl?: 'manual' | 'auto';
  /** The optional end-of-line bell, a few columns before the margin. Default off. */
  endOfLineBell?: boolean;
  /** The line to use (default: a fresh 110-baud line). Hosts attach to `line.port`. */
  line?: TerminalLine;
  name?: string;
}

/**
 * The typing unit's timing for one received character, µs. Bulletin 310B
 * gives the order of events but no milliseconds: these are assumed (named in
 * the Then panel). Each clutch turns once per character, a little faster than
 * the 100 ms a character takes on the line, so each cycle ends before the
 * next begins.
 */
export const MODEL33_TIMES = {
  /** One turn of the codebar clutch and of the function clutch. */
  clutchCycle: ms(90),
  /** The function clutch trips this long into the codebar cycle ("early in the codebar cycle"). */
  functionTrip: ms(9),
  /** The typewheel is turned and lifted in the first 40 % of the function cycle. */
  position: ms(36),
  /** The hammer strikes (or the function acts) midway through the function cycle. */
  strike: ms(45),
  /** The typewheel goes back to its stop position in the latter part of the cycle. */
  returnAt: ms(54),
  returnTime: ms(32),
  /** The hammer's blow. */
  hammer: ms(5),
  /** The codebars sliding to sense the blocking levers. */
  codebarSlide: ms(14),
} as const;

/** The Model 33's printing line: 10 characters to the inch, 6 lines to the inch, 8½-inch paper (310B 574-122-100TC §2.05). */
export function model33Carriage(columns = 72, endOfLineBell = false): CarriageSpec {
  return {
    columns,
    pitchMm: 2.54,
    lineMm: 25.4 / 6,
    paperWidthMm: 215.9,
    marginMm: 14,
    pageLines: 0,
    bellAt: endOfLineBell ? Math.max(0, columns - 8) : null,
    // the spacing drum steps one tooth in the latter part of the function cycle (assumed time)
    escapeUs: ms(20),
    // "up to two character times to complete a CR" from the far right: 30 ms + 2.2 ms a column (≈ 188 ms from column 72)
    returnFixedUs: ms(30),
    returnUsPerColumn: ms(2.2),
    // the line-feed pawl turns the platen in the middle of the function cycle (assumed time)
    feedUs: ms(35),
    moving: 'head',
  };
}

/** A character the distributor sent (from the keys, the tape, or the drum). */
export interface SentChar {
  byte: number;
  /** Seven-bit code. */
  code: number;
  from: SendSource;
  /** What a person did: 'A', 'SHIFT 1', 'CTRL G', 'RETURN', 'tape row 12', 'answer-back'. */
  label: string;
  /** When its start unit began. */
  t: Time;
  /** On LINE (it went to the host); otherwise only round the local loop. */
  toLine: boolean;
}

/** One character through the typing unit, with its timing (for the Inside view, the Paper lens and tests). */
export interface TypingCycle {
  byte: number;
  code: number;
  /** The start unit's edge: the selector clutch trips. */
  start: Time;
  /** The stop unit sampled: the codebar clutch trips. */
  codebars: Time;
  /** The function clutch trips. */
  fn: Time;
  /** The hammer strikes, or the function acts. */
  strike: Time;
  slot: TypewheelSlot;
  action: PrinterAction;
  /** Our own distributor was sending as it arrived (half duplex or LOCAL: a local copy). */
  own: boolean;
  framingError: boolean;
  /** Filled in when it acts. */
  column?: number;
  line?: number;
  /** The character struck ('' for a function). */
  printed?: string;
}

/** The answer-back drum: 20 rows; the first is used to keep the line marking (310B §4.123–4.124). */
const DRUM_ROWS = 20;

export class Model33 {
  readonly partId = 'teletype-33';
  readonly name: string;
  readonly set: Model33Set;
  readonly ascii: 1963 | 1967;
  readonly format = MODEL33_LINE;
  readonly line: TerminalLine;
  /** The far end of the cable: a host attaches here. */
  readonly port: TerminalPort;
  readonly keyboard: Keyboard;
  readonly carriage: Carriage;
  /** The ASR's punch and reader (null on a KSR). */
  readonly punch: TapePunch | null;
  readonly reader: TapeReader | null;
  readonly readerControl: 'manual' | 'auto' | 'host';
  readonly punchControl: 'manual' | 'auto';
  /** The distributor's brush on its disc (before the BREAK contact). */
  readonly distributorContact: Signal<boolean>;
  /** What the selector magnet driver sees. */
  readonly selectorInput: Signal<boolean>;
  readonly distributor: SerialTx;
  readonly selector: SerialRx;
  /** The typewheel's turn (rows, counterclockwise positive) and lift (0 at rest; 1–4 for the four characters of a row). */
  readonly wheelTurn: Motion;
  readonly wheelLift: Motion;
  /** The print hammer: 0 at rest, 1 against the typewheel. */
  readonly hammer: Motion;
  /** The selector armature: 1 attracted (marking), 0 released. */
  readonly armature: Motion;
  /** The codebars' slide: 1 while they sense the blocking levers. */
  readonly codebarSlide: Motion;
  /** The eight blocking levers, as the selector cams have set them this character (true: marking). */
  readonly blocking: boolean[] = Array(8).fill(false);
  /** The code the codebars hold now (8 bits), or null before the first character. */
  codebarCode: number | null = null;
  /** When the selector clutch last tripped, and the distributor's brush started its last turn (null when at rest). */
  selectorStart: Time | null = null;
  distributorStart: Time | null = null;
  /** The byte on the distributor's segments now, or null at rest. */
  distributorByte: number | null = null;
  /** The keyboard's contacts: the code the keyboard codebars hold (8 bits), or null. */
  keyboardCode: number | null = null;

  readonly sent = new Emitter<SentChar>();
  /** A received character reached the typing unit (the codebars are set). */
  readonly received = new Emitter<TypingCycle>();
  /** The typing unit acted: printed, spaced, or did a function. */
  readonly acted = new Emitter<TypingCycle>();
  readonly bell = new Emitter<{ t: Time }>();
  readonly changed = new Emitter<void>();
  /** Every character through the typing unit, newest last (kept to 2000). */
  readonly cycles: TypingCycle[] = [];
  /** Tapes torn off the punch, oldest first. */
  readonly tapes: PaperTape[] = [];
  /** Characters sent and printed, for readouts. */
  sentCount = 0;
  printedCount = 0;

  private _mode: Model33Mode = 'line';
  private _duplex: Duplex;
  private _parity: 'even' | 'mark';
  private _lever: ReaderLever = 'stop';
  private _answerBack: string;
  private breakHeld = false;
  private repeatHeld = false;
  private lastKey: { id: string; byte: number; label: string } | null = null;
  private readonly sources: { from: SendSource; label: string }[] = [];
  private current: { from: SendSource; label: string } | null = null;
  private drumLeft = 0;
  private drumTimer: EventHandle | null = null;
  /** 'host' reader control: the host has let the reader send its next row (used up as a character starts on the line). */
  private readerLet = false;
  /** 'host' reader control: a row sensed and held under the pins until the host lets it go. */
  private readerHeld: { code: number; label: string } | null = null;
  private readonly timers = new Set<EventHandle>();
  private readonly offs: (() => void)[] = [];

  constructor(
    readonly sim: Sim,
    opts: Model33Options = {},
  ) {
    this.name = opts.name ?? 'Model 33';
    this.set = opts.set ?? 'ASR';
    this.ascii = opts.ascii ?? 1963;
    this._duplex = opts.duplex ?? 'full';
    this._parity = opts.parity ?? 'even';
    this._answerBack = opts.answerBack ?? '';
    this.readerControl = opts.readerControl ?? 'manual';
    this.punchControl = opts.punchControl ?? 'manual';
    this.line = opts.line ?? new TerminalLine(sim, MODEL33_LINE, this.name);
    this.port = this.line.port;
    this.keyboard = createKeyboard(sim, model33Layout(this.ascii), { travel: ms(18) });
    this.carriage = createCarriage(sim, model33Carriage(opts.columns ?? 72, opts.endOfLineBell ?? false));
    this.wheelTurn = new Motion(sim, 0);
    this.wheelLift = new Motion(sim, 0);
    this.hammer = new Motion(sim, 0);
    this.armature = new Motion(sim, 1);
    this.codebarSlide = new Motion(sim, 0);

    if (this.set === 'ASR') {
      this.punch = new TapePunch(sim, new PaperTape(8, 'tape 1'), { cycleUs: charTime(MODEL33_LINE) });
      this.punch.on = false;
      this.reader = new TapeReader(sim, { senseUs: 0, motionUs: ms(12) });
    } else {
      this.punch = null;
      this.reader = null;
    }

    // ---- the distributor: keyboard, reader and drum contacts in parallel, one brush --------------------
    this.distributorContact = boolSignal(sim, `${this.name}: distributor`, true);
    this.distributor = new SerialTx(sim, MODEL33_LINE, this.distributorContact);
    this.selectorInput = boolSignal(sim, `${this.name}: selector magnet`, true);
    this.selector = new SerialRx(sim, MODEL33_LINE, this.selectorInput);
    this.offs.push(this.distributorContact.on(() => this.route()));
    this.offs.push(this.line.toTerminal.on(() => this.route()));
    this.offs.push(this.selectorInput.on((c) => this.armature.go(c.value ? 1 : 0, ms(2.5), 'out')));

    this.offs.push(
      this.distributor.started.on(({ code, t }) => {
        this.current = this.sources.shift() ?? { from: 'keyboard', label: '' };
        this.distributorStart = t;
        this.distributorByte = code;
        this.sentCount++;
        const sc: SentChar = { byte: code, code: code & 0x7f, from: this.current.from, label: this.current.label, t, toLine: this._mode === 'line' };
        // a reader under program control: as a character starts into the host, the leave to feed the tape is used up (F-85: the control drops the relay)
        if (sc.toLine) this.readerLet = false;
        this.sent.emit(sc);
        this.changed.emit();
      }),
    );
    this.offs.push(
      this.distributor.sent.on(() => {
        const was = this.current;
        this.current = null;
        this.distributorStart = null;
        this.distributorByte = null;
        if (was?.from === 'keyboard' || was?.from === 'repeat') {
          // near the end of the distributor cycle the universal lever comes down and the contacts open
          if (!this.repeatHeld) this.keyboardCode = null;
        }
        if (was?.from === 'answer-back') {
          this.drumLeft = Math.max(0, this.drumLeft - 1);
          if (this.drumLeft === 0) this.changed.emit();
        }
        // the tape feeds one row in the stop units of every character it sends, even the last before a stop
        if (was?.from === 'reader' && this.reader?.running) this.reader.ready();
        // REPT held with a character key: the universal lever is not latched, and the character goes again
        if (this.repeatHeld && this.lastKey && this.keyboard.isDown(this.lastKey.id) && this.distributor.idle && this.canSendKeys()) {
          this.sendFrom('repeat', this.lastKey.byte, `REPT ${this.lastKey.label}`);
        }
        this.changed.emit();
      }),
    );

    // ---- the keyboard ----------------------------------------------------------------------------------
    this.keyboard.lock = (key) => this.lockReason(key);
    this.offs.push(this.keyboard.pressed.on((e) => this.keyDown(e.key, e.shifts)));
    this.offs.push(
      this.keyboard.released.on((e) => {
        if (e.key.fn === 'repeat') this.setRepeat(false);
        else if (e.key.fn === 'break') this.setBreak(false);
      }),
    );

    // ---- the selector, and the typing unit ---------------------------------------------------------------
    const u = unitTime(MODEL33_LINE);
    let ownNow = false;
    this.offs.push(
      this.selector.sampled.on((s) => {
        if (s.kind === 'start') {
          if (s.v) return; // a glitch, not a start: the selector clutch latches again
          this.selectorStart = s.t - u * this.selector.sampleAt;
          this.blocking.fill(false); // the stripper bail strips the levers set last time
          // our own character, round the local loop (LOCAL or half duplex): its start unit began as our distributor's did
          const looped = this._mode === 'local' || (this._mode === 'line' && this._duplex === 'half');
          ownNow = looped && this.distributorStart !== null && Math.abs(this.distributorStart - this.selectorStart) < 1;
        } else if (s.kind === 'data') this.blocking[s.index] = s.v;
      }),
    );
    this.offs.push(this.selector.received.on((r) => this.select(r.code, r.t, r.framingError, ownNow)));

    // ---- the reader ----------------------------------------------------------------------------------------
    if (this.reader) {
      this.offs.push(
        this.reader.stoppedE.on(() => {
          this.readerHeld = null;
          this.changed.emit();
        }),
      );
      this.offs.push(this.reader.tapeOut.on(() => this.changed.emit()));
      // under program control the host lets each row go
      if (this.readerControl === 'host') this.offs.push(this.line.readerAdvanced.on(() => this.readerAdvance()));
    }
    this.route();
  }

  // ---- switches ---------------------------------------------------------------------------------------------

  get mode(): Model33Mode {
    return this._mode;
  }

  /** The line switch: LINE, OFF, LOCAL. */
  setMode(m: Model33Mode): void {
    if (m === this._mode) return;
    this._mode = m;
    this.line.terminalOnLine = m === 'line';
    if (m === 'off') {
      this.stopReader();
      this.keyboard.releaseAll('hand');
    }
    this.route();
    this.changed.emit();
  }

  get duplex(): Duplex {
    return this._duplex;
  }

  /** Full duplex: only what comes back prints. Half duplex: what you type prints as it goes (local copy). */
  setDuplex(d: Duplex): void {
    if (d === this._duplex) return;
    this._duplex = d;
    this.route();
    this.changed.emit();
  }

  get parity(): 'even' | 'mark' {
    return this._parity;
  }

  setParity(p: 'even' | 'mark'): void {
    this._parity = p;
    this.changed.emit();
  }

  get answerBack(): string {
    return this._answerBack;
  }

  /** Code the drum (breaking off tines): up to 19 characters. */
  setAnswerBack(text: string): void {
    this._answerBack = text;
    this.changed.emit();
  }

  /** The motor runs on LINE and LOCAL. */
  get motorOn(): boolean {
    return this._mode !== 'off';
  }

  /** Characters on the way out, or the reader or drum busy: the keys are locked. */
  get sending(): boolean {
    return !this.distributor.idle || this.drumLeft > 0 || this.readerSending;
  }

  /** Can a person type a key now (motor on, distributor at rest, reader and drum quiet)? */
  get canType(): boolean {
    return this.motorOn && this.distributor.idle && this.drumLeft === 0 && !this.readerSending;
  }

  /** The reader is running and not holding a row for the host (a reader under program control waits between rows). */
  private get readerSending(): boolean {
    return !!this.reader?.running && this.readerHeld === null;
  }

  // ---- the keys that send no code: BREAK and REPT ---------------------------------------------------------

  /** BREAK: opens the line (spacing) for as long as it is held (574-121-100TC §5.15). Presses the keyboard's BREAK key. */
  breakKey(down: boolean): void {
    if (!this.pressKeyFor('break', down)) this.setBreak(down);
  }

  get breakDown(): boolean {
    return this.breakHeld;
  }

  /** REPT: held with a character key, the character goes again every distributor cycle (§5.16). Presses the keyboard's REPT key. */
  repeatKey(down: boolean): void {
    if (!this.pressKeyFor('repeat', down)) this.setRepeat(down);
  }

  get repeatDown(): boolean {
    return this.repeatHeld;
  }

  /** Press or release the keyboard's key for a function; false if the layout has no such key. */
  private pressKeyFor(fn: 'break' | 'repeat', down: boolean): boolean {
    const key = this.keyboard.defs.find((k) => k.fn === fn);
    if (!key) return false;
    this.keyboard.press(key.id, down, 'hand');
    return true;
  }

  private setBreak(down: boolean): void {
    if (down === this.breakHeld) return;
    this.breakHeld = down;
    this.route();
    this.changed.emit();
  }

  private setRepeat(down: boolean): void {
    if (down === this.repeatHeld) return;
    this.repeatHeld = down;
    if (down && this.lastKey && this.keyboard.isDown(this.lastKey.id) && this.canType) this.sendFrom('repeat', this.lastKey.byte, `REPT ${this.lastKey.label}`);
    if (!down && this.distributor.idle) this.keyboardCode = null;
    this.changed.emit();
  }

  /** HERE IS (or a received WRU): the answer-back drum turns once and sends its message. */
  hereIs(): boolean {
    return this.tripDrum();
  }

  /** The drum's 19 characters as bytes (blank rows are NUL). */
  drumBytes(): number[] {
    const out: number[] = [];
    const text = Array.from(this._answerBack.replace(/\n/g, '\r\n').toUpperCase());
    for (let i = 0; i < DRUM_ROWS - 1; i++) {
      const ch = text[i];
      const c = ch === undefined ? null : ch.charCodeAt(0) < 0x80 ? ch.charCodeAt(0) : null;
      out.push(c === null ? 0x00 : this.withParity(c));
    }
    return out;
  }

  get drumTurning(): boolean {
    return this.drumLeft > 0;
  }

  // ---- the tape punch (ASR) -------------------------------------------------------------------------------

  /** The punch's ON and OFF buttons. */
  setPunch(on: boolean): void {
    if (!this.punch || this.punch.on === on) return;
    this.punch.on = on;
    this.changed.emit();
  }

  get punchOn(): boolean {
    return !!this.punch?.on;
  }

  /** B.SP.: back the tape up one row, so the next row punched lands on it (punch RUB OUT over a mistake). */
  punchBackspace(): void {
    this.punch?.backspace();
    this.changed.emit();
  }

  /** The tape in the punch. */
  get tape(): PaperTape | null {
    return this.punch?.tape ?? null;
  }

  /** REL. and tear: pull the punched tape out and tear it off. A fresh tape goes in. Returns the torn tape (null if nothing was punched). */
  tearOffTape(): PaperTape | null {
    if (!this.punch) return null;
    const old = this.punch.tape;
    if (!old.length) return null;
    this.tapes.push(old);
    this.punch.load(new PaperTape(8, `tape ${this.tapes.length + 1}`));
    this.changed.emit();
    return old;
  }

  // ---- the tape reader (ASR) ------------------------------------------------------------------------------

  get readerLever(): ReaderLever {
    return this._lever;
  }

  /** Put a tape in the reader (with the lever at FREE, as the operator would). */
  loadReader(tape: PaperTape, at = 0): boolean {
    if (!this.reader) return false;
    this.readerHeld = null;
    this.reader.load(tape, at);
    if (this._lever === 'start' || this._lever === 'auto') this._lever = 'stop';
    this.changed.emit();
    return true;
  }

  /** The reader's control lever: START reads at the line's full speed; STOP holds; FREE lets the tape be pulled; AUTO waits for X-ON. */
  setReaderLever(l: ReaderLever): void {
    if (!this.reader) return;
    if (l === 'auto' && this.readerControl !== 'auto') return;
    this._lever = l;
    if (l === 'start') this.startReader();
    else if (l === 'stop' || l === 'free') this.stopReader();
    this.changed.emit();
  }

  get readerRunning(): boolean {
    return !!this.reader?.running;
  }

  /** A reader under program control ('host'): at START with a row under the pins, waiting for the host to let it go. */
  get readerHolding(): boolean {
    return this.readerHeld !== null;
  }

  // ---- the paper ----------------------------------------------------------------------------------------

  /** The roll as text, line by line (a later strike in a place shows over an earlier one). */
  paperText(): string {
    return this.carriage.text();
  }

  /** Every character struck on the roll, in order. */
  printedChars(): string {
    return this.carriage.strikes.map((s) => s.ch).join('');
  }

  // ---- for the Inside card ---------------------------------------------------------------------------------

  state(): Record<string, string | number | boolean> {
    const last = this.cycles[this.cycles.length - 1];
    const s: Record<string, string | number | boolean> = {
      set: this.set === 'ASR' ? 'ASR (automatic send-receive)' : 'KSR (keyboard send-receive)',
      'line switch': this._mode.toUpperCase(),
      duplex: this._duplex === 'full' ? 'full: prints what comes back' : 'half: local copy',
      line: '110 baud: 11 units, 10 characters a second',
      'keyboard parity': this._parity === 'even' ? 'even' : 'eighth unit always marking',
      'last received': last ? `${model33Name(last.code, this.ascii)} (${bits8(last.byte)})` : '—',
      'head at column': this.carriage.column + 1,
      'paper line': this.carriage.line + 1,
      'characters sent': this.sentCount,
      'characters printed': this.printedCount,
    };
    if (this.punch) s.punch = this.punch.on ? 'ON' : 'OFF';
    if (this.reader) s.reader = `${this._lever.toUpperCase()}${this.reader.running ? (this.readerHeld ? `, holding row ${this.reader.position + 1} for the computer` : ', reading') : ''}`;
    if (this.readerControl === 'host') s['reader control'] = 'the computer lets each row go';
    return s;
  }

  dispose(): void {
    for (const off of this.offs) off();
    for (const h of this.timers) this.sim.cancel(h);
    this.sim.cancel(this.drumTimer);
    this.keyboard.dispose();
    this.carriage.dispose();
    this.punch?.dispose();
    this.reader?.dispose();
    this.sent.clear();
    this.received.clear();
    this.acted.clear();
    this.bell.clear();
    this.changed.clear();
  }

  // ---- internals --------------------------------------------------------------------------------------------

  private withParity(code: number): number {
    return this._parity === 'even' ? withAsciiParity(code & 0x7f, 'even') : (code & 0x7f) | 0x80;
  }

  /** Who sends on the line, and what the selector sees, for the switch and duplex settings. */
  private route(): void {
    const send = this.distributorContact.value && !this.breakHeld;
    this.line.toHost.set(this._mode === 'line' ? send : true);
    let sel: boolean;
    if (this._mode === 'off') sel = true;
    else if (this._mode === 'local') sel = send;
    else if (this._duplex === 'half') sel = send && this.line.toTerminal.value;
    else sel = this.line.toTerminal.value;
    this.selectorInput.set(sel);
  }

  private canSendKeys(): boolean {
    return this.motorOn && this.drumLeft === 0 && !this.readerSending;
  }

  /** The code a key sends with the shift keys held, or null if the keyboard blocks it. */
  codeFor(key: KeyDef, shifts: ShiftKind[]): number | null {
    let code: number;
    if (key.kind === 'space') code = 0x20;
    else if (key.fn === 'escape') code = this.ascii === 1963 ? 0x7d : 0x1b; // ALT MODE
    else if (key.code !== undefined) code = key.code;
    else return null;
    if (key.kind === 'char' && shifts.includes('shift')) code ^= 0x10; // SHIFT inverts the fifth unit
    if (shifts.includes('ctrl')) {
      if (code & 0x20) return null; // CTRL blocks every key whose sixth unit marks
      code &= ~0x40; // and makes the seventh spacing
    }
    return code & 0x7f;
  }

  private lockReason(key: KeyDef): string | null {
    // the shift keys, and BREAK and REPT, are not on the codebars: nothing locks them
    if (key.kind === 'shift' || key.fn === 'break' || key.fn === 'repeat') return null;
    if (!this.motorOn) return 'the motor is off (line switch at OFF)';
    if (this.readerSending) return 'locked: the tape reader is sending';
    if (this.drumLeft > 0) return 'locked: the answer-back drum is sending';
    if (!this.distributor.idle) return 'locked: the last character is still going out (10 a second)';
    if (key.fn !== 'here-is' && this.codeFor(key, this.keyboard.shifts()) === null) return 'CTRL blocks this key';
    return null;
  }

  private keyDown(key: KeyDef, shifts: ShiftKind[]): void {
    if (key.kind === 'shift') return;
    if (key.fn === 'repeat') return this.setRepeat(true);
    if (key.fn === 'break') return this.setBreak(true);
    if (key.fn === 'here-is') {
      this.tripDrum();
      return;
    }
    const code = this.codeFor(key, shifts);
    if (code === null) return;
    const byte = this.withParity(code);
    const label = keyLabel(key, shifts, code);
    this.lastKey = { id: key.id, byte, label };
    this.keyboardCode = byte;
    this.sendFrom('keyboard', byte, label);
  }

  private sendFrom(from: SendSource, byte: number, label: string): void {
    this.sources.push({ from, label });
    this.distributor.send(byte & 0xff);
  }

  private tripDrum(): boolean {
    if (!this.motorOn || this.drumLeft > 0 || !this.distributor.idle || this.readerSending) return false;
    const bytes = this.drumBytes();
    this.drumLeft = bytes.length;
    // the first row keeps the line marking for one turn (its suppression tine), then the message goes
    this.drumTimer = this.sim.after(
      charTime(MODEL33_LINE),
      () => {
        this.drumTimer = null;
        bytes.forEach((b, i) => this.sendFrom('answer-back', b, `answer-back ${i + 1}`));
      },
      'the answer-back drum turns',
    );
    this.changed.emit();
    return true;
  }

  /** Stop the reader: a character already going out finishes, and the tape feeds past it, as the real reader's feed comes in the stop units. */
  private stopReader(): void {
    if (this.readerHeld) {
      // a row held for the host has not gone: the reader stops on it (and sends it first when it starts again)
      this.readerHeld = null;
      this.reader?.stop();
      return;
    }
    this.reader?.stopAfterCurrent();
  }

  private startReader(): void {
    const r = this.reader;
    if (!r || !r.tape || r.running || !this.motorOn) return;
    if (r.position >= r.tape.length) return;
    r.start((code) => this.readerRow(code, `tape row ${r.position + 1}`));
    this.changed.emit();
  }

  /** The reader's pins have sensed a row: send it, or (under program control, without the host's leave) hold it. */
  private readerRow(code: number, label: string): void {
    if (this.readerControl === 'host' && !this.readerLet) {
      this.readerHeld = { code, label };
      this.changed.emit();
      return;
    }
    this.readerLet = false;
    this.sendFrom('reader', code, label);
  }

  /** The host lets the reader go on (`port.readerAdvance()`): the row held goes now, or the next one sensed will. */
  private readerAdvance(): void {
    const held = this.readerHeld;
    if (!held) {
      this.readerLet = true;
      return;
    }
    this.readerHeld = null;
    this.sendFrom('reader', held.code, held.label);
    this.changed.emit();
  }

  /** The stop unit is in: the codebar clutch trips, and early in its cycle the function clutch. */
  private select(byte: number, t: Time, framingError: boolean, own: boolean): void {
    if (!this.motorOn) return; // the clutches don't turn with the motor off
    const T = MODEL33_TIMES;
    const code = byte & 0x7f;
    const slot = typewheelSlot(code);
    const cycle: TypingCycle = {
      byte: byte & 0xff,
      code,
      start: this.selectorStart ?? t,
      codebars: t,
      fn: t + T.functionTrip,
      strike: t + T.functionTrip + T.strike,
      slot,
      action: model33Action(code, this.ascii),
      own,
      framingError,
    };
    this.codebarCode = cycle.byte;
    this.codebarSlide.go(1, T.codebarSlide, 'out');
    this.later(T.clutchCycle - T.codebarSlide, () => this.codebarSlide.go(0, T.codebarSlide, 'in'), 'the codebars reset');
    this.cycles.push(cycle);
    if (this.cycles.length > 2000) this.cycles.splice(0, this.cycles.length - 2000);
    this.received.emit(cycle);
    this.later(T.functionTrip, () => this.functionCycle(cycle), 'the function clutch trips');
  }

  private functionCycle(cycle: TypingCycle): void {
    const T = MODEL33_TIMES;
    // the punch's pins are set from the codebar extensions and driven by the function rocker shaft
    if (this.punch?.on) this.punch.punch(cycle.byte);
    // the typewheel is turned and lifted for every code; for functions the hammer is then held back
    this.wheelTurn.go(typewheelTurn(cycle.slot), T.position, 'inOut');
    this.wheelLift.go(cycle.slot.tier, T.position, 'inOut');
    this.later(T.strike, () => this.act(cycle), 'the hammer strikes');
    this.later(
      T.returnAt,
      () => {
        this.wheelTurn.go(0, T.returnTime, 'inOut');
        this.wheelLift.go(0, T.returnTime, 'inOut');
      },
      'the typewheel goes home',
    );
  }

  private act(cycle: TypingCycle): void {
    const car = this.carriage;
    const a = cycle.action;
    const returning = car.x.moving && car.x.target < car.x.at();
    cycle.column = Math.round(car.x.at());
    cycle.line = car.line;
    cycle.printed = '';
    switch (a.kind) {
      case 'print': {
        const hit = MODEL33_TIMES.hammer;
        this.hammer.go(1, hit, 'in');
        this.later(hit, () => this.hammer.go(0, hit * 3, 'out'), 'the hammer falls back');
        // while the carriage is still coming back the spacing pawls are out: it prints where it is and does not space
        if (returning) car.print(a.ch!);
        else car.strike(a.ch!);
        cycle.printed = a.ch!;
        this.printedCount++;
        break;
      }
      case 'space':
        if (!returning) car.space();
        break;
      case 'cr':
        car.carriageReturn();
        break;
      case 'lf':
        car.lineFeed(1);
        break;
      case 'bell':
        this.bell.emit({ t: this.sim.now });
        break;
      case 'wru':
        // the drum is blocked while our own distributor turns (§4.125–4.127): only the far end's WRU trips it
        if (!cycle.own) {
          if (this.readerControl === 'auto') this.stopReader();
          this.tripDrum();
        }
        break;
      case 'reader-on':
        if (this.readerControl === 'auto' && this._lever === 'auto') this.startReader();
        break;
      case 'reader-off':
        if (this.readerControl === 'auto' && this._lever !== 'free') this.stopReader();
        break;
      case 'punch-on':
        if (this.punchControl === 'auto') this.setPunch(true);
        break;
      case 'punch-off':
        if (this.punchControl === 'auto') this.setPunch(false);
        break;
      case 'none':
        break;
    }
    this.acted.emit(cycle);
    this.changed.emit();
  }

  private later(dt: Time, fn: () => void, label: string): void {
    const h = this.sim.after(
      dt,
      () => {
        this.timers.delete(h);
        fn();
      },
      label,
    );
    this.timers.add(h);
  }
}

/** The eight units as people wrote them, b8 first: '1 1000001'. */
export function bits8(byte: number): string {
  const b = (byte & 0xff).toString(2).padStart(8, '0');
  return `${b[0]} ${b.slice(1)}`;
}

/** A key as a person pressed it: 'A', 'SHIFT 1', 'CTRL G', 'RETURN', 'SPACE', 'ALT MODE'. */
export function keyLabel(key: KeyDef, shifts: ShiftKind[], code?: number): string {
  const name = key.kind === 'space' ? 'SPACE' : key.fn === 'escape' ? (code === 0x1b ? 'ESC' : 'ALT MODE') : key.label;
  const mods = [shifts.includes('ctrl') ? 'CTRL' : '', shifts.includes('shift') && key.kind === 'char' ? 'SHIFT' : ''].filter(Boolean);
  return [...mods, name].join(' ');
}

export function createModel33(sim: Sim, opts?: Model33Options): Model33 {
  return new Model33(sim, opts);
}
