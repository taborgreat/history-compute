/**
 * `box`: a program that draws a box and moves the cursor using only escape
 * sequences. Every move is a cursor address (CUP on a VT100, ESC Y on a
 * VT52): no carriage returns, line feeds, backspaces or spaces to get
 * anywhere. On a VT100 the sides are the special graphics set's line pieces
 * (ESC ( 0, then l q k x m j) and the word inside is bold; on a VT52 they are
 * + - |, its graphics set having no corners. On a VT05, which has no escape
 * sequences, the host prints the box line by line, as on paper.
 */
import type { HostLine, Program } from './host';

export interface BoxPlace {
  top: number;
  left: number;
  height: number;
  width: number;
  label: string;
}

/** Where the box goes on a terminal of `columns` × `rows`. */
export function boxPlace(columns: number, rows: number): BoxPlace {
  const width = 40;
  const height = 9;
  return { top: Math.max(1, Math.floor((rows - height) / 2) - 2), left: Math.floor((columns - width) / 2), height, width, label: 'drawn with escape sequences' };
}

export class BoxProgram implements Program {
  readonly name = 'box';
  readonly raw = false;
  /** What the program sent, exactly (for the Code lens and the tests). */
  sent = '';
  place: BoxPlace | null = null;
  /** Where it left the cursor inside the box, and then below it. */
  inside: { row: number; col: number } | null = null;
  after: { row: number; col: number } | null = null;

  start(io: HostLine): void {
    const tc = io.caps;
    const p = boxPlace(tc.columns, tc.rows || 24);
    this.place = p;
    if (!tc.escapes || !tc.cup || !tc.box) {
      this.paper(io, p);
      io.exit();
      return;
    }
    const b = tc.box;
    const on = tc.gfxOn ?? '';
    const off = tc.gfxOff ?? '';
    // the line-drawing set stays in while the cursor jumps about: CUP's digits are not affected by it
    let s = (tc.clear ?? '') + on;
    s += tc.cup(p.top, p.left) + b.tl + b.h.repeat(p.width - 2) + b.tr;
    for (let r = 1; r < p.height - 1; r++) s += tc.cup(p.top + r, p.left) + b.v + tc.cup(p.top + r, p.left + p.width - 1) + b.v;
    s += tc.cup(p.top + p.height - 1, p.left) + b.bl + b.h.repeat(p.width - 2) + b.br + off;
    const mid = p.top + Math.floor(p.height / 2);
    const lc = p.left + Math.floor((p.width - p.label.length) / 2);
    s += tc.cup(mid - 1, lc) + (tc.bold ?? '') + p.label + (tc.sgr0 ?? '');
    // the cursor goes into the box, to the middle of the line below the words
    this.inside = { row: mid + 1, col: p.left + Math.floor(p.width / 2) };
    s += tc.cup(this.inside.row, this.inside.col);
    // and then below the box, where the shell's prompt will come
    this.after = { row: p.top + p.height + 1, col: 0 };
    s += tc.cup(this.after.row, this.after.col);
    this.sent = s;
    io.writeRaw(s);
    io.exit();
  }

  /** A terminal without escape sequences: the box line by line, the way a teleprinter would print it. */
  private paper(io: HostLine, p: BoxPlace): void {
    const margin = ' '.repeat(Math.max(0, p.left - 10));
    const inner = p.width - 2;
    // a capitals-only terminal has no | (it is in column 7 of the code chart): the sides are !
    const v = io.caps.lowercase ? '|' : '!';
    const lines = ['+' + '-'.repeat(inner) + '+'];
    for (let r = 1; r < p.height - 1; r++) {
      const mid = r === Math.floor(p.height / 2) - 1;
      const label = 'drawn line by line';
      const pad = Math.floor((inner - label.length) / 2);
      lines.push(v + (mid ? ' '.repeat(pad) + label + ' '.repeat(inner - pad - label.length) : ' '.repeat(inner)) + v);
    }
    lines.push('+' + '-'.repeat(inner) + '+');
    const text = `${lines.map((l) => margin + l).join('\n')}\n(no escape sequences: printed line by line, as on paper)\n`;
    this.sent = text;
    io.write(text);
  }
}
