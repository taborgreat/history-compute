/**
 * A7 · the Teletype Model 33 (1963), headless.
 *
 *   you ── the Model 33 (the terminal system) ══ 20 mA current loop ══ the computer (an echo program)
 *          v1 KSR: keyboard and printer        send loop  ─────────▶  reads each character
 *          v2 ASR: + eight-hole punch, reader  receive loop ◀───────  sends it back (echo on)
 *
 * The far end is a small computer running a loop of a few instructions: read
 * a character from the line, and (with echo on) send it straight back. The
 * Model 33 prints only what comes back down the line (full duplex), so with
 * echo off your typing doesn't print at all.
 *
 * The message: you type it (a person encodes it through the keys); the
 * keyboard's codebars and the distributor send it as ASCII at 110 baud; the
 * current loop carries it; on the ASR the punch holds it offline on tape;
 * the computer reads the codes into its memory; your friend reads it there.
 */
import { decodeAscii, encodeAscii, type Unit } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { minutes, ms, sec, type Time } from '../../core/time';
import type { PaperTape } from '../../parts/paper-tape';
import { EchoHost, Model33, model33Name, traceModel33, Typist, type SentChar, type TypingCycle } from '../../systems/terminal';
import { MessageDesk } from './desk';

export type A7Version = 'v1' | 'v2';

export function versionOf(v: string | null): A7Version {
  return v === 'v1' ? 'v1' : 'v2';
}

export interface A7Stats {
  /** Characters of the message that reached the computer. */
  sent: number;
  /** The message's characters on the line: from the first one's start unit to the last one's stop units, µs (null until all have gone). */
  lineTime: Time | null;
  /** Characters a second over that time. */
  cps: number | null;
  /** How the message went: from the tape reader, or typed live. */
  fromTape: number;
  typedLive: number;
  /** Rows of tape punched while off the line (LOCAL), and how long the punching took (first to last row). */
  punchedOffline: number;
  punchTime: Time | null;
  /** Small letters in the message, which went as capitals; characters the Model 33 had no key for. */
  folded: number;
  unsendable: string;
  /** Printing characters that went out but were not the message's next one. */
  slips: number;
  /** RUB OUTs punched over mistakes on the tape. */
  rubouts: number;
  /** Time on LINE while the computer was connected, µs. */
  onLineTime: Time;
}

export interface A7Model extends StationModel {
  readonly version: A7Version;
  readonly tty: Model33;
  readonly computer: EchoHost;
  /** A person at the keys (the auto-operator, and the bench's own keyboard). */
  readonly typist: Typist;
  /** The computer's echo program. */
  echo: boolean;
  /** Is the computer on the line? (In the mission it comes on at a set time.) */
  readonly lineUp: boolean;
  /** When the line comes up, or null if it is up. */
  readonly lineUpAt: Time | null;
  /** Bring the computer's line up at a sim time (the mission), or now. */
  connectAt(t: Time | null): void;
  /** Tear the punched tape off and thread it into the reader. */
  loadPunchedTape(): boolean;
  /** Thread any tape into the reader. */
  loadTape(t: PaperTape): boolean;
  readonly changed: Emitter<void>;
  stats(): A7Stats;
  /** The tape's rows as text, for reading by eye (blank rows as '·'). */
  tapeText(t?: PaperTape | null): string;
  /** An operator works the machine the way it was done to send the rest of the message (auto-carry). */
  readonly operatorBusy: boolean;
  stopOperator(): void;
}

/** The typist's pace: about 40 words a minute (five letters and a space a word). */
const TYPIST_CPS = 3.3;

export function createA7(ctx: ModelContext): A7Model {
  const { sim, courier, wire, paper } = ctx;
  const version = versionOf(ctx.version);
  const asr = version === 'v2';
  const changed = new Emitter<void>();
  const tty = new Model33(sim, { set: asr ? 'ASR' : 'KSR', ascii: 1963, duplex: 'full', name: 'your Model 33' });
  const computer = new EchoHost(sim, tty.port, { echo: true, ascii: 1963 });
  const typist = new Typist(sim, tty, { cps: typeof ctx.params.cps === 'number' ? ctx.params.cps : TYPIST_CPS });
  const desk = new MessageDesk(courier, tty);
  const offs: (() => void)[] = [];
  const timers = new Set<EventHandle>();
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

  // ---- the computer's line: up from the start, or at a time the mission sets --------------------------------------
  let lineUpAt: Time | null = null;
  let lineUp = true;
  let upTimer: EventHandle | null = null;
  const connectAt = (t: Time | null) => {
    sim.cancel(upTimer);
    upTimer = null;
    if (t === null || t <= sim.now) {
      lineUp = true;
      lineUpAt = null;
    } else {
      lineUp = false;
      lineUpAt = t;
      upTimer = sim.at(
        t,
        () => {
          upTimer = null;
          lineUp = true;
          lineUpAt = null;
          changed.emit();
        },
        'the computer puts your line through',
      );
    }
    changed.emit();
  };
  // while the line is down the computer isn't listening: nothing it receives counts, and nothing comes back
  const echoWanted = { on: true };
  const syncEcho = () => (computer.echo = echoWanted.on && lineUp);
  offs.push(changed.on(syncEcho));

  // ---- Wire lens -------------------------------------------------------------------------------------------------
  wire.span = sec(1.2);
  offs.push(traceModel33(wire, tty, { host: 'the computer' }));

  // ---- Paper lens: one row per character, key → units → what came back → what printed --------------------------
  paper.define('Characters through your Model 33', [
    { key: 'key', label: 'Key', hint: 'what was pressed (or the tape row, or the computer)', predict: false },
    { key: 'units', label: 'Units sent', hint: 'start, the seven bits low-order first, the eighth (parity), two stops: 0 bbbbbbb p 11' },
    { key: 'back', label: 'Came back', hint: 'what reached your selector magnet: the computer’s echo, your own local copy, or nothing' },
    { key: 'prints', label: 'Prints', hint: 'what the typing unit did with it' },
    { key: 'column', label: 'Column', hint: 'where the print head stands afterwards (1–72)' },
  ]);
  const unitsOf = (byte: number) => `0 ${[0, 1, 2, 3, 4, 5, 6].map((i) => (byte >> i) & 1).join('')} ${(byte >> 7) & 1} 11`;
  const pending: { sc: SentChar; done: boolean }[] = [];
  const printsOf = (c: TypingCycle) => (c.action.kind === 'print' ? c.action.ch! : c.action.kind === 'none' ? 'nothing' : c.action.kind === 'space' ? 'a space' : model33Name(c.code));
  offs.push(
    tty.sent.on((sc) => {
      const item = { sc, done: false };
      pending.push(item);
      if (pending.length > 50) pending.shift();
      // a character that hasn't come back within half a second never will
      later(ms(450), () => {
        if (item.done) return;
        item.done = true;
        paper.row({ key: sc.label, units: unitsOf(sc.byte), back: sc.toLine ? (lineUp ? '— (echo off)' : '— (line down)') : '—', prints: 'nothing', column: tty.carriage.column + 1 });
      }, 'nothing came back');
    }),
  );
  offs.push(
    tty.acted.on((c) => {
      const i = pending.findIndex((p) => !p.done && (p.sc.code === c.code || p.sc.byte === c.byte) && c.start >= p.sc.t);
      if (i >= 0) {
        const p = pending[i];
        p.done = true;
        pending.splice(0, i + 1);
        paper.row({ key: p.sc.label, units: unitsOf(p.sc.byte), back: c.own ? `${model33Name(c.code)} (local copy)` : `${model33Name(c.code)} (echo)`, prints: printsOf(c), column: tty.carriage.column + 1 });
      } else {
        paper.row({ key: '— (from the computer)', units: '', back: model33Name(c.code), prints: printsOf(c), column: tty.carriage.column + 1 });
      }
    }),
  );

  // ---- the message ------------------------------------------------------------------------------------------------
  let firstOut: Time | null = null;
  let lastOut: Time | null = null;
  let fromTape = 0;
  let typedLive = 0;
  const encForm = () => {
    const t = Array.from(courier.message?.text ?? '').slice(0, 3).join('');
    return encodeAscii(t, { version: 1963, parity: 'even' })
      .map((u) => `${u.char === ' ' ? 'SP' : u.char.toUpperCase()} ${(u.bits ?? []).join('')}`)
      .join(' · ');
  };
  offs.push(
    tty.sent.on((sc) => {
      if (!sc.toLine || !lineUp) return;
      const before = courier.message?.sent ?? 0;
      const moved = desk.sent(sc.code);
      if (!moved && (courier.message?.sent ?? 0) === before) return;
      firstOut ??= sc.t;
      lastOut = sc.t;
      if (sc.from === 'reader') fromTape++;
      else typedLive++;
      courier.record('encode', 'machine', 'the keyboard’s codebars (and the even-parity contact)', `ASCII 1963 with even parity, b1 first: ${encForm()}`);
      courier.record('send', 'machine', sc.from === 'reader' ? 'the tape reader and the distributor' : 'the distributor', 'start + 7 bits + parity + 2 stops: 11 units at 110 baud, 10 characters a second');
      courier.record('carry', 'machine', 'the current loop', '20 mA neutral loop to the computer');
      changed.emit();
    }),
  );
  let gotText = '';
  offs.push(
    computer.received.on((hc) => {
      if (!lineUp || !tty.port.terminalOnLine) return;
      if (hc.ch) {
        gotText += hc.ch;
        courier.receive(hc.ch);
        courier.record('decode', 'machine', 'the computer, reading each code into memory', gotText.replace(/\n/g, ' / ').slice(-200));
        scheduleUnderstand();
      }
      changed.emit();
    }),
  );
  let understandAt: EventHandle | null = null;
  const scheduleUnderstand = () => {
    if (!courier.allSent) return;
    sim.cancel(understandAt);
    // your friend, at the computer, reads it off the console a few seconds after the last character
    understandAt = later(sec(5), () => courier.record('understand', 'person', 'your friend, at the computer', gotText.replace(/\n/g, ' ').trim()), 'your friend reads it');
  };

  // the tape holds it (v2): punched while off the line
  let punchedOffline = 0;
  let punchFirst: Time | null = null;
  let punchLast: Time | null = null;
  let rubouts = 0;
  if (tty.punch) {
    offs.push(
      tty.punch.punched.on(({ code, t }) => {
        if (tty.mode !== 'local') return;
        if (code !== 0) {
          punchedOffline++;
          punchFirst ??= t;
          punchLast = t;
        }
        if ((code & 0x7f) === 0x7f) rubouts++;
        const rows = tty.tape?.dataCodes().length ?? 0;
        courier.record('hold', 'machine', 'eight-hole paper tape, punched off the line', `${rows} rows: ${tapeText(tty.tape).slice(0, 40)}`);
      }),
    );
  }

  // ---- time on the line while connected (the meter) -------------------------------------------------------------
  let onLineSince: Time | null = null;
  let onLineTotal = 0;
  const meter = () => {
    const on = tty.mode === 'line' && lineUp;
    if (on && onLineSince === null) onLineSince = sim.now;
    if (!on && onLineSince !== null) {
      onLineTotal += sim.now - onLineSince;
      onLineSince = null;
    }
  };
  offs.push(tty.changed.on(meter));
  offs.push(changed.on(meter));
  offs.push(tty.changed.on(() => changed.emit()));

  // ---- the procedures the auto-operator follows ------------------------------------------------------------------
  let opBusy = false;
  const waitUntil = (pred: () => boolean, fn: () => void, label: string, every = ms(100), limit = minutes(60)) => {
    const t0 = sim.now;
    const look = () => {
      if (!opBusy) return;
      if (pred()) return fn();
      if (sim.now - t0 > limit) {
        opBusy = false;
        return;
      }
      later(every, look, label);
    };
    look();
  };
  const loadTape = (t: PaperTape) => {
    if (!tty.reader || tty.readerRunning) return false;
    tty.setReaderLever('free');
    tty.loadReader(t);
    changed.emit();
    return true;
  };
  const loadPunchedTape = () => {
    if (!tty.punch) return false;
    const t = tty.tearOffTape();
    return t ? loadTape(t) : false;
  };

  const carry = (opts: { maxChars?: number } = {}) => {
    const rest = Array.from(desk.remainingText());
    if (!rest.length || opBusy) return;
    const chunk = rest.slice(0, Math.min(opts.maxChars ?? Infinity, rest.length)).join('');
    opBusy = true;
    echoWanted.on = true;
    syncEcho();
    if (!asr) {
      // the KSR: on the line, typed live; the computer echoes each letter back
      tty.setMode('line');
      waitUntil(() => lineUp, () => typist.type(chunk, () => waitUntil(() => tty.distributor.idle, () => (opBusy = false), 'the last letter goes out')), 'the operator waits for the line');
      return;
    }
    // the ASR: off the line, punch it on tape first (leader, the message, trailer), then send the tape at full speed
    tty.setMode('local');
    tty.setPunch(true);
    const typed = () =>
      waitUntil(
        () => tty.canType,
        () => {
          tty.hereIs(); // trailer: an uncoded drum sends blanks
          waitUntil(
            () => tty.canType && tty.punch!.idle,
            () => {
              tty.setPunch(false);
              loadPunchedTape();
              waitUntil(
                () => lineUp,
                () => {
                  tty.setMode('line');
                  tty.setReaderLever('start');
                  waitUntil(() => !tty.readerRunning && tty.distributor.idle, () => (opBusy = false), 'the tape runs through');
                },
                'the operator waits for the line',
              );
            },
            'the punch finishes',
          );
        },
        'the operator finishes typing',
      );
    waitUntil(
      () => tty.canType,
      () => {
        tty.hereIs(); // leader
        waitUntil(() => tty.canType, () => typist.type(chunk, typed), 'the leader punches');
      },
      'the operator starts',
    );
  };

  // ---- the adapter ------------------------------------------------------------------------------------------------
  const does: Record<Step, Doer> = {
    write: 'none', // written before it came to the machine
    encode: 'machine', // the keyboard's codebars set the seven bits and the parity bit
    send: 'machine', // the distributor (or the tape reader through it)
    carry: 'machine', // the current loop
    route: 'none', // one private line to one computer: nothing to choose
    hold: asr ? 'machine' : 'none', // the ASR's paper tape holds it offline
    deliver: 'none', // it is already where your friend reads it
    decode: 'machine', // the computer reads the codes
    understand: 'person', // your friend reads it at the computer
    reply: 'none',
  };
  const encode = (text: string): Unit[] => {
    // what the Model 33 sends: capitals (1963 code), a new line as CR LF, even parity in the eighth bit
    const units: Unit[] = [];
    for (const ch of text) {
      if (ch === '\n') units.push(...encodeAscii('\r\n', { version: 1963, parity: 'even' }).map((u) => ({ ...u, char: u.char === '\n' ? '\n' : '' })));
      else if (/[`{|}~]/.test(ch)) continue;
      else units.push(...encodeAscii(ch, { version: 1963, parity: 'even', lowercase: 'fold' }));
    }
    return units;
  };
  const decode = (units: Unit[]): string => decodeAscii(units, { version: 1963, parity: 'even' }).replace(/\r/g, '');
  const adapter: StationAdapter = { does, code: 'ASCII (1963), capitals only, even parity', encode, decode, carry };

  // ---- readouts ---------------------------------------------------------------------------------------------------
  const tapeText = (t: PaperTape | null | undefined = tty.tape): string => {
    if (!t) return '';
    return t
      .codes()
      .map((b) => {
        const c = b & 0x7f;
        if (b === 0) return '·';
        if (c === 0x0d) return '';
        if (c === 0x0a) return '\n';
        if (c === 0x7f) return '▒';
        return c >= 0x20 && c < 0x60 ? model33Name(c) === 'SP' ? ' ' : model33Name(c) : '';
      })
      .join('');
  };
  const stats = (): A7Stats => {
    const m = courier.message;
    const text = m?.text ?? '';
    const lineTime = courier.allSent && firstOut !== null && lastOut !== null ? lastOut - firstOut + tty.port.charUs : null;
    const n = fromTape + typedLive;
    return {
      sent: m?.sent ?? 0,
      lineTime,
      cps: lineTime !== null && n > 1 ? (n - 1) / ((lastOut! - firstOut!) / 1e6) : null,
      fromTape,
      typedLive,
      punchedOffline,
      punchTime: punchFirst !== null && punchLast !== null ? punchLast - punchFirst : null,
      folded: Array.from(text).filter((c) => /[a-z]/.test(c)).length,
      unsendable: desk.unsendable,
      slips: desk.slips,
      rubouts,
      onLineTime: onLineTotal + (onLineSince !== null ? sim.now - onLineSince : 0),
    };
  };

  const state = (): Record<string, unknown> => ({
    version,
    set: tty.set,
    'line switch': tty.mode,
    duplex: tty.duplex,
    echo: echoWanted.on,
    'computer on the line': lineUp,
    'head at column': tty.carriage.column + 1,
    'paper line': tty.carriage.line + 1,
    printed: tty.printedChars(),
    'computer received': computer.text,
    punch: tty.punch ? (tty.punchOn ? 'on' : 'off') : 'none',
    'tape rows': tty.tape?.length ?? 0,
    reader: tty.reader ? tty.readerLever : 'none',
    sent: courier.message?.sent ?? 0,
  });

  // keep the meter right as the line comes and goes
  syncEcho();
  meter();

  const model: A7Model = {
    version,
    tty,
    computer,
    typist,
    get echo() {
      return echoWanted.on;
    },
    set echo(on: boolean) {
      echoWanted.on = on;
      syncEcho();
      changed.emit();
    },
    get lineUp() {
      return lineUp;
    },
    get lineUpAt() {
      return lineUpAt;
    },
    connectAt,
    loadPunchedTape,
    loadTape,
    changed,
    stats,
    tapeText,
    get operatorBusy() {
      return opBusy || typist.busy;
    },
    stopOperator() {
      opBusy = false;
      typist.stop();
    },
    adapter,
    state,
    dispose() {
      opBusy = false;
      for (const off of offs) off();
      for (const h of timers) sim.cancel(h);
      sim.cancel(upTimer);
      typist.dispose();
      computer.dispose();
      tty.dispose();
      changed.clear();
    },
  };
  return model;
}
