/**
 * I4's Code lens. The Alto and the Star were programmed (BCPL, Smalltalk and
 * Mesa on the Alto; Mesa on the Star): this lens shows, in outline, the
 * program that does this bench's work, sixty times a second, with the line
 * the machine is on lit as it runs; then what it works with: the display's
 * control block, the table of the BITBLT running, the input words as the
 * program reads them, the fonts, and the printer.
 */
import type { ViewContext } from '../../contracts/station';
import { ALTO_KBDAD } from '../../parts/keyboard';
import { codeEditor, section } from '../../ui/controls';
import { h } from '../../ui/dom';
import { ALTO, STAR } from './common';
import { fontFor } from './letter';
import type { I4Model } from './model';
import type { BltRecord } from './screen';
import './i4.css';

const oct = (n: number, w = 6) => (n >>> 0).toString(8).padStart(w, '0');

/** The bench's choice of where the screen's bit map starts in memory (the program chose it). */
export const SCREEN_SA = 0o40000;

function row(label: string, value: string | Node, note?: string): HTMLElement {
  return h('tr', null, h('th', null, label), h('td', { class: 'mono' }, value), h('td', { class: 'i4-note' }, note ?? ''));
}

/** The bench's program for the Alto, in outline. */
const ALTO_PROGRAM = [
  '// sixty times a second, with each display field',
  'let Field() be',
  '[ cursorX = Clamp(mouseX, 0, 605)   // the keyboard handler: the',
  '  cursorY = Clamp(mouseY, 0, 807)   //   cursor follows the mouse',
  '  for each key newly down in kbd!0 to kbd!3 do',
  '    Type(Decode(key))               // into ASCII, then onto the page',
  '  if Red() & not wasRed then Click(cursorX, cursorY)',
  '  if dragging & not BitBltBusy() then Move(w, cursor - grip)',
  ']',
  '',
  'let Click(x, y) be',
  '[ w = WindowAt(x, y)',
  '  unless w is in front do [ Front(w); return ]',
  '  test OnTitle(w, x, y) then dragging = true',
  '                        or Select(w, x, y)  // the caret, or Print',
  ']',
  '',
  'let Front(w) be',
  '  BitBlt(replace, window.picture, all, screen, w.place)',
  '',
  'let Move(w, new) be',
  '[ old = w.place',
  '  BitBlt(replace, screen, old, screen, new)  // its bits, moved',
  '  for each strip of old not in new do Repair(strip)',
  ']',
  '',
  'let Repair(r) be     // grey, then each window\'s part of r',
  '[ BitBlt(replace, gray, r)',
  '  for each window w, back to front, do',
  '    BitBlt(replace, window.picture, w ∩ r, screen, w ∩ r)',
  ']',
  '',
  'let Type(c) be',
  '[ BitBlt(invert, black, caret)        // the caret off',
  '  BitBlt(paint, font.strike, c, letter.picture, pen)',
  '  pen = pen + Width(c)',
  '  BitBlt(replace, window.picture, line, screen, line)',
  ']',
];

/** The same outline for the Star: icons, MOVE, the document window. */
const STAR_PROGRAM = [
  '// sixty times a second here (the bench reads the Star the Alto\'s way)',
  'let Field() be',
  '[ cursor = Clamp(mouse, screen)',
  '  for each key newly down do',
  '    test IsCommand(key) then Command(key)   // MOVE, COPY, CENTER …',
  '                       or Type(Decode(key))',
  '  if Select() & not wasSelect then Click(cursor)',
  ']',
  '',
  'let Click(p) be',
  '  test mode = MOVE then Destination(p) or Choose(p)',
  '',
  'let Choose(p) be     // SELECT: an icon is shown inverted',
  '  BitBlt(invert, black, IconAt(p).picture)',
  '',
  'let Destination(p) be',
  '[ test IconAt(p) = printer & selected = letter',
  '    then Print(letter)     // the printer absorbs it',
  '  or [ BitBlt(replace, screen, selected.place, screen, square)',
  '       Repair(selected.place) ]',
  ']',
  '',
  'let Front(w) be',
  '  BitBlt(replace, window.picture, all, screen, w.place)',
  '',
  'let Repair(r) be',
  '[ BitBlt(replace, gray, r)',
  '  for each icon, then each window, in r do',
  '    BitBlt(replace, window.picture, its part of r)',
  ']',
  '',
  'let Type(c) be',
  '[ BitBlt(invert, black, caret)',
  '  BitBlt(paint, font.strike, c, letter.picture, pen)',
  '  BitBlt(replace, window.picture, line, screen, line)',
  ']',
];

export function mountI4Code(el: HTMLElement, _ctx: ViewContext, m: I4Model): { update(): void; dispose(): void } {
  const v2 = m.version === 'v2';
  const W = m.screen.memory.width;
  const Hh = m.screen.memory.height;
  const words = m.screen.memory.words.length;

  // ---- the program, in outline ------------------------------------------------------------------------------
  const listing = v2 ? STAR_PROGRAM : ALTO_PROGRAM;
  const ed = codeEditor({ value: listing.join('\n'), readOnly: true, rows: listing.length });
  const lineOf = (needle: string) => listing.findIndex((l) => l.includes(needle)) + 1;
  const LINES = {
    move: lineOf(v2 ? 'screen, selected.place, screen, square' : 'screen, old, screen, new'),
    repair: lineOf('BitBlt(replace, gray, r)'),
    glyph: lineOf('BitBlt(paint, font.strike'),
    show: lineOf('window.picture, line, screen, line'),
    front: lineOf('window.picture, all, screen'),
    caret: lineOf('BitBlt(invert, black, caret)'),
    erase: lineOf('BitBlt(replace, gray, r)'),
    icon: lineOf(v2 ? 'BitBlt(invert, black, IconAt' : 'window.picture, all, screen'),
    rule: lineOf('BitBlt(replace, gray, r)'),
    picture: lineOf('window.picture, line, screen, line'),
    field: lineOf('let Field() be'),
  };

  // ---- the display --------------------------------------------------------------------------------------------
  const display = v2
    ? h(
        'table',
        { class: 'i4-table' },
        row('Screen', `${STAR.width} × ${STAR.height} dots`, '72 to the inch, black on white, repainted 39 times a second'),
        row('Its memory', `${words.toLocaleString('en-US')} words (${((words * 2) / 1024).toFixed(0)} KB)`, '“100K bytes in Star, 50K bytes (usually) in Alto”: in main memory, double-ported, so showing it costs the processor almost nothing'),
      )
    : h(
        'table',
        { class: 'i4-table' },
        row('DASTART (420B)', oct(0o1000), 'points at the first display control block (here at 1000B, the bench’s choice)'),
        row('DCB+0', oct(0), 'the next block: none, so this one block is the whole screen'),
        row('DCB+1', oct(ALTO.wordsPerLine), 'bit 0 low resolution: 0 · bit 1 white on black: 0 · HTAB (bits 2–7): 0 · NWRDS (bits 8–15): 38 words a scan line'),
        row('DCB+2', oct(SCREEN_SA), 'SA: where the bit map starts (the bench puts it at 40000B)'),
        row('DCB+3', oct(Hh / 2), 'SLC: 404 scan lines in each field, 808 in all (interlaced)'),
        row('Memory', `${words.toLocaleString('en-US')} of ${ALTO.memoryWords.toLocaleString('en-US')} words`, `${Math.round((100 * words) / ALTO.memoryWords)}%: a full screen took about half the memory. More blocks with NWRDS = 0 would leave bands blank and save their memory: Bravo did this to fit.`),
      );

  // ---- the last BITBLT's table --------------------------------------------------------------------------------
  const bbt = h('table', { class: 'i4-table' });
  const bbtNote = h('p', { class: 'i4-note' });
  const fillBbt = (r: BltRecord | null) => {
    if (!r) {
      bbt.replaceChildren(h('tr', null, h('td', null, 'No BITBLT yet. Drag a window, type, or move an icon.')));
      bbtNote.textContent = '';
      return;
    }
    const isScreen = (name: string) => name === 'screen';
    const ca = (name: string) => (isScreen(name) ? oct(SCREEN_SA) : name === 'the gray words' ? '—' : '(its bit map)');
    const mr = (name: string) => (isScreen(name) ? String(m.screen.memory.rowWords) : name === 'the gray words' ? '—' : '');
    bbt.replaceChildren(
      row('0 FUNCTION', oct(r.fn, 3), `${r.operation}, source: ${r.sourceType}`),
      row('2 DBCA', ca(r.to), r.to),
      row('3 DBMR', mr(r.to), 'words a scan line'),
      row('4 DLX · 5 DTY', `${r.dst.x} · ${r.dst.y}`),
      row('6 DW · 7 DH', `${r.dst.w} · ${r.dst.h}`, `${r.wordsPerLine} words a line × ${r.lines} lines`),
      row('8 SBCA', r.src ? ca(r.from) : '—', r.from),
      row('9 SBMR', r.src ? mr(r.from) : '—'),
      row('10 SLX · 11 STY', r.src ? `${r.src.x} · ${r.src.y}` : '—'),
    );
    bbtNote.textContent = `${r.label}. ${r.cycles.toLocaleString('en-US')} microinstruction cycles by the manual’s table: ${(r.dur / 1000).toFixed(2)} ms on ${m.screen.speed.name}. Taken ${r.order.vertical === 'up' ? 'from the bottom line up (the block moves down within one bit map)' : 'from the top line down'}.`;
  };

  // ---- the input words --------------------------------------------------------------------------------------
  const io = h('table', { class: 'i4-table' });
  const fillIo = () => {
    const kb = m.io.kbd.map((w, i) => row(v2 ? `keys ${i * 16}–${i * 16 + 15}` : `${oct(ALTO_KBDAD + i)}B`, w.toString(2).padStart(16, '0'), v2 ? '' : i === 0 ? '0 for a key down: four words, 61 keys' : ''));
    io.replaceChildren(
      ...kb,
      row(v2 ? 'mouse X, Y' : 'MOUSEX, MOUSEY (424B)', `${m.io.mouseX}, ${m.io.mouseY}`, 'counted from the encoders by the microcode'),
      row(v2 ? 'cursor X, Y' : 'CURSORX, CURSORY (426B)', `${m.io.cursorX}, ${m.io.cursorY}`, 'copied from the mouse by the keyboard handler, stopping at the edges; fetched by the display each field'),
      row(v2 ? 'buttons' : 'UTILIN (177030B)', (m.io.utilin & 7).toString(2).padStart(3, '0'), v2 ? 'SELECT, ADJUST (0 = down)' : 'bits 13 RED, 14 BLUE, 15 YELLOW: 0 = pressed'),
    );
  };

  // ---- the fonts and the printer -------------------------------------------------------------------------------
  const f12 = fontFor(12).font;
  const f24 = fontFor(24).font;
  const fonts = h(
    'table',
    { class: 'i4-table' },
    row('12 point', `strike ${f12.strike.width} × ${f12.strike.height} dots`, `${f12.bytes.toLocaleString('en-US')} bytes: every letter side by side in one bit map, a table of where each starts (the strike format, made at PARC for BITBLT)`),
    row('24 point', `strike ${f24.strike.width} × ${f24.strike.height} dots`, `${f24.bytes.toLocaleString('en-US')} bytes`),
  );
  const sp = m.printing.spec;
  const printer = h('table', { class: 'i4-table' });
  const fillPrinter = () => {
    const j = m.printing.jobs[m.printing.jobs.length - 1];
    printer.replaceChildren(
      row('Printer', `${sp.name} (${m.printing.printerAddress})`, v2 ? '300 dots an inch, 12 pages a minute (assumed)' : '500 dots an inch, a page a second'),
      row('Your workstation', m.printing.youAddress, v2 ? '10 Mbit/s Ethernet' : '2.94 Mbit/s: a bit every two of the Alto’s 170 ns cycles'),
      row('A packet', `${sp.packetData} bytes of the file`, `+ ${sp.packetHeader} bytes of Pup header and checksum${v2 ? '' : ' + 4 bytes of Ethernet header and 2 of check'}; then wait for the acknowledgment`),
      row('Fonts', sp.fontsTravel ? 'sent with the document' : 'kept by the server', sp.fontsTravel ? 'EARS needed the fonts’ pictures in every file' : 'the file names them by family and size'),
      row('Last file', j ? `${j.bytes.toLocaleString('en-US')} bytes, ${j.packets} packets` : '—', j ? `${j.acked} acknowledged; ${j.state}${j.fontBytes ? `; ${j.fontBytes.toLocaleString('en-US')} bytes of fonts` : ''}` : ''),
    );
  };

  el.append(
    h('div', { class: 'i4-code' },
      section('The program, in outline (sixty times a second)', h('p', { class: 'i4-note' }, 'The bench’s own program, written in outline in the style of BCPL, the Alto’s systems language: not Xerox’s code. The lit line is the one the machine is on.'), ed.el),
      section(v2 ? 'The Star’s display' : 'The display control block', display),
      section('The last BITBLT (its table)', bbt, bbtNote),
      section(v2 ? 'Keyboard and mouse, as the program reads them' : 'The keyboard, mouse and buttons, as the program reads them', io),
      section('The screen fonts', fonts),
      section('The printer', printer),
    ),
  );

  let lastBlt = -1;
  let lastPrint = '';
  let lastLine = -1;
  const update = () => {
    const run = m.screen.running;
    const line = run ? (LINES[run.rec.purpose as keyof typeof LINES] ?? LINES.field) : LINES.field;
    if (line !== lastLine) {
      lastLine = line;
      ed.highlight(line > 0 ? line : null);
    }
    const r = m.screen.lastToScreen();
    if ((r?.n ?? 0) !== lastBlt) {
      lastBlt = r?.n ?? 0;
      fillBbt(r);
    }
    fillIo();
    const key = `${m.printing.jobs.length}|${m.printing.jobs[m.printing.jobs.length - 1]?.acked}|${m.printing.status()}`;
    if (key !== lastPrint) {
      lastPrint = key;
      fillPrinter();
    }
  };
  update();
  void W;
  return { update, dispose() {} };
}
