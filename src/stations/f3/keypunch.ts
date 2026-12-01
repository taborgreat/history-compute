/**
 * F3's keypunch: an IBM 026 Printing Card Punch (1949), the FORTRAN key set.
 * A person types on its combination keyboard (the keyboard part's
 * layout('ibm-026-fortran'): letters in alphabetic shift, figures with NUM
 * held); each key punches one column (its holes in the card code) and the
 * card steps on to the next column. Blank columns before the first character
 * are skipped by the program card on the drum; the REL key feeds the card out
 * to the stacker, the FEED key a blank one in. A hole cannot be taken back: a
 * mistake means punching the card again.
 *
 * The punching itself is the punched-card part's CardPunch ('line' mode: a
 * column a stroke); the keys are the keyboard part's, so the view draws them
 * going down. The typist's pace is the person's, not the machine's; the
 * machine's own speeds are the 026 manual's (A24-0520-3, p. 5).
 */
import { CARD_ROWS, punchesFor } from '../../codes/card';
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { createKeyboard, IBM_026_SPEEDS, layout, type Keyboard } from '../../parts/keyboard';
import { CardPunch, IBM_80, PunchedCard } from '../../parts/punched-card';

/** The 026's mechanism: a column punched and the card escaped on in about 60 ms (assumed; it kept up with any typist). */
export const PUNCH_STROKE: Time = ms(45);
export const PUNCH_ESCAPE: Time = ms(15);
/** A blank card into the column-1 position: "in one-fourth of a second" (A24-0520-3, p. 5). */
export const FEED_US: Time = ms(IBM_026_SPEEDS.feedSeconds * 1000);
/** Skipping and card release: "80 columns per second" (A24-0520-3, p. 5), a column in 12.5 ms. */
export const SKIP_US: Time = ms(1000 / IBM_026_SPEEDS.skipColumnsPerSecond);
/** The REL key from column `column` (0-based: the next to punch): the card runs out past column 80 at 80 columns a second. */
export const releaseUs = (column: number): Time => Math.max(1, 80 - column) * SKIP_US;
/** Keystrokes: a keypunch operator from a coding sheet, and a programmer punching his own correction (assumed, about 10,000 and 6,000 strokes an hour). */
export const OPERATOR_KEY_US: Time = ms(360);
export const PROGRAMMER_KEY_US: Time = ms(600);
/** How long a key is held down in a stroke. */
const KEY_HOLD: Time = PUNCH_STROKE;

export type Typist = 'the keypunch operator' | 'you';

export interface KeyStroke {
  ch: string;
  col: number;
  t: Time;
  by: Typist;
}

export class Keypunch {
  readonly punch: CardPunch;
  /** The 026's combination keyboard, FORTRAN keytops (the keyboard part). */
  readonly keyboard: Keyboard;
  /** Each column keyed (for the sound, and the typist's hands). */
  readonly keyed = new Emitter<KeyStroke>();
  /** A card fed out to the stacker, finished. */
  readonly released = new Emitter<{ card: PunchedCard; text: string; by: Typist }>();
  /** The card in the punch station, or null. */
  card: PunchedCard | null = null;
  /** The next column to punch (0-based). */
  column = 0;
  /** Who is at the keyboard now. */
  typist: Typist | null = null;
  /** Cards punched today, columns keyed. */
  cards = 0;
  strokes = 0;
  private plan: EventHandle[] = [];
  private typed = '';

  constructor(private readonly sim: Sim) {
    this.punch = new CardPunch(sim, { mode: 'line', strokeUs: PUNCH_STROKE, moveUs: PUNCH_ESCAPE, loadUs: 0 });
    this.keyboard = createKeyboard(sim, layout('ibm-026-fortran'));
  }

  get busy(): boolean {
    return this.plan.length > 0 || this.typist !== null;
  }

  /** What has been punched into the card in the punch so far. */
  get text(): string {
    return this.typed;
  }

  /** Feed a blank card: the FEED key. */
  feed(by: Typist = 'you'): void {
    if (this.card) return;
    this.stroke('feed', by);
    this.card = new PunchedCard(IBM_80, '');
    this.column = 0;
    this.typed = '';
    this.typist = by;
  }

  /** One key: its character punched into the current column (a character with no key does nothing). */
  key(ch: string, by: Typist = 'you'): boolean {
    const up = ch.toUpperCase();
    const k = up === ' ' ? { key: this.keyboard.key('space')!, alt: false } : this.keyboard.keyFor(up);
    if (!k || !this.punchColumn(up, by)) return false;
    // the key goes down; a figure is keyed with NUM held (the keyboard rests in alphabetic shift)
    if (k.alt) {
      this.keyboard.press('num', true, this.hand(by));
      this.keyboard.pressAt(this.sim.now + KEY_HOLD, 'num', false, this.hand(by));
    }
    this.stroke(k.key.id, by);
    return true;
  }

  /**
   * A key pressed on the keyboard itself (a click on the 3D key): a character
   * key punches its character in the shift the keyboard is in (NUM held:
   * numeric), the space bar spaces. The other keys only go down here: what
   * they do is the station's (REL puts the card back in the deck).
   */
  pressKey(id: string, down: boolean, by: Typist = 'you'): void {
    this.keyboard.press(id, down, this.hand(by));
    if (!down) return;
    const d = this.keyboard.key(id);
    if (!d || !this.card) return;
    if (d.kind === 'space') this.punchColumn(' ', by);
    else if (d.kind === 'char') {
      const ch = this.keyboard.isDown('num') ? (d.alt ?? d.char) : d.char;
      if (ch) this.punchColumn(ch, by);
    }
  }

  /** Punch a character into the current column and step on (no key). */
  private punchColumn(up: string, by: Typist): boolean {
    if (!this.card) this.feed(by);
    if (this.column >= 80) return false;
    const p = up === ' ' ? [] : punchesFor(up, '026-fortran');
    if (p === null) return false;
    const col = this.column;
    if (p.length)
      this.punch.punchColumn(
        this.card!,
        col,
        p.map((r) => CARD_ROWS.indexOf(r)),
      );
    this.typed = (this.typed + ' '.repeat(Math.max(0, col - this.typed.length))).slice(0, col) + up;
    this.column++;
    this.strokes++;
    this.keyed.emit({ ch: up, col, t: this.sim.now, by });
    return true;
  }

  /** A key goes down and comes up again: the operator's stroke, or yours from your keyboard. */
  private stroke(id: string, by: Typist): void {
    this.keyboard.tap(id, KEY_HOLD, this.hand(by));
  }

  private hand(by: Typist): 'hand' | 'auto' {
    return by === 'you' ? 'hand' : 'auto';
  }

  /** The space bar moves on a column; backspace (the key under the card bed) moves back one (the hole stays). */
  space(by: Typist = 'you'): void {
    this.key(' ', by);
  }

  backspace(): void {
    if (this.column > 0) this.column--;
  }

  /** Feed the card out to the stacker: the REL key. */
  release(by: Typist = 'you'): PunchedCard | null {
    const c = this.card;
    if (!c) return null;
    this.stroke('rel', by);
    c.label = this.typed.trimEnd();
    this.card = null;
    this.cards++;
    this.typist = null;
    this.released.emit({ card: c, text: this.typed, by });
    return c;
  }

  /**
   * Punch whole cards at a person's pace: for each line, feed a card, skip
   * the leading blank columns, key every column to the last character,
   * release it. `done` gets the cards when the last is out.
   */
  punchCards(
    lines: readonly string[],
    by: Typist,
    done: (cards: PunchedCard[]) => void,
    keyUs: Time = by === 'you' ? PROGRAMMER_KEY_US : OPERATOR_KEY_US,
  ): Time {
    this.cancel();
    const out: PunchedCard[] = [];
    let t = this.sim.now;
    const at = (dt: number, fn: () => void, label: string) => {
      t += dt;
      const h = this.sim.at(
        t,
        () => {
          this.plan = this.plan.filter((x) => x !== h);
          fn();
        },
        label,
      );
      this.plan.push(h);
    };
    for (const line of lines) {
      const text = line.replace(/\s+$/, '').slice(0, 80);
      at(FEED_US, () => this.feed(by), 'a blank card drops into the punch station');
      let first = text.search(/\S/);
      if (first < 0) first = text.length;
      for (let c = 0; c < text.length; c++) {
        const ch = text[c];
        if (c < first) at(SKIP_US, () => this.skipColumn(by), 'the program card skips a column');
        else at(keyUs, () => this.key(ch, by), `key ${ch}`);
      }
      at(
        releaseUs(text.length),
        () => {
          const card = this.release(by);
          if (card) out.push(card);
        },
        'the card is fed out to the stacker',
      );
    }
    const end = t;
    const h = this.sim.at(
      end,
      () => {
        this.plan = this.plan.filter((x) => x !== h);
        done(out);
      },
      'the cards are punched',
    );
    this.plan.push(h);
    return end;
  }

  /** The program card skips a column: the card moves on with nothing punched and no key pressed. */
  private skipColumn(by: Typist): void {
    this.punchColumn(' ', by);
  }

  /** How long punching these lines takes. */
  static timeFor(lines: readonly string[], keyUs: Time): Time {
    let t = 0;
    for (const line of lines) {
      const text = line.replace(/\s+$/, '').slice(0, 80);
      const first = Math.max(0, text.search(/\S/));
      t += FEED_US + releaseUs(text.length) + first * SKIP_US + (text.length - first) * keyUs;
    }
    return t;
  }

  cancel(): void {
    for (const h of this.plan) this.sim.cancel(h);
    this.plan = [];
    this.punch.cancel();
    if (this.card) this.release(this.typist ?? 'you');
  }

  dispose(): void {
    this.cancel();
    this.punch.dispose();
    this.keyboard.dispose();
    this.keyed.clear();
    this.released.clear();
  }
}
