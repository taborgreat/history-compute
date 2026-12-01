/**
 * F2's Code lens.
 *
 *  v1  EDSAC: the coding sheet (one order to a line: letter, decimal address,
 *      S or L), marked where a line is not an order; the store from 31 as
 *      Initial Orders fill it, each order in binary with its fields apart;
 *      Initial Orders 1 themselves.
 *  v2  PAL: the source in the editor, reassembled as you type, with PAL III's
 *      diagnostics (UA, DT, IR, IC, RD) marked on their lines; the listing
 *      (each line beside its location and code, checked against core once
 *      loaded); the symbol table; and the buttons that run the passes on the
 *      PDP-8 and load and run the result.
 */
import type { ViewContext } from '../../contracts/station';
import { edsacOrderText, INITIAL_ORDERS_1, INITIAL_ORDERS_1_NOTES } from '../../systems/cpu/machines/edsac';
import { EDSAC_PROGRAMS } from '../../systems/cpu/machines/edsac-tapes';
import { oct } from '../../systems/cpu/machines/pdp8';
import { ECHO_PAL, HI_PAL, LOOP_PAL, MESSAGE_PAL } from '../../systems/cpu/machines/pdp8-programs';
import { tapeRack } from '../../systems/terminal/tapes';
import { codeEditor, section, select } from '../../ui/controls';
import { clear, h, rafThrottle } from '../../ui/dom';
import { MESSAGE_SHEET, orderBinary } from './edsac-station';
import type { EdsacOrdersStation, F2Model, PalStation } from './model';
import './f2.css';

export function mountF2Code(el: HTMLElement, _ctx: ViewContext, model: F2Model): { update(): void; dispose(): void } {
  return model.kind === 'edsac' ? edsacCode(el, model) : palCode(el, model);
}

// ---- v2: PAL --------------------------------------------------------------------------------------------------------

const EXAMPLES: { id: string; title: string; src: string }[] = [
  { id: 'hi', title: 'F1’s HI program (no loop)', src: HI_PAL },
  { id: 'loop', title: 'A message, with a loop', src: LOOP_PAL },
  { id: 'message', title: 'The message printer (message at 0300)', src: MESSAGE_PAL },
  { id: 'echo', title: 'Echo the keyboard', src: ECHO_PAL },
];

function palCode(el: HTMLElement, model: PalStation): { update(): void; dispose(): void } {
  const { rig, m } = model;
  const root = h('div', { class: 'f2-code' });
  el.append(root);
  const offs: (() => void)[] = [];

  const ed = codeEditor({ value: model.source, rows: 22, onChange: (t) => model.setSource(t), placeholder: '*200\nSTART,  CLA CLL\n        …\n$' });
  const status = h('div', null);
  const ex = select<string>({
    label: 'Start from',
    value: '',
    options: [{ value: '', label: '—' }, ...EXAMPLES.map((e) => ({ value: e.id, label: e.title }))],
    onChange: (v) => {
      const e = EXAMPLES.find((x) => x.id === v);
      if (e) {
        model.setSource(e.src);
        ed.set(e.src);
      }
    },
  });
  const busy = () => model.phase !== 'idle' || model.operator.busy;
  const btn = (label: string, title: string, fn: () => void, primary = false) => h('button', { class: `btn${primary ? ' primary' : ''}`, title, onclick: () => (busy() ? undefined : fn()) }, label);
  const actions = h(
    'div',
    { class: 'f2-row' },
    btn('Assemble on the PDP-8', 'The programmer punches the source at the Teletype; PAL reads it twice (pass 1: the symbol table; pass 2: the binary, punched) and types the listing (pass 3)', () => model.punchSource(() => model.assembleOnMachine({ listing: true })), true),
    btn('Load the binary and run', 'The operator toggles in the RIM loader if it isn’t in core, reads the binary tape through it, then starts the program', () => model.loadAndRun()),
    btn('Put it in at once and run', 'The bench’s shortcut: the words straight into core, then START', () => {
      model.putInAtOnce();
      model.runAt(model.result.start);
    }),
    btn('Put the binary on the rack', 'For F1: the binary tape kept on the tape rack', () => {
      if (model.binaryTape) tapeRack.put(model.binaryTape.clone(model.binaryTape.label), 'f2', `F2 binary (RIM), ${model.result.words.length} words`);
    }),
  );
  const prog = h('div', { class: 'f2-status' });
  const left = h(
    'div',
    null,
    section(
      'The source',
      h('div', { class: 'f2-note' }, 'PAL III’s language: a label is a name and a comma; *200 sets where the next word goes; I means indirect; a space ORs operate instructions; / starts a comment; $ ends it. Numbers are octal. "H is H’s Teletype code (310). It is assembled as you type, and every diagnostic is marked on its line.'),
      ex.el,
      ed.el,
      status,
      actions,
      prog,
    ),
  );

  const listing = h('table', { class: 'f2-listing' });
  const lwrap = h('div', { class: 'f2-listing-wrap' }, listing);
  const symbols = h('div', { class: 'f2-symbols' });
  const matchNote = h('div', { class: 'f2-note' });
  const right = h(
    'div',
    null,
    section('The listing', h('div', { class: 'f2-note' }, 'What pass 3 types: each line beside its location and its code in octal. Once the program is loaded, the code column turns green where core holds the same word.'), lwrap, matchNote),
    section('The symbol table', h('div', { class: 'f2-note' }, 'What pass 1 types at its end: every name and the address it landed on. UA is a name used but never defined.'), symbols),
    section('How the passes go', h('div', { class: 'f2-note' }, 'Pass 1 reads the tape, counting locations: a label is noted at the count when it is met, so a JMP to a label further on can be filled in later. Pass 2 reads the tape again and makes each word: the operation’s code, I (0400), and the address, on page 0 or this page (0200 + the word in the page). The Paper lens has a row for every line of both passes.')),
  );
  root.append(h('div', { class: 'f2-cols' }, left, right));

  let markedFor = '';
  const refresh = rafThrottle(() => {
    const r = model.result;
    // marks: only when the source changed
    if (markedFor !== model.source) {
      markedFor = model.source;
      ed.clearMarks();
      for (const e of r.errors) ed.mark(e.line, `${e.typed} — ${e.message.slice(4)}`);
      clear(status);
      const bad = r.errors.filter((e) => !e.warning);
      status.append(bad.length ? h('div', { class: 'f2-errors' }, bad.map((e) => `line ${e.line}: ${e.typed}`).join('\n')) : h('div', { class: 'f2-ok' }, `It assembles: ${r.lines} lines, ${r.words.length} words, ${r.symbols.length} names; it starts at ${oct(r.start)}.`));
    }
    const pc = rig.runner.current?.preview.pc ?? m.PC;
    const running = model.phase === 'running' || m.run;
    // the line the assembler or the machine is on
    const at = model.line ?? (running ? r.listing.find((l) => l.loc === pc && l.code !== null)?.line ?? null : null);
    ed.highlight(at);
    const loaded = r.words.some((w) => m.core.read(w.addr) === w.value && w.value !== 0);
    clear(listing);
    listing.append(h('thead', null, h('tr', null, ['line', 'loc', 'code', 'source'].map((t) => h('th', null, t)))));
    const body = h('tbody');
    for (const l of r.listing) {
      const core = l.loc !== null && l.code !== null ? m.core.read(l.loc) : null;
      const cls = [l.error && !l.error.startsWith('RD') ? 'err' : '', running && l.loc === pc && l.code !== null ? 'pc' : '', loaded && core !== null ? (core === l.code ? 'match' : 'mismatch') : ''].filter(Boolean).join(' ');
      body.append(
        h(
          'tr',
          { class: cls, title: l.error ?? '' },
          h('td', null, l.line !== null ? String(l.line) : ''),
          h('td', null, l.loc !== null && l.code !== null ? oct(l.loc) : ''),
          h('td', { class: 'bits' }, l.code !== null ? oct(l.code) : ''),
          h('td', null, l.literal ? '(literal)' : l.source),
        ),
      );
    }
    listing.append(body);
    const mc = model.listingMatchesCore();
    matchNote.textContent = loaded ? (mc.ok ? `Core matches the listing, word for word (${mc.checked} words).` : `${mc.mismatches.length} of ${mc.checked} words in core differ from the listing.`) : 'Not loaded into the PDP-8 yet.';
    clear(symbols);
    for (const s of r.symbols) symbols.append(h('span', { class: s.kind === 'undefined' ? 'ua' : '' }, s.kind === 'undefined' ? `UA ${s.name}` : `${s.name.padEnd(6, ' ')} ${oct(s.value)}`));
    prog.textContent = `${model.phase === 'idle' ? model.operator.doing || 'idle' : model.phase}${model.line ? `: line ${model.line} of ${r.lines}` : ''}\nsource tape: ${model.sourceTape ? `${model.sourceTape.length} rows` : 'not punched yet'} · binary tape: ${model.binaryTape ? `${model.binaryTape.length} rows` : 'none yet'}\nPDP-8: ${m.run ? 'running' : 'stopped'}, PC ${oct(m.PC)}, AC ${oct(m.AC)} · printed: ${rig.printedText().replace(/\n/g, ' ').slice(-40) || '—'}`;
  });
  offs.push(model.changed.on(refresh), rig.runner.cycle.on(refresh), m.core.changed.on(refresh));
  refresh();
  return {
    update() {
      if (model.phase !== 'idle' || m.run) refresh();
    },
    dispose() {
      for (const o of offs) o();
    },
  };
}

// ---- v1: EDSAC --------------------------------------------------------------------------------------------------------

function edsacCode(el: HTMLElement, model: EdsacOrdersStation): { update(): void; dispose(): void } {
  const { edsac, runner } = model;
  const root = h('div', { class: 'f2-code' });
  el.append(root);
  const offs: (() => void)[] = [];
  const ed = codeEditor({ value: model.source, rows: 20, onChange: (t) => model.setSource(t) });
  const status = h('div', null);
  const sel = select<string>({
    label: 'Coding sheet',
    value: 'message',
    options: [{ value: 'message', label: 'The message routine (this bench’s)' }, ...EDSAC_PROGRAMS.filter((p) => p.id !== 'message').map((p) => ({ value: p.id, label: `${p.title} (${p.when})` }))],
    onChange: (v) => {
      const p = EDSAC_PROGRAMS.find((x) => x.id === v);
      const text = v === 'message' || !p ? MESSAGE_SHEET : (p.tape.match(/[A-Z#*.@!&]\d*[SL]/g) ?? []).map((o) => o.replace(/^(.)(\d*)(.)$/, (_m, a, n, s) => `${a}${n ? ` ${n}` : ''} ${s}`)).join('\n');
      model.setSource(text);
      ed.set(text);
    },
  });
  const store = h('table', { class: 'f2-listing' });
  const swrap = h('div', { class: 'f2-listing-wrap' }, store);
  const io = h('table', { class: 'f2-listing' });
  io.append(
    h('thead', null, h('tr', null, ['loc', 'order', 'what it does'].map((t) => h('th', null, t)))),
    h('tbody', null, INITIAL_ORDERS_1.map((o, i) => h('tr', null, h('td', null, String(i)), h('td', null, o), h('td', { class: 'cmt' }, INITIAL_ORDERS_1_NOTES[i])))),
  );
  const out = h('div', { class: 'f2-status' });
  root.append(
    h(
      'div',
      { class: 'f2-cols' },
      h(
        'div',
        null,
        section(
          'The coding sheet',
          h('div', { class: 'f2-note' }, 'One order to a line: its letter (A add, S subtract, T store and clear, I read a row of tape, O print, E and G jump, Z stop …), a decimal address, and S or L for a short or long word. The first order, T n S, tells Initial Orders where the program ends. [Notes in brackets] are not punched.'),
          sel.el,
          ed.el,
          status,
          h('div', { class: 'f2-row' }, h('button', { class: 'btn', onclick: () => model.threadSource() }, 'Punch it and thread it'), h('button', { class: 'btn primary', onclick: () => model.start() }, 'Start'), h('button', { class: 'btn', onclick: () => model.stop() }, 'Stop')),
          out,
        ),
      ),
      h('div', null, section('The store from 31, as Initial Orders fill it', h('div', { class: 'f2-note' }, 'Each order as a 17-digit word: the letter’s five digits, a spare digit, the address in ten binary digits, and the length digit. Nobody wrote these digits: Initial Orders made them from the letters and the decimal addresses while the tape went through.'), swrap), section('Initial Orders 1 (May 1949)', io)),
    ),
  );
  let markedFor = '';
  const refresh = rafThrottle(() => {
    if (markedFor !== model.source) {
      markedFor = model.source;
      ed.clearMarks();
      for (const l of model.lines) if (l.error) ed.mark(l.line, l.error);
      clear(status);
      const n = model.lines.filter((l) => l.order).length;
      const bad = model.lines.filter((l) => l.error).length;
      status.append(bad ? h('div', { class: 'f2-errors' }, `${bad} line${bad > 1 ? 's are' : ' is'} not an order`) : h('div', { class: 'f2-ok' }, `${n} orders: they will go in at 31–${30 + n}.`));
    }
    clear(store);
    store.append(h('thead', null, h('tr', null, ['loc', 'order', 'binary: function · spare · address · S/L', 'IO obeyed'].map((t) => h('th', null, t)))));
    const body = h('tbody');
    const pc = runner.current?.preview.pc ?? edsac.SCT;
    for (const a of model.assembled) body.append(h('tr', { class: a.at === pc ? 'pc' : '' }, h('td', null, String(a.at)), h('td', null, edsacOrderText(a.word)), h('td', { class: 'bits' }, orderBinary(a.word)), h('td', null, String(a.obeyed))));
    store.append(body);
    const c = runner.current;
    out.textContent = `${model.status || (c ? `${c.preview.pc <= 30 ? 'Initial Orders' : 'the program'} at ${c.preview.pc}: ${c.preview.decoded.text}` : edsac.halted ? (edsac.haltReason ?? 'stopped') : '')}\n${model.assembled.length} orders stored · printed: ${edsac.printedText || '—'}`;
    ed.highlight(c && c.preview.pc > 30 ? (model.lines.filter((l) => l.order)[c.preview.pc - 31]?.line ?? null) : null);
  });
  offs.push(model.changed.on(refresh), edsac.printer.printed.on(refresh), edsac.store.changed.on(refresh));
  refresh();
  return {
    update() {
      if (runner.running) refresh();
    },
    dispose() {
      for (const o of offs) o();
    },
  };
}
