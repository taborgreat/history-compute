/**
 * J3's Code lens: each program as the Altair's people had it, a coding sheet
 * of addresses and bytes in octal to toggle in (and the source beside it);
 * BENCH BASIC's source; the 8080's registers; memory around the address on
 * the lights; and the memory fitted (the kit's 256 bytes, or a 4K board).
 */
import type { ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { codeEditor, section, segmented, select } from '../../ui/controls';
import { clear, h } from '../../ui/dom';
import { BASIC_MEMORY, KIT_MEMORY } from './altair';
import { BASIC_PAGES, BASIC_SOURCE, basicBytes } from './basic';
import type { J3Model } from './model';
import { assembled, oct, PROGRAMS, type AltairProgram } from './programs';
import './j3.css';

const hx = (v: number, d: number) => v.toString(16).toUpperCase().padStart(d, '0');

export function mountJ3Code(el: HTMLElement, _ctx: ViewContext, model: J3Model): { update(): void; dispose(): void } {
  const { altair, operator } = model;
  const root = h('div', { class: 'j3-code' });
  el.append(root);

  // ---- the coding sheet ---------------------------------------------------------------------------------------------
  let chosen: AltairProgram = model.program ?? PROGRAMS[0];
  const sheet = h('table', { class: 'j3-table' });
  const src = codeEditor({ value: chosen.source, rows: 18, readOnly: true });
  const sel = select<AltairProgram['id']>({
    label: 'Program',
    value: chosen.id,
    options: PROGRAMS.map((p) => ({ value: p.id, label: p.title })),
    onChange: (v) => {
      chosen = PROGRAMS.find((p) => p.id === v)!;
      src.set(chosen.source);
      drawSheet();
    },
  });
  const drawSheet = () => {
    clear(sheet);
    const { asm, bytes } = assembled(chosen);
    sheet.append(h('thead', null, h('tr', null, ['address', 'byte', 'switches A7–A0', 'hex', 'what'].map((t) => h('th', null, t)))));
    const body = h('tbody');
    const lineText = new Map<number, string>();
    for (const l of asm.listing) if (l.addr !== null && l.bytes.length) lineText.set(l.addr, l.source.replace(/;.*$/, '').replace(/^\s*\w+:/, '').trim());
    bytes.forEach((b, i) => {
      const a = chosen.at + i;
      const sw = b.toString(2).padStart(8, '0').replace(/1/g, '▲').replace(/0/g, '·');
      body.append(h('tr', { 'data-addr': String(a) }, h('td', null, oct(a, 6)), h('td', null, oct(b)), h('td', null, sw), h('td', null, hx(b, 2)), h('td', { class: 'cmt' }, lineText.get(a) ?? '')));
    });
    sheet.append(body);
    sheetNote.textContent = `${bytes.length} bytes from ${oct(chosen.at, 6)}. To toggle it in: the address on all sixteen switches, EXAMINE (up); each byte on A7–A0 (▲ up), DEPOSIT for the first, DEPOSIT NEXT (down) for the rest. Then RESET, and RUN.`;
  };
  const sheetNote = h('div', { class: 'j3-note' });
  drawSheet();
  const programSection = section(
    'The coding sheet (octal, as on the switches)',
    sel.el,
    h(
      'div',
      { class: 'j3-row' },
      h('button', { class: 'btn primary', onclick: () => model.toggleIn(chosen.id), title: 'The person toggles it in by the switches, then RESET and RUN' }, 'Toggle it in (you, at the panel)'),
      h('button', { class: 'btn', onclick: () => model.putInAtOnce(chosen.id), title: 'A shortcut the Altair did not have: counted, and the missions do not accept it' }, 'Put it in at once'),
      h('button', { class: 'btn', onclick: () => operator.cancel() }, 'Stop the person'),
    ),
    sheetNote,
    sheet,
    h('div', { class: 'j3-note' }, 'The source:'),
    src.el,
  );

  // ---- the machine -------------------------------------------------------------------------------------------------
  const regs = h('div', { class: 'j3-regs' });
  const mem = h('table', { class: 'j3-table' });
  const memSeg = segmented<string>({
    label: 'Memory fitted',
    value: String(model.memoryBytes),
    options: [
      { value: String(KIT_MEMORY), label: '256 bytes (the kit)', title: 'The Altair kit came with 256 bytes' },
      { value: String(BASIC_MEMORY), label: '4K (a memory board)', title: 'BASIC needed 4K' },
    ],
    onChange: (v) => model.setMemory(Number(v)),
  });
  const machineSection = section('The 8080', regs, memSeg.el, h('div', { class: 'j3-note' }, 'Memory at the address on the lights (octal), the byte there marked:'), mem);

  // ---- BASIC -------------------------------------------------------------------------------------------------------
  const basicNote = h('div', { class: 'j3-note' });
  const basicSrc = codeEditor({ value: BASIC_SOURCE, rows: 14, readOnly: true });
  const basicSection = section(
    'BENCH BASIC (the bench’s own tiny BASIC, on the tape)',
    h('div', { class: 'j3-note' }, `${basicBytes().length.toLocaleString('en-GB')} bytes on the tape (${BASIC_PAGES} pages of 256), loaded at 000400 (0100H) by the bootstrap loader. PRINT, LET, IF … THEN, GOTO, END, RUN, LIST, NEW; numbers −32768 to 32767; ← rubs out a character. Not Altair BASIC (Microsoft’s, copyrighted, not reproduced).`),
    h('div', { class: 'j3-row' }, h('button', { class: 'btn', onclick: () => model.loadBasic(), title: 'The loader by the switches, the tape in, RESET, RUN, the reader to START' }, 'Load it from tape (you)')),
    basicNote,
    basicSrc.el,
  );

  root.append(h('div', { class: 'j3-cols' }, programSection, h('div', null, machineSection, basicSection)));

  const refresh = () => {
    const c = altair.cpu;
    clear(regs);
    const cell = (n: string, v: string) => regs.append(h('div', null, h('b', null, n), v));
    cell('PC', `${oct(c.PC, 6)} · ${hx(c.PC, 4)}`);
    cell('SP', `${oct(c.SP, 6)}`);
    (['A', 'B', 'C', 'D', 'E', 'H', 'L'] as const).forEach((r) => cell(r, `${oct(c[r])} · ${hx(c[r], 2)}`));
    cell('S Z AC P CY', `${c.fS} ${c.fZ} ${c.fAC} ${c.fP} ${c.fCY}`);
    cell('INTE', String(c.inte));
    cell('instructions', altair.runner.count.toLocaleString('en-GB'));
    cell('state', altair.running ? 'running' : c.halted ? 'halted' : 'stopped');
    clear(mem);
    const at = Math.max(0, (altair.cpu.busAddr & ~7) - 8);
    mem.append(h('thead', null, h('tr', null, h('th', null, 'address'), ...[...Array(8)].map((_, i) => h('th', null, `+${i}`)))));
    const body = h('tbody');
    for (let r = 0; r < 4; r++) {
      const a0 = at + r * 8;
      body.append(h('tr', null, h('td', null, oct(a0, 6)), ...[...Array(8)].map((_, i) => h('td', { class: a0 + i === altair.cpu.busAddr ? 'pc' : '' }, a0 + i < c.memory.installed ? oct(c.peek(a0 + i)) : '—'))));
    }
    mem.append(body);
    const s = model.stats();
    basicNote.textContent = model.basicReady ? `BASIC is in${s.basicLoadUs ? `: the tape took ${formatDuration(s.basicLoadUs)}` : ''}. Type on your keyboard: the Teletype.` : operator.busy ? `You: ${operator.doing}` : 'Not loaded.';
  };
  refresh();
  let last = 0;
  return {
    update() {
      if (performance.now() - last < 150) return;
      last = performance.now();
      refresh();
    },
    dispose() {
      /* the tables go with the element */
    },
  };
}
