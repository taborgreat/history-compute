/**
 * F4's Code lens.
 *
 *  - The program as the assembler listed it: location, object code (the
 *    instruction's own bytes), operand addresses, statement, source. The
 *    statement the Model 30 is obeying is highlighted.
 *  - Main storage as words of four addressed bytes (hex, and the EBCDIC
 *    character each byte is), on either model, from any address.
 *  - The two models side by side: the same instructions, different steps.
 *  - The registers and PSW of each model.
 */
import type { ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { codeEditor, section, segmented } from '../../ui/controls';
import { clear, h, rafThrottle } from '../../ui/dom';
import { listingLine } from '../../systems/cpu/machines/s360-asm';
import { hex2, hex6, hex8, pswHex } from '../../systems/cpu/machines/s360';
import type { F4Model } from './model';
import './f4.css';

export function mountF4Code(el: HTMLElement, _ctx: ViewContext, model: F4Model): { update(): void; dispose(): void } {
  const root = h('div', { class: 'f4-code' });
  el.append(root);
  const prog = model.program;

  // ---- the listing ------------------------------------------------------------------------------------------------
  const header = '  LOC  OBJECT CODE    ADDR1 ADDR2 STMT  SOURCE STATEMENT';
  const listingText = [header, ...prog.lines.map(listingLine)].join('\n');
  const editor = codeEditor({ value: listingText, rows: 22, readOnly: true });
  const lineOfStmt = new Map<number, number>();
  prog.lines.forEach((l, i) => lineOfStmt.set(l.stmt, i + 2));

  // ---- storage as words -------------------------------------------------------------------------------------------
  let which: '30' | '75' = '30';
  const addrIn = h('input', { class: 'ctl-number mono', value: hex6(prog.symbols.get('DEAR')!.value), style: 'width: 90px', title: 'An address in hex' }) as HTMLInputElement;
  const words = h('table', { class: 'f4-words' });
  const renderWords = () => {
    const start = (parseInt(addrIn.value, 16) || 0) & ~3;
    clear(words);
    words.append(h('thead', null, h('tr', null, ['word at', '+0', '+1', '+2', '+3', 'the word (hex)', 'as a number'].map((t) => h('th', null, t)))));
    const body = h('tbody');
    for (let k = 0; k < 12; k++) {
      const w = model.word(which, start + 4 * k);
      body.append(
        h(
          'tr',
          { class: k === 0 ? 'focus' : '' },
          h('td', null, hex6(w.address)),
          ...w.bytes.map((b) => h('td', { class: 'byte', title: `byte ${hex6(b.address)}: bits ${b.bits}` }, h('span', { class: 'a' }, hex6(b.address).slice(2)), hex2(b.value), h('span', { class: 'c' }, b.char))),
          h('td', null, hex8(w.value)),
          h('td', null, String(w.value | 0)),
        ),
      );
    }
    words.append(body);
  };
  const pick = segmented<'30' | '75'>({
    label: 'Storage of',
    value: '30',
    options: [
      { value: '30', label: 'Model 30' },
      { value: '75', label: 'Model 75' },
    ],
    onChange: (v) => {
      which = v;
      renderWords();
    },
  });
  const quick = h('div', { class: 'f4-row' });
  for (const name of ['BEGIN', 'CARD', 'PLINE', 'TEXT', 'DEAR', 'RCCW', 'WAITPSW']) {
    const s = prog.symbols.get(name);
    if (!s) continue;
    quick.append(
      h('button', {
        class: 'btn small',
        onclick: () => {
          addrIn.value = hex6(s.value);
          renderWords();
        },
      }, name),
    );
  }
  quick.append(
    h('button', {
      class: 'btn small',
      title: 'The CSW at 64 and the CAW at 72; the old and new PSWs after',
      onclick: () => {
        addrIn.value = '000040';
        renderWords();
      },
    }, 'CSW, CAW'),
  );
  addrIn.addEventListener('change', renderWords);

  // ---- the comparison and the registers ----------------------------------------------------------------------------
  const cmp = h('table', { class: 'f4-cmp-table' });
  const regs = h('div');
  const renderCmp = () => {
    clear(cmp);
    const a = model.m30;
    const b = model.m75;
    const row = (label: string, x: string, y: string) => h('tr', null, h('td', null, label), h('td', null, x), h('td', null, y));
    cmp.append(
      h('thead', null, h('tr', null, h('th', null, ''), h('th', null, 'Model 30'), h('th', null, 'Model 75'))),
      h(
        'tbody',
        null,
        row('instructions', a.cpu.instructions.toLocaleString('en-US'), b.cpu.instructions.toLocaleString('en-US')),
        row('steps', `${a.cpu.steps.toLocaleString('en-US')} ROS cycles`, `${b.cpu.steps.toLocaleString('en-US')} cycles`),
        row('one step', '0.75 µs (microinstruction)', '195 ns (machine cycle)'),
        row('CPU time', formatDuration(a.cpu.busyUs), formatDuration(b.cpu.busyUs)),
        row('storage', `${a.cpu.storage.size.toLocaleString('en-US')} bytes, 1 at a time`, `${b.cpu.storage.size.toLocaleString('en-US')} bytes, 8 at a time`),
        row('lines printed', String(a.printer.records.length), String(b.printer.records.length)),
      ),
    );
    const k = model.compare();
    clear(regs);
    regs.append(
      h('div', { class: 'f4-note' }, k ? (k.identical ? `Byte for byte the same: every line the channel sent to the printers, from the same ${prog.bytes.length} bytes of program.` : 'The two printouts differ.') : 'Run the program on both models to compare.'),
      ...[a, b].map((r) =>
        h(
          'div',
          null,
          h('div', { class: 'label' }, `${r.spec.name}: PSW ${pswHex(r.cpu.psw)}`),
          h('div', { class: 'f4-regs' }, r.cpu.gr.map((v, i) => h('span', null, `R${String(i).padStart(2, ' ')} ${hex8(v)}`))),
        ),
      ),
    );
  };

  root.append(
    h(
      'div',
      { class: 'f4-cols' },
      section(
        'The mailing program, as the assembler listed it',
        h('div', { class: 'f4-note' }, 'Each instruction is its own bytes: 2 for RR, 4 for RX, RS and SI, 6 for SS. The first byte is the operation code; a base register (12 here) and a 12-bit displacement make each address, so the program runs wherever it is loaded. The statement the Model 30 is obeying is highlighted.'),
        editor.el,
      ),
      h(
        'div',
        null,
        section(
          'Main storage: words of four addressed bytes',
          h('div', { class: 'f4-note' }, 'Every byte has its own address. A word is the four bytes from an address that is a multiple of four, the most significant first; a character is one byte, in EBCDIC.'),
          pick.el,
          h('div', { class: 'f4-row' }, h('span', { class: 'label' }, 'from'), addrIn),
          quick,
          words,
        ),
        section('One program, two models', cmp, regs),
      ),
    ),
  );
  renderWords();
  renderCmp();
  const refresh = rafThrottle(() => {
    renderCmp();
    renderWords();
  });
  const offs = [model.changed.on(refresh), model.m30.runner.cycle.on(refresh), model.m75.runner.cycle.on(refresh)];
  let lastPc = -1;
  return {
    update() {
      const cur = model.m30.runner.current;
      const pc = cur ? cur.preview.pc : -1;
      if (pc !== lastPc) {
        lastPc = pc;
        const stmt = pc >= 0 ? prog.stmtAt.get(pc) : undefined;
        editor.highlight(stmt !== undefined ? (lineOfStmt.get(stmt) ?? null) : null);
      }
    },
    dispose() {
      offs.forEach((o) => o());
    },
  };
}
