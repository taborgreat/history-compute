/**
 * D1b's Code lens: the machine IS its table, so this is the program. The rule
 * table in the shared editor (the line the clerk is on highlighted, mistakes
 * marked by line), the examples, the starting tape, the clerk's pace, and the
 * message. With the universal machine, the machine written on its tape: its
 * states as tallies and its rules as U reads them.
 */
import type { ViewContext } from '../../contracts/station';
import { codeEditor, section, select, slider } from '../../ui/controls';
import { h, rafThrottle } from '../../ui/dom';
import { BEAVER_TABLE, EXAMPLES, INCREMENT_TABLE, universalTape, type ExampleId } from './examples';
import type { D1bModel } from './model';
import { loadTable, splitSquares } from './tm';
import { encodeForUtm, UTM_TABLE } from './utm';
import './d1b.css';

type OnTape = 'increment' | 'beaver';

export function mountCode(el: HTMLElement, ctx: ViewContext, model: D1bModel): () => void {
  const offs: (() => void)[] = [];

  // ---- the table ----------------------------------------------------------------------------------------
  const pick = select<ExampleId | 'custom'>({
    label: 'Table',
    value: model.sourceId,
    options: [...EXAMPLES.map((e) => ({ value: e.id as ExampleId | 'custom', label: e.name })), { value: 'custom', label: 'Your own (edit below)' }],
    hint: 'Choosing one puts its table and its starting tape on the bench.',
    onChange: (v) => {
      if (v !== 'custom') model.load(v);
    },
  });
  const ed = codeEditor({ value: model.source, rows: 18, onChange: (t) => model.setTable(t) });
  const tableStatus = h('div', { class: 'd1b-status' });
  const tableNote = h(
    'p',
    { class: 'd1b-note' },
    'One rule a line: state, the symbol read, the symbol written, the move (L, R or N), the next state. _ is a blank square; // starts a comment; ',
    h('code', null, 'start s'),
    ' names the first state. A machine stops in ',
    h('code', null, 'halt'),
    ', or when no line fits. * is shorthand for “any other symbol” (read) and “the same one” (write); it is written out in full when the table is loaded.',
  );

  // ---- the tape -------------------------------------------------------------------------------------------
  const input = h('input', { class: 'd1b-input', spellcheck: false, value: model.input, title: 'The starting tape' }) as HTMLInputElement;
  const putTape = h('button', { class: 'btn', type: 'button' }, 'Put this tape on and start over');
  putTape.addEventListener('click', () => model.setInput(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') model.setInput(input.value);
  });

  // ---- the clerk ---------------------------------------------------------------------------------------------
  const pace = slider({
    label: 'The clerk’s pace',
    min: 0.5,
    max: 10,
    step: 0.5,
    value: model.clerk.pace / 1e6,
    format: (v) => `${v} s a step`,
    hint: 'Assumed: about 5 seconds to read a square, find the line, write and move. Turing gives no times.',
    onInput: (v) => model.setPace(v),
  });
  const runBtn = h('button', { class: 'btn primary', type: 'button' }, 'Run');
  runBtn.addEventListener('click', () => (model.clerk.running ? model.pause() : model.run()));
  const stepBtn = h('button', { class: 'btn', type: 'button' }, 'One step');
  stepBtn.addEventListener('click', () => model.step());
  const resetBtn = h('button', { class: 'btn', type: 'button' }, 'Start over');
  resetBtn.addEventListener('click', () => model.reset());
  const clerkStatus = h('div', { class: 'd1b-status' });

  // ---- the message ------------------------------------------------------------------------------------------------
  const writeBtn = h('button', { class: 'btn', type: 'button', title: 'He writes it with whatever table is loaded; then Run copies it' }, 'Write the message on the tape');
  writeBtn.addEventListener('click', () => model.writeMessage());
  const copyBtn = h('button', { class: 'btn', type: 'button', title: 'The copy table, the message written on the tape, and the clerk copies it' }, 'Let the clerk copy the message');
  copyBtn.addEventListener('click', () => model.copyMessage());
  const msgStatus = h('div', { class: 'd1b-enc' });

  // ---- the machine on U's tape ----------------------------------------------------------------------------------
  let onTape: OnTape = 'increment';
  const mInput = h('input', { class: 'd1b-input', spellcheck: false, value: '1011', title: 'The machine’s own starting tape (0, 1 and _)' }) as HTMLInputElement;
  const mPick = select<OnTape>({
    label: 'The machine on U’s tape',
    value: onTape,
    options: [
      { value: 'increment', label: 'Binary increment' },
      { value: 'beaver', label: '3-state busy beaver' },
    ],
    onChange: (v) => {
      onTape = v;
      if (v === 'beaver') mInput.value = '';
      refreshUtm();
    },
  });
  const putOnU = h('button', { class: 'btn', type: 'button' }, 'Write it on U’s tape');
  putOnU.addEventListener('click', () => {
    if (model.source !== UTM_TABLE) model.load('universal');
    model.setInput(universalTape(onTape === 'beaver' ? BEAVER_TABLE : INCREMENT_TABLE, mInput.value));
    input.value = model.input;
  });
  const utmBox = h('div', { class: 'd1b-enc' });
  const refreshUtm = () => {
    try {
      const m = loadTable(onTape === 'beaver' ? BEAVER_TABLE : INCREMENT_TABLE);
      const enc = encodeForUtm(m, splitSquares(mInput.value));
      const states = [...enc.numbers.entries()].map(([s, n]) => `${s} = ${n ? 'I '.repeat(n).trim() : '(none: halt)'}`);
      utmBox.replaceChildren(
        h('div', null, h('b', null, 'states '), states.join(' · ')),
        h('div', null, h('b', null, 'rules '), enc.ruleTexts.join('   ')),
        h('div', null, h('b', null, 'tape '), enc.squares.slice(enc.tapeAt).join(' ')),
      );
    } catch (err) {
      utmBox.textContent = (err as Error).message;
    }
  };
  mInput.addEventListener('input', refreshUtm);
  refreshUtm();
  const utmSection = section(
    'The universal machine',
    h(
      'p',
      { class: 'd1b-note' },
      'U’s table never changes: the machine it runs is written on its tape, after its state (tallies, left of the first $) and before its tape (after the second $), in the same five columns: a ; then tallies for the state, the symbol read, the symbol written, the move, tallies for the next state.',
    ),
    mPick.el,
    h('label', { class: 'ctl-field' }, h('span', { class: 'ctl-label' }, 'Its tape'), mInput),
    h('div', { class: 'd1b-row' }, putOnU),
    utmBox,
  );

  // ---- live state ------------------------------------------------------------------------------------------------
  const refresh = () => {
    if (ed.value !== model.source) ed.set(model.source);
    pick.set(model.sourceId);
    if (document.activeElement !== input) input.value = model.input;
    ed.clearMarks();
    for (const e of model.parsed.errors) ed.mark(e.line, e.message);
    const p = model.parsed;
    const m = model.machine;
    tableStatus.replaceChildren(
      p.errors.length
        ? h('span', { class: 'bad' }, `${p.errors.length} line${p.errors.length > 1 ? 's' : ''} to fix (marked); the clerk keeps his last good table meanwhile.`)
        : h('span', { class: 'ok' }, `${p.written.length} lines, ${p.states.length} states; written out in full, ${m.table.rules.length} rules.`),
    );
    utmSection.style.display = model.sourceId === 'universal' || model.source === UTM_TABLE ? '' : 'none';
    highlight();
  };
  const highlight = rafThrottle(() => {
    const m = model.machine;
    const r = model.clerk.rule ?? m.peek();
    ed.highlight(r ? r.line : null);
    const s = m.status;
    clerkStatus.replaceChildren(
      h('div', null, `State ${m.state}, square ${m.head}, reading ${m.tape.get(m.head) === '_' ? 'a blank' : m.tape.get(m.head)}. ${m.steps.toLocaleString('en-US')} steps.`),
      s === 'halted'
        ? h('div', { class: 'ok' }, 'Halted.')
        : s === 'stuck'
          ? h('div', { class: 'bad' }, `Stuck: no line for state ${m.state} reading ${m.tape.get(m.head)}. Write one, and Run again.`)
          : h('div', null, model.clerk.running ? 'The clerk is working.' : 'The clerk is waiting.'),
    );
    runBtn.textContent = model.clerk.running ? 'Pause' : 'Run';
    const j = model.job;
    const msg = ctx.courier.message;
    msgStatus.replaceChildren(
      j
        ? h(
            'div',
            null,
            h('div', null, h('b', null, 'on the tape '), `${j.letters.map((l) => l.char).join('')} → ${j.form()}`),
            h('div', null, h('b', null, 'copied '), `${j.copied} of ${j.squares.length} squares; ${j.delivered} of ${j.letters.length} letters gone out`),
            h('div', null, h('b', null, 'the far end has '), msg?.received || '—'),
          )
        : h('div', null, msg ? `Still to send: “${ctx.courier.remaining() || '(all sent)'}”` : 'No message.'),
    );
    copyBtn.disabled = !ctx.courier.remaining();
    writeBtn.disabled = !ctx.courier.remaining();
  });
  offs.push(model.changed.on(refresh), model.stepped.on(highlight), model.clerk.stopped.on(highlight));
  refresh();

  el.append(
    h(
      'div',
      { class: 'd1b-code' },
      h(
        'div',
        { class: 'd1b-cols' },
        h('div', null, section('The rule table', pick.el, ed.el, tableStatus, tableNote)),
        h(
          'div',
          null,
          section(
            'The clerk',
            h('div', { class: 'd1b-row' }, runBtn, stepBtn, resetBtn),
            clerkStatus,
            pace.el,
            h('label', { class: 'ctl-field' }, h('span', { class: 'ctl-label' }, 'Starting tape'), input, h('span', { class: 'ctl-hint' }, 'One character a square (or symbols separated by spaces); _ is blank. The head starts on the first square.')),
            h('div', { class: 'd1b-row' }, putTape),
          ),
          section('The message: copying is sending', h('p', { class: 'd1b-note' }, 'The clerk writes the message in teleprinter code (ITA2), five squares a letter, then a #. The copy table copies it past the #; the copy is read back letter by letter.'), h('div', { class: 'd1b-row' }, writeBtn, copyBtn), msgStatus),
          utmSection,
        ),
      ),
    ),
  );
  return () => {
    for (const off of offs) off();
  };
}
