/**
 * Devices on a System/360 channel: the IBM 2540 card reader (1,000 cards a
 * minute) and the IBM 1403 printer through its 2821 control unit, built on the
 * parts library's card reader and line printer.
 *
 *   2540 reader, X'00C'   READ (02): one card's 80 columns into storage as EBCDIC bytes
 *                         (the 029 card code), the card into the stacker. No card left: the
 *                         status has UNIT EXCEPTION (the end of the deck).
 *   1403 printer, X'00E'  WRITE, then space: 01 none, 09 one line, 11 two, 19 three, 89 skip to
 *                         channel 1 (a new form); immediate carriage: 0B, 13, 1B space, 8B skip.
 *
 * Simplifications (named in F4's Then panel): channel end and device end come
 * together, when the card has been read or the line printed (the 2821's print
 * buffer let channel end come sooner); the channel's own response time and
 * its cycle stealing are not counted; the read checks, the punch side of the
 * 2540 and the carriage tape's other channels are not modelled.
 */
import { charFor } from '../../../codes/card';
import { ebcdicByte, ebcdicChar } from '../../../codes/ebcdic';
import { Emitter } from '../../../core/emitter';
import type { Sim } from '../../../core/sim';
import { ms, type Time } from '../../../core/time';
import { LinePrinter, type LinePrinterSpec, IBM_1403_MODEL_2 } from '../../../parts/line-printer';
import { CardReader, IBM_NINE_EDGE_FIRST, type PunchedCard } from '../../../parts/punched-card';
import { STATUS, type Device360 } from './s360';

/** The 2540 reads 1,000 cards a minute: 60 ms a card. */
export const READER_2540_US: Time = ms(60);

/** The 1403's PN arrangement for System/360: 26 letters, 10 digits and 24 special characters of EBCDIC (60). */
export const CHAIN_PN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789¢.<(+|&!$*);¬-/,%_>?:#@\'="';

export const IBM_1403_PN: LinePrinterSpec = { ...IBM_1403_MODEL_2, name: 'IBM 1403 Model 2 (PN arrangement)', chainSet: CHAIN_PN };

/** A card's 80 columns as EBCDIC bytes (an unknown punch combination reads as a blank). */
export function cardBytes(card: PunchedCard): number[] {
  const out: number[] = [];
  for (let c = 0; c < 80; c++) {
    const ch = charFor(card.ibmColumn(c), '029');
    out.push(ch === null ? 0x40 : (ebcdicByte(ch) ?? 0x40));
  }
  return out;
}

export class Reader2540 implements Device360 {
  readonly address: number;
  readonly name = '2540 card reader';
  /** Cards in the hopper, and those read (in the stacker). */
  readonly hopper: PunchedCard[] = [];
  readonly stacker: PunchedCard[] = [];
  readonly reader: CardReader;
  readonly changed = new Emitter<void>();
  private isBusy = false;

  constructor(
    readonly sim: Sim,
    address = 0x00c,
  ) {
    this.address = address;
    this.reader = new CardReader(sim, { mode: 'row-by-row', senseUs: ms(40), cycleUs: READER_2540_US, rowOrder: IBM_NINE_EDGE_FIRST });
  }

  get busy(): boolean {
    return this.isBusy;
  }

  load(cards: PunchedCard[]): void {
    this.hopper.push(...cards);
    this.changed.emit();
  }

  clear(): void {
    this.hopper.length = 0;
    this.stacker.length = 0;
    this.changed.emit();
  }

  exec(cmd: number, io: { count: number; put(i: number, b: number): void }, done: (r: { status: number; moved: number }) => void): void {
    const kind = cmd & 3;
    this.isBusy = true;
    if (kind === 2) {
      const card = this.hopper.shift();
      if (!card) {
        this.sim.after(ms(5), () => {
          this.isBusy = false;
          done({ status: STATUS.channelEnd | STATUS.deviceEnd | STATUS.unitException, moved: 0 });
        }, 'the hopper is empty: unit exception');
        return;
      }
      // the card feeds (a third of the cycle), then passes the brushes 9-edge first
      this.sim.after(READER_2540_US - ms(40), () => {
        this.reader.travel.go(this.reader.travel.target + 1, ms(15), 'inOut');
        this.reader.read(card, () => {
          const bytes = cardBytes(card);
          const n = Math.min(80, io.count);
          for (let i = 0; i < n; i++) io.put(i, bytes[i]);
          this.stacker.push(card);
          this.isBusy = false;
          this.changed.emit();
          done({ status: STATUS.channelEnd | STATUS.deviceEnd, moved: n });
        });
      }, 'the 2540 feeds a card');
      return;
    }
    // control (feed, select stacker) and anything else: a no-op that ends at once
    this.sim.after(ms(1), () => {
      this.isBusy = false;
      done({ status: STATUS.channelEnd | STATUS.deviceEnd, moved: 0 });
    }, 'the reader accepts a control command');
  }

  dispose(): void {
    this.reader.dispose();
    this.changed.clear();
  }
}

export class Printer1403 implements Device360 {
  readonly address: number;
  readonly name = '1403 printer';
  readonly printer: LinePrinter;
  /** Every line as EBCDIC bytes (exactly what the channel sent), for comparing two runs byte for byte. */
  readonly records: number[][] = [];
  private isBusy = false;
  /** Spacing owed: the last write's "space after", plus any immediate spacing (or a skip to a new form). */
  private owed: number | 'form' = 1;

  constructor(
    readonly sim: Sim,
    address = 0x00e,
    spec: LinePrinterSpec = IBM_1403_PN,
  ) {
    this.address = address;
    this.printer = new LinePrinter(sim, spec);
  }

  get busy(): boolean {
    return this.isBusy;
  }

  private add(n: number | 'form'): void {
    this.owed = n === 'form' || this.owed === 'form' ? 'form' : this.owed + n;
  }

  exec(cmd: number, io: { count: number; bytes: number[] }, done: (r: { status: number; moved: number }) => void): void {
    const kind = cmd & 3;
    this.isBusy = true;
    if (kind === 1) {
      const bytes = io.bytes.slice(0, Math.min(io.count, this.printer.spec.positions));
      this.records.push(bytes);
      const text = bytes.map((b) => ebcdicChar(b) || ' ').join('');
      const before = this.owed;
      this.owed = 0;
      const after = cmd >> 3;
      // write commands: the high bits say what to do after printing
      if (cmd === 0x89) this.owed = 'form';
      else if (after >= 1 && after <= 3) this.owed = after;
      this.printer.print(text.replace(/�/g, ' '), {
        before,
        done: () => {
          this.isBusy = false;
          done({ status: STATUS.channelEnd | STATUS.deviceEnd, moved: bytes.length });
        },
      });
      return;
    }
    if (kind === 3) {
      // immediate carriage: space 1, 2, 3 lines, or skip to channel 1
      const n: number | 'form' = cmd === 0x8b ? 'form' : (cmd >> 3) & 3;
      this.add(n);
      const t = n === 'form' ? this.printer.spaceUs(this.printer.spec.formLines / 2) : this.printer.spaceUs(n);
      this.sim.after(Math.max(ms(1), t), () => {
        this.isBusy = false;
        done({ status: STATUS.channelEnd | STATUS.deviceEnd, moved: 0 });
      }, 'the carriage moves');
      return;
    }
    this.sim.after(ms(1), () => {
      this.isBusy = false;
      done({ status: STATUS.channelEnd | STATUS.deviceEnd | STATUS.unitCheck, moved: 0 });
    }, 'a command the printer does not have');
  }

  dispose(): void {
    this.printer.dispose();
  }
}
