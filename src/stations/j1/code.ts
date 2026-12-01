/**
 * J1's Code lens: the program in the chip's own assembly language (edit it,
 * assemble it, put it in), the line the chip is on, its registers, its
 * memory, how long an eight-digit addition takes on each chip, and (for the
 * 4004) all 46 instructions with their codes.
 */
import type { ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { codeEditor, section, segmented } from '../../ui/controls';
import { clear, h } from '../../ui/dom';
import { I4004_INSTRUCTIONS, type I4004 } from '../../systems/cpu/machines/i4004';
import type { I8008 } from '../../systems/cpu/machines/i8008';
import type { I8080 } from '../../systems/cpu/machines/i8080';
import { hexBytes } from '../../systems/cpu/machines/intel-asm';
import type { J1Model } from './model';
import type { ProgramId } from './programs';
import './j1.css';

const hx = (v: number, d: number) => v.toString(16).toUpperCase().padStart(d, '0');

/** An eight-digit addition on each chip: the bench's adding machines, measured on the bench (12345678 + 87654321). */
const ADD_TIMES: { chip: string; clock: string; simplest: string; add: string }[] = [
  { chip: '4004 (1971)', clock: '740 kHz, 8 clock periods a cycle', simplest: '10.8 µs', add: '78 instructions, 88 cycles: 0.95 ms (ADM and DAA, a digit at a time)' },
  { chip: '8008 (1972)', clock: '500 kHz, 2 clock periods a state', simplest: '20 µs', add: '141 instructions: 3.9 ms (no DAA: each digit compared with 10 and corrected)' },
  { chip: '8080 (1974)', clock: '2 MHz', simplest: '2 µs', add: '37 instructions: 0.12 ms (ADC and DAA, two digits a byte)' },
];

export function mountJ1Code(el: HTMLElement, _ctx: ViewContext, model: J1Model): { update(): void; dispose(): void } {
  const { board, chip } = model;
  const root = h('div', { class: 'j1-code' });
  el.append(root);

  // ---- the program ------------------------------------------------------------------------------------------
  const editor = codeEditor({ value: model.source, rows: 22 });
  const errorsBox = h('div', { class: 'j1-errors' });
  const which = segmented<ProgramId>({
    label: 'Program',
    value: board.program?.id ?? 'calculator',
    options: [
      { value: 'calculator', label: 'Adding machine', title: 'The same idea on all three chips: keys, add, display' },
      { value: 'message', label: 'Message printer', title: 'Sends the message to the Teletype' },
    ],
    onChange: (v) => {
      if (v === 'message') model.adapter.carry?.();
      else model.load(v);
      editor.set(model.source);
      showErrors();
    },
  });
  const showErrors = () => {
    editor.clearMarks();
    clear(errorsBox);
    const errs = board.asm?.errors ?? [];
    for (const e of errs) editor.mark(e.line, e.message);
    if (errs.length) errorsBox.append(`${errs.length} error${errs.length > 1 ? 's' : ''}: the program was not put in.`);
  };
  const assemble = () => {
    model.load(board.program?.id ?? 'calculator', editor.value);
    showErrors();
  };
  const runBtn = h('button', { class: 'btn', onclick: () => (board.runner.running ? board.runner.stop() : board.runner.run()) }, 'Stop');
  const programSection = section(
    `The program (${chip} assembly)`,
    which.el,
    h(
      'div',
      { class: 'j1-row' },
      h('button', { class: 'btn primary', onclick: assemble, title: chip === '4004' ? 'Assemble it into 4001 ROMs (made to order, at once) and start the 4004' : 'Assemble it and put it into memory from 0000 (the bench does it at once), and start the chip' }, 'Assemble and put it in'),
      h('button', { class: 'btn', onclick: () => model.restart(), title: 'RESET: start again at 0000' }, 'Restart'),
      runBtn,
      h('button', { class: 'btn', onclick: () => board.runner.step(), title: 'One instruction, at its real time' }, 'Step'),
    ),
    editor.el,
    errorsBox,
    h('div', { class: 'j1-note' }, chip === '4004' ? 'JCN, ISZ, JIN and FIN reach only their own 256-byte page. P0–P7 are the register pairs R0R1 … R14R15. The highlighted line is the instruction under way.' : chip === '8008' ? 'The 8008’s own mnemonics: LAB loads A from B, LMI stores a byte at H,L, JFZ jumps if zero is false, CAL calls. The highlighted line is the instruction under way.' : 'Intel’s 8080 mnemonics. The highlighted line is the instruction under way.'),
  );

  // ---- the chip ---------------------------------------------------------------------------------------------------
  const regs = h('div', { class: 'j1-regs' });
  const chipSection = section(`The ${chip}`, regs);

  // ---- memory --------------------------------------------------------------------------------------------------------
  const memTable = h('table', { class: 'j1-table' });
  const memSection = section(chip === '4004' ? 'RAM: four 4002s, four registers of sixteen 4-bit characters each' : 'Memory from 0800H (the numbers and the message)', memTable);

  // ---- speed ------------------------------------------------------------------------------------------------------
  const lastAdd = h('div', { class: 'j1-note' });
  const speed = h('table', { class: 'j1-table' });
  speed.append(
    h('thead', null, h('tr', null, ['chip', 'clock', 'simplest instruction', 'eight-digit addition'].map((t) => h('th', null, t)))),
    h('tbody', null, ADD_TIMES.map((r) => h('tr', { class: r.chip.startsWith(chip) ? 'hi' : '' }, h('td', null, r.chip), h('td', null, r.clock), h('td', null, r.simplest), h('td', { class: 'cmt' }, r.add)))),
  );
  const speedSection = section('Speed: the same addition on three chips', speed, lastAdd);

  // ---- the 46 instructions (4004) ---------------------------------------------------------------------------------
  let isaSection: HTMLElement | null = null;
  if (chip === '4004') {
    const isa = h('table', { class: 'j1-table' });
    isa.append(
      h('thead', null, h('tr', null, ['instruction', 'code', 'words', 'what it does'].map((t) => h('th', null, t)))),
      h('tbody', null, I4004_INSTRUCTIONS.map((i) => h('tr', null, h('td', null, i.op), h('td', null, i.code), h('td', null, String(i.words)), h('td', { class: 'cmt' }, i.does)))),
    );
    isaSection = section(`The 4004’s ${I4004_INSTRUCTIONS.length} instructions`, isa, h('div', { class: 'j1-note' }, 'One-word instructions take one cycle (10.8 µs); the two-word ones (JCN, FIM, JUN, JMS, ISZ) and FIN take two (21.6 µs).'));
  }

  root.append(h('div', { class: 'j1-cols' }, programSection, h('div', null, chipSection, memSection, speedSection)), ...(isaSection ? [isaSection] : []));
  showErrors();

  // ---- refresh ----------------------------------------------------------------------------------------------------
  let last = 0;
  let lastSource = model.source;
  const refresh = () => {
    if (model.source !== lastSource && model.source !== editor.value) {
      editor.set(model.source);
      lastSource = model.source;
      showErrors();
    }
    const r = board.runner;
    runBtn.textContent = r.running ? 'Stop' : 'Run';
    const pc = r.current ? r.current.preview.pc : board.cpu.PC;
    const line = board.asm?.lineOf.get(pc) ?? null;
    editor.highlight(line);
    clear(regs);
    const cell = (name: string, v: string) => regs.append(h('div', null, h('b', null, name), v));
    if (chip === '4004') {
      const c = board.cpu as I4004;
      cell('PC', hx(c.PC, 3));
      cell('A', String(c.A));
      cell('carry', String(c.C));
      c.returns.forEach((a, i) => cell(`return ${i + 1}`, hx(a, 3)));
      for (let p = 0; p < 8; p++) cell(`P${p} (R${2 * p} R${2 * p + 1})`, `${c.R[2 * p]} ${c.R[2 * p + 1]}`);
      cell('SRC', hx(c.srcAddr, 2));
      cell('bank (DCL)', String(c.bank));
    } else if (chip === '8008') {
      const c = board.cpu as I8008;
      cell('PC', hx(c.PC, 4));
      ['A', 'B', 'C', 'D', 'E', 'H', 'L'].forEach((n, i) => cell(n, hx(c.r[i], 2)));
      cell('C Z S P', `${c.fC} ${c.fZ} ${c.fS} ${c.fP}`);
      c.returns.slice(0, 3).forEach((a, i) => cell(`return ${i + 1}`, hx(a, 4)));
    } else {
      const c = board.cpu as I8080;
      cell('PC', hx(c.PC, 4));
      cell('SP', hx(c.SP, 4));
      (['A', 'B', 'C', 'D', 'E', 'H', 'L'] as const).forEach((n) => cell(n, hx(c[n], 2)));
      cell('S Z AC P CY', `${c.fS} ${c.fZ} ${c.fAC} ${c.fP} ${c.fCY}`);
    }
    cell('instructions', r.count.toLocaleString('en-GB'));
    cell('now', r.current ? r.current.preview.decoded.text : r.state);
    // memory
    clear(memTable);
    if (chip === '4004') {
      const c = board.cpu as I4004;
      memTable.append(h('thead', null, h('tr', null, h('th', null, 'chip.reg'), ...[...Array(16)].map((_, i) => h('th', null, hx(i, 1))), h('th', null, 'holds'))));
      const body = h('tbody');
      const holds = ['the total (units first)', 'the entry', '', ''];
      for (let k = 0; k < 16; k++) {
        const chipN = k >> 2;
        const reg = k & 3;
        const chars = [...Array(16)].map((_, i) => c.ram.read(k * 16 + i));
        const sel = (c.srcAddr >> 4) === k;
        body.append(h('tr', { class: sel ? 'hi' : '' }, h('td', null, `${chipN}.${reg}`), ...chars.map((v) => h('td', null, hx(v, 1))), h('td', { class: 'cmt' }, chipN === 0 ? holds[reg] : board.program?.id === 'message' ? 'the message, 2 characters a letter' : '')));
      }
      memTable.append(body);
    } else {
      const m = (board.cpu as I8008 | I8080).memory;
      memTable.append(h('thead', null, h('tr', null, h('th', null, 'address'), h('th', null, 'bytes'), h('th', null, 'as ASCII'))));
      const body = h('tbody');
      for (let a = 0x800; a < 0x840; a += 16) {
        const bytes = [...Array(16)].map((_, i) => m.read(a + i));
        body.append(h('tr', null, h('td', null, hx(a, 4)), h('td', null, hexBytes(bytes)), h('td', null, bytes.map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '·')).join(''))));
      }
      memTable.append(body);
    }
    const la = model.lastAdd;
    lastAdd.textContent = la ? `Measured here, on this ${chip}: the last eight-digit addition took ${formatDuration(la.us)} for ${la.instructions} instructions.` : 'Add two numbers on the keys to measure it here.';
  };
  refresh();
  return {
    update() {
      const now = performance.now();
      if (now - last < 120) return;
      last = now;
      refresh();
    },
    dispose() {
      /* the editor and tables go with the element */
    },
  };
}
