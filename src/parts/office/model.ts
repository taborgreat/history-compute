/**
 * A telegraph office's sending position (D1, D2, D3), headless: an operator
 * keys the message onto a line in Morse, letter by letter at a set speed with
 * real Morse timing (the codes library), on a real key (A2's key part) in a
 * real line circuit (battery, key, line, the far office's relay as the load).
 * The far office is off the bench: what it hears is another station's
 * business, so nothing here decodes.
 *
 *   const sender = new LineSender(sim, courier, { wpm: 15, variant: 'international', volts: 60, lineOhms: 1200, who: 'the operator' });
 *   sender.bindWire(wire);                 // the key and the line current on the Wire lens
 *   sender.send('the south line');         // keys what remains of the message (or send(line, n): the next n characters)
 *   sender.sentChar.on((ch) => …);  sender.done.on((n) => …);
 *
 * As each character goes out it moves the message on (courier.advance) and
 * records encode (the operator), send (the key and battery) and carry (the
 * line). Timing is the codes library's (morse.ts; for International, ITU-R
 * M.1677-1 §2): the hand settles on the key for 3 units; each letter's
 * elements and the gaps inside it as morseTiming gives them; 3 units between
 * the letters of a word and 7 between words, however many spaces stand
 * between them; a sign Morse has no signal for takes no time. The hand comes
 * off the key a letter gap after the last letter (a word gap if the batch ends
 * at a space). A space goes out when its word gap is over; a batch that starts
 * at a space starts with the next word once the hand has settled.
 */
import { defaultTiming, encodeMorse, isSpace, morseTiming, morseUnitUs, type MorseVariant } from '../../codes';
import type { Courier } from '../../contracts/thread';
import { Circuit } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import { numSignal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import type { WireRecorder, WireTrack } from '../../core/wire';
import { createKey, type TelegraphKey } from '../key/model';
import { createLine, type LineWire } from '../wire/model';

export interface SenderOptions {
  wpm: number;
  variant: MorseVariant;
  /** Volts on the line and its resistance (the far relay included). */
  volts: number;
  lineOhms: number;
  /** Who keys ('the south line’s operator'). */
  who: string;
}

export class LineSender {
  readonly key: TelegraphKey;
  readonly circuit: Circuit;
  readonly line: LineWire;
  readonly current: ReturnType<typeof numSignal>;
  /** Fires when a character has gone out. */
  readonly sentChar = new Emitter<string>();
  /** Fires when a batch is finished. */
  readonly done = new Emitter<number>();
  lineName = 'the line';
  /** The Morse sent so far this visit, as the operator's hand made it. */
  form = '';
  sending = false;
  startedAt: number | null = null;
  finishedAt: number | null = null;
  charsSent = 0;
  private timers: EventHandle[] = [];
  private keyTrack: WireTrack | null = null;
  private lineTrack: WireTrack | null = null;

  constructor(
    private readonly sim: Sim,
    private readonly courier: Courier,
    readonly opts: SenderOptions,
  ) {
    this.key = createKey(sim, 'the operator’s key');
    this.current = numSignal(sim, 'line current', 0);
    const c = (this.circuit = new Circuit(sim, 'the outgoing line'));
    const top = c.node('battery +');
    const keyed = c.node('after the key');
    const far = c.node('the far office');
    c.battery('office battery', top, c.gnd, opts.volts, 2);
    this.key.contact(c, top, keyed, 'NO', 'key contact');
    this.line = createLine(c, keyed, far, { miles: Math.max(1, (opts.lineOhms - 150) / 18), wire: 'iron-no9', name: 'line' });
    c.resistor('the far office’s relay (150 Ω)', far, c.gnd, 150);
    c.solved.on(() => this.current.set(this.line.current));
  }

  get unitUs(): number {
    return morseUnitUs(this.opts.wpm, this.opts.variant);
  }

  /** Show the key and the line on the Wire lens. */
  bindWire(wire: WireRecorder): void {
    this.keyTrack = wire.track({ id: 'key', label: 'Operator’s key', kind: 'digital', high: 'down', low: 'up', color: '#ffb347' });
    this.lineTrack = wire.track({ id: 'line', label: 'Line current', kind: 'analog', unit: 'mA', min: 0, max: Math.ceil((1000 * this.opts.volts) / this.opts.lineOhms * 1.3) });
    this.keyTrack.bind(this.key.down);
    this.current.on((ch) => this.lineTrack?.push(ch.value * 1000, ch.t));
  }

  /**
   * Key the next `n` characters of the message on `lineName` (all that remain if n is omitted).
   * Characters Morse has no sign for go as nothing; spaces make one word gap.
   */
  send(lineName: string, n?: number): void {
    if (this.sending) return;
    const rest = Array.from(this.courier.remaining());
    const count = Math.min(n ?? rest.length, rest.length);
    if (count <= 0) return;
    this.lineName = lineName;
    this.sending = true;
    this.startedAt ??= this.sim.now;
    const { wpm, variant } = this.opts;
    const u = this.unitUs;
    const { letterGap, wordGap } = defaultTiming(variant);
    let t = this.sim.now + u * 3; // the hand settles on the key
    let keyed = false; // a letter has gone out in this batch
    let space = false; // a word space stands between the last letter and the next
    /** Characters with no keying of their own since the last letter (spaces, signs Morse lacks): they go out as the gap ends. */
    const quiet: string[] = [];
    const gapEnds = () => {
      if (keyed) t += u * (space ? wordGap : letterGap);
      for (const c of quiet) this.goesOut(c, null, t);
      quiet.length = 0;
      space = false;
    };
    for (let i = 0; i < count; i++) {
      const ch = rest[i];
      const steps = isSpace(ch) ? [] : morseTiming(ch, wpm, variant);
      if (!steps.length) {
        quiet.push(ch);
        if (isSpace(ch)) space = true;
        continue;
      }
      gapEnds();
      for (const s of steps) {
        if (s.down) {
          const at = t;
          this.timers.push(this.sim.at(at, () => this.key.press(true, 'auto'), `${this.opts.who} keys ${ch}`));
          this.timers.push(this.sim.at(at + s.us, () => this.key.press(false, 'auto')));
        }
        t += s.us;
      }
      keyed = true;
      if (this.keyTrack) this.keyTrack.mark(t - u, t, ch.toUpperCase(), 1);
      this.goesOut(ch, encodeMorse(ch, { variant }).map((x) => x.code).join(variant === 'american' ? '  ' : ' '), t);
    }
    gapEnds(); // the hand comes off the key after the last letter's gap
    this.timers.push(
      this.sim.at(t, () => {
        this.sending = false;
        this.finishedAt = this.sim.now;
        this.timers = [];
        this.done.emit(count);
      }, 'the operator lifts his hand'),
    );
  }

  /** At `at` one character has gone out (its Morse `code`, or null for a space or a sign Morse lacks): the message moves on. */
  private goesOut(ch: string, code: string | null, at: number): void {
    this.timers.push(
      this.sim.at(at, () => {
        if (code) this.form += (this.form && !this.form.endsWith(' / ') ? ' ' : '') + code;
        else if (isSpace(ch) && this.form && !this.form.endsWith(' / ')) this.form += ' / ';
        this.courier.advance(1);
        this.charsSent++;
        this.courier.record('encode', 'person', this.opts.who, this.form.trim() || '(nothing Morse can send)');
        this.courier.record('send', 'machine', 'the key and the office battery', `current pulses on ${this.lineName}: ${this.form.trim()}`);
        this.courier.record('carry', 'machine', this.lineName, `${(this.line.current * 1000 || (1000 * this.opts.volts) / this.opts.lineOhms).toFixed(0)} mA pulses, toward the far office`);
        this.sentChar.emit(ch);
      }),
    );
  }

  stop(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.timers = [];
    if (this.key.isDown) this.key.press(false, 'auto');
    this.sending = false;
  }

  dispose(): void {
    this.stop();
    this.key.dispose();
    this.sentChar.clear();
    this.done.clear();
  }
}
