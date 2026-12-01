/**
 * The Tunny link and its interception, headless.
 *
 * The German end: an operator's teleprinter, its tape already punched, sends
 * the message at the line's full speed through the Lorenz SZ42, which adds the
 * key to the five impulses of every character; the radio transmitter puts the
 * start-stop signal on the air (50 baud, the German and CCITT standard: a start
 * unit, five impulses, a stop unit and a half; assumed for the Tunny links).
 *
 * The British end: at Knockholt in Kent the "Y" station's receivers took the
 * signal down, and a reperforator punched the cipher text onto tape as it came
 * in (the paper-tape part's TapePunch); the tape went on to Bletchley Park by
 * teleprinter landline. The intercept here is exact (named in the Then panel:
 * real intercepts had errors, which the operators corrected by hand).
 */
import type { Courier } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { SerialRx, SerialTx, charTime, type SerialFormat } from '../../core/serial';
import { Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { PaperTape, TapePunch } from '../../parts/paper-tape';
import { addKey, bpChar, keyStreams, type KeyStreams, type Patterns, type Settings } from './lorenz';
import { operatorTyping } from './message';

/** 50 baud, five impulses, a stop unit and a half: 150 ms a character, 400 a minute. */
export const TUNNY_FORMAT: SerialFormat = { baud: 50, dataBits: 5, parity: 'none', stopBits: 1.5 };
/** The reperforator at Knockholt punches a row in this time (it keeps up with the line). */
export const REPERFORATOR_CYCLE: Time = ms(100);

export interface Transmission {
  /** Which visit's sending this is (a link's messages each have their own settings). */
  n: number;
  text: string;
  /** The plain text as the teleprinter sent it (operator's doubled shifts included), and the cipher text. */
  plain: Uint8Array;
  cipher: Uint8Array;
  key: KeyStreams;
  settings: Settings;
  /** Text characters completed when each code goes out. */
  completes: number[];
  t0: Time;
  t1: Time | null;
}

export class TunnyLink {
  readonly line: Signal<boolean>;
  readonly tx: SerialTx;
  readonly rx: SerialRx;
  /** Knockholt's reperforator and the tape it punches (a fresh tape for each message). */
  tape: PaperTape;
  readonly punch: TapePunch;
  /** The message going out now (or the last one). */
  current: Transmission | null = null;
  /** Codes sent so far in the current transmission, and received at Knockholt. */
  sentCodes = 0;
  receivedCodes: number[] = [];
  readonly charSent = new Emitter<{ code: number; plain: number; index: number }>();
  readonly charReceived = new Emitter<{ code: number; index: number; t: Time }>();
  readonly done = new Emitter<Transmission>();
  private timers: EventHandle[] = [];
  private count = 0;

  constructor(
    private readonly sim: Sim,
    private readonly courier: Courier,
    readonly patterns: Patterns,
    private readonly settingsFor: (n: number) => Settings,
  ) {
    this.line = new Signal<boolean>(sim, 'the Tunny link (radio)', true);
    this.tx = new SerialTx(sim, TUNNY_FORMAT, this.line);
    this.rx = new SerialRx(sim, TUNNY_FORMAT, this.line);
    this.tape = new PaperTape(5, 'Knockholt: the intercepted cipher text');
    this.punch = new TapePunch(sim, this.tape, { cycleUs: REPERFORATOR_CYCLE });
    this.tx.sent.on(() => this.wentOut());
    this.rx.received.on((r) => {
      if (!this.current) return;
      const index = this.receivedCodes.length;
      this.receivedCodes.push(r.code);
      this.punch.punch(r.code);
      this.charReceived.emit({ code: r.code, index, t: r.t });
    });
  }

  get sending(): boolean {
    return !!this.current && this.current.t1 === null;
  }

  /** Seconds a character takes on the link. */
  static charSeconds(): number {
    return charTime(TUNNY_FORMAT) / 1e6;
  }

  /** The operator starts the tape: the next `maxChars` characters of the message go out (all that remain if omitted). */
  send(maxChars?: number): Transmission | null {
    if (this.sending) return null;
    const rest = Array.from(this.courier.remaining());
    const count = Math.min(maxChars ?? rest.length, rest.length);
    if (count <= 0) return null;
    const text = rest.slice(0, count).join('');
    const { codes, chars } = operatorTyping(text);
    // which text characters each code completes (characters with no code go with the next that has one)
    const completes: number[] = new Array(codes.length).fill(0);
    let next = 0;
    chars.forEach((i, k) => {
      if (i >= 0) {
        completes[k] = i - next + 1;
        next = i + 1;
      }
    });
    if (codes.length) completes[codes.length - 1] += count - next;
    const n = ++this.count;
    const settings = this.settingsFor(n);
    const key = keyStreams(this.patterns, settings, codes.length);
    const plain = Uint8Array.from(codes);
    const cipher = addKey(plain, key.key);
    this.current = { n, text, plain, cipher, key, settings, completes, t0: this.sim.now, t1: null };
    this.sentCodes = 0;
    this.receivedCodes = [];
    this.tape = new PaperTape(5, `Knockholt: intercept ${n}`);
    this.punch.load(this.tape);
    this.punch.feedBlank(4);
    if (!codes.length) {
      // nothing the teleprinter can send (no character of ITA2): it all "goes" at once
      this.courier.advance(count);
      this.finish();
      return this.current;
    }
    for (const z of cipher) this.tx.send(z);
    return this.current;
  }

  private wentOut(): void {
    const tr = this.current;
    if (!tr) return;
    const k = this.sentCodes++;
    const done = tr.completes[k] ?? 0;
    if (done > 0) this.courier.advance(done);
    const from = Math.max(0, k - 59);
    const sample = Array.from(tr.cipher.slice(from, k + 1), bpChar).join('');
    this.courier.record('encode', 'machine', 'the German operator’s teleprinter and the Lorenz SZ42', `${from > 0 ? '…' : ''}${sample}`, 'Z = P + χ + ψ′ (Bletchley’s letters for the cipher text)');
    this.courier.record('send', 'machine', 'the radio transmitter', `start-stop at ${TUNNY_FORMAT.baud} baud`);
    this.courier.record('carry', 'machine', 'radio', `${k + 1} enciphered characters on the air`);
    this.charSent.emit({ code: tr.cipher[k], plain: tr.plain[k], index: k });
    if (this.sentCodes >= tr.cipher.length) this.finish();
  }

  private finish(): void {
    const tr = this.current!;
    tr.t1 = this.sim.now;
    // the last rows come off the reperforator a moment later
    this.timers.push(this.sim.after(REPERFORATOR_CYCLE * 2, () => this.done.emit(tr), 'the reperforator punches the last row'));
  }

  dispose(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.punch.dispose();
    this.charSent.clear();
    this.charReceived.clear();
    this.done.clear();
  }
}
