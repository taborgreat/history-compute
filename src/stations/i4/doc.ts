/**
 * The letter as a document: a heading, a greeting, the body (where the
 * message is typed) and a closing, each a paragraph with its looks. What is
 * typed into the body is matched against the shared message: as far as it
 * agrees with the message (in the characters the keyboard can type), those
 * characters are the message's, and they are what the printer carries on.
 * A character no key types (an accent, a letter outside ASCII) is passed over.
 */
import type { Courier } from '../../contracts/thread';
import { chars } from '../../thread/store';
import { asAscii } from './common';
import type { Line, Looks, Para, ParaRole } from './letter';
import type { DocLine } from './printer';

/** The text area's left and top on the page, in screen dots from the window's content area (the drawing indents by 4). */
const INDENT = 4;

export class LetterDoc {
  readonly paras: Para[];
  /** The paragraph typing goes into (the caret sits at its end). */
  caret: number;
  readonly body: number;
  /** The message as it can be typed here, and for each typed character how far into the message it reaches. */
  private readonly typeable: string;
  private readonly reach: number[];
  private readonly sentBase: number;
  private readonly msgId: string | null;
  private readonly total: number;

  constructor(
    private readonly courier: Courier,
    typeableChar: (ch: string) => boolean,
    opts: { heading: string; greeting: string; closing: string },
  ) {
    const m = courier.message;
    this.msgId = m?.id ?? null;
    this.sentBase = m?.sent ?? 0;
    const rest = chars(m?.text ?? '').slice(this.sentBase);
    this.total = rest.length;
    let t = '';
    const reach: number[] = [];
    rest.forEach((c, i) => {
      for (const ch of asAscii(c)) {
        if (!typeableChar(ch)) continue;
        t += ch;
        reach.push(i + 1);
      }
    });
    this.typeable = t;
    this.reach = reach;
    const plain: Looks = { size: 12, align: 'left', underline: false };
    this.paras = [
      { role: 'heading', text: opts.heading, looks: { ...plain } },
      { role: 'greeting', text: opts.greeting, looks: { ...plain } },
      { role: 'body', text: '', looks: { ...plain } },
      { role: 'closing', text: opts.closing, looks: { ...plain } },
    ];
    this.body = 2;
    this.caret = this.body;
  }

  para(role: ParaRole): Para {
    return this.paras.find((p) => p.role === role)!;
  }

  /** Type a character at the caret (a newline from RETURN). */
  type(ch: string): void {
    const p = this.paras[this.caret];
    if (!p) return;
    p.text += ch;
  }

  /** BS: take back the last character typed in the caret's paragraph. */
  backspace(): void {
    const p = this.paras[this.caret];
    if (p && p.text.length) p.text = p.text.slice(0, -1);
  }

  setLooks(patch: Partial<Looks>, which = this.caret): void {
    const p = this.paras[which];
    if (p) p.looks = { ...p.looks, ...patch };
  }

  /** Is this still the message the document was started for? */
  get current(): boolean {
    return (this.courier.message?.id ?? null) === this.msgId;
  }

  /** What is still to type of the message here, as the keyboard types it. */
  rest(): string {
    return this.current ? this.typeable.slice(this.matched()) : '';
  }

  /** The next character of the message to type here, or null when it is all in. */
  nextToType(): string | null {
    const n = this.matched();
    return n < this.typeable.length ? this.typeable[n] : null;
  }

  /** How many of the typeable characters the body holds, in order, from its start. */
  matched(): number {
    if (!this.current) return 0;
    const b = this.paras[this.body].text;
    let p = 0;
    while (p < this.typeable.length && p < b.length && (b[p] === this.typeable[p] || (b[p] === '\n' && this.typeable[p] === ' '))) p++;
    return p;
  }

  /** How far into the message (from where this bench took it up) the body reaches: passed-over characters count once reached. */
  consumed(): number {
    const p = this.matched();
    let c = p ? this.reach[p - 1] : 0;
    if (p === this.typeable.length) c = this.total;
    return c;
  }

  /** The whole message is in the letter. */
  get complete(): boolean {
    return this.current && this.consumed() >= this.total;
  }

  /** The message's characters typed so far, as the body holds them. */
  typedMessage(): string {
    return this.paras[this.body].text.slice(0, this.matched());
  }

  /** Where the message stands in the shared thread: its index for the body's k-th character, or −1. */
  messageIndex(k: number): number {
    if (!this.current || k >= this.matched()) return -1;
    // the message index of typeable character k: the last message character it came from
    return this.sentBase + this.reach[k] - 1;
  }

  /** The message index this letter reaches (sent base + consumed). */
  reachesTo(): number {
    return this.sentBase + this.consumed();
  }

  /** The drawn lines, as the printer gets them: positions in the text area's screen dots, and which characters are the message's. */
  docLines(lines: readonly Line[]): DocLine[] {
    return lines.map((l) => {
      const message: number[] = [];
      for (let i = 0; i < l.text.length; i++) message.push(l.para === this.body ? this.messageIndex(l.start + i) : -1);
      return { text: l.text, size: l.size, x: l.x + INDENT, baseline: l.baseline, underline: l.underline, message };
    });
  }
}
