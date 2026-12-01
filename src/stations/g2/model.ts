/**
 * G2 · the PDP-1 (1959–1960), one person at the console. The real machine,
 * instruction by instruction (src/systems/cpu/machines/pdp1.ts), running the
 * bench's two programs (programs.ts):
 *
 *  - the typewriter program: keys on the console typewriter interrupt the
 *    machine; it files each code and draws the whole text, dot by dot, on the
 *    Type 30 over and over. What you type is on the scope at once.
 *  - the orbit program: a star with inverse-square gravity and a rocket
 *    steered from control box 1, one step of the motion per frame.
 *
 * The frame rate is whatever the program reaches on the machine: every
 * instruction takes its real time, every point the Type 30's 50 µs.
 *
 * A side station: it shows the message (you type it, the scope draws it),
 * it does not carry it.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step, Unit } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { ms, sec, type Time } from '../../core/time';
import { CrtFace } from '../../parts/crt/model';
import { createKeyboard, type Keyboard } from '../../parts/keyboard';
import { CpuRunner } from '../../systems/cpu/runner';
import { assemblePdp1, type AsmResult } from '../../systems/cpu/machines/pdp1-asm';
import { Pdp1, onesValue } from '../../systems/cpu/machines/pdp1';
import { trimWire } from '../../systems/cpu/trace';
import { CONCISE_CTL, conciseChar, conciseFor } from './font';
import { orbitSource, typewriterSource } from './programs';
import { sorobanLayout } from './typewriter';

export type ProgramName = 'typewriter' | 'orbit';
export type Control = 'left' | 'right' | 'thrust' | 'button';

/** The Type 30's 9¼-inch raster on a 16-inch tube, as a fraction of the crt part's face units. */
export const RASTER = 0.628;
/** The photoelectric reader in read-in mode: 400 lines a second, six lines a word (a deposit and a word). */
export const READER_LINES_PER_SEC = 400;
/** A typist's pace for the auto-typist (assumed): a key every 180 ms. */
export const TYPIST_KEY_US = ms(180);

export interface FrameStats {
  frames: number;
  /** Frames a second over the last second of sim time. */
  fps: number;
  /** Points plotted in the last frame. */
  pointsPerFrame: number;
  /** Time the last frame took. */
  frameUs: Time;
}

export interface OrbitStats {
  /** Turns round the star since the rocket last started (signed: + anticlockwise). */
  swept: number;
  /** Best |swept| reached in one flight. */
  best: number;
  crashes: number;
  lost: number;
  starts: number;
  x: number;
  y: number;
  speed: number;
}

export type Detail = 'full' | 'quiet';

export interface G2Model extends StationModel {
  readonly pdp1: Pdp1;
  readonly runner: CpuRunner<Pdp1>;
  readonly face: CrtFace;
  readonly keyboard: Keyboard;
  readonly changed: Emitter<void>;
  program: ProgramName | null;
  /** Reading a tape in: which and until when. */
  loading: { program: ProgramName; from: Time; until: Time; words: number } | null;
  readonly asm: Record<ProgramName, AsmResult>;
  /** The source of each program (the Code lens can change it and read it in again). */
  readonly sources: Record<ProgramName, string>;
  /** What the typewriter has printed on its paper (it prints every key struck). */
  readonly paper: string;
  /** The text in the typewriter program's buffer, as it draws it on the scope. */
  screenText(): string;
  readonly frame: FrameStats;
  readonly orbit: OrbitStats;
  /** Key struck → the end of the first frame that drew it, for each character so far (µs). */
  readonly latencies: Time[];
  /** Control boxes: [box][left, right, thrust, button]. */
  readonly boxes: boolean[][];
  setControl(box: 0 | 1, c: Control, on: boolean): void;
  /** Read a program in from its tape (timed at the reader's speed), or at once. */
  readIn(p: ProgramName, opts?: { atOnce?: boolean; source?: string }): AsmResult;
  /** The auto-typist: type text on the typewriter at a typist's pace (the shift key for capitals). */
  typeText(text: string): void;
  /** Characters the auto-typist still has to type. */
  readonly typing: number;
  detail: Detail;
  setDetail(d: Detail): void;
  /** A fast clock (the view sets it while nobody can follow single instructions): the PDP-1 runs ahead of the clock between events. */
  readonly fast: boolean;
  /**
   * Fast: the PDP-1 runs up to 2 ms ahead of the clock between events, every
   * point and typed character still at its own time, so a fast clock costs a
   * few events a frame instead of one an instruction. Off (the default): one
   * event per instruction, so a control box worked between events (a test's
   * setControl) is seen by the very next instruction.
   */
  setFast(on: boolean): void;
}

/** How far the PDP-1 runs ahead of the clock when fast. */
export const G2_AHEAD_US: Time = ms(2);

const DOES: Record<Step, Doer> = {
  write: 'none', // written in the Reading
  encode: 'machine', // the typewriter's switches turn each key into its six-bit code
  send: 'none',
  carry: 'none',
  route: 'none',
  hold: 'machine', // the text in core, one word a character
  deliver: 'none',
  decode: 'machine', // the program draws each code from its table of dots
  understand: 'person', // you, reading the scope
  reply: 'none',
};

/** Text into the typewriter's concise codes, with Upper Case and Lower Case codes where the case changes. */
export function encodeConcise(text: string): Unit[] {
  const out: Unit[] = [];
  let upper = false;
  for (const ch of Array.from(text)) {
    const k = conciseFor(ch);
    if (!k) continue;
    const needs: boolean = k.code === 0 || k.code === CONCISE_CTL.carriageReturn ? upper : k.upper;
    if (needs !== upper) {
      const c = needs ? CONCISE_CTL.upperCase : CONCISE_CTL.lowerCase;
      out.push({ char: '', code: c.toString(8).padStart(2, '0'), bits: bits6(c), kind: 'shift' });
      upper = needs;
    }
    out.push({ char: ch, code: k.code.toString(8).padStart(2, '0'), bits: bits6(k.code), kind: k.code === CONCISE_CTL.carriageReturn ? 'control' : 'char' });
  }
  return out;
}

export function decodeConcise(units: Unit[]): string {
  let upper = false;
  let out = '';
  for (const u of units) {
    const c = parseInt(u.code, 8);
    if (c === CONCISE_CTL.upperCase) upper = true;
    else if (c === CONCISE_CTL.lowerCase) upper = false;
    else if (c === CONCISE_CTL.carriageReturn) out += '\n';
    else out += conciseChar(c, upper);
  }
  return out;
}

function bits6(c: number): number[] {
  return Array.from({ length: 6 }, (_, i) => (c >> (5 - i)) & 1);
}

/** The text a message becomes on this typewriter (characters it has no key for are left out). */
export function typeable(text: string): string {
  return decodeConcise(encodeConcise(text));
}

export function createG2(ctx: ModelContext): G2Model {
  const { sim, wire, paper } = ctx;
  sim.calendar = { year: 1962, month: 2, day: 9 };
  sim.clockStart = 23;
  const changed = new Emitter<void>();
  const face = new CrtFace(sim, { mode: 'points', persistenceUs: ms(90), maxPoints: 2400 });
  const boxes = [
    [false, false, false, false],
    [false, false, false, false],
  ];
  // the control word iot 11 reads: box 1 in bits 0–3, box 2 in bits 14–17 (Spacewar!'s reading)
  const controlWord = () => {
    let w = 0;
    boxes[0].forEach((on, i) => on && (w |= 1 << (17 - i)));
    boxes[1].forEach((on, i) => on && (w |= 1 << (3 - i)));
    return w;
  };

  // --- the Wire lens: the typewriter's codes, flag 1, the beam's deflection, the box --------------------
  wire.span = ms(20);
  const tKeys = wire.track({ id: 'keys', label: 'Typewriter → computer', kind: 'digital', high: 'key', low: '' });
  const tFlag = wire.track({ id: 'flag1', label: 'Program flag 1 (a key waiting)', kind: 'digital', high: 'set', low: '' });
  const tX = wire.track({ id: 'x', label: 'Type 30: X deflection', kind: 'analog', min: -512, max: 512, unit: 'points', color: '#7ee081' });
  const tY = wire.track({ id: 'y', label: 'Type 30: Y deflection', kind: 'analog', min: -512, max: 512, unit: 'points', color: '#6fd3ff' });
  const tBox = wire.track({ id: 'box', label: 'Control box 1 (iot 11)', kind: 'analog', min: 0, max: 15, unit: 'switches' });
  for (const t of [tKeys, tFlag, tX, tY, tBox]) t.push(0, 0);

  const pdp1 = new Pdp1(sim, {
    display: (x, y, b) => {
      face.plot((x / 511) * RASTER, (y / 511) * RASTER, b);
      tX.push(x);
      tY.push(y);
      pointsSinceTrim++;
    },
    controls: () => controlWord(),
  });
  let pointsSinceTrim = 0;
  // lean: no record is built for an instruction nobody reads (no Paper row, no listener)
  const runner = new CpuRunner(sim, pdp1, { paper, rowsPerSheet: 2500, lean: true });
  runner.trace = false;

  // --- the typewriter: the keyboard part with the Soroban's FIO-DEC layout --------------------------------
  const keyboard = createKeyboard(sim, sorobanLayout());
  let paperText = '';
  let shiftDown = false;
  /** Characters struck and not yet seen drawn: the time of each strike. */
  const strikes: Time[] = [];
  const latencies: Time[] = [];
  const strike = (code: number, ch: string) => {
    pdp1.strike(code);
    tKeys.push(1);
    tKeys.push(0, sim.now + 2000);
    tKeys.mark(sim.now, sim.now + 2000, `${code.toString(8).padStart(2, '0')}${ch ? ' ' + ch : ''}`, 1);
    tFlag.push(1);
    if (ch && model.program === 'typewriter') strikes.push(sim.now);
    changed.emit();
  };
  keyboard.pressed.on(({ key }) => {
    if (key.kind === 'shift') {
      shiftDown = true;
      strike(CONCISE_CTL.upperCase, '');
      return;
    }
    const code = key.code ?? 0;
    if (key.fn === 'backspace') {
      if (paperText && !paperText.endsWith('\n')) paperText = paperText.slice(0, -1);
      strike(code, '');
      return;
    }
    if (key.fn === 'return') {
      paperText += '\n';
      strike(code, '\n');
      return;
    }
    if (key.fn === 'tab') {
      paperText += ' ';
      strike(code, ' ');
      return;
    }
    const ch = key.kind === 'space' ? ' ' : shiftDown ? (key.alt ?? key.char ?? '') : (key.char ?? '');
    paperText += ch;
    strike(code, ch);
  });
  keyboard.released.on(({ key }) => {
    if (key.kind !== 'shift') return;
    if (keyboard.held().some((k) => k.kind === 'shift')) return;
    shiftDown = false;
    strike(CONCISE_CTL.lowerCase, '');
  });

  // --- programs ------------------------------------------------------------------------------------------
  const sources: Record<ProgramName, string> = { typewriter: typewriterSource(), orbit: orbitSource() };
  const asm: Record<ProgramName, AsmResult> = { typewriter: assemblePdp1(sources.typewriter), orbit: assemblePdp1(sources.orbit) };
  let loadEvent: ReturnType<typeof sim.after> | null = null;
  const sym = (n: string): number | null => {
    if (!model.program) return null;
    const a = asm[model.program].symbols.get(n);
    return a === undefined ? null : a;
  };
  const word = (n: string): number => {
    const a = sym(n);
    return a === null ? 0 : onesValue(pdp1.core.read(a));
  };

  const frame: FrameStats = { frames: 0, fps: 0, pointsPerFrame: 0, frameUs: 0 };
  const frameTimes: Time[] = [];
  let lastFrameAt: Time | null = null;
  let lastPoints = 0;
  const orbit: OrbitStats = { swept: 0, best: 0, crashes: 0, lost: 0, starts: 0, x: 0, y: 0, speed: 0 };
  let lastAngle: number | null = null;
  let lastStarts = -1;

  const onFrame = () => {
    // the frame ends as the program counts it (idx frm): the machine's own time, which is ahead of the clock when fast
    const now = pdp1.execTime;
    const startedAt = lastFrameAt;
    frame.frames++;
    frame.pointsPerFrame = pdp1.points - lastPoints;
    lastPoints = pdp1.points;
    if (lastFrameAt !== null) frame.frameUs = now - lastFrameAt;
    lastFrameAt = now;
    frameTimes.push(now);
    while (frameTimes.length && frameTimes[0] < now - sec(1)) frameTimes.shift();
    const span = frameTimes.length > 1 ? frameTimes[frameTimes.length - 1] - frameTimes[0] : 0;
    frame.fps = span > 0 ? ((frameTimes.length - 1) * 1e6) / span : 0;
    if (model.program === 'typewriter') {
      // a character struck (and filed by the break, microseconds later) before this frame began has been drawn by its end
      while (strikes.length && startedAt !== null && strikes[0] + 100 <= startedAt) latencies.push(now - strikes.shift()!);
    } else if (model.program === 'orbit') {
      const x = word('sx') / 256;
      const y = word('sy') / 256;
      const starts = word('nrs');
      if (starts !== lastStarts) {
        lastStarts = starts;
        orbit.swept = 0;
        lastAngle = null;
      }
      orbit.starts = starts;
      orbit.crashes = word('crs');
      orbit.lost = word('out');
      orbit.x = x;
      orbit.y = y;
      orbit.speed = Math.hypot(word('vx'), word('vy')) / 8192;
      const a = Math.atan2(y, x);
      if (lastAngle !== null) {
        let d = a - lastAngle;
        if (d > Math.PI) d -= 2 * Math.PI;
        if (d < -Math.PI) d += 2 * Math.PI;
        orbit.swept += d / (2 * Math.PI);
        orbit.best = Math.max(orbit.best, Math.abs(orbit.swept));
      }
      lastAngle = a;
    }
    tFlag.push(pdp1.flag(1) ? 1 : 0);
    tBox.push((controlWord() >> 14) & 15);
    if (pointsSinceTrim > 4000) {
      trimWire(wire, 20_000);
      pointsSinceTrim = 0;
    }
    changed.emit();
  };
  let frmAddr = -1;
  pdp1.core.changed.on((c) => {
    if (c.addr === frmAddr) onFrame();
  });

  const loadNow = (p: ProgramName, a: AsmResult) => {
    loadEvent = null;
    frmAddr = -1;
    strikes.length = 0;
    pdp1.core.clear('read in');
    for (const { addr, value } of a.image) pdp1.core.write(addr, value, 'read in');
    asm[p] = a;
    model.program = p;
    model.loading = null;
    frmAddr = a.symbols.get('frm') ?? -1;
    frame.frames = 0;
    frameTimes.length = 0;
    lastFrameAt = null;
    lastPoints = pdp1.points;
    lastStarts = -1;
    orbit.swept = 0;
    orbit.best = 0;
    lastAngle = null;
    pdp1.reset();
    pdp1.start(a.start ?? 0o200);
    runner.resetCount();
    runner.run();
    changed.emit();
  };

  // --- the auto-typist ------------------------------------------------------------------------------------
  const queue: string[] = [];
  let typingEvent: ReturnType<typeof sim.after> | null = null;
  const typeNext = () => {
    typingEvent = null;
    const ch = queue.shift();
    if (ch === undefined) return;
    const k = conciseFor(ch);
    const layout = keyboard.layout;
    const def = k ? layout.keys.find((d) => d.code === k.code && d.kind !== 'shift' && (k.code !== 0 || d.kind === 'space')) : undefined;
    if (k && def) {
      const wantUpper = k.code === 0 || k.code === CONCISE_CTL.carriageReturn ? shiftDown : k.upper;
      let t = sim.now;
      if (wantUpper && !shiftDown) {
        keyboard.press('shift', true, 'auto');
        t += ms(70);
      } else if (!wantUpper && shiftDown) {
        keyboard.press('shift', false, 'auto');
        t += ms(70);
      }
      keyboard.tapAt(t, def.id, ms(60), 'auto');
      // let the shift go as the key comes up after a capital, unless the next one is a capital too
      const next = queue[0];
      const nextUpper = next !== undefined && (conciseFor(next)?.upper ?? false);
      if (wantUpper && !nextUpper) sim.at(t + ms(65), () => keyboard.press('shift', false, 'auto'));
    }
    if (queue.length) typingEvent = sim.after(TYPIST_KEY_US, typeNext, 'the auto-typist');
    changed.emit();
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'FIO-DEC: the typewriter’s six-bit concise code',
    encode: encodeConcise,
    decode: decodeConcise,
  };

  const model: G2Model = {
    pdp1,
    runner,
    face,
    keyboard,
    changed,
    program: null,
    loading: null,
    asm,
    sources,
    get paper() {
      return paperText;
    },
    screenText() {
      if (model.program !== 'typewriter') return '';
      const buf = sym('buf');
      const tp = word('tp');
      if (buf === null || tp < buf) return '';
      let out = '';
      for (let a = buf; a < tp; a++) {
        const w = pdp1.core.read(a);
        if (w === CONCISE_CTL.carriageReturn) out += '\n';
        else out += conciseChar(w & 0o77, (w & 0o100) !== 0);
      }
      return out;
    },
    frame,
    orbit,
    latencies,
    boxes,
    setControl(box, c, on) {
      const i = ['left', 'right', 'thrust', 'button'].indexOf(c);
      if (boxes[box][i] === on) return;
      boxes[box][i] = on;
      tBox.push((controlWord() >> 14) & 15);
      if (on) tBox.mark(sim.now, sim.now + ms(2), c, 1);
      changed.emit();
    },
    readIn(p, opts = {}) {
      const src = opts.source ?? sources[p];
      sources[p] = src;
      const a = assemblePdp1(src);
      if (a.errors.length) return a;
      runner.abort();
      pdp1.stop('reading in');
      if (loadEvent) sim.cancel(loadEvent);
      face.clear();
      if (opts.atOnce) {
        loadNow(p, a);
        return a;
      }
      const t = (a.image.length * 6 * 1e6) / READER_LINES_PER_SEC;
      model.program = null;
      model.loading = { program: p, from: sim.now, until: sim.now + t, words: a.image.length };
      loadEvent = sim.after(t, () => loadNow(p, a), `read in the ${p} tape`);
      changed.emit();
      return a;
    },
    typeText(text) {
      for (const ch of Array.from(text)) queue.push(ch);
      if (!typingEvent) typeNext();
    },
    get typing() {
      return queue.length;
    },
    detail: 'quiet',
    setDetail(d) {
      model.detail = d;
      runner.trace = d === 'full';
    },
    get fast() {
      return runner.ahead > 0;
    },
    setFast(on) {
      runner.ahead = on ? G2_AHEAD_US : 0;
    },
    adapter,
    state() {
      return {
        program: model.loading ? `reading in the ${model.loading.program} tape` : (model.program ?? 'none'),
        running: runner.running,
        PC: pdp1.PC.toString(8).padStart(4, '0'),
        AC: pdp1.AC.toString(8).padStart(6, '0'),
        IO: pdp1.IO.toString(8).padStart(6, '0'),
        instructions: runner.count,
        frames: frame.frames,
        'frames a second': +frame.fps.toFixed(1),
        'points a frame': frame.pointsPerFrame,
        scope: model.program === 'typewriter' ? model.screenText() : '',
        'turns round the star': +orbit.swept.toFixed(2),
        crashes: orbit.crashes,
      };
    },
    dispose() {
      runner.dispose();
      keyboard.dispose();
      changed.clear();
    },
  };

  // the typewriter program is in core when you sit down
  const startWith = (ctx.params.program as ProgramName | undefined) ?? 'typewriter';
  model.readIn(startWith, { atOnce: true });
  return model;
}
