/**
 * `edit`: a tiny full-screen editor running in the host, behind the terminal
 * interface. It knows the screen only through escape sequences: it keeps a
 * copy of what each line of the screen shows, and after every key sends just
 * enough to make the screen match (a cursor address to the first character
 * that changed, the new characters, an erase to the end of the line), then
 * puts the cursor where you are. This is how screen editors of the late
 * 1970s worked (vi on termcap, later curses), at 9600 baud.
 *
 *   ←→↑↓   move (the VT100's cursor keys in application mode send ESC O A …;
 *          a VT52's send ESC A …)
 *   letters insert where the cursor is; DELETE or BACK SPACE rub out the one before it
 *   RETURN  a new line
 *   PF1 (the VT52's blue key), or ESC then S: send the message
 *   PF2 (the VT52's red key), or ESC then Q: quit
 *
 * The text is shown word-wrapped to the width of the screen. On a terminal
 * with no escape sequences (the VT05) the host runs LineEditor instead: a
 * line at a time, rubbing out backwards, as on paper.
 */
import type { TermCaps } from '../../systems/terminal/glass';
import type { HostLine, Program } from './host';

export interface EditorHooks {
  /** The title on the status line. */
  title: string;
  /** The text to start with. */
  text?: string;
  /** Every change to the text. */
  changed?(text: string): void;
  /** Send: deliver the text; returns what to print afterwards ('sent to friend on tty1'). */
  send?(text: string): string;
}

/** What a person did in the editor (for the mission's wall and the readouts). */
export interface EditorCounts {
  /** Printing characters typed. */
  typed: number;
  /** Cursor keys. */
  moves: number;
  /** Characters rubbed out. */
  erased: number;
  /** Bytes and escape sequences the editor sent to the screen. */
  bytesOut: number;
  sequencesOut: number;
}

export interface DisplayLine {
  start: number;
  end: number;
}

/** Word-wrap text into display lines of at most `width` characters (a line breaks after its last space). */
export function wrapText(text: string, width: number): DisplayLine[] {
  const out: DisplayLine[] = [];
  const n = text.length;
  let i = 0;
  for (;;) {
    let nl = text.indexOf('\n', i);
    if (nl < 0) nl = n;
    if (nl - i <= width) {
      out.push({ start: i, end: nl });
      if (nl >= n) break;
      i = nl + 1;
      continue;
    }
    const sp = text.lastIndexOf(' ', i + width - 1);
    if (sp < i) {
      out.push({ start: i, end: i + width });
      i += width;
    } else {
      out.push({ start: i, end: sp + 1 });
      i = sp + 1;
    }
  }
  return out;
}

export class ScreenEditor implements Program {
  readonly name = 'edit';
  readonly raw = true;
  text: string;
  /** The cursor: an offset into the text. */
  cursor: number;
  readonly counts: EditorCounts = { typed: 0, moves: 0, erased: 0, bytesOut: 0, sequencesOut: 0 };
  /** Running, or finished (sent or quit). */
  done: 'sent' | 'quit' | null = null;
  private io: HostLine | null = null;
  private goal: number | null = null;
  private top = 0;
  private shown: string[] = [];
  private statusShown = '';
  private keyState: 'ground' | 'esc' | 'seq' = 'ground';
  private keySeq = '';

  constructor(readonly hooks: EditorHooks) {
    this.text = hooks.text ?? '';
    this.cursor = this.text.length;
  }

  get caps(): TermCaps {
    return this.io!.caps;
  }

  /** Characters a display line holds: the last column is left alone, so autowrap never happens. */
  get width(): number {
    return this.caps.columns - 1;
  }

  /** Lines of text on the screen (between the status line and the help line). */
  get height(): number {
    return this.caps.rows - 2;
  }

  start(io: HostLine): void {
    this.io = io;
    io.echo = false;
    const tc = io.caps;
    this.shown = [];
    this.statusShown = '';
    this.out((tc.keysOn ?? '') + (tc.clear ?? ''));
    this.out(tc.cup!(tc.rows - 1, 0) + this.helpText());
    this.render();
  }

  stop(io: HostLine): void {
    io.echo = true;
  }

  // --- the screen -------------------------------------------------------------------------------------

  private out(s: string): void {
    if (!s) return;
    this.counts.bytesOut += s.length;
    for (const ch of s) if (ch === '\x1b') this.counts.sequencesOut++;
    this.io!.writeRaw(s);
  }

  private helpText(): string {
    const send = this.caps.type === 'vt52' ? 'blue key' : 'PF1';
    return `Arrows move. DELETE rubs out. RETURN: new line. ${send} or ESC S: send. ESC Q: quit.`.slice(0, this.width);
  }

  /** The display lines, and the cursor's line and column among them. */
  layout(): { lines: DisplayLine[]; line: number; col: number } {
    const lines = wrapText(this.text, this.width);
    const last = lines.length - 1;
    for (let i = 0; i <= last; i++) {
      const l = lines[i];
      const atEnd = this.cursor === l.end && (i === last || this.text[l.end] === '\n');
      if (this.cursor >= l.start && (this.cursor < l.end || atEnd)) return { lines, line: i, col: this.cursor - l.start };
    }
    return { lines, line: last, col: lines[last].end - lines[last].start };
  }

  private status(line: number, col: number): string {
    const left = ` EDIT  ${this.hooks.title}`;
    const right = `line ${line + 1}  column ${col + 1} `;
    const w = this.caps.columns - 1;
    return (left + ' '.repeat(Math.max(1, w - left.length - right.length)) + right).slice(0, w);
  }

  /** Make the screen match the text: send only the lines that changed, then put the cursor in place. */
  render(): void {
    const tc = this.caps;
    const { lines, line, col } = this.layout();
    if (line < this.top) this.top = line;
    if (line >= this.top + this.height) this.top = line - this.height + 1;
    let s = '';
    const st = this.status(line, col);
    if (st !== this.statusShown) {
      const d = firstDiff(this.statusShown, st);
      s += tc.cup!(0, d) + (tc.rev ?? '') + st.slice(d) + (tc.sgr0 ?? '');
      this.statusShown = st;
    }
    for (let k = 0; k < this.height; k++) {
      const dl = lines[this.top + k];
      const want = dl ? this.text.slice(dl.start, dl.end) : '';
      const had = this.shown[k] ?? '';
      if (want === had) continue;
      const d = firstDiff(had, want);
      s += tc.cup!(1 + k, d) + want.slice(d) + (want.length < had.length ? tc.el! : '');
      this.shown[k] = want;
    }
    s += tc.cup!(1 + line - this.top, col);
    this.out(s);
  }

  // --- the keys ------------------------------------------------------------------------------------------

  key(io: HostLine, code: number): void {
    const ch = String.fromCharCode(code);
    if (this.keyState === 'esc') {
      this.keyState = 'ground';
      if (ch === '[' || ch === 'O' || ch === '?') {
        this.keyState = 'seq';
        this.keySeq = ch;
        return;
      }
      // VT52 talk: ESC A … arrows, ESC P blue key, ESC Q red key; and ESC then a letter as a command
      if ('ABCD'.includes(ch)) return this.arrow(ch);
      if (ch === 's' || ch === 'S' || ch === 'P') return this.send();
      if (ch === 'q' || ch === 'Q') return this.quit();
      return;
    }
    if (this.keyState === 'seq') {
      this.keySeq += ch;
      if (code < 0x40 || code > 0x7e) return; // parameters: wait for the final character
      this.keyState = 'ground';
      const sq = this.keySeq;
      const f = sq[sq.length - 1];
      if ((sq[0] === '[' || sq[0] === 'O') && 'ABCD'.includes(f)) return this.arrow(f);
      if (sq === 'OP') return this.send();
      if (sq === 'OQ') return this.quit();
      if (sq === 'OM' || sq === '?M') return this.insert('\n');
      // the keypad's digits, '-', ',' and '.' in application mode
      if ((sq[0] === 'O' || sq[0] === '?') && f >= 'p' && f <= 'y') return this.insert(String.fromCharCode(0x30 + f.charCodeAt(0) - 0x70));
      if ((sq[0] === 'O' || sq[0] === '?') && 'mln'.includes(f)) return this.insert(f === 'm' ? '-' : f === 'l' ? ',' : '.');
      return;
    }
    if (code === 0x1b) {
      this.keyState = 'esc';
      return;
    }
    if (code === 0x7f || code === 0x08) return this.rubout();
    if (code === 0x0d) return this.insert('\n');
    if (code === 0x09) return this.insert(' ');
    if (code >= 0x20 && code < 0x7f) {
      this.counts.typed++;
      return this.insert(ch);
    }
    void io;
  }

  private changed(): void {
    this.hooks.changed?.(this.text);
    this.render();
  }

  private insert(s: string): void {
    this.text = this.text.slice(0, this.cursor) + s + this.text.slice(this.cursor);
    this.cursor += s.length;
    this.goal = null;
    this.changed();
  }

  private rubout(): void {
    if (this.cursor === 0) return;
    this.text = this.text.slice(0, this.cursor - 1) + this.text.slice(this.cursor);
    this.cursor--;
    this.counts.erased++;
    this.goal = null;
    this.changed();
  }

  private arrow(f: string): void {
    this.counts.moves++;
    if (f === 'C') {
      this.cursor = Math.min(this.text.length, this.cursor + 1);
      this.goal = null;
    } else if (f === 'D') {
      this.cursor = Math.max(0, this.cursor - 1);
      this.goal = null;
    } else {
      const { lines, line, col } = this.layout();
      const to = f === 'A' ? line - 1 : line + 1;
      if (to >= 0 && to < lines.length) {
        const g = this.goal ?? col;
        this.goal = g;
        const l = lines[to];
        const hard = to === lines.length - 1 || this.text[l.end] === '\n';
        const max = hard ? l.end : l.end - 1;
        this.cursor = Math.min(l.start + g, Math.max(l.start, max));
      }
    }
    this.render();
  }

  private send(): void {
    const said = this.hooks.send?.(this.text) ?? 'sent';
    this.done = 'sent';
    this.leave(said);
  }

  private quit(): void {
    this.done = 'quit';
    this.leave('');
  }

  private leave(said: string): void {
    const io = this.io!;
    const tc = io.caps;
    this.out((tc.keysOff ?? '') + (tc.clear ?? ''));
    if (said) io.write(said + '\n');
    io.exit();
  }
}

/** A line at a time, for a terminal with no escape sequences: what you typed can only be rubbed out backwards. */
export class LineEditor implements Program {
  readonly name = 'edit';
  readonly raw = false;
  readonly lines: string[] = [];
  partial = '';
  readonly counts: EditorCounts = { typed: 0, moves: 0, erased: 0, bytesOut: 0, sequencesOut: 0 };
  done: 'sent' | 'quit' | null = null;

  constructor(readonly hooks: EditorHooks) {
    if (hooks.text) this.lines.push(...hooks.text.split('\n'));
  }

  get text(): string {
    return [...this.lines, this.partial].join('\n').replace(/\n$/, '');
  }

  start(io: HostLine): void {
    io.echo = true;
    const intro =
      `edit: the ${io.caps.name} has no escape sequences, so this works a line at a time, as on paper. ` +
      'Type your message. DELETE (or C-left, which sends BS) rubs out the last character; to change a word further back, rub out back to it and type the rest again. ' +
      'A line with only a period sends it.';
    // the host breaks its own lines to fit: the VT05 doesn't wrap, it overprints the last column
    const width = Math.max(20, io.caps.columns - 1);
    io.write(wrapText(intro, width).map((l) => intro.slice(l.start, l.end).trimEnd()).join('\n') + '\n');
    for (const l of this.lines) io.write(l + '\n');
  }

  typing(_io: HostLine, partial: string): void {
    if (partial.length > this.partial.length) this.counts.typed += partial.length - this.partial.length;
    else if (partial.length < this.partial.length && partial === this.partial.slice(0, partial.length)) this.counts.erased += this.partial.length - partial.length;
    this.partial = partial;
    this.hooks.changed?.(this.text);
  }

  line(io: HostLine, text: string): void {
    if (text.trim() === '.') {
      this.partial = '';
      const said = this.hooks.send?.(this.lines.join('\n')) ?? 'sent';
      this.done = 'sent';
      io.write(said + '\n');
      io.exit();
      return;
    }
    this.lines.push(text);
    this.partial = '';
    this.hooks.changed?.(this.text);
  }
}

function firstDiff(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}
