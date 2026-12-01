/**
 * The copy desk: keeps the shared message in step with what YOUR machine puts
 * on the line. Every combination sent (from the keyboard or from the tape) is
 * decoded as the far printer will decode it; when what it prints is the next
 * part of the message, the message moves on. A combination that prints
 * something else is a slip: it goes out and prints, but the message doesn't
 * move. Shifts are free: an operator may shift when they like.
 */
import { FiveUnitDecoder, FiveUnitEncoder, type FiveUnitCode } from '../../codes';
import type { Courier } from '../../contracts/thread';

interface Want {
  /** What the far printer prints for this character of the message ('' if the code can't carry it). */
  form: string;
  /** The message index just past it. */
  end: number;
}

/** What the far printer prints for each character of `text` (with the shifts the code needs), as `[form, sourceIndex]`. */
export function receivedForms(code: FiveUnitCode, text: string, startCase: 'letters' | 'figures' = 'letters'): string[] {
  const src = Array.from(text);
  const enc = new FiveUnitEncoder(code, { shift: startCase });
  const dec = new FiveUnitDecoder(code, { shift: startCase });
  const units = enc.encode(text);
  const forms: string[] = src.map(() => '');
  let si = 0;
  let pending = '';
  for (const u of units) {
    const out = dec.push(u);
    if (u.char === '') {
      pending += out;
      continue;
    }
    while (si < src.length && src[si] !== u.char) si++;
    if (si >= src.length) break;
    forms[si] = pending + out;
    pending = '';
    si++;
  }
  return forms;
}

export class CopyDesk {
  private msgId: string | null = null;
  private wants: Want[] = [];
  private cursor = 0;
  /** How far into the current want's form the line has got. */
  private within = 0;
  private readonly dec: FiveUnitDecoder;
  /** Combinations that printed something the message didn't want next. */
  slips = 0;
  /** What has gone out, as the far end will print it (for the trail). */
  sentForm = '';

  constructor(
    private readonly courier: Courier,
    readonly code: FiveUnitCode,
  ) {
    this.dec = new FiveUnitDecoder(code);
    this.plan();
  }

  /** The case the far printer is in, as far as this desk knows (from what has been sent). */
  get farCase(): 'letters' | 'figures' {
    return this.dec.shift;
  }

  /** What the message still wants printed, from here (for the operator). */
  remainingForm(): string {
    this.ensure();
    return this.wants.slice(this.cursor).map((w) => w.form).join('').slice(this.within);
  }

  /** A combination went out on the line from your machine. Returns what it prints. */
  sent(code: number): string {
    this.ensure();
    const out = this.dec.push(code);
    for (const ch of out) this.take(ch);
    this.sentForm += out;
    if (this.sentForm.length > 4000) this.sentForm = this.sentForm.slice(-4000);
    return out;
  }

  /** The far printer's case was set by something else (an answerback): follow it. */
  followCase(c: 'letters' | 'figures'): void {
    this.dec.shift = c;
  }

  private plan(): void {
    const m = this.courier.message;
    this.msgId = m?.id ?? null;
    this.wants = [];
    this.cursor = 0;
    this.within = 0;
    if (!m) return;
    const rest = Array.from(m.text).slice(m.sent).join('');
    const forms = receivedForms(this.code, rest, this.dec.shift);
    forms.forEach((form, i) => this.wants.push({ form, end: m.sent + i + 1 }));
  }

  private ensure(): void {
    if ((this.courier.message?.id ?? null) !== this.msgId) this.plan();
  }

  private skipEmpty(): void {
    const m = this.courier.message;
    while (this.cursor < this.wants.length && this.wants[this.cursor].form === '') {
      const w = this.wants[this.cursor++];
      if (m && w.end > m.sent) this.courier.advance(w.end - m.sent);
    }
  }

  private take(ch: string): void {
    if (ch < ' ' && ch !== '\r' && ch !== '\n') return; // WRU, the bell: working the machines, not part of the text
    this.skipEmpty();
    const w = this.wants[this.cursor];
    if (!w) return; // beyond the message: line chatter (answerbacks, WRU, tests)
    const lineEnd = w.form === '\r\n' || w.form === '\n';
    if (w.form[this.within] === ch) this.within++;
    else if (w.form === ' ' && ch === '\n') this.within = w.form.length; // CR LF where the message has a space: a line's end
    else if (lineEnd && this.within === 0 && ch === ' ') this.within = w.form.length; // a space where it has a new line
    else {
      if (ch !== ' ' && ch !== '\r' && ch !== '\n') this.slips++; // spacing the message didn't ask for is let pass
      return;
    }
    if (this.within >= w.form.length) {
      this.cursor++;
      this.within = 0;
      const m = this.courier.message;
      if (m && w.end > m.sent) this.courier.advance(w.end - m.sent);
      // characters the code can't carry, at the very end, go with the last one
      if (this.wants.slice(this.cursor).every((x) => x.form === '')) this.skipEmpty();
    }
  }
}
