/**
 * A teleprinter circuit (D4, D5, E3, and D7's Teletype from Aberdeen),
 * headless: an operator types the message on
 * a teleprinter at a typist's pace; each key sends its five-unit combination
 * (ITA2, with a letters or figures shift when the case changes) as a
 * start-stop character on the line (core/serial.ts: 45.45 baud, the
 * 60-words-a-minute machine, unless another format is given); the
 * teleprinter at the far end prints each character as it arrives.
 *
 *   const tp = new TeleprinterLine(sim, courier, {
 *     typist: { perKey: ms(200), settle: sec(1.5) }, operator: 'the far operator', pronoun: 'his',
 *     sender: 'the far office’s teleprinter', printer: 'the teleprinter at your friend’s desk',
 *     deliver: 'printed on the roll at your friend’s desk', quietUs: sec(1),
 *   });
 *   tp.bindWire(wire);        // the line on the Wire lens, each printed character marked under it
 *   tp.send();                // the operator types what remains of the message (send(n): the next n)
 *   tp.printed.on((ch) => …);  tp.done.on(() => …);  tp.incoming.on((t) => …);
 *
 * The operator sits down to it (`typist.settle`), then strikes a key every
 * `typist.perKey`; a combination waits its turn on the line if the one before
 * is still going. A character has gone out when its last combination has: the
 * message moves on (courier.advance) and the trail records encode (the
 * sending teleprinter, from its keys), send (the teleprinter) and carry (the
 * line). A character ITA2 has no combination for sends nothing and goes out
 * with the one before it. At the far end each printed character is received
 * (courier.receive) and recorded as decode (and deliver, if the options say
 * what delivering is). With `quietUs`, a start unit after the line has been
 * quiet that long is a telegram coming in: `incoming` fires and `calls` counts.
 * The trail's words are the station's: `carrier` names the line on the carry
 * entry when its signal has another name, and `encoded` / `decoded` shape the
 * encode and decode forms (D7 keeps only their last characters).
 */
import { combinationOf, ita2Decoder, ita2Encoder, type Ita2Options } from '../../codes';
import type { Courier } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { charTime, FORMATS, SerialRx, SerialTx, type SerialFormat } from '../../core/serial';
import { Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import type { WireRecorder, WireTrack } from '../../core/wire';

export interface TeleprinterLineOptions {
  /** The typist's pace: a key every `perKey` µs, the first one `settle` µs after send(). */
  typist: { perKey: Time; settle: Time };
  /** Who types, for the sim's event labels ('the far operator'). */
  operator: string;
  /** Their hands, for the label when they stop ('his', 'her'; default 'their'). */
  pronoun?: string;
  /** The sending teleprinter, on the trail: encode is '<sender>, from its keys', send is '<sender>'. */
  sender: string;
  /** The teleprinter that prints at the far end, on the trail (decode, deliver). */
  printer: string;
  /** What delivering is, if the printing is the delivery ('printed on the roll at your friend’s desk'): a deliver entry. */
  deliver?: string;
  /** The line: its signal's name and the carry entry's who (default 'the teleprinter line'). */
  lineName?: string;
  /** The carry entry's who, when it is not the line's signal name ('the Teletype line, Aberdeen to Philadelphia'; default `lineName`). */
  carrier?: string;
  /** The carry entry's form for n five-unit combinations so far (default '<n> five-unit combinations'). */
  carried?: (combinations: number) => string;
  /** The encode entry's form from the combinations sent so far (default: all of them; D7 keeps the last 120 characters). */
  encoded?: (form: string) => string;
  /** The decode entry's form from the text printed so far (default: all of it; D7 keeps the last 80 characters). */
  decoded?: (text: string) => string;
  /** Start-stop framing (default FORMATS.teleprinter60wpm: 45.45 baud, 1.42 stop units). */
  format?: SerialFormat;
  /** The code's options (`variant: 'us-tty'` for an American Teletype). */
  code?: Ita2Options;
  /** A start unit after the line has been quiet this long begins a telegram (`incoming`, `calls`). Default: not watched. */
  quietUs?: Time;
  /** The Wire lens track (bindWire): its label (default 'Teleprinter line') and whether each printed character is marked under it (default true). */
  wire?: { label?: string; letters?: boolean };
}

export class TeleprinterLine {
  readonly format: SerialFormat;
  readonly line: Signal<boolean>;
  readonly tx: SerialTx;
  readonly rx: SerialRx;
  /** A telegram starts coming in: the first start unit after a quiet line (only with `quietUs`). */
  readonly incoming = new Emitter<Time>();
  /** A character printed at the far end. */
  readonly printed = new Emitter<string>();
  /** The operator has typed all that was asked. */
  readonly done = new Emitter<void>();
  /** What the far teleprinter has printed (this visit). */
  text = '';
  /** The combinations sent, as the trail shows them ('(nothing)' for a character with none). */
  form = '';
  typing = false;
  /** Telegrams that have started coming in (with `quietUs`). */
  calls = 0;
  /** When the line last changed. */
  lastActivity: Time = -Infinity;
  private readonly enc: ReturnType<typeof ita2Encoder>;
  private readonly dec: ReturnType<typeof ita2Decoder>;
  private timers: EventHandle[] = [];
  private track: WireTrack | null = null;
  /** Characters on their way out: combinations still to go, and characters with none (sent as nothing) right after. */
  private queue: { left: number; after: number }[] = [];

  constructor(
    private readonly sim: Sim,
    private readonly courier: Courier,
    readonly opts: TeleprinterLineOptions,
  ) {
    this.format = opts.format ?? FORMATS.teleprinter60wpm;
    this.enc = ita2Encoder(opts.code);
    this.dec = ita2Decoder(opts.code);
    this.line = new Signal<boolean>(sim, opts.lineName ?? 'the teleprinter line', true);
    this.tx = new SerialTx(sim, this.format, this.line);
    this.rx = new SerialRx(sim, this.format, this.line);
    this.line.on((c) => {
      const quiet = opts.quietUs;
      if (quiet !== undefined && c.prev === true && c.value === false && c.t - this.lastActivity >= quiet) {
        this.calls++;
        this.incoming.emit(c.t);
      }
      this.lastActivity = c.t;
    });
    this.tx.sent.on(() => {
      const head = this.queue[0];
      if (!head || --head.left > 0) return;
      this.queue.shift();
      for (let k = 0; k <= head.after; k++) this.wentOut();
    });
    this.rx.received.on((r) => {
      const ch = this.dec.push(r.code);
      this.track?.mark(r.t - charTime(this.format), r.t, ch === ' ' ? '␣' : ch || (r.code === 0x1b ? 'FIGS' : r.code === 0x1f ? 'LTRS' : '·'), 1);
      if (!ch) return;
      this.text += ch;
      this.courier.receive(ch);
      this.courier.record('decode', 'machine', opts.printer, opts.decoded ? opts.decoded(this.text) : this.text);
      if (opts.deliver) this.courier.record('deliver', 'machine', opts.printer, opts.deliver);
      this.printed.emit(ch);
    });
  }

  /** Show the line on the Wire lens (with each printed character marked under it, unless `wire.letters` is false). */
  bindWire(wire: WireRecorder): void {
    const track = wire.track({ id: 'line', label: this.opts.wire?.label ?? 'Teleprinter line', kind: 'digital', high: 'mark', low: 'space', color: '#6fd3ff' });
    track.bind(this.line);
    if (this.opts.wire?.letters !== false) this.track = track;
  }

  /** The operator types the next n characters of the message (all that remain if n is omitted). */
  send(n?: number): void {
    if (this.typing) return;
    const rest = Array.from(this.courier.remaining());
    const count = Math.min(n ?? rest.length, rest.length);
    if (count <= 0) return;
    this.typing = true;
    const { perKey, settle } = this.opts.typist;
    const who = this.opts.operator;
    let t = this.sim.now + settle;
    for (let i = 0; i < count; i++) {
      const ch = rest[i];
      this.timers.push(
        this.sim.at(t, () => {
          const units = this.enc.encode(ch);
          const codes = units.map((u) => combinationOf(u));
          this.form += (this.form ? ' ' : '') + (units.length ? units.map((u) => u.code).join(' ') : '(nothing)');
          // the character has gone out when its last combination has (queued behind any still going)
          if (!codes.length) {
            if (this.queue.length) this.queue[this.queue.length - 1].after++;
            else this.wentOut();
            return;
          }
          this.queue.push({ left: codes.length, after: 0 });
          for (const code of codes) this.tx.send(code);
        }, `${who} types ${ch === ' ' ? 'a space' : ch}`),
      );
      t += perKey;
    }
    this.timers.push(
      this.sim.at(t, () => {
        this.typing = false;
        this.timers = [];
        this.done.emit();
      }, `${who} lifts ${this.opts.pronoun ?? 'their'} hands`),
    );
  }

  private wentOut(): void {
    const o = this.opts;
    const n = this.form.split(' ').length;
    this.courier.advance(1);
    this.courier.record('encode', 'machine', `${o.sender}, from its keys`, o.encoded ? o.encoded(this.form) : this.form);
    this.courier.record('send', 'machine', o.sender, `start-stop characters at ${this.format.baud} baud`);
    this.courier.record('carry', 'machine', o.carrier ?? o.lineName ?? 'the teleprinter line', o.carried ? o.carried(n) : `${n} five-unit combinations`);
  }

  /** Typing, a character still on the line, or one still being received. */
  get busy(): boolean {
    return this.typing || !this.tx.idle || this.rx.busy;
  }

  /** The operator stops typing (combinations already on the line still go). */
  stop(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.timers = [];
    this.typing = false;
  }

  dispose(): void {
    this.stop();
    this.incoming.clear();
    this.printed.clear();
    this.done.clear();
  }
}
