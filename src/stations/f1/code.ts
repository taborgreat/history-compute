/**
 * F1's Code lens: the program, as the PDP-8 took it.
 *
 *  - The console: the switch register (click a bit, or type an octal word),
 *    the keys, and the registers the lamps show.
 *  - Core memory: a page of words, each in octal and as PAL would name it,
 *    the instruction under way highlighted.
 *  - The coding sheet: a program written out in PAL beside the octal words a
 *    person toggles in; the line the machine is on is highlighted. Toggle it
 *    in (the operator, by the switches), put it in at once (a shortcut), or
 *    punch it on RIM tape and load it with the RIM loader.
 *  - Tapes: the coding sheet's programs on RIM tape, and the tapes on the rack
 *    (punched at A7, or by F2's assembler).
 *  - The instruction codes, and the Teletype's character codes.
 */
import type { ViewContext } from '../../contracts/station';
import { decodePdp8, oct, PDP8_IOTS, PDP8_KEY_LABELS, PDP8_KEY_RULES, STATE_NAMES, type Pdp8Key } from '../../systems/cpu/machines/pdp8';
import { assembled, PDP8_PROGRAMS, type Pdp8Program } from '../../systems/cpu/machines/pdp8-programs';
import { tapeRack, type StoredTape } from '../../systems/terminal/tapes';
import { bitGrid, codeEditor, section, select } from '../../ui/controls';
import { clear, h, rafThrottle } from '../../ui/dom';
import type { F1Model } from './model';
import './f1.css';

const KEYS: Pdp8Key[] = ['load-add', 'dep', 'exam', 'start', 'cont', 'stop'];

export function mountF1Code(el: HTMLElement, _ctx: ViewContext, model: F1Model): { update(): void; dispose(): void } {
  const { m, rig, operator } = model;
  const con = rig.console;
  const root = h('div', { class: 'f1-code' });
  el.append(root);
  const offs: (() => void)[] = [];

  // ---- the console --------------------------------------------------------------------------------------------
  const sw = bitGrid({
    rows: 1,
    cols: 12,
    look: 'lamp',
    cell: 22,
    get: (_r, c) => con.isUp(c),
    onToggle: (_r, c) => con.flip(c),
    colLabel: (c) => String(c),
  });
  const octIn = h('input', { class: 'ctl-number mono f1-oct', type: 'text', maxlength: 4, placeholder: '7300', title: 'Four octal digits: the switches are set to them' }) as HTMLInputElement;
  const setSw = () => {
    const v = octIn.value.trim();
    if (!/^[0-7]{1,4}$/.test(v)) return;
    const n = parseInt(v, 8);
    for (let i = 0; i < 12; i++) con.setSwitch(i, ((n >> (11 - i)) & 1) === 1);
    octIn.select();
  };
  octIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      setSw();
      if (e.shiftKey) con.key('dep');
    }
  });
  const keyBtns = KEYS.map((k) => h('button', { class: 'btn small', title: PDP8_KEY_RULES[k], onclick: () => con.key(k) }, PDP8_KEY_LABELS[k]));
  const stepBox = h('input', { type: 'checkbox', onchange: (e: Event) => con.setSingleStep((e.target as HTMLInputElement).checked) }) as HTMLInputElement;
  const instBox = h('input', { type: 'checkbox', onchange: (e: Event) => con.setSingleInst((e.target as HTMLInputElement).checked) }) as HTMLInputElement;
  const regs = h('div', { class: 'f1-regs mono' });
  const keyNote = h('div', { class: 'f1-note' });
  offs.push(con.pressed.on((k) => (keyNote.textContent = k.ok ? '' : `${PDP8_KEY_LABELS[k.key]}: nothing happens (${k.why})`)));
  const consoleSec = section(
    'The console',
    h('div', { class: 'f1-note' }, 'The switch register: up is 1. Click a switch, or type four octal digits and press Enter (Shift+Enter also lifts DEP). LOAD ADD puts the switches in the PC; DEP stores them at the PC and steps on; START runs from the PC.'),
    sw.el,
    h('div', { class: 'f1-row' }, h('label', { class: 'ctl-label' }, 'set the switches to'), octIn, h('button', { class: 'btn small', onclick: setSw }, 'Set')),
    h('div', { class: 'f1-row' }, ...keyBtns),
    h('div', { class: 'f1-row' }, h('label', { class: 'f1-check' }, stepBox, ' SING STEP'), h('label', { class: 'f1-check' }, instBox, ' SING INST')),
    keyNote,
    regs,
  );

  // ---- core memory ------------------------------------------------------------------------------------------------
  let page = 0o200;
  let follow = true;
  const pageSel = select<string>({
    label: 'Page',
    value: 'follow',
    options: [{ value: 'follow', label: 'the page the PC is on' }, ...[...Array(32)].map((_, k) => ({ value: String(k), label: `page ${oct(k, 2)}: ${oct(k << 7)}–${oct((k << 7) | 0o177)}` }))],
    onChange: (v) => {
      follow = v === 'follow';
      if (!follow) page = Number(v) << 7;
      renderCore();
    },
  });
  const coreTable = h('table', { class: 'f1-listing' });
  const renderCore = () => {
    if (follow) page = (rig.runner.current ? rig.runner.current.preview.pc : m.PC) & 0o7600;
    clear(coreTable);
    coreTable.append(h('thead', null, h('tr', null, ['address', 'word', 'as an instruction', 'as a character'].map((t) => h('th', null, t)))));
    const body = h('tbody');
    const pc = rig.runner.current ? rig.runner.current.preview.pc : m.PC;
    let shown = 0;
    for (let a = page; a < page + 0o200; a++) {
      const w = m.core.read(a);
      if (!w && a !== pc && shown > 6 && a !== page + 0o177) continue;
      shown++;
      const c = w & 0x7f;
      body.append(
        h(
          'tr',
          { class: a === pc ? 'pc' : a === m.MA ? 'ma' : '' },
          h('td', null, oct(a)),
          h('td', { class: 'bits' }, oct(w)),
          h('td', null, w ? decodePdp8(w, a).text : ''),
          h('td', { class: 'cmt' }, w >= 0o240 && w < 0o340 ? String.fromCharCode(c) : w === 0o215 ? 'CR' : w === 0o212 ? 'LF' : ''),
        ),
      );
    }
    coreTable.append(body);
  };
  const coreSec = section('Core memory', h('div', { class: 'f1-note' }, 'Words in octal, and what each would do as an instruction. The PC’s word is highlighted (empty words are left out).'), pageSel.el, coreTable);

  // ---- the coding sheet --------------------------------------------------------------------------------------------------
  let prog: Pdp8Program = model.program;
  const progSel = select<string>({
    label: 'Program',
    value: prog.id,
    options: PDP8_PROGRAMS.map((p) => ({ value: p.id, label: p.title })),
    onChange: (v) => {
      prog = PDP8_PROGRAMS.find((p) => p.id === v) ?? prog;
      model.program = prog;
      renderSheet();
    },
  });
  const ed = codeEditor({ value: prog.pal, readOnly: true, rows: 16 });
  const sheet = h('table', { class: 'f1-listing' });
  const srcNote = h('div', { class: 'f1-note' });
  const renderSheet = () => {
    ed.set(prog.pal);
    const r = assembled(prog);
    srcNote.textContent = `${prog.title}. ${prog.source}. ${r.words.length} words.`;
    clear(sheet);
    sheet.append(h('thead', null, h('tr', null, ['address', 'octal', 'the line'].map((t) => h('th', null, t)))));
    const body = h('tbody');
    for (const l of r.listing) {
      if (l.code === null) continue;
      body.append(h('tr', { 'data-loc': String(l.loc) }, h('td', null, oct(l.loc!)), h('td', { class: 'bits' }, oct(l.code)), h('td', { class: 'cmt' }, l.literal ? '(literal)' : l.source.replace(/\/.*$/, '').trim())));
    }
    sheet.append(body);
  };
  const sheetSec = section(
    'The coding sheet',
    h('div', { class: 'f1-note' }, 'Written in PAL’s names on the left; worked out by hand into the octal words on the right, which are what go in by the switches.'),
    progSel.el,
    srcNote,
    h('div', { class: 'f1-cols2' }, ed.el, sheet),
    h(
      'div',
      { class: 'f1-row' },
      h('button', { class: 'btn primary', title: 'The operator sets each word on the switches and lifts DEP, a run at a time', onclick: () => model.toggleIn(prog) }, 'Toggle it in (the operator)'),
      h('button', { class: 'btn', title: 'A shortcut the PDP-8 did not have: every word in at once', onclick: () => model.putInAtOnce(prog) }, 'Put it in at once'),
      h('button', { class: 'btn', title: 'Punch it on RIM tape and have the operator load it with the RIM loader', onclick: () => model.loadWithRim(model.rimTapeOf(prog)) }, 'Load it from RIM tape'),
      h('button', { class: 'btn', title: 'The start address on the switches, LOAD ADD, START', onclick: () => model.runAt(assembled(prog).start) }, `Run at ${oct(assembled(prog).start)}`),
    ),
  );

  // ---- tapes -----------------------------------------------------------------------------------------------------------------
  const rackBox = h('div', { class: 'f1-rack' });
  const renderRack = () => {
    clear(rackBox);
    const list = tapeRack.list();
    if (!list.length) rackBox.append(h('div', { class: 'f1-note' }, 'The rack is empty. Tapes punched at A7, and binary tapes from F2’s assembler, are kept here.'));
    for (const t of list.slice(0, 8)) rackBox.append(rackRow(t));
  };
  const rackRow = (t: StoredTape) =>
    h(
      'div',
      { class: 'f1-row' },
      h('span', { class: 'mono f1-tape-name' }, `${t.label} · ${t.rows.length} rows · from ${t.from.toUpperCase()}`),
      h('button', { class: 'btn small', onclick: () => { const tape = tapeRack.take(t.id); if (tape) model.threadTape(tape); } }, 'Thread it'),
      h('button', { class: 'btn small', title: 'The operator runs the RIM loader on it (a RIM-format tape)', onclick: () => { const tape = tapeRack.take(t.id); if (tape) model.loadWithRim(tape); } }, 'Load it with RIM'),
    );
  offs.push(tapeRack.changed.on(renderRack));
  const tapeSec = section(
    'Tapes',
    h('div', { class: 'f1-note' }, 'A RIM tape carries every word with its address before it: two six-bit rows for the address (channel 7 punched) and two for the word, after a leader of 200s. An ASCII tape from A7 can be read by the echo program, which prints each character.'),
    h(
      'div',
      { class: 'f1-row' },
      h('button', { class: 'btn small', onclick: () => model.threadTape(model.rimTapeOf(prog)) }, 'Punch the coding sheet’s program in RIM and thread it'),
      h('button', { class: 'btn small', onclick: () => tapeRack.put(model.rimTapeOf(prog), 'f1') }, 'Put it on the rack'),
    ),
    rackBox,
  );

  // ---- reference -------------------------------------------------------------------------------------------------------------
  const ref = h('table', { class: 'f1-listing small' });
  ref.append(
    h('thead', null, h('tr', null, ['code', 'name', 'what it does'].map((t) => h('th', null, t)))),
    h(
      'tbody',
      null,
      [
        ['0', 'AND Y', 'AC ← AC and [Y]'],
        ['1', 'TAD Y', 'L,AC ← L,AC + [Y]'],
        ['2', 'ISZ Y', '[Y] + 1; skip the next if it is 0'],
        ['3', 'DCA Y', '[Y] ← AC; AC ← 0'],
        ['4', 'JMS Y', '[Y] ← return address; go to Y + 1'],
        ['5', 'JMP Y', 'go to Y'],
        ['6', 'IOT', 'device in bits 3–8, pulses in 9–11'],
        ['7', 'OPR', 'microcoded: see below'],
      ].map((r) => h('tr', null, r.map((c, i) => h('td', { class: i === 2 ? 'cmt' : '' }, c)))),
    ),
  );
  const addr = h('div', { class: 'f1-note' }, 'A memory reference word: bits 0–2 the operation, bit 3 I (indirect: 0400), bit 4 the page (0200: this page; 0: page 0), bits 5–11 the word in the page. TAD 0213 from 0201 is 1000 + 0200 + 013 = 1213.');
  const ops = h('table', { class: 'f1-listing small' });
  ops.append(
    h('thead', null, h('tr', null, ['code', 'name', 'what it does'].map((t) => h('th', null, t)))),
    h(
      'tbody',
      null,
      [
        ['7200', 'CLA', 'clear the AC'],
        ['7100', 'CLL', 'clear the link'],
        ['7040', 'CMA', 'complement the AC'],
        ['7001', 'IAC', 'add 1 to the AC'],
        ['7004 / 7010', 'RAL / RAR', 'rotate L,AC left / right'],
        ['7450 / 7440', 'SNA / SZA', 'skip if AC ≠ 0 / = 0'],
        ['7510 / 7500', 'SPA / SMA', 'skip if AC ≥ 0 / < 0'],
        ['7604', 'LAS', 'the switch register into the AC'],
        ['7402', 'HLT', 'halt'],
        ...Object.entries(PDP8_IOTS).map(([c, v]) => [oct(Number(c)), v.name, v.meaning]),
      ].map((r) => h('tr', null, r.map((c, i) => h('td', { class: i === 2 ? 'cmt' : '' }, c)))),
    ),
  );
  const chars = h('div', { class: 'f1-note mono f1-chars' }, `The Teletype's codes (ASCII + 200): ${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c) => `${c} ${oct(c.charCodeAt(0) | 0o200, 3)}`).join(' · ')} · space 240 · 0 260 … 9 271 · CR 215 · LF 212`);
  const refSec = section('The instructions, and the codes', ref, addr, ops, chars);

  root.append(h('div', { class: 'f1-cols' }, h('div', null, consoleSec, coreSec), h('div', null, sheetSec, tapeSec, refSec)));

  // ---- live ----------------------------------------------------------------------------------------------------------------------
  const refresh = rafThrottle(() => {
    sw.refresh();
    stepBox.checked = m.singleStep;
    instBox.checked = m.singleInst;
    const c = rig.runner.current;
    regs.textContent = `PC ${oct(m.PC)}   AC ${oct(m.AC)}   L ${m.L}   MA ${oct(m.MA)}   MB ${oct(m.MB)}   ${STATE_NAMES[m.state]}${m.run ? '   RUN' : m.haltReason && m.haltReason !== 'not started' ? `   stopped: ${m.haltReason}` : ''}${operator.doing ? `\nthe operator ${operator.doing}` : ''}${c ? `\n${c.preview.decoded.text}: ${c.preview.decoded.meaning ?? ''}` : ''}`;
    renderCore();
    // the line the machine is on, on the coding sheet
    const pc = c ? c.preview.pc : m.PC;
    const r = assembled(prog);
    const at = r.listing.find((l) => l.loc === pc && l.code !== null && l.line !== null);
    ed.highlight(at && m.core.read(pc) === at.code ? at.line : null);
    for (const tr of Array.from(sheet.querySelectorAll('tr[data-loc]'))) tr.classList.toggle('pc', Number((tr as HTMLElement).dataset.loc) === pc);
  });
  renderSheet();
  renderRack();
  refresh();
  offs.push(m.core.changed.on(refresh), model.changed.on(refresh), rig.runner.cycle.on(refresh), con.changed.on(refresh));
  return {
    update() {
      if (rig.runner.running) refresh();
    },
    dispose() {
      for (const o of offs) o();
    },
  };
}
