/**
 * I6's Code lens: what drives each machine.
 *  v1  the bytes the host sends (characters, CR LF, and the escape sequences
 *      that set a line's size), and the ROM: any character's ten rows of dots
 *  v2  QuickDraw's calls, as the program made them, and the font record: its
 *      strike of pictures for each size, and the current letter's picture
 *  v3  the PostScript program, editable: print it, or write it again from the
 *      document; the line the LaserWriter is on is lit, an error is marked
 */
import type { ViewContext } from '../../contracts/station';
import { benchBitmapFamily, bitmapGlyphPicture, chooseBitmapFont } from '../../parts/glyphs/bitmapfont';
import { BENCH_ROM, romAddress, romByte, romCodeFor } from '../../parts/glyphs/rom';
import { paintBitmap } from '../../parts/glyphs/view';
import { OPERATOR_NAMES } from '../../systems/postscript';
import { bitGrid, codeEditor, section, toggle } from '../../ui/controls';
import { h } from '../../ui/dom';
import { writeProgram } from './laserwriter';
import type { FontsModel } from './model';

export function mountFontsCode(el: HTMLElement, _ctx: ViewContext, m: FontsModel): () => void {
  if (m.version === 'v1') return mountTerminalCode(el, m);
  if (m.version === 'v2') return mountQuickDrawCode(el, m);
  return mountPostScriptCode(el, m);
}

function visible(code: number): string {
  if (code === 0x1b) return 'ESC';
  if (code === 0x0d) return 'CR';
  if (code === 0x0a) return 'LF';
  if (code === 0x20) return '·';
  return String.fromCharCode(code);
}

// --- v1 ------------------------------------------------------------------------------------------------

function mountTerminalCode(el: HTMLElement, m: FontsModel): () => void {
  const t = m.term!;
  const log = h('pre', { class: 'mono', style: 'white-space:pre-wrap;word-break:break-all;max-height:140px;overflow:auto;margin:0;font-size:12px;' });
  const host = section(
    'What the host sends',
    h('p', { class: 'dim' }, 'The terminal is driven by the characters the host sends down the line: each one is stored as a code in screen memory where the cursor is. ESC # 6 makes the cursor’s line double width; ESC # 3 and ESC # 4 the top and bottom halves of double height; ESC # 5 single width again.'),
    log,
  );
  let ch = Array.from(m.messageText()).find((c) => c.trim()) ?? 'A';
  const gridBox = h('div');
  const input = h('input', { class: 'ctl-number mono', value: ch, maxlength: 1, style: 'width:3em' }) as HTMLInputElement;
  const buildGrid = () => {
    const code = romCodeFor(ch) ?? 0x3f;
    const g = bitGrid({
      rows: 10,
      cols: 8,
      look: 'lamp',
      cell: 18,
      get: (r, c) => ((romByte(BENCH_ROM, code, r) >> (7 - c)) & 1) === 1,
      rowLabel: (r) => `0x${romAddress(code, r).toString(16).toUpperCase().padStart(3, '0')} ${romByte(BENCH_ROM, code, r).toString(2).padStart(8, '0')} `,
      colLabel: (c) => String(7 - c),
    });
    gridBox.replaceChildren(g.el);
  };
  input.addEventListener('input', () => {
    if (input.value) {
      ch = Array.from(input.value)[0];
      buildGrid();
    }
  });
  buildGrid();
  const rom = section(
    'The character ROM',
    h('p', { class: 'dim' }, 'Read-only memory: 128 codes × 16 locations of 8 dots (ten used). A character’s rows sit at code × 16 + scan; bit 7 is the leftmost dot. The letter shapes are this bench’s own design.'),
    h('label', { class: 'ctl-field' }, h('span', { class: 'ctl-label' }, 'Character'), input),
    gridBox,
  );
  const settings = section(
    'The video',
    toggle({
      label: 'Dot stretching',
      value: t.stretch,
      hint: 'The VT100 delayed the video by one dot and ORed it with itself, so a dot in the ROM lit two on the screen. Off shows the ROM’s own dots.',
      onChange: (v) => {
        t.stretch = v;
        m.changed.emit();
      },
    }).el,
  );
  el.append(host, rom, settings);
  let seen = -1;
  const timer = window.setInterval(() => {
    if (t.hostLog.length === seen) return;
    seen = t.hostLog.length;
    log.textContent = t.hostLog.map(visible).join(' ') || '(nothing yet: Send the message, or type)';
    log.scrollTop = log.scrollHeight;
  }, 200);
  return () => window.clearInterval(timer);
}

// --- v2 ------------------------------------------------------------------------------------------------

function mountQuickDrawCode(el: HTMLElement, m: FontsModel): () => void {
  const mac = m.mac!;
  const calls = codeEditor({ value: '', readOnly: true, rows: 10 });
  const program = section(
    'The program’s calls to QuickDraw',
    h('p', { class: 'dim' }, 'A program asks QuickDraw for text in a font at a size, at a place; QuickDraw does the rest. (Pascal, as the Mac’s programs were written.)'),
    calls.el,
  );
  const fam = benchBitmapFamily();
  const strikes = h('div');
  const pic = h('div');
  const fontSec = section(
    'The font: one strike of pictures per size',
    h('p', { class: 'dim' }, 'Each size is one long bit image with every letter’s picture side by side; a table gives where each starts and how wide it is. The bench’s face has pictures for 12 and 24 point only.'),
    strikes,
    pic,
  );
  el.append(program, fontSec);
  const drawStrikes = (hi: { size: number; x: number; w: number } | null) => {
    strikes.replaceChildren();
    for (const f of fam.sizes.values()) {
      const scale = f.size === 12 ? 2 : 1;
      const canvas = h('canvas', { width: Math.min(f.strike.width * scale, 1400), height: f.strike.height * scale + 4, style: 'display:block;max-width:100%;height:auto;image-rendering:pixelated;background:#f3efe4;margin:4px 0;' }) as HTMLCanvasElement;
      const c = canvas.getContext('2d')!;
      paintBitmap(c, f.strike, { scale, on: '#1d1a16', off: '#f3efe4', src: { x: 0, y: 0, w: Math.min(f.strike.width, Math.floor(1400 / scale)), h: f.strike.height } });
      if (hi && hi.size === f.size) {
        c.strokeStyle = '#c2410c';
        c.lineWidth = 2;
        c.strokeRect(hi.x * scale - 1, 1, hi.w * scale + 2, f.strike.height * scale + 2);
      }
      strikes.append(h('div', { class: 'dim', style: 'font-size:12px' }, `${f.size} point: strike ${f.strike.width} × ${f.strike.height} dots, ${f.bytes.toLocaleString('en-US')} bytes with its tables`), canvas);
    }
  };
  let seen = '';
  const refresh = () => {
    const key = `${mac.paragraphs.length}|${mac.draws.length}|${mac.size}`;
    if (key === seen) return;
    seen = key;
    const lines = ['TextFont(bench);'];
    let size = -1;
    for (const p of mac.paragraphs) {
      if (p.size !== size) {
        size = p.size;
        const c = chooseBitmapFont(fam, size);
        lines.push(`TextSize(${size});${c.scale === 1 ? '' : `  { no ${size}-point pictures: QuickDraw stretches the ${c.font.size}-point ones ×${+c.scale.toFixed(3)} }`}`);
      }
      lines.push(`DrawString('${p.text.replace(/'/g, "''")}');   { ${p.drawn} of ${Array.from(p.text).length} drawn }`);
    }
    if (!mac.paragraphs.length) lines.push(`TextSize(${mac.size});`, '{ set the message to draw it }');
    calls.set(lines.join('\n'));
    const d = mac.last;
    const hi = d && d.mode === 'bitmap' && d.src ? { size: d.from, x: d.src.x, w: d.src.w } : null;
    drawStrikes(hi);
    // the current letter's picture at the current size, dot by dot
    const ch = [...mac.draws].reverse().find((x) => /[A-Za-z0-9]/.test(x.ch))?.ch ?? Array.from(m.messageText()).find((c) => /[A-Za-z0-9]/.test(c)) ?? 'A';
    const g = bitmapGlyphPicture(chooseBitmapFont(fam, mac.size), ch).picture;
    const grid = bitGrid({ rows: g.height, cols: Math.max(1, g.width), look: 'bit', cell: Math.max(8, Math.min(16, Math.floor(320 / Math.max(1, g.width)))), get: (r, c) => g.get(c, r) === 1 });
    pic.replaceChildren(h('div', { class: 'dim', style: 'font-size:12px;margin-top:8px' }, `“${ch}” at ${mac.size} point, as QuickDraw copies it into screen memory`), grid.el);
  };
  refresh();
  const timer = window.setInterval(refresh, 250);
  return () => window.clearInterval(timer);
}

// --- v3 ------------------------------------------------------------------------------------------------

/** A short program: the message at three sizes, its lines broken to fit the page (as the driver breaks them). */
const SAMPLE = (msg: string) => {
  const body = writeProgram([12, 24, 48].map((size) => ({ text: msg, size, fromMessage: false }))).source.split('\n');
  return ['%!PS', '% a short program: the message at three sizes', ...body.filter((l) => l && !l.startsWith('%'))].join('\n');
};

function mountPostScriptCode(el: HTMLElement, m: FontsModel): () => void {
  const p = m.printer!;
  const msg = m.messageText().replace(/\s+/g, ' ').trim() || 'Hello';
  const ed = codeEditor({ value: m.mac!.paragraphs.length ? m.program() : SAMPLE(msg), rows: 14 });
  const status = h('div', { class: 'dim', style: 'margin:6px 0;font-size:12.5px' });
  const replies = h('pre', { class: 'mono', style: 'white-space:pre-wrap;max-height:90px;overflow:auto;margin:4px 0;font-size:12px;' });
  const printBtn = h('button', { class: 'btn primary', type: 'button' }, 'Print this program') as HTMLButtonElement;
  const fromDoc = h('button', { class: 'btn', type: 'button', title: 'What the LaserWriter driver writes for the document on the Mac' }, 'Write it from the document') as HTMLButtonElement;
  const sample = h('button', { class: 'btn', type: 'button' }, 'A short example') as HTMLButtonElement;
  printBtn.addEventListener('click', () => {
    ed.clearMarks();
    m.print(ed.value);
  });
  fromDoc.addEventListener('click', () => ed.set(m.program() || SAMPLE(msg)));
  sample.addEventListener('click', () => ed.set(SAMPLE(msg)));
  el.append(
    section(
      'The PostScript program',
      h('p', { class: 'dim' }, 'Numbers and strings go on the operand stack; each operator takes what it needs off the top. moveto sets the current point (1/72 inch, from the bottom-left of the page); findfont, scalefont and setfont choose the outlines and their size; show fills each letter there; showpage prints.'),
      ed.el,
      h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-top:6px' }, printBtn, fromDoc, sample),
      status,
    ),
    section('What the LaserWriter sent back', replies),
    section('The operators it knows', h('p', { class: 'mono dim', style: 'font-size:11.5px;line-height:1.5' }, OPERATOR_NAMES.join(' '))),
  );
  let lastJob = -1;
  let lastMsgs = -1;
  const timer = window.setInterval(() => {
    // light the line the interpreter is on, while the job being run is this program
    ed.highlight(p.status === 'processing' && p.source === ed.value ? p.currentLine : null);
    status.textContent = `LaserWriter: ${p.status} · ${p.describeJob()}`;
    const j = p.jobs[p.jobs.length - 1];
    if (j && j.n !== lastJob && j.doneAt !== null) {
      lastJob = j.n;
      const err = p.interp.error;
      if (err && p.source === ed.value) ed.mark(err.line, `${err.name}: ${err.command}`);
    }
    if (p.interp.messages.length !== lastMsgs) {
      lastMsgs = p.interp.messages.length;
      replies.textContent = p.interp.messages.join('\n') || '(nothing: a job that runs without errors says nothing)';
    }
  }, 120);
  return () => window.clearInterval(timer);
}
