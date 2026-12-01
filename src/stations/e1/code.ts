/**
 * E1's Code lens: the program, as each machine took it.
 *
 *  v1  the Baby: the store as the switches enter it (click a digit: the line
 *      switches go to that line and the typewriter button writes or erases
 *      it), and the table of lines beside it (digits, the notebook's notation,
 *      the modern mnemonic, the number), with the line in control highlighted.
 *      The program library: key it in (the operator, bit by bit) or at once.
 *  v2  EDSAC: the tape (orders as Initial Orders read them), the Initial
 *      Orders themselves, the store as orders, the teleprinter's output.
 *  v3  the Ferranti Mark 1: the page in base 32, order by order.
 */
import type { ViewContext } from '../../contracts/station';
import { bitGrid, section, segmented, select } from '../../ui/controls';
import { clear, h, rafThrottle } from '../../ui/dom';
import { bit, binaryLsbFirst, signed } from '../../systems/cpu/bits';
import { babyInstructionBits, babyNumber, BABY_FUNCTIONS, decodeBaby, type DigitPeriodId } from '../../systems/cpu/machines/baby';
import { BABY_PROGRAMS, KILBURN_ORIGINAL, SEARCH, type BabyProgram } from '../../systems/cpu/machines/baby-programs';
import { edsacOrderText, INITIAL_ORDERS_1, INITIAL_ORDERS_1_NOTES } from '../../systems/cpu/machines/edsac';
import { EDSAC_PROGRAMS, MESSAGE_LISTING } from '../../systems/cpu/machines/edsac-tapes';
import { B32, decodeFerranti, lineChars, LINES_PER_PAGE } from '../../systems/cpu/machines/ferranti';
import type { BabyStation, E1Model, EdsacStation, FerrantiStation } from './model';
import { MISSION_LETTER } from './missions';
import './e1.css';

export function mountE1Code(el: HTMLElement, _ctx: ViewContext, model: E1Model): () => void {
  if (model.kind === 'baby') return babyCode(el, model);
  if (model.kind === 'edsac') return edsacCode(el, model);
  return ferrantiCode(el, model);
}

// --- the Baby --------------------------------------------------------------------------------------------

function babyCode(el: HTMLElement, model: BabyStation): () => void {
  const { baby, panel, runner } = model;
  const root = h('div', { class: 'e1-code' });
  el.append(root);

  // the store as the switches enter it
  const grid = bitGrid({
    rows: 32,
    cols: 32,
    look: 'lamp',
    cell: 11,
    get: (r, c) => bit(baby.store.read(r), c) === 1,
    rowLabel: (r) => String(r).padStart(2, ' '),
    colLabel: (c) => (c % 4 === 0 ? String(c) : ''),
    onToggle: (r, c) => {
      // the operator's way: Man, the line switches to line r, then the typewriter button for digit c (Write or Erase)
      if (runner.running) panel.setCS('stop');
      baby.setStat('man');
      baby.setLineNumber(r);
      const one = bit(baby.store.read(r), c) === 1;
      baby.setWriteErase(one ? 'erase' : 'write');
      baby.typewriter(c);
      baby.setWriteErase('write');
    },
  });
  const statNote = h('div', { class: 'e1-note' });

  // the table of lines
  const table = h('table', { class: 'e1-listing' });
  const comments = () => {
    const m = new Map<number, string>();
    for (const l of model.program?.listing ?? []) if (l.comment) m.set(l.line, l.comment);
    return m;
  };
  const renderTable = () => {
    clear(table);
    table.append(h('thead', null, h('tr', null, ['line', 'digits 0–4, 13–15', 'notebook', 'modern', 'as a number', 'note'].map((t) => h('th', null, t)))));
    const body = h('tbody');
    const pc = runner.current ? runner.current.preview.pc : baby.CI & 31;
    const act = runner.current ? (runner.phaseAt().phase?.addr ?? null) : null;
    const notes = comments();
    for (let r = 0; r < 32; r++) {
      const w = baby.store.read(r);
      const d = decodeBaby(w);
      body.append(
        h(
          'tr',
          { class: r === pc ? 'pc' : r === act ? 'act' : '' },
          h('td', null, String(r)),
          h('td', { class: 'bits' }, w ? babyInstructionBits(w) : '·'),
          h('td', null, w ? (d.original ?? '') : ''),
          h('td', null, w ? d.text : ''),
          h('td', null, w ? String(babyNumber(w)) : '0'),
          h('td', { class: 'cmt' }, notes.get(r) ?? ''),
        ),
      );
    }
    table.append(body);
  };

  // the programs
  let chosen: BabyProgram = model.program ?? KILBURN_ORIGINAL;
  let letter = MISSION_LETTER;
  const progSel = select<string>({
    label: 'Program',
    value: chosen.id,
    options: BABY_PROGRAMS.map((p) => ({ value: p.id, label: p.title })),
    onChange: (v) => {
      chosen = BABY_PROGRAMS.find((p) => p.id === v) ?? KILBURN_ORIGINAL;
      progNote.textContent = `${chosen.when}. ${chosen.source}. At the Stop: ${chosen.answerAt}.`;
    },
  });
  const progNote = h('div', { class: 'e1-note' }, `${chosen.when}. ${chosen.source}. At the Stop: ${chosen.answerAt}.`);
  const letterSel = select<string>({
    label: 'Letter to find (search)',
    value: letter,
    options: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c) => ({ value: c, label: c })),
    onChange: (v) => (letter = v),
  });
  const load = (how: 'key' | 'at-once') => {
    if (chosen.id === SEARCH.id) model.loadSearch(letter, how);
    else model.loadProgram(chosen, how);
  };
  const programs = section(
    'Programs',
    progSel.el,
    letterSel.el,
    progNote,
    h(
      'div',
      { class: 'e1-row' },
      h('button', { class: 'btn primary', onclick: () => load('key'), title: 'The operator clears the store (KSC) and keys every line in on the switches, bit by bit' }, 'Key it in (the operator)'),
      h('button', { class: 'btn', onclick: () => load('at-once'), title: 'A shortcut the real Baby did not have' }, 'Put it in at once'),
      h('button', { class: 'btn', onclick: () => model.startProgram(), title: 'KCC, then CS to Run: from line 1' }, 'KCC and run from line 1'),
    ),
  );

  // the instruction set
  const iset = h('table', { class: 'e1-listing' });
  iset.append(
    h('thead', null, h('tr', null, ['function', 'digits 13–15', 'notebook', 'IEE 1951', 'modern', 'what it does'].map((t) => h('th', null, t)))),
    h(
      'tbody',
      null,
      BABY_FUNCTIONS.map((f) => h('tr', null, h('td', null, String(f.f)), h('td', { class: 'bits' }, binaryLsbFirst(f.f, 3)), h('td', null, f.notebook(1).replace(/1/, 'S')), h('td', null, f.iee), h('td', null, f.op), h('td', { class: 'cmt' }, f.meaning(1).replace(/\b1\b/, 'S')))),
    ),
  );

  const digit = segmented<DigitPeriodId>({
    label: 'Digit period',
    value: model.digitPeriod,
    options: [
      { value: 'iee-1951', label: '8.5 µs', title: 'The 1951 IEE paper: 306 µs a beat, 1.224 ms an instruction' },
      { value: 'reference', label: '10 µs', title: 'The reference manual and the 1998 replica: 1.44 ms an instruction' },
      { value: 'run-52-minutes', label: '10.33 µs', title: 'What the 52-minute run implies (Tootill 1998)' },
    ],
    hint: 'It changed often in 1948. 36 digit periods make a beat; four beats an instruction.',
    onChange: (v) => model.setDigitPeriod(v),
  });

  root.append(
    h(
      'div',
      { class: 'e1-cols' },
      section('The store, as the switches enter it', h('div', { class: 'e1-note' }, 'Click a digit: Man, the line switches set to that line, and the typewriter button for that digit writes a 1 (or, on a 1, Erase writes a 0). Digit 0 is on the left, as on the tube.'), grid.el, statNote),
      h('div', null, section('The table', h('div', { class: 'e1-note' }, 'Each line as the machine sees it: there is no assembler; the operator works out each word’s digits.'), table), programs),
    ),
    section('The seven instructions', iset, h('div', { class: 'e1-note' }, 'CI is increased by 1 before each instruction is fetched (by 2 after a Test that found A negative), so the first instruction is in line 1 and a jump stores its target − 1. Function 5 obeys as 4: its lowest digit is not decoded.')),
    section('Timing', digit.el),
  );

  const refresh = rafThrottle(() => {
    grid.refresh();
    grid.highlightRow(runner.current ? runner.current.preview.pc : baby.CI & 31);
    renderTable();
    statNote.textContent = `Stat ${baby.stat === 'man' ? 'Man' : 'Auto'} · line switches ${binaryLsbFirst(baby.lineSwitches, 5)} (line ${baby.lineSwitches}) · ${baby.writeErase === 'write' ? 'Write' : 'Erase'} · CS ${panel.cs === 'run' ? 'Run' : 'Stop'}${baby.stopFF ? ' · the stop neon is lit' : ''}`;
  });
  const offs = [baby.store.changed.on(refresh), model.changed.on(refresh), runner.cycle.on(refresh)];
  refresh();
  return () => offs.forEach((o) => o());
}

// --- EDSAC ---------------------------------------------------------------------------------------------

function edsacCode(el: HTMLElement, model: EdsacStation): () => void {
  const { edsac, runner } = model;
  const root = h('div', { class: 'e1-code' });
  el.append(root);
  const tapeBox = h('div', { class: 'e1-note' });
  const storeTable = h('table', { class: 'e1-listing' });
  const out = h('div', { class: 'e1-out' });
  let chosen = model.program?.id ?? EDSAC_PROGRAMS[0].id;
  const sel = select<string>({
    label: 'Tape',
    value: chosen,
    options: EDSAC_PROGRAMS.map((p) => ({ value: p.id, label: `${p.title} (${p.when})` })),
    onChange: (v) => (chosen = v),
  });
  const io = h('table', { class: 'e1-listing' });
  io.append(
    h('thead', null, h('tr', null, ['loc', 'order', 'what it does'].map((t) => h('th', null, t)))),
    h('tbody', null, INITIAL_ORDERS_1.map((o, i) => h('tr', null, h('td', null, String(i)), h('td', null, o), h('td', { class: 'cmt' }, INITIAL_ORDERS_1_NOTES[i])))),
  );
  const msg = h('table', { class: 'e1-listing' });
  msg.append(
    h('thead', null, h('tr', null, ['loc', 'order', 'note'].map((t) => h('th', null, t)))),
    h('tbody', null, MESSAGE_LISTING.map((l) => h('tr', null, h('td', null, String(l.at)), h('td', null, l.order), h('td', { class: 'cmt' }, l.note)))),
  );
  root.append(
    section(
      'The tape in the reader',
      sel.el,
      h(
        'div',
        { class: 'e1-row' },
        h('button', { class: 'btn', onclick: () => model.loadTape(EDSAC_PROGRAMS.find((p) => p.id === chosen)!) }, 'Thread this tape'),
        h('button', { class: 'btn primary', onclick: () => model.start() }, 'Start'),
        h('button', { class: 'btn', onclick: () => model.stop() }, 'Stop'),
      ),
      tapeBox,
    ),
    h(
      'div',
      { class: 'e1-cols' },
      section('The store as orders (0–127)', h('div', { class: 'e1-note' }, 'Initial Orders sit in 0–30; the program from the tape goes in from 31. The order being obeyed is highlighted.'), storeTable),
      h('div', null, section('The teleprinter', out), section('Initial Orders 1 (May 1949)', io), section('The message routine (this bench’s)', msg)),
    ),
  );
  const refresh = rafThrottle(() => {
    const p = model.program;
    tapeBox.textContent = p ? `${p.title}. ${p.when}. ${p.source}. On the tape: ${p.tape.match(/[A-Z#*.@!&][0-9]*[SL]/g)?.slice(0, 40).join(' ')}${p.tape.length > 200 ? ' …' : ''}` : 'No tape.';
    clear(storeTable);
    storeTable.append(h('thead', null, h('tr', null, ['loc', 'order', 'as a number'].map((t) => h('th', null, t)))));
    const body = h('tbody');
    const pc = runner.current ? runner.current.preview.pc : edsac.SCT;
    for (let a = 0; a < 128; a++) {
      const w = edsac.store.read(a);
      body.append(h('tr', { class: a === pc ? 'pc' : '' }, h('td', null, String(a)), h('td', null, edsacOrderText(w)), h('td', null, String(signed(w, 17)))));
    }
    storeTable.append(body);
    out.textContent = edsac.printedText || '(nothing printed yet)';
  });
  const offs = [edsac.store.changed.on(refresh), model.changed.on(refresh), runner.cycle.on(refresh), edsac.printer.printed.on(refresh)];
  refresh();
  return () => offs.forEach((o) => o());
}

// --- the Ferranti Mark 1 -------------------------------------------------------------------------------------

function ferrantiCode(el: HTMLElement, model: FerrantiStation): () => void {
  const { mk1, runner } = model;
  const root = h('div', { class: 'e1-code' });
  el.append(root);
  const table = h('table', { class: 'e1-listing' });
  const b32 = h('div', { class: 'e1-note' }, `Base 32, least significant first: ${B32.split('').map((c, i) => `${i} ${c}`).join(' · ')}`);
  root.append(
    section(
      'Programs',
      h(
        'div',
        { class: 'e1-row' },
        h('button', { class: 'btn primary', onclick: () => model.hoot() }, 'Hoot: /V and a jump back (Turing’s loop)'),
        h('button', { class: 'btn', onclick: () => model.run(0) }, 'Run from line 0: a page to the drum and back'),
        h('button', { class: 'btn', onclick: () => model.stop() }, 'Stop'),
      ),
      h('div', { class: 'e1-note' }, 'Lines 0–2: “/: 10” writes tube 2 to the drum, “/: 11” reads it back into tube 3, “/L” is a dummy stop. Lines 10 and 11 are the magnetic instructions (track, tube, write). The hoot loop: “/V” then “/P 6”, with line 6 holding 1, one less than the line to go to.'),
      b32,
    ),
    section('Page 0, line by line', table),
  );
  const refresh = rafThrottle(() => {
    clear(table);
    table.append(h('thead', null, h('tr', null, ['line', 'characters', 'order', 'what it does'].map((t) => h('th', null, t)))));
    const body = h('tbody');
    const pc = runner.current ? runner.current.preview.pc : mk1.C;
    for (let l = 0; l < LINES_PER_PAGE; l++) {
      const w = mk1.store.read(l);
      if (!w && l > 12) continue;
      const d = decodeFerranti(w);
      body.append(h('tr', { class: l === pc ? 'pc' : '' }, h('td', null, String(l)), h('td', { class: 'bits' }, lineChars(w)), h('td', null, w ? d.text : ''), h('td', { class: 'cmt' }, w ? (d.meaning ?? '') : '')));
    }
    table.append(body);
  });
  const offs = [mk1.store.changed.on(refresh), model.changed.on(refresh), runner.cycle.on(refresh)];
  refresh();
  return () => offs.forEach((o) => o());
}

