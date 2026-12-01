/**
 * The message on Turing's tape (spec D1b: "a clerk following a table copies
 * the message from one part of the tape to another. Copying is sending").
 *
 * The clerk writes the message in teleprinter code (ITA2, the five-unit code
 * of Turing's day; src/codes), five squares a letter, unit 1 first, with a #
 * after it. The copy table copies those squares to the right of the #. When a
 * letter's last square of copy is written, that letter has gone out: the copy
 * is read back with the ITA2 table (what the COPY says, which is the message
 * only if the table copied it right).
 */
import { ita2Decoder, ita2Encoder } from '../../codes';
import type { Unit } from '../../contracts/thread';
import { BLANK, type Tape } from './tm';

/** One character of the message as it is written on the tape. */
export interface TapeLetter {
  /** The character from the message. */
  char: string;
  /** Its ITA2 units (a shift may come first; a character ITA2 lacks has none). */
  units: Unit[];
  /** Its squares in the message: [from, to) counted from the first square. */
  from: number;
  to: number;
}

export class CopyJob {
  readonly letters: TapeLetter[] = [];
  /** The message's squares, '0' and '1'. */
  readonly squares: string[] = [];
  /** Where the # is (the message starts at square 0). */
  readonly sep: number;
  /** Letters whose copy is complete. */
  delivered = 0;
  /** Squares of copy written so far (from the square after the #). */
  copied = 0;
  /** True once the clerk has finished writing the message on the tape. */
  written = false;

  constructor(
    chars: readonly string[],
    /** The id of the message these characters came from. */
    readonly messageId: string | null,
  ) {
    const enc = ita2Encoder();
    for (const char of chars) {
      const units = enc.encode(char);
      const from = this.squares.length;
      for (const u of units) for (const b of u.bits ?? []) this.squares.push(b ? '1' : '0');
      this.letters.push({ char, units, from, to: this.squares.length });
    }
    this.sep = this.squares.length;
  }

  /** The squares the clerk writes: the message, then the #. */
  cells(): { pos: number; sym: string }[] {
    return [...this.squares.map((sym, pos) => ({ pos, sym })), { pos: this.sep, sym: '#' }];
  }

  /** The tape as the input line shows it. */
  inputText(): string {
    return `${this.squares.join('')}#`;
  }

  /** The units as written on the form ('11111 10100 …'). */
  form(): string {
    return this.letters
      .flatMap((l) => l.units.map((u) => u.code))
      .join(' ');
  }

  get complete(): boolean {
    return this.delivered >= this.letters.length;
  }

  /** The copy's squares so far, as '0'/'1' (anything else written there reads as a space, 0). */
  copySquares(tape: Tape, n = this.squares.length): string[] {
    const out: string[] = [];
    for (let i = 0; i < n; i++) out.push(tape.get(this.sep + 1 + i));
    return out;
  }

  /** True when the copy holds exactly the message's squares. */
  copyMatches(tape: Tape): boolean {
    return this.copySquares(tape).join('') === this.squares.join('') && tape.get(this.sep + 1 + this.squares.length) === BLANK;
  }

  /** What the copy decodes to, letter by letter, up to letter `upto` (exclusive). */
  readCopy(tape: Tape, upto: number): string[] {
    const dec = ita2Decoder();
    const texts: string[] = [];
    for (let k = 0; k < upto; k++) {
      const l = this.letters[k];
      let text = '';
      for (let s = l.from; s < l.to; s += 5) {
        let c = 0;
        for (let b = 0; b < 5; b++) if (tape.get(this.sep + 1 + s + b) === '1') c |= 1 << b;
        text += dec.push(c);
      }
      texts.push(text);
    }
    return texts;
  }

  /**
   * After every step: how far has the copy grown? Returns the letters whose
   * copy is complete now, with what each copy reads as.
   */
  update(tape: Tape): { letter: TapeLetter; text: string }[] {
    while (this.copied < this.squares.length && tape.get(this.sep + 1 + this.copied) !== BLANK) this.copied++;
    const done: { letter: TapeLetter; text: string }[] = [];
    if (this.delivered >= this.letters.length || this.letters[this.delivered].to > this.copied) return done;
    let upto = this.delivered;
    while (upto < this.letters.length && this.letters[upto].to <= this.copied) upto++;
    const texts = this.readCopy(tape, upto);
    for (let k = this.delivered; k < upto; k++) done.push({ letter: this.letters[k], text: texts[k] });
    this.delivered = upto;
    return done;
  }

  /** Start the copy over (the tape was put back as written); letters already gone out stay gone. */
  restart(): void {
    this.copied = 0;
  }
}
