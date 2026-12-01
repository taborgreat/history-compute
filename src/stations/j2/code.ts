/**
 * J2's Code lens: what the 1702A holds and how it gets there.
 *
 *  - The chip, word by word: 256 bytes as the chip reads now, beside what the
 *    programmer will burn (words that differ are marked); click a word to see
 *    its cells.
 *  - The banner: the message (or your own text) as 7-bit ASCII after the
 *    program, what fits, and what does not.
 *  - The program: the 8008 listing that prints the banner, with the line the
 *    board's 8008 is on.
 *  - The programmer (BURN, STOP, the data sheet's numbers), the UV eraser
 *    (lamp, timer, START), and the cell view of the chosen word.
 */
import type { ViewContext } from '../../contracts/station';
import { hexBytes } from '../../systems/cpu/machines/intel-asm';
import { section, select } from '../../ui/controls';
import { clear, h, rafThrottle } from '../../ui/dom';
import { bannerAt, bannerCapacity, bannerProgram } from './board';
import { eraseTime, ERASE_DOSE, recommendedTimer, UV_LAMPS } from './eraser';
import type { J2Model, Place } from './model';
import { PROGRAM_SPEC } from './programmer';
import { drawCells } from './view-cells';
import './j2.css';

const hex2 = (v: number) => v.toString(16).toUpperCase().padStart(2, '0');

export function mountJ2Code(el: HTMLElement, ctx: ViewContext, model: J2Model): { update(): void; dispose(): void } {
  const root = h('div', { class: 'j2-code' });
  el.append(root);
  let word = bannerAt();

  // ---- the chip, word by word ------------------------------------------------------------------------------------
  const grid = h('table', { class: 'j2-words' });
  const wordNote = h('div', { class: 'j2-note' });
  const renderGrid = () => {
    clear(grid);
    const chipWords = model.chip.readAll();
    const buf = model.programmer.buffer;
    const head = h('tr', null, h('th', null, ''), ...Array.from({ length: 16 }, (_, c) => h('th', null, c.toString(16).toUpperCase())));
    grid.append(h('thead', null, head));
    const body = h('tbody');
    const at = bannerAt();
    for (let r = 0; r < 16; r++) {
      const tr = h('tr', null, h('th', null, `${r.toString(16).toUpperCase()}0`));
      for (let c = 0; c < 16; c++) {
        const a = r * 16 + c;
        const v = chipWords[a];
        const want = buf[a] ?? 0;
        const cls = ['w', a >= at ? 'banner' : 'prog', v !== want ? 'diff' : '', a === word ? 'sel' : '', v === 0 ? 'zero' : ''].filter(Boolean).join(' ');
        const td = h('td', { class: cls, title: `${hex2(a)}H: the chip reads ${hex2(v)}H${v >= 0x20 && v < 0x7f ? ` '${String.fromCharCode(v)}'` : ''}; the programmer will burn ${hex2(want)}H${want >= 0x20 && want < 0x7f ? ` '${String.fromCharCode(want)}'` : ''}` }, hex2(v));
        td.addEventListener('click', () => {
          word = a;
          refresh();
        });
        tr.append(td);
      }
      body.append(tr);
    }
    grid.append(body);
    const v = chipWords[word];
    wordNote.textContent = `Word ${hex2(word)}H reads ${hex2(v)}H = ${v.toString(2).padStart(8, '0')}${v >= 0x20 && v < 0x7f ? ` (‘${String.fromCharCode(v)}’)` : ''}; the programmer’s buffer has ${hex2(model.programmer.buffer[word] ?? 0)}H. ${model.chip.ones()} of the 2048 bits read 1. Erased, every word reads 00H.`;
  };

  // ---- the banner ---------------------------------------------------------------------------------------------------------
  const input = h('textarea', { class: 'j2-banner-input mono', rows: 3, spellcheck: false }) as HTMLTextAreaElement;
  input.value = model.banner.fitted + model.banner.overflow;
  const fit = h('div', { class: 'j2-note' });
  const bytesBox = h('div', { class: 'j2-bytes mono' });
  input.addEventListener('input', () => {
    model.setBannerText(input.value);
    refresh();
  });
  const useMsg = h('button', { class: 'btn', onclick: () => {
    model.useMessage();
    input.value = model.banner.fitted + model.banner.overflow;
    refresh();
  } }, 'Use the message');

  // ---- the program ------------------------------------------------------------------------------------------------------------
  const prog = bannerProgram();
  const listing = h('table', { class: 'j2-listing' });
  listing.append(h('thead', null, h('tr', null, ['addr', 'bytes', 'source'].map((t) => h('th', null, t)))));
  const lbody = h('tbody');
  const rowsByLine = new Map<number, HTMLElement>();
  for (const l of prog.listing) {
    const tr = h('tr', null, h('td', null, l.addr !== null && l.bytes.length ? `${l.addr.toString(16).toUpperCase().padStart(4, '0')}` : ''), h('td', { class: 'bytes' }, l.bytes.length ? hexBytes(l.bytes) : ''), h('td', { class: 'src' }, l.source));
    rowsByLine.set(l.line, tr);
    lbody.append(tr);
  }
  listing.append(lbody);

  // ---- the programmer and the eraser -------------------------------------------------------------------------------------
  const progState = h('div', { class: 'j2-note' });
  const PLACES: [Place, string][] = [
    ['programmer', 'Into the programmer'],
    ['eraser', 'Into the eraser'],
    ['board', 'Into the board'],
    ['bench', 'Onto the bench'],
  ];
  const moveRow = h('div', { class: 'j2-row' }, ...PLACES.map(([p, label]) => h('button', { class: 'btn', onclick: () => toast(model.moveChip(p)) }, label)));
  const progRow = h(
    'div',
    { class: 'j2-row' },
    h('button', { class: 'btn primary', onclick: () => toast(model.burn()) }, 'BURN'),
    h('button', { class: 'btn', onclick: () => toast(model.burn({ force: true })), title: 'Burn over bits already at 1: a patch can only add 1s' }, 'BURN anyway (patch)'),
    h('button', { class: 'btn', onclick: () => model.stopBurn() }, 'STOP'),
  );
  const specTable = h(
    'table',
    { class: 'j2-listing' },
    h('tbody', null, [
      ['program pulse', '3 ms; VDD and the program pin −48 V, VGG −35 V, VBB +12 V, VCC 0 V'],
      ['duty cycle', '20 % for VDD and VGG: one word every 15 ms'],
      ['data', 'all 8 bits at once: −48 V programs a 1, ground leaves a 0'],
      ['address', 'in its complement while VDD and VGG go negative (set-up and hold 25 µs); true for reading (10 µs)'],
      ['data set-up and hold', `${PROGRAM_SPEC.dataSetupUs} µs, ${PROGRAM_SPEC.dataHoldUs} µs; VDD/VGG set-up ${PROGRAM_SPEC.supplySetupUs} µs`],
      ['loops', 'every address, 0–255, at least 32 times: 32 × 256 × 15 ms = 2 min 3 s'],
    ].map(([k, v]) => h('tr', null, h('td', null, k), h('td', { class: 'cmt' }, v)))),
  );
  const lampSel = select<string>({
    label: 'Lamp (an inch from the window)',
    value: model.eraser.lamp.id,
    options: UV_LAMPS.map((l) => ({ value: l.id, label: `${l.name}: ${l.uwPerCm2.toLocaleString('en-GB')} µW/cm², ${(eraseTime(l) / 6e7).toFixed(1)} min for ${ERASE_DOSE} W·s/cm²` })),
    onChange: (v) => {
      model.setLamp(v);
      refresh();
    },
  });
  const uvRow = h(
    'div',
    { class: 'j2-row' },
    h('button', { class: 'btn primary', onclick: () => toast(model.erase()) }, 'START (the recommended time)'),
    h('button', { class: 'btn', onclick: () => model.stopErase() }, 'STOP'),
    h('button', { class: 'btn', onclick: () => ctx.clock.setSpeed(60), title: 'A minute a second: the UV wait in seconds' }, 'Time bar to 60×'),
  );
  const uvState = h('div', { class: 'j2-note' });
  const boardRow = h('div', { class: 'j2-row' }, h('button', { class: 'btn primary', onclick: () => toast(model.resetBoard()) }, 'RESET the board'), h('button', { class: 'btn', onclick: () => model.changeBanner() }, 'Do it all (the engineer)'));
  const boardState = h('div', { class: 'j2-note' });
  const paperOut = h('div', { class: 'j2-out' });

  // ---- the cells ---------------------------------------------------------------------------------------------------------------
  const cellCanvas = h('canvas', { class: 'j2-cells' }) as HTMLCanvasElement;
  cellCanvas.width = 760;
  cellCanvas.height = 560;

  root.append(
    h(
      'div',
      { class: 'j2-cols' },
      h('div', null, section('The 1702A, word by word (as it reads now)', grid, wordNote, h('div', { class: 'j2-note' }, 'Gold: the program; blue: the banner; red: differs from what the programmer will burn. Click a word to see its cells.')), section('The cells of the chosen word', cellCanvas)),
      h(
        'div',
        null,
        section('The banner', h('div', { class: 'j2-note' }, `7-bit ASCII in capitals (the Model 33’s 1963 code), a new line as CR LF, after the ${bannerAt()}-byte program: room for ${bannerCapacity()} bytes. An unburned byte reads 00H and ends it.`), input, h('div', { class: 'j2-row' }, useMsg), fit, bytesBox),
        section('Move the chip (the engineer)', moveRow),
        section('The programmer', progRow, progState, specTable),
        section('The UV eraser', lampSel.el, uvRow, uvState),
        section('The 8008 board and its Teletype', boardRow, boardState, paperOut),
      ),
    ),
    section('The program in the chip (8008, at 0000H): it prints the banner', h('div', { class: 'j2-note' }, 'The bench’s own, in the 8008’s 1972 mnemonics. With no UART on the board, it times every unit of every character itself: 2,267–2,273 states of 4 µs, against 9,091 µs at 110 baud.'), listing),
  );

  function toast(r: { ok: boolean; why?: string }) {
    if (r.why) ctx.hud.toast(r.why, 4000);
  }

  const refresh = rafThrottle(() => {
    renderGrid();
    const b = model.banner;
    fit.textContent = `${b.bytes.length} of ${bannerCapacity()} bytes used${b.overflow ? `. Does not fit: “${b.overflow}”` : '.'} ${model.bannerFrom === 'message' ? '(from the message)' : '(your own)'}`;
    fit.classList.toggle('warn', !!b.overflow);
    bytesBox.textContent = b.bytes.length ? hexBytes(b.bytes) : '(no banner: the program prints a blank line)';
  });
  const cheap = () => {
    const pr = model.programmer;
    progState.textContent =
      pr.state === 'burning'
        ? `Burning: loop ${pr.loop} of 32, word ${hex2(pr.addr)}H. ${Math.round(pr.progress * 100)} %.`
        : pr.state === 'done'
          ? 'Done: all 32 loops, and every word reads back as the buffer.'
          : pr.state === 'failed'
            ? `Verify failed: ${pr.errors.length} words wrong (first ${hex2(pr.errors[0]?.addr ?? 0)}H: wanted ${hex2(pr.errors[0]?.want ?? 0)}H, reads ${hex2(pr.errors[0]?.got ?? 0)}H).`
            : `The chip is ${model.where === 'hand' ? 'in the engineer’s hand' : `in the ${model.where}`}. ${model.where === 'programmer' ? (model.programmer.notBlankFor() ? `It is not blank: ${model.programmer.notBlankFor()} bits are 1 where the banner needs 0.` : 'Ready to burn.') : ''}`;
    const e = model.eraser;
    uvState.textContent = e.on
      ? `On: ${Math.ceil(e.remaining() / 1e6)} s left of ${(e.setFor / 6e7).toFixed(1)} min. Dose on the chip ${model.chip.dose().toFixed(2)} W·s/cm²; ${model.chip.ones()} bits still at 1.`
      : `Off. The timer is set for ${(recommendedTimer(e.lamp) / 6e7).toFixed(1)} min under the ${e.lamp.id}. The chip has had ${model.chip.dose().toFixed(2)} W·s/cm² all told.`;
    const st = model.board.runner.state;
    boardState.textContent = `The 8008: ${st === 'halted' ? (model.board.cpu.haltReason === 'not started' ? 'waiting for RESET' : 'halted') : st}, PC ${model.board.cpu.PC.toString(16).toUpperCase().padStart(4, '0')}H; the line is at ${model.board.port8 & 1 ? 'mark' : 'space'}.`;
    paperOut.textContent = model.board.tty.paperText() || '(the paper is blank)';
    // the listing: the line the 8008 is on
    const pc = model.board.runner.current?.preview.pc ?? model.board.cpu.PC;
    const line = prog.lineOf.get(pc);
    for (const [ln, tr] of rowsByLine) tr.classList.toggle('pc', ln === line && model.board.running);
    const g = cellCanvas.getContext('2d');
    if (g)
      drawCells(g, cellCanvas.width, cellCanvas.height, {
        chip: model.chip,
        word,
        uv: e.on && model.where === 'eraser',
        pulse: pr.pulsing ? { data: pr.buffer[pr.addr] ?? 0 } : null,
        t: performance.now() / 1000,
        where: model.where === 'hand' ? 'in the engineer’s hand' : `in the ${model.where}`,
      });
  };
  // the grid and the banner redraw at most a few times a second (the programmer changes a word every 15 ms)
  let dirty = false;
  const offs = [model.changed.on(() => (dirty = true)), model.chip.changed.on(() => (dirty = true))];
  refresh();
  cheap();
  let last = 0;
  let lastGrid = 0;
  return {
    update() {
      const now = performance.now();
      if (now - last < 120) return;
      last = now;
      cheap();
      if ((dirty || model.eraser.on) && now - lastGrid > 300) {
        dirty = false;
        lastGrid = now;
        refresh();
      }
    },
    dispose() {
      offs.forEach((o) => o());
    },
  };
}

