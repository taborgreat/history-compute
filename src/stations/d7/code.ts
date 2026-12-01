/**
 * D7's Code lens: the program is the wiring. The set-up sheet the programmers
 * work from: the cables (the plugboard part, drawn flat: click a hub, then
 * another, to add a cable; click a cable to pull it), every switch (each
 * accumulator's program controls, the constants, the steppers, the printer),
 * the program read back from the cables as steps, the programmers' jobs, the
 * two clocks (rewiring and running), and the cards.
 */
import type { ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { mountPanel2D } from '../../parts/plugboard/panel2d';
import { section } from '../../ui/controls';
import { h, rafThrottle } from '../../ui/dom';
import { ACCUMULATORS, constantOf, constantValue, CONTROLS, ENIAC_BOARD, isDigitHub, OPS, STAGES, STEPPERS, type Op } from './layout';
import type { D7Model } from './model';
import { SHEETS } from './setups';
import './d7.css';

export function mountD7Code(el: HTMLElement, _ctx: ViewContext, model: D7Model): { update(): void; dispose(): void } {
  const m = model;
  const name = (id: string) => ENIAC_BOARD.hubName(id);

  // ---- the clocks and the sheets ---------------------------------------------------------------------------------------
  const clocks = h('div', { class: 'd7-clocks' });
  const sheetBtns = SHEETS.map((s) => h('button', { class: 'btn small', type: 'button', onclick: () => m.loadSheet(s.id) }, `Take the sheet: ${s.name}`) as HTMLButtonElement);
  const goBtn = h('button', { class: 'btn primary small', type: 'button', onclick: () => m.initiate() }, 'Initiating pulse') as HTMLButtonElement;
  const jobs = h('ol', { class: 'd7-jobs' });
  const clockSec = section(
    'The clocks: rewiring and running',
    h('p', { class: 'd7-p' }, 'Change the sheet below (cables and switches) or take a finished one; the six programmers then make ENIAC match it, a cable or a switch at a time, and check it. Then press the initiating pulse. The rewiring clock runs from their first job to the end of the check; the run clock from the initiating pulse to the last card.'),
    clocks,
    h('div', { class: 'd7-tools' }, ...sheetBtns, goBtn),
    h('h5', null, 'The programmers’ jobs'),
    jobs,
  );

  // ---- the cables ------------------------------------------------------------------------------------------------------
  const boardBox = h('div');
  const p2d = mountPanel2D(boardBox, ENIAC_BOARD, {
    panel: () => m.plan.panel,
    editable: () => true,
    describe: (hub) => hub.group.hint ?? null,
    scale: 13,
  });
  const steps = h('ol', { class: 'd7-steps' });
  const cableSec = section(
    'The cables (the set-up sheet)',
    h('p', { class: 'd7-p' }, 'Program cables carry a pulse that says “now do this”; digit cables carry numbers. A program control’s output joined to another unit’s input makes “then do that”. Darker hubs give pulses out; lighter ones take them in.'),
    boardBox,
    h('h5', null, 'The program, read from the cables'),
    steps,
  );

  // ---- the switches ------------------------------------------------------------------------------------------------------
  const accBox = h('div');
  const ctBox = h('div', { class: 'd7-sw' });
  const mpBox = h('div');
  const prBox = h('div', { class: 'd7-sw' });
  const swSec = section(
    'The switches',
    h('p', { class: 'd7-p' }, 'Each accumulator’s program controls: the operation (α–ε receive on that digit input; A sends the number, S its complement, AS both; 0 does nothing), clear-correct (C: after sending, clear; when receiving, add one in the units: the 1′P), and for controls 5–12 how many addition times it repeats.'),
    accBox,
    h('h5', null, 'The constant transmitter'),
    ctBox,
    h('h5', null, 'The master programmer'),
    mpBox,
    h('h5', null, 'The printer punches'),
    prBox,
  );

  // ---- the cards and the method ----------------------------------------------------------------------------------------------
  const cards = h('pre', { class: 'd7-cards mono' });
  const method = h(
    'div',
    { class: 'd7-p' },
    h('p', null, 'Squares by repeated addition: n² is the sum of the first n odd numbers (1, 3, 5 …), so one accumulator keeps the next odd number and adds 2 each time, another adds it up.'),
    h('p', null, 'A shell’s climb by differences, as the firing tables were made: its height after t seconds is 800 t − 16 t². From one second to the next the height grows by 784, then 752, then 720 …: 32 less each time. Keep that difference in one accumulator (start it at 784 from constant J, take 32 off each second with constant K set to M 32) and add it into another every second; count the seconds in a third; let a stepper repeat it 25 times, to the top of the climb.'),
  );
  const cardSec = section('The cards', cards, h('h5', null, 'How the tables are built'), method);

  el.append(h('div', { class: 'd7-code' }, h('div', { class: 'd7-cols' }, h('div', null, clockSec, cableSec), h('div', null, swSec, cardSec))));

  // ---- building the switch editors -----------------------------------------------------------------------------------------
  const sel = (value: string, options: string[], onChange: (v: string) => void) => {
    const s = h('select', null, options.map((o) => h('option', { value: o }, o))) as HTMLSelectElement;
    s.value = value;
    s.addEventListener('change', () => onChange(s.value));
    return s;
  };
  const num = (value: number, min: number, max: number, onChange: (v: number) => void) => {
    const i = h('input', { type: 'number', min, max, value: String(value) }) as HTMLInputElement;
    i.addEventListener('change', () => {
      const v = Math.max(min, Math.min(max, Math.round(Number(i.value))));
      if (Number.isFinite(v)) onChange(v);
    });
    return i;
  };
  let swKey = '';
  const buildSwitches = () => {
    const key = JSON.stringify(m.plan.switches);
    if (key === swKey) return;
    swKey = key;
    const s = m.plan.switches;
    accBox.replaceChildren(
      ...Array.from({ length: ACCUMULATORS }, (_, k) =>
        h(
          'table',
          { class: 'd7-acc' },
          h('tr', null, h('th', null, `A${k + 1}`), ...Array.from({ length: CONTROLS }, (_, i) => h('th', null, String(i + 1)))),
          h('tr', null, h('td', null, 'op'), ...s.acc[k].map((c, i) => h('td', null, sel(c.op, OPS, (v) => m.planSwitch(`acc${k + 1}.${i + 1}.op`, v as Op))))),
          h('tr', null, h('td', null, 'C/0'), ...s.acc[k].map((c, i) => h('td', null, sel(c.cc, ['0', 'C'], (v) => m.planSwitch(`acc${k + 1}.${i + 1}.cc`, v))))),
          h('tr', null, h('td', null, 'repeat'), ...s.acc[k].map((c, i) => h('td', null, i >= 4 ? num(c.repeat, 1, 9, (v) => m.planSwitch(`acc${k + 1}.${i + 1}.repeat`, String(v))) : '—'))),
        ),
      ),
    );
    ctBox.replaceChildren(
      ...(['J', 'K'] as const).map((c) => {
        const inp = h('input', { type: 'number', class: 'digits', value: String(constantValue(s.ct[c])) }) as HTMLInputElement;
        inp.addEventListener('change', () => {
          const v = Math.trunc(Number(inp.value));
          if (!Number.isFinite(v) || Math.abs(v) > 9_999_999_999) return;
          const next = constantOf(v);
          m.planSwitch(`ct.${c}.sign`, next.sign);
          next.digits.forEach((d, i) => m.planSwitch(`ct.${c}.d${i + 1}`, String(d)));
        });
        return h('label', null, `constant ${c} `, inp, h('span', { class: 'dim' }, ` (${s.ct[c].sign} ${s.ct[c].digits.slice().reverse().join('')})`));
      }),
    );
    mpBox.replaceChildren(
      ...STEPPERS.map((st) =>
        h(
          'div',
          { class: 'd7-sw' },
          h('b', null, `stepper ${st}`),
          h('label', null, 'stages ', num(s.mp[st].stages, 1, STAGES, (v) => m.planSwitch(`mp.${st}.stages`, String(v)))),
          ...s.mp[st].counts.map((c, i) =>
            h(
              'label',
              null,
              `stage ${i + 1} `,
              num(c, 1, 99, (v) => {
                m.planSwitch(`mp.${st}.${i + 1}.tens`, String(Math.floor(v / 10)));
                m.planSwitch(`mp.${st}.${i + 1}.units`, String(v % 10));
              }),
            ),
          ),
        ),
      ),
    );
    prBox.replaceChildren(
      ...s.printer.map((on, k) => {
        const cb = h('input', { type: 'checkbox' }) as HTMLInputElement;
        cb.checked = on;
        cb.addEventListener('change', () => m.planSwitch(`printer.acc${k + 1}`, cb.checked ? 'on' : 'off'));
        return h('label', null, cb, ` accumulator ${k + 1}`);
      }),
    );
  };

  // ---- the program read back from the cables -----------------------------------------------------------------------------------
  const readProgram = (): string[] => {
    const p = m.plan.panel;
    const out: string[] = [];
    const exits = ENIAC_BOARD.list.filter((hub) => hub.kind === 'exit');
    for (const ex of exits) {
      const to = p.at(ex.id).map((w) => (w.a === ex.id ? w.b : w.a));
      if (!to.length) continue;
      out.push(`${isDigitHub(ex.id) ? 'number' : 'pulse'}: ${name(ex.id)} → ${to.map(name).join(', ')}`);
    }
    return out;
  };

  // ---- refresh -------------------------------------------------------------------------------------------------------------------------
  const render = () => {
    p2d.refresh();
    buildSwitches();
    const k = m.clocks;
    const rw = k.rewireStart !== null ? (k.rewireEnd !== null ? k.rewireEnd - k.rewireStart : null) : null;
    const run = k.runStart !== null && k.runEnd !== null ? k.runEnd - k.runStart : null;
    clocks.replaceChildren(
      h('span', null, 'Set-up sheet'),
      h('span', null, m.plan.name),
      h('span', null, 'Rewiring'),
      h('span', { class: 'big' }, rw !== null ? `${formatDuration(rw)} (${k.rewireJobs} jobs, ${formatDuration(k.rewirePersonTime)} of the programmers’ time)` : m.rewiring ? 'under way…' : 'none yet'),
      h('span', null, 'Running'),
      h('span', { class: 'big' }, run !== null ? `${formatDuration(run)} (${k.runCards} cards; ENIAC computed for ${formatDuration(m.eniac.additionTimes * 200)})` : m.running ? 'running…' : 'not yet'),
    );
    const busy = m.crew.filter((w) => w.job);
    const todo = m.jobs();
    jobs.replaceChildren(
      ...busy.map((w) => h('li', { class: 'busy' }, `${w.name}: ${w.job!.what} (${formatDuration(Math.max(0, w.until - m.eniac.sim.now))} left)`)),
      ...todo.slice(0, 30).map((j) => h('li', null, j.what)),
      ...(busy.length || todo.length ? [] : [h('li', { class: 'dim' }, 'ENIAC matches the sheet.')]),
    );
    goBtn.disabled = m.eniac.busy;
    steps.replaceChildren(...readProgram().map((s) => h('li', { class: 'mono' }, s)));
    const t = m.table();
    cards.textContent = t.length ? `   A2        A3\n${t.map(([n, v]) => `${String(n).padStart(5)}  ${String(v).padStart(8)}`).join('\n')}` : '(no cards yet: press the initiating pulse)';
  };
  render();
  const again = rafThrottle(render);
  const offs = [m.changed.on(again), m.plan.panel.changed.on(again)];
  let at = 0;
  return {
    update() {
      // the jobs' time left moves with the clock
      const now = performance.now();
      if (now - at > 500) {
        at = now;
        again();
      }
    },
    dispose() {
      for (const o of offs) o();
      p2d.dispose();
    },
  };
}
