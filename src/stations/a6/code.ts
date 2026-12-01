/**
 * A6's Code lens. ASCII is a code, not a program: this is how the line and the
 * check are set up (the parity bit, the speed, what a 1963 keyboard does with
 * small letters), and the characters sent so far as rows of eight-hole tape
 * (ECMA-10: tracks 1–7 carry b1–b7, track 8 the parity bit; a hole is a 1).
 */
import { tapeHoles8, withAsciiParity } from '../../codes';
import type { ViewContext } from '../../contracts/station';
import { bitGrid, section, segmented, select } from '../../ui/controls';
import { h } from '../../ui/dom';
import type { AsciiParity } from './common';
import type { AsciiModel } from './model';

const TAPE_ROWS = 16;

export function mountAsciiCode(el: HTMLElement, _ctx: ViewContext, m: AsciiModel): () => void {
  const c = m.config;
  const line = section(
    'The line',
    select<AsciiParity>({
      label: 'Parity bit',
      value: c.parity,
      options: [
        { value: 'even', label: 'even (the Model 33 as shipped)' },
        { value: 'odd', label: 'odd' },
        { value: 'mark', label: 'always 1 (mark)' },
        { value: 'space', label: 'always 0 (space)' },
        { value: 'none', label: 'none: seven bits only' },
      ],
      hint: 'Even parity makes the count of ones in all eight bits even. One bit turned over on the line makes it odd, and the far end knows. Two turned over cancel out, and it does not.',
      onChange: (v) => m.configure({ parity: v }),
    }).el,
    segmented({
      label: 'Line speed',
      value: String(c.baud),
      options: [
        { value: '110', label: '110 baud', title: 'Teletype Model 33: 11 units a character, 10 characters a second' },
        { value: '300', label: '300 baud', title: 'A Bell 103 modem line' },
      ],
      onChange: (v) => m.configure({ baud: Number(v) }),
    }).el,
  );
  const kb =
    m.year === 1963
      ? section(
          'Your keyboard',
          segmented({
            label: 'Small letters typed',
            value: c.lowercase,
            options: [
              { value: 'fold', label: 'sent as capitals', title: 'What a capitals-only keyboard does' },
              { value: 'drop', label: 'not sent' },
            ],
            hint: 'The 1963 code has no place for small letters: columns 6 and 7 were left unassigned.',
            onChange: (v) => m.configure({ lowercase: v as 'fold' | 'drop' }),
          }).el,
        )
      : null;

  // the characters sent, as eight-hole tape (the grid is rebuilt as rows come, so its labels follow)
  const rows: number[] = [];
  const holder = h('div');
  const build = () => {
    const grid = bitGrid({
      rows: Math.max(1, rows.length),
      cols: 8,
      look: 'hole',
      cell: 15,
      get: (r, col) => (rows[r] === undefined ? false : tapeHoles8(rows[r])[col]),
      colLabel: (col) => String(col + 1),
      rowLabel: (r) => {
        const byte = rows[r];
        if (byte === undefined) return '';
        const ch = byte & 0x7f;
        return ch >= 0x21 && ch < 0x7f ? `${String.fromCharCode(ch)}   ` : `${ch.toString(16).toUpperCase().padStart(2, '0')}h `;
      },
    });
    if (rows.length) grid.highlightRow(rows.length - 1);
    holder.replaceChildren(grid.el);
  };
  build();
  const tape = section(
    'What you sent, as eight-hole tape',
    h('p', { class: 'dim' }, 'One row a character, track 1 on the left: tracks 1–7 are b1–b7, track 8 the parity bit (ECMA-10). The feed holes ran between tracks 3 and 4.'),
    holder,
  );
  el.append(line, ...(kb ? [kb] : []), tape);

  let seen = -1;
  const timer = window.setInterval(() => {
    const ls = m.lastSent;
    if (!ls || ls.t === seen) return;
    seen = ls.t;
    rows.push(withAsciiParity(ls.code, m.config.parity));
    if (rows.length > TAPE_ROWS) rows.shift();
    build();
  }, 150);
  return () => window.clearInterval(timer);
}
