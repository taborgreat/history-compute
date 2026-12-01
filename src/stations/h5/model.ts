/**
 * H5 · Modems over the phone line (1962 onward), headless.
 *
 *   your VT05 ─ RS-232 (300 baud) ─ acoustic coupler (a Bell 103, originate) ═ handset ═ telephone line
 *        ═ the exchange (your dial pulses pick the number) ═ the computer centre's Bell 103 data set (answer)
 *        ─ the computer's port: the message program ─ the operator's Model 33 console prints what came
 *
 * You lift the handset and hear the dial tone; you dial the computer's
 * number (the carried dial: its pulses are counted at the exchange); the
 * exchange rings the computer's line and the data set there answers. After
 * two seconds of silence it whistles: its mark tone, 2225 Hz. You press the
 * handset into the coupler's rubber cups; the coupler's modem hears the
 * whistle and answers with its own tone, 1270 Hz; when each hears the other,
 * the carrier lamps light. Now every key you press goes out as start-stop
 * units (the carried framing: start, eight data units, stop, at 300 baud) and
 * the modem turns each unit into a tone, 1070 Hz for a space and 1270 Hz for
 * a mark. The computer's modem turns the tones back into units, its port
 * reads the characters, and the program echoes each one back (2025 and 2225
 * Hz), so what you see on your screen is what the computer got. The line
 * adds noise: hiss, clicks, moments when it drops out; noise really garbles
 * the tones, so it really garbles the characters.
 *
 * The line and both modems are the modem part (src/parts/modem), computed as
 * sound; the terminal is the terminal system's VT05; the console is the
 * carried Model 33; the dial is the carried dial (B3).
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { unitTime } from '../../core/serial';
import { boolSignal } from '../../core/signal';
import type { EventHandle } from '../../core/sim';
import { formatTimeOfDay, ms, sec, type Time } from '../../core/time';
import { createDial, DialPulseCounter, type RotaryDial } from '../../parts/dial';
import { BUSY_TONE, DIAL_TONE, LINE_NOISE, ModemLine, RINGBACK_TONE } from '../../parts/modem';
import { HookSwitch } from '../../parts/telephone/model';
import { Model33, TerminalLine } from '../../systems/terminal';
import { glassFormat, glassStrokesFor, GlassTerminal, GlassTypist } from '../../systems/terminal/glass';

export const BAUD = 300;
/** The computer centre's number (a made-up 555 number). */
export const COMPUTER_NUMBER = '5553100';
export const COMPUTER_NUMBER_SHOWN = '555-3100';
/** The exchange: dial tone after the receiver is lifted, and the time to set up a call after the last digit (assumed). */
export const DIAL_TONE_AFTER: Time = ms(400);
export const SWITCHING_TIME: Time = sec(2.5);
/** The data set answers on the first ring. */
export const RINGS_TO_ANSWER = 1;

export type HandsetPlace = 'cradle' | 'ear' | 'coupler';
export type CallStage = 'idle' | 'dial tone' | 'dialling' | 'switching' | 'ringing' | 'busy' | 'answered' | 'connected';
export type NoiseLevel = keyof typeof LINE_NOISE;

/** One character crossing, for the Paper lens and the wall. */
export interface Crossing {
  dir: 'out' | 'echo';
  /** What was sent (null: nothing was; the noise made it). */
  sent: number | null;
  /** What arrived. */
  got: number;
  framingError: boolean;
  /** The units the receiver read, in order (start, eight data, stop). */
  heard: boolean[];
  t: Time;
}

export interface H5Model extends StationModel {
  readonly line: ModemLine;
  readonly dial: RotaryDial;
  /** The telephone's switch hook (the telephone part's): up while the handset is off its cradle, closing the line's loop. */
  readonly hook: HookSwitch;
  readonly term: GlassTerminal;
  readonly typist: GlassTypist;
  readonly console: Model33;
  readonly homeLine: TerminalLine;
  readonly farLine: TerminalLine;
  readonly handset: HandsetPlace;
  readonly stage: CallStage;
  /** Digits counted at the exchange so far. */
  readonly dialled: string;
  readonly noise: NoiseLevel;
  setNoise(n: NoiseLevel): void;
  /** Pick the handset up (from the cradle) or take it out of the coupler to your ear. */
  liftHandset(): void;
  /** Put the handset into the coupler's cups. */
  couple(): void;
  /** Put the handset back on its cradle: the call ends. */
  hangUp(): void;
  dialDigit(d: number): void;
  /** Dial the computer's number at a person's pace. */
  dialNumber(): void;
  /** Messages the computer has stored. */
  readonly messages: string[];
  /** Every character that crossed, either way. */
  readonly crossings: Crossing[];
  readonly changed: Emitter<void>;
  stats(): H5Stats;
}

export interface H5Stats {
  /** Characters typed and sent to the computer. */
  typed: number;
  /** Characters the computer received (some from noise). */
  received: number;
  /** Characters that arrived wrong at the computer, or from nowhere. */
  garbledOut: number;
  /** Echoes garbled on the way back. */
  garbledEcho: number;
  clicks: number;
  dropouts: number;
  /** From the first key to the last character received, µs. */
  typingTime: Time | null;
  /** Seconds the call has been up (data mode). */
  connectedFor: Time;
  messages: number;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written before it is typed
  encode: 'machine', // the VT05's keyboard sets each character's ASCII code
  send: 'machine', // the coupler's modem turns the units into tones
  carry: 'machine', // the telephone line carries the tones
  route: 'machine', // the exchange's switches, set by your dial pulses
  hold: 'machine', // the computer stores the message
  deliver: 'machine', // the computer prints it on the operator's console
  decode: 'machine', // the Model 33's typewheel prints the letters
  understand: 'person', // your friend, the operator, reads the printout
  reply: 'none',
};

const GREETING = '\r\nMESSAGE SERVICE. TYPE YOUR MESSAGE,\r\nTHEN AN EMPTY LINE.\r\n';

export function createModemBench(ctx: ModelContext): H5Model {
  const { sim, courier, wire, paper } = ctx;
  sim.dateStart = 'Early 1970s · an evening at home';
  sim.clockStart = 20.5;
  const changed = new Emitter<void>();
  const timers = new Set<EventHandle>();
  const offs: (() => void)[] = [];
  const later = (dt: Time, fn: () => void, label: string) => {
    const h = sim.after(
      dt,
      () => {
        timers.delete(h);
        fn();
      },
      label,
    );
    timers.add(h);
    return h;
  };

  // ---- the terminal at home and the computer's port: two 300-baud RS-232 lines --------------------------------------------
  const fmt = glassFormat(BAUD);
  const homeLine = new TerminalLine(sim, fmt, 'your VT05 to the coupler');
  const farLine = new TerminalLine(sim, fmt, 'the data set to the computer');
  const term = new GlassTerminal(sim, { kind: 'vt05', baud: BAUD, line: homeLine, name: 'your VT05' });
  const typist = new GlassTypist(sim, term, { cps: 4 });
  const console = new Model33(sim, { set: 'KSR', ascii: 1967, name: 'the operator’s console' });

  // ---- the modems and the line between them ---------------------------------------------------------------------------------
  const line = new ModemLine(sim, { baud: BAUD });
  line.originate.attach(homeLine.toHost, homeLine.toTerminal);
  line.answer.attach(farLine.toTerminal, farLine.toHost);
  let noise: NoiseLevel = (ctx.params.noise as NoiseLevel) in LINE_NOISE ? (ctx.params.noise as NoiseLevel) : 'quiet';
  line.setNoise(LINE_NOISE[noise]);

  // ---- the telephone: the hook, the dial, the exchange ---------------------------------------------------------------------
  const dial = createDial(sim);
  /** The switch hook: lifting the handset off the cradle lets it up, and its front contact closes the loop. */
  const hook = new HookSwitch(sim, 'your telephone’s hook');
  let handset: HandsetPlace = 'cradle';
  let stage: CallStage = 'idle';
  let dialled = '';
  /** Your line's loop: closed while the receiver is off its hook and the dial's springs are shut. */
  const loop = boolSignal(sim, 'your telephone line', false);
  const updateLoop = () => loop.set(hook.up && dial.contact.value);
  offs.push(dial.contact.on(() => updateLoop()));
  const counter = new DialPulseCounter(sim, loop);
  let firstBreak = true;
  offs.push(
    loop.on((c) => {
      // the dial tone stops at the first break of the first digit
      if (!c.value && handset !== 'cradle' && stage === 'dial tone' && firstBreak) {
        firstBreak = false;
        line.setCallTone(null);
        setStage('dialling');
      }
    }),
  );
  offs.push(
    counter.digit.on(({ digit }) => {
      if (stage !== 'dialling' && stage !== 'dial tone') return;
      dialled += String(digit);
      changed.emit();
      if (dialled.length === COMPUTER_NUMBER.length) {
        setStage('switching');
        later(SWITCHING_TIME, () => connectCall(), 'the exchange sets up the call');
      }
    }),
  );
  const setStage = (s: CallStage) => {
    if (s === stage) return;
    stage = s;
    changed.emit();
  };
  const connectCall = () => {
    if (stage !== 'switching' || handset === 'cradle') return;
    if (dialled !== COMPUTER_NUMBER) {
      setStage('busy');
      line.setCallTone(BUSY_TONE);
      return;
    }
    // the far line rings; you hear the ringing tone
    setStage('ringing');
    line.setCallTone(RINGBACK_TONE);
    later(RINGBACK_TONE.cadence.on * RINGS_TO_ANSWER, () => {
      if (stage !== 'ringing') return;
      // the data set answers: the lines are joined, and after its silence it whistles
      line.setCallTone(null);
      line.setThrough(true);
      line.answerCall();
      setStage('answered');
      courier.record('route', 'machine', 'the exchange’s switches', `${COMPUTER_NUMBER_SHOWN}, dialled as pulses: ${COMPUTER_NUMBER.split('').map((d) => (d === '0' ? 10 : Number(d))).join(' ')} breaks`);
    }, 'the computer’s data set answers');
  };
  const reset = () => {
    for (const h of timers) sim.cancel(h);
    timers.clear();
    line.hangUp();
    dial.cancel();
    counter.reset();
    dialled = '';
    firstBreak = true;
    program.reset();
    setStage('idle');
  };

  const liftHandset = () => {
    if (handset === 'ear') return;
    if (handset === 'coupler') {
      handset = 'ear';
      line.setOnLine('originate', false);
      changed.emit();
      return;
    }
    handset = 'ear';
    hook.lift();
    updateLoop();
    later(DIAL_TONE_AFTER, () => {
      if (handset !== 'cradle' && stage === 'idle') {
        setStage('dial tone');
        line.setCallTone(DIAL_TONE);
      }
    }, 'the exchange sends dial tone');
    changed.emit();
  };
  const couple = () => {
    if (handset === 'cradle') liftHandset();
    handset = 'coupler';
    line.setOnLine('originate', true);
    courier.reach('send');
    changed.emit();
  };
  const hangUp = () => {
    handset = 'cradle';
    hook.hang();
    updateLoop();
    reset();
    changed.emit();
  };
  const dialDigit = (d: number) => {
    if (handset === 'cradle') liftHandset();
    dial.pull(d);
  };
  const dialNumber = () => {
    if (handset === 'cradle') liftHandset();
    later(sec(1), () => dial.dialNumber(COMPUTER_NUMBER), 'you dial the computer');
  };

  offs.push(
    line.connected.on(() => {
      setStage('connected');
      connectedAt = sim.now;
      courier.record('carry', 'machine', 'the telephone line, through the exchange', `tones: you send 1070 / 1270 Hz, the computer 2025 / 2225 Hz, both at once; ${LINE_NOISE[noise].label}`);
      program.greet();
    }),
  );
  let connectedAt: Time | null = null;
  offs.push(
    line.lost.on(() => {
      changed.emit();
    }),
  );

  // ---- the computer's message program ----------------------------------------------------------------------------------------
  const messages: string[] = [];
  const program = {
    current: '',
    lines: [] as string[],
    greeted: false,
    /** The greeting has gone out entirely: the program is waiting for you. */
    ready: false,
    reset() {
      this.current = '';
      this.lines = [];
      this.greeted = false;
      this.ready = false;
    },
    greet() {
      if (this.greeted) return;
      this.greeted = true;
      later(
        ms(300),
        () => {
          farLine.port.send(GREETING);
          const off = farLine.port.drained.on(() => {
            off();
            this.ready = true;
            changed.emit();
          });
        },
        'the computer greets you',
      );
    },
    take(code: number) {
      if (stage !== 'connected') return;
      const c = code & 0x7f;
      if (c === 13) {
        farLine.port.send('\r\n');
        if (this.current === '' && this.lines.length) this.store();
        else if (this.current !== '') {
          this.lines.push(this.current);
          courier.receive(' ');
        }
        this.current = '';
        return;
      }
      if (c === 8 || c === 127) {
        // rub out: the last character goes, and the computer says so
        if (this.current) {
          this.current = this.current.slice(0, -1);
          farLine.port.send('\\');
        }
        return;
      }
      if (c < 32) return;
      farLine.port.send(c);
      this.current += String.fromCharCode(c);
      courier.receive(String.fromCharCode(c));
      courier.record('deliver', 'machine', 'the computer’s message program', `${(this.lines.join(' ') + ' ' + this.current).trim().length} characters so far`);
    },
    store() {
      const text = this.lines.join('\n');
      this.lines = [];
      messages.push(text);
      farLine.port.send('SENT TO THE OPERATOR.\r\n');
      const tod = sim.timeOfDay();
      console.port.send(`\r\nMESSAGE FROM LINE 3, ${tod === null ? '' : formatTimeOfDay(tod)}\r\n${text.toUpperCase().replace(/\n/g, '\r\n')}\r\n`);
      courier.record('hold', 'machine', 'the computer, in its message file', `${text.length} characters, message ${messages.length}`);
      courier.record('decode', 'machine', 'the operator’s Model 33', text.toUpperCase());
      later(sec(6) + text.length * ms(100), () => courier.record('understand', 'person', 'your friend, the operator', text.toUpperCase()), 'your friend reads the printout');
      changed.emit();
    },
  };
  offs.push(farLine.port.received.on(({ code }) => program.take(code)));

  // ---- the message moves on as you type it ----------------------------------------------------------------------------------
  let typed = 0;
  let firstKeyAt: Time | null = null;
  let lastRxAt: Time | null = null;
  const fold = (s: string) => s.toUpperCase();
  const skipUntypeable = () => {
    for (let ch = courier.peek(); ch !== null && glassStrokesFor(term, ch) === null; ch = courier.peek()) courier.advance();
  };
  offs.push(
    term.sentByte.on(({ byte, from }) => {
      if (from !== 'key') return;
      if (firstKeyAt === null) firstKeyAt = sim.now;
      typed++;
      const ch = String.fromCharCode(byte & 0x7f);
      skipUntypeable();
      const next = courier.peek();
      if (next !== null && (fold(next) === fold(ch) || (next === '\n' && ch === '\r'))) {
        courier.advance();
        courier.record('encode', 'machine', 'your VT05’s keyboard', encodeAscii(ch, { version: 1967 }).map((u) => u.code).join(' '));
        courier.record('send', 'machine', 'the acoustic coupler’s modem', `each unit a tone: space 1070 Hz, mark 1270 Hz, ${BAUD} a second`);
      }
      changed.emit();
    }),
  );

  // ---- pairing what was sent with what arrived (both ways), for the Paper lens and the counts -----------------------------
  const crossings: Crossing[] = [];
  const outbox: { byte: number; t: Time }[] = [];
  const echobox: { byte: number; t: Time }[] = [];
  offs.push(term.sentByte.on(({ byte, t }) => outbox.push({ byte, t })));
  offs.push(farLine.port.sentByte.on(({ byte, t }) => echobox.push({ byte, t: t - 10 * unitTime(fmt) })));
  const UNIT = unitTime(fmt);
  const pair = (box: { byte: number; t: Time }[], startAt: Time): number | null => {
    // a character arrives about one block plus the filters after it was sent: anything older than that is gone
    while (box.length && box[0].t < startAt - ms(60)) box.shift();
    if (box.length && box[0].t <= startAt + UNIT) return box.shift()!.byte;
    return null;
  };
  offs.push(
    farLine.hostRx.received.on((r) => {
      const startAt = r.samples[0]?.t ?? r.t;
      const sent = pair(outbox, startAt - UNIT / 2);
      crossings.push({ dir: 'out', sent, got: r.code, framingError: r.framingError, heard: r.samples.map((s) => s.v), t: r.t });
      if (crossings.length > 6000) crossings.splice(0, 2000);
      lastRxAt = r.t;
      paperRow(crossings[crossings.length - 1]);
      changed.emit();
    }),
  );
  offs.push(
    term.uartRx.received.on((r) => {
      const startAt = r.samples[0]?.t ?? r.t;
      const sent = pair(echobox, startAt - UNIT / 2);
      crossings.push({ dir: 'echo', sent, got: r.code, framingError: r.framingError, heard: r.samples.map((s) => s.v), t: r.t });
      paperRow(crossings[crossings.length - 1]);
    }),
  );

  // ---- Wire lens -----------------------------------------------------------------------------------------------------------------
  wire.span = ms(100);
  const visible = (c: number) => {
    const x = c & 0x7f;
    return x === 13 ? 'CR' : x === 10 ? 'LF' : x < 32 ? '^' + String.fromCharCode(x + 64) : x === 127 ? 'DEL' : String.fromCharCode(x);
  };
  const tdTrack = wire.track({ id: 'td', label: 'Your VT05 → the coupler (start-stop units)', kind: 'digital', high: 'mark', low: 'space' });
  offs.push(tdTrack.bind(homeLine.toHost));
  offs.push(homeLine.hostRx.received.on((r) => tdTrack.mark((r.samples[0]?.t ?? r.t) - UNIT / 2, r.t + UNIT / 2, visible(r.code), 1)));
  const toneOut = wire.track({ id: 'tone-out', label: 'Your modem sends (Hz)', kind: 'analog', unit: 'Hz', min: 900, max: 2400, color: '#6fd3ff' });
  offs.push(toneOut.bind(line.originate.tone));
  const wave = wire.track({ id: 'wave', label: 'The line at your end: the sound itself', kind: 'analog', min: -2.2, max: 2.2, interp: 'linear', color: '#c9a2ff' });
  offs.push(
    line.block.on(({ n0, samples }) => {
      for (let i = 0; i < samples.length; i++) wave.push(+samples[i].toFixed(3), (n0 + i) * 125);
    }),
  );
  offs.push(line.hit.on(({ t, kind, ms: len }) => wave.mark(t, t + len * 1000, kind === 'click' ? 'click' : 'drop-out', 1, '#ff5a5a')));
  const toneBack = wire.track({ id: 'tone-back', label: 'The computer’s modem sends (Hz)', kind: 'analog', unit: 'Hz', min: 900, max: 2400, color: '#7ee081' });
  offs.push(toneBack.bind(line.answer.tone));
  const rxTrack = wire.track({ id: 'rx', label: 'The data set → the computer (what it decoded)', kind: 'digital', high: 'mark', low: 'space' });
  offs.push(rxTrack.bind(farLine.toHost));
  const termRx = wire.track({ id: 'term-rx', label: 'The coupler → your VT05 (the echo)', kind: 'digital', high: 'mark', low: 'space' });
  offs.push(termRx.bind(homeLine.toTerminal));
  const markCrossing = (track: typeof rxTrack, c: Crossing) => {
    const bad = c.sent === null || (c.sent & 0x7f) !== (c.got & 0x7f) || c.framingError;
    track.mark(c.t - 9.5 * UNIT, c.t + 0.5 * UNIT, visible(c.got), 1, bad ? '#ff5a5a' : undefined);
  };
  const bytesLog = wire.bytes({ id: 'line', label: 'Characters on the line (tx: you typed; rx: what the computer sent back)' });
  offs.push(term.sentByte.on(({ byte }) => bytesLog.push(byte & 0x7f, 'tx')));
  offs.push(farLine.port.sentByte.on(({ byte }) => bytesLog.push(byte & 0x7f, 'rx')));

  // ---- Paper lens: each character, unit by unit -------------------------------------------------------------------------------
  paper.define('Each character, unit by unit', [
    { key: 'dir', label: 'Way', predict: false },
    { key: 'char', label: 'Sent', hint: 'the character sent (blank: nothing was sent; the noise made one)', predict: false },
    { key: 'bits', label: 'Units sent', hint: 'start (0), the eight data units low bit first, stop (1)' },
    { key: 'tones', label: 'Tones (Hz)', hint: 'your modem: 0 → 1070, 1 → 1270; the computer’s: 0 → 2025, 1 → 2225' },
    { key: 'heard', label: 'Units heard', hint: 'what the far receiver read in the middle of each unit' },
    { key: 'got', label: 'Got', hint: 'the character it made of them' },
    { key: 'note', label: 'Why', predict: false },
  ]);
  const unitsOf = (b: number) => [0, ...Array.from({ length: 8 }, (_, i) => (b >> i) & 1), 1];
  const paperRow = (c: Crossing) => {
    const tonesFor = c.dir === 'out' ? line.originate.tx : line.answer.tx;
    const units = c.sent === null ? null : unitsOf(c.sent);
    const heard = c.heard.map((v) => (v ? 1 : 0));
    const ok = c.sent !== null && (c.sent & 0x7f) === (c.got & 0x7f) && !c.framingError;
    paper.row({
      dir: c.dir === 'out' ? '→ computer' : '← echo',
      char: c.sent === null ? '' : visible(c.sent),
      bits: units ? `${units[0]} ${units.slice(1, 9).join('')} ${units[9]}` : '',
      tones: units ? units.map((u) => (u ? tonesFor.mark : tonesFor.space)).join(' ') : '',
      heard: heard.length >= 10 ? `${heard[0]} ${heard.slice(1, 9).join('')} ${heard[9]}` : heard.join(''),
      got: visible(c.got) + (c.framingError ? ' (framing error)' : ''),
      note: ok ? 'clean' : c.sent === null ? 'from nowhere: noise looked like a start unit' : c.framingError ? 'garbled: the stop unit was a space' : 'garbled: noise flipped a unit',
    });
  };

  // after the wire tracks are set up, mark each crossing on its track
  offs.push(
    farLine.hostRx.received.on(() => {
      const c = crossings[crossings.length - 1];
      if (c && c.dir === 'out') markCrossing(rxTrack, c);
    }),
    term.uartRx.received.on(() => {
      const c = crossings[crossings.length - 1];
      if (c && c.dir === 'echo') markCrossing(termRx, c);
    }),
  );

  // ---- auto-carry: a person does what you would ----------------------------------------------------------------------------
  const waitThen = (pred: () => boolean, then: () => void, label: string, every: Time = ms(100), limit: Time = sec(120)) => {
    const until = sim.now + limit;
    const tick = () => {
      if (pred()) then();
      else if (sim.now < until) later(every, tick, label);
    };
    tick();
  };
  const carry = (opts?: { maxChars?: number }) => {
    if (courier.allSent) return;
    skipUntypeable();
    const rest = Array.from(courier.remaining());
    const n = Math.min(opts?.maxChars ?? Infinity, rest.length);
    const text = rest.slice(0, n).join('').replace(/\n/g, '\r');
    const typeIt = () =>
      waitThen(
        () => stage === 'connected' && program.ready && farLine.port.idle && line.up,
        () =>
          later(
            ms(600),
            () => {
              const ending = n === rest.length;
              const filed = messages.length;
              typist.type(text + (ending ? '\n\n' : ''), () => {
                // a person watches for the computer's answer; if noise got into the empty line, RETURN again
                if (!ending) return;
                const retry = (tries: number) =>
                  later(
                    sec(4),
                    () => {
                      if (messages.length > filed || stage !== 'connected' || tries <= 0) return;
                      typist.type('\n');
                      retry(tries - 1);
                    },
                    'you press RETURN again',
                  );
                retry(6);
              });
            },
            'you type the message',
          ),
        'you wait for the computer',
      );
    if (stage === 'connected') {
      typeIt();
      return;
    }
    if (handset === 'cradle' || stage === 'busy') {
      if (stage === 'busy') hangUp();
      liftHandset();
      later(sec(1), () => dial.dialNumber(COMPUTER_NUMBER), 'you dial the computer');
    }
    // when the whistle comes, the handset goes into the cups
    waitThen(() => line.answer.sending, () => later(ms(800), () => couple(), 'you press the handset into the coupler'), 'you listen for the computer’s whistle');
    typeIt();
  };

  const setNoise = (nz: NoiseLevel) => {
    noise = nz;
    line.setNoise(LINE_NOISE[nz]);
    changed.emit();
  };

  const stats = (): H5Stats => {
    const out = crossings.filter((c) => c.dir === 'out');
    const echo = crossings.filter((c) => c.dir === 'echo');
    const bad = (c: Crossing) => c.sent === null || (c.sent & 0x7f) !== (c.got & 0x7f) || c.framingError;
    return {
      typed,
      received: out.length,
      garbledOut: out.filter(bad).length,
      garbledEcho: echo.filter(bad).length,
      clicks: line.counts.clicks,
      dropouts: line.counts.dropouts,
      typingTime: firstKeyAt !== null && lastRxAt !== null ? lastRxAt - firstKeyAt : null,
      connectedFor: connectedAt === null ? 0 : sim.now - connectedAt,
      messages: messages.length,
    };
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'ASCII in start-stop units, 300 baud, as Bell 103 tones (1070 / 1270 Hz out, 2025 / 2225 Hz back)',
    encode: (t) => encodeAscii(t, { version: 1967 }),
    decode: (u) => decodeAscii(u, { version: 1967 }),
    carry,
  };

  const state = (): Record<string, unknown> => {
    const s = stats();
    return {
      handset: handset === 'cradle' ? 'on its cradle' : handset === 'ear' ? 'at your ear' : 'in the coupler’s cups',
      call: stage,
      dialled: dialled || '—',
      line: LINE_NOISE[noise].label,
      'carrier (yours / theirs)': `${line.originate.carrier.value ? 'on' : 'off'} / ${line.answer.carrier.value ? 'on' : 'off'}`,
      'characters typed': s.typed,
      'garbled on the way': s.garbledOut,
      'garbled coming back': s.garbledEcho,
      'messages at the computer': s.messages,
    };
  };

  return {
    adapter,
    line,
    dial,
    hook,
    term,
    typist,
    console,
    homeLine,
    farLine,
    get handset() {
      return handset;
    },
    get stage() {
      return stage;
    },
    get dialled() {
      return dialled;
    },
    get noise() {
      return noise;
    },
    setNoise,
    liftHandset,
    couple,
    hangUp,
    dialDigit,
    dialNumber,
    messages,
    crossings,
    changed,
    stats,
    state,
    dispose() {
      for (const h of timers) sim.cancel(h);
      for (const off of offs) off();
      typist.dispose();
      term.dispose();
      counter.dispose();
      dial.dispose();
      hook.dispose();
      line.dispose();
      console.dispose();
      homeLine.dispose();
      farLine.dispose();
      changed.clear();
    },
  };
}
