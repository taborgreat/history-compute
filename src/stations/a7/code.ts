/**
 * A7's Code lens. The Model 33 isn't programmable: this is how it is set up
 * and wired. The line (110 baud, eleven units), the switches (LINE / OFF /
 * LOCAL, full or half duplex, keyboard parity), the computer's echo; the
 * typewheel as Teletype's code chart drew it, with the last character lit;
 * the answer-back drum; and on the ASR the reader's and punch's controls, the
 * punched tape as holes, and the tape rack that carries a tape to F1 and G5.
 */
import { tapeRow8 } from '../../codes/ascii';
import type { ViewContext } from '../../contracts/station';
import { charTime, unitTime } from '../../core/serial';
import { asciiTape, MODEL33_LINE, model33Name, tapeRack, typewheelChart, type Duplex, type Model33Mode, type ReaderLever } from '../../systems/terminal';
import { bitGrid, section, segmented, slider, toggle, type BitGrid } from '../../ui/controls';
import { clear, h } from '../../ui/dom';
import type { A7Model } from './model';

export function mountA7Code(el: HTMLElement, ctx: ViewContext, model: A7Model): () => void {
  const tty = model.tty;
  const u = unitTime(MODEL33_LINE);
  const offs: (() => void)[] = [];

  // ---- the line and the switches -------------------------------------------------------------------------------
  const mode = segmented<Model33Mode>({
    label: 'Line switch',
    value: tty.mode,
    options: [
      { value: 'line', label: 'LINE', title: 'On the line to the computer' },
      { value: 'off', label: 'OFF', title: 'Motor off' },
      { value: 'local', label: 'LOCAL', title: 'Off the line: the keyboard prints (and punches) by itself' },
    ],
    onChange: (v) => tty.setMode(v),
  });
  const duplex = segmented<Duplex>({
    label: 'Wiring',
    value: tty.duplex,
    options: [
      { value: 'full', label: 'Full duplex', title: 'Prints only what comes back' },
      { value: 'half', label: 'Half duplex (local copy)', title: 'Prints what you type as it goes' },
    ],
    hint: 'Full duplex: two loops, and the printer gets only what the computer sends back. Half duplex, as the factory wired it: one loop, so what you type prints as it goes; with an echoing computer, twice.',
    onChange: (v) => tty.setDuplex(v),
  });
  const parity = segmented<'even' | 'mark'>({
    label: 'Keyboard',
    value: tty.parity,
    options: [
      { value: 'even', label: 'Even parity' },
      { value: 'mark', label: 'Eighth unit always marking' },
    ],
    hint: 'The eighth unit: shipped with even parity (an even count of marks in all eight), or wired to always mark.',
    onChange: (v) => tty.setParity(v),
  });
  const echo = toggle({ label: 'The computer echoes', value: model.echo, hint: 'Its program reads each character and sends it straight back. Off: what you type reaches the computer but nothing prints.', onChange: (v) => (model.echo = v) });
  const line = section(
    'The line',
    h(
      'p',
      null,
      `110 baud: a unit is ${(u / 1000).toFixed(2)} ms. Each character is a start unit (space), the seven ASCII bits low-order first, the eighth unit (parity), and two stop units (mark): 11 units, ${(charTime(MODEL33_LINE) / 1000).toFixed(0)} ms, ten characters a second. A 20 mA current loop each way: current is mark, no current is space.`,
    ),
    mode.el,
    duplex.el,
    parity.el,
    echo.el,
  );

  // ---- the typewheel chart --------------------------------------------------------------------------------------
  const chart = typewheelChart(tty.ascii);
  const cells = new Map<string, HTMLElement>();
  const head: HTMLElement[] = [h('th', null, '')];
  const order: { field: 'cw' | 'ccw'; row: number }[] = [];
  for (let r = 8; r >= 1; r--) order.push({ field: 'cw', row: r });
  for (let r = 1; r <= 8; r++) order.push({ field: 'ccw', row: r });
  for (const o of order) {
    const bits = `${((o.row - 1) >> 2) & 1}${((o.row - 1) >> 1) & 1}${(o.row - 1) & 1}`;
    head.push(h('th', { style: 'padding:1px 3px; font-weight:normal; font-size:10px;', title: `b4 ${o.field === 'ccw' ? 'mark' : 'space'}, b3 b2 b1 = ${bits}` }, `${o.field === 'cw' ? '↻' : '↺'}${o.row}`));
  }
  const rows: HTMLElement[] = [];
  const tierName = ['5S 7S', '5S 7M', '5M 7S', '5M 7M'];
  for (let k = 0; k < 4; k++) {
    const tr = h('tr', null, h('th', { style: 'padding:1px 6px; font-weight:normal; font-size:10px; white-space:nowrap;' }, tierName[k]));
    for (const o of order) {
      const ch = chart[o.field][o.row - 1][k];
      const td = h('td', { class: 'mono', style: 'padding:2px 5px; text-align:center; border:1px solid rgba(255,255,255,0.08);' }, ch === ' ' ? 'SP' : ch);
      cells.set(`${o.field}${o.row}${k}`, td);
      tr.append(td);
    }
    rows.push(tr);
  }
  const wheel = section(
    'The typewheel (Teletype’s chart, rolled out flat)',
    h(
      'p',
      { class: 'dim' },
      'Sixteen rows of four round the cylinder. Codebar 4 picks the direction (spacing ↻ clockwise, marking ↺ counterclockwise), codebars 1–3 how many rows from the borderline in the middle, codebars 5 and 7 which of the four (S spacing, M marking). Bit 6 plays no part. Lit: the last character selected.',
    ),
    h('table', { style: 'border-collapse:collapse; font-size:12px;' }, h('tr', null, head), rows),
  );

  // ---- the answer-back drum ---------------------------------------------------------------------------------------
  const drumIn = h('input', { type: 'text', class: 'ctl-number mono', maxlength: 19, value: tty.answerBack, style: 'width: 16em;' }) as HTMLInputElement;
  drumIn.addEventListener('change', () => tty.setAnswerBack(drumIn.value.toUpperCase().slice(0, 19)));
  const drum = section(
    'The answer-back drum',
    h('p', { class: 'dim' }, 'Twenty rows of tines; break tines off to code a message (the first row only keeps the line marking). It turns once on HERE IS, or when the far end sends WRU (CTRL E). Left uncoded, it sends 19 blanks: blank leader for the punch.'),
    h('label', { class: 'ctl-field' }, h('span', { class: 'ctl-label' }, 'Message'), drumIn),
  );

  // ---- the tape: reader, punch, the holes, the rack (ASR) -------------------------------------------------------------
  const tapeBox = h('div', null);
  const rackBox = h('div', null);
  let grid: BitGrid | null = null;
  let gridKey = '';
  const drawTape = () => {
    const t = tty.tape;
    if (!t) return;
    const key = `${t.version}|${t.length}`;
    if (key === gridKey) return;
    gridKey = key;
    clear(tapeBox);
    const from = Math.max(0, t.length - 24);
    const n = t.length - from;
    if (!n) {
      tapeBox.append(h('p', { class: 'dim' }, 'Nothing punched yet. Switch to LOCAL, press the punch’s ON button, and type.'));
      return;
    }
    grid = bitGrid({
      rows: n,
      cols: 9,
      look: 'hole',
      cell: 12,
      get: (r, c) => (c === 3 ? true : t.holes(from + r)[c < 3 ? c : c - 1]),
      colLabel: (c) => (c === 3 ? '•' : String(c < 3 ? c + 1 : c)),
      rowLabel: (r) => {
        const b = t.row(from + r);
        return (b === 0 ? 'blank' : (b & 0x7f) === 0x7f ? 'RUB OUT' : model33Name(b)).padStart(7, ' ');
      },
    });
    tapeBox.append(grid.el, h('p', { class: 'mono dim', style: 'margin:4px 0 0; white-space:pre;' }, `last row: ${tapeRow8(t.row(t.length - 1), { hole: '●', blank: '·', feed: '•' })}`));
  };
  const drawRack = () => {
    clear(rackBox);
    const list = tapeRack.list();
    rackBox.append(
      h('div', { class: 'hud-row' }, h('button', { class: 'btn', onclick: () => keep() }, 'Put the torn-off tape on the rack')),
      list.length
        ? h(
            'ul',
            { style: 'margin:6px 0; padding-left:18px;' },
            list.slice(0, 8).map((t) =>
              h(
                'li',
                null,
                `${t.label} (${t.rows.length} rows, from ${t.from.toUpperCase()}) `,
                h('button', { class: 'btn', onclick: () => { const tape = tapeRack.take(t.id); if (tape) model.loadTape(tape); } }, 'Load into the reader'),
              ),
            ),
          )
        : h('p', { class: 'dim' }, 'The rack is empty. A tape kept here can be loaded at F1 and G5.'),
    );
  };
  const keep = () => {
    const t = tty.tapes[tty.tapes.length - 1] ?? (tty.tape && tty.tape.length ? tty.tape : null) ?? tty.reader?.tape ?? null;
    if (t) tapeRack.put(t, 'a7', `A7 tape: ${model.tapeText(t).replace(/[·\n]+/g, ' ').trim().slice(0, 24) || 'blank'}`);
    drawRack();
  };
  let tapeSec: HTMLElement | null = null;
  if (tty.set === 'ASR') {
    const lever = segmented<ReaderLever>({
      label: 'Reader lever',
      value: tty.readerLever,
      options: [
        { value: 'start', label: 'START' },
        ...(tty.readerControl === 'auto' ? [{ value: 'auto' as ReaderLever, label: 'AUTO' }] : []),
        { value: 'stop', label: 'STOP' },
        { value: 'free', label: 'FREE' },
      ],
      onChange: (v) => tty.setReaderLever(v),
    });
    offs.push(tty.changed.on(() => lever.set(tty.readerLever)));
    const punchSw = toggle({ label: 'Punch ON', value: tty.punchOn, hint: 'The punch takes every character that passes through the typing unit: on LOCAL what you type, on LINE what comes back.', onChange: (v) => tty.setPunch(v) });
    offs.push(tty.changed.on(() => punchSw.set(tty.punchOn)));
    tapeSec = section(
      'The tape (eight holes: channels 1–7 the code, 8 the parity bit; the small feed hole between 3 and 4)',
      lever.el,
      punchSw.el,
      h(
        'div',
        { class: 'hud-row' },
        h('button', { class: 'btn', onclick: () => tty.punchBackspace() }, 'B.SP. (back one row)'),
        h('button', { class: 'btn', onclick: () => model.loadPunchedTape() }, 'REL.: tear off and thread into the reader'),
        h('button', { class: 'btn', title: 'A ready-made tape of a short BASIC program, as an ASR would punch it', onclick: () => model.loadTape(asciiTape('10 PRINT "HELLO"\n20 END\n', { label: 'a BASIC program' })) }, 'Load a sample program tape'),
      ),
      tapeBox,
      h('h4', { class: 'ctl-title' }, 'The tape rack (carried to F1 and G5)'),
      rackBox,
    );
    drawTape();
    drawRack();
    offs.push(tapeRack.changed.on(drawRack));
  }

  const op = section(
    'The typist',
    slider({ label: 'Typing speed', min: 1, max: 12, step: 0.1, value: model.typist.cps, unit: 'characters a second', hint: 'Above 10 a second the keys lock and the typist waits: the machine takes no more.', onInput: (v) => (model.typist.cps = v) }).el,
  );

  el.append(line, wheel, drum, ...(tapeSec ? [tapeSec] : []), op);

  // keep the controls in step with the bench, and light the last character on the chart
  let lit: HTMLElement | null = null;
  const sync = () => {
    mode.set(tty.mode);
    duplex.set(tty.duplex);
    parity.set(tty.parity);
    echo.set(model.echo);
    const c = tty.cycles[tty.cycles.length - 1];
    const cell = c ? cells.get(`${c.slot.field}${c.slot.row}${c.slot.tier - 1}`) ?? null : null;
    if (cell !== lit) {
      if (lit) lit.style.background = '';
      if (cell) cell.style.background = c!.action.kind === 'print' ? 'rgba(126,224,129,0.35)' : 'rgba(111,211,255,0.2)';
      lit = cell;
    }
    drawTape();
  };
  const timer = setInterval(sync, 200);
  void ctx;
  return () => {
    clearInterval(timer);
    for (const off of offs) off();
  };
}
