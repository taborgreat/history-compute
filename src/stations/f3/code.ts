/**
 * F3's Code lens: the program as it was really handled.
 *
 *  - Your deck: the program cards in a FORTRAN editor (columns 1–5 the
 *    statement number, 6 continuation, 7–72 the statement), the name cards
 *    behind it. Change a line and punch the changed cards at the keypunch;
 *    errors from the last printout are marked on their cards.
 *  - The card: the selected card's holes, column by column, in the card code.
 *  - The object program: what FORTRAN made of your deck, in 704 orders, with
 *    the instruction the 704 is obeying highlighted (and its card in the editor).
 *  - The printout you collected, as the 1403 printed it.
 */
import type { ViewContext } from '../../contracts/station';
import { CARD_ROWS } from '../../codes/card';
import { bitGrid, codeEditor, section } from '../../ui/controls';
import { clear, h, rafThrottle } from '../../ui/dom';
import { octal12 } from '../../systems/cpu/machines/ibm704';
import type { Job } from './center';
import { countLetters, type F3Model } from './model';
import './f3.css';

const RULER = 'LABEL C STATEMENT' + ' '.repeat(52) + '|73-80';

export function mountF3Code(el: HTMLElement, _ctx: ViewContext, model: F3Model): { update(): void; dispose(): void } {
  const { center } = model;
  const root = h('div', { class: 'f3-code' });
  el.append(root);

  // ---- the deck ------------------------------------------------------------------------------------------------
  const programText = () => model.cardTexts().slice(0, model.programCards).map((t) => t.slice(0, 72).replace(/\s+$/, '')).join('\n');
  const editor = codeEditor({ value: programText(), rows: 18 });
  let selected = 0;
  const note = h('div', { class: 'f3-note' });
  const dataNote = h('div', { class: 'f3-note' });
  const punchBtn = h('button', { class: 'btn', title: 'You sit at the keypunch and punch every card whose line you changed (0.6 s a column)' }, 'Punch the changed cards');
  const handBtn = h('button', { class: 'btn primary', title: 'Walk the deck to the window' }, 'Hand in the deck');
  punchBtn.addEventListener('click', () => {
    const lines = editor.value.split('\n');
    const data = model.cardTexts().slice(model.programCards);
    const n = model.punchChanged([...lines, ...data], 'you');
    note.textContent = n ? `You are punching ${n} card${n > 1 ? 's' : ''} at the keypunch.` : model.deckAt === 'desk' ? 'No line has changed: there is nothing to punch.' : 'Your deck is not at your desk.';
  });
  handBtn.addEventListener('click', () => {
    if (!model.handIn()) note.textContent = model.deckAt === 'centre' ? 'Your deck is in the centre already.' : 'Finish at the keypunch first.';
    else note.textContent = 'You take the deck to the window.';
  });
  const ruler = h('div', { class: 'mono dim', style: 'font-size:11px; padding-left: 46px; white-space: pre;' }, RULER);
  const textarea = editor.el.querySelector('textarea') as HTMLTextAreaElement;
  const pickLine = () => {
    const before = textarea.value.slice(0, textarea.selectionStart);
    selected = before.split('\n').length - 1;
    renderCard();
  };
  textarea.addEventListener('click', pickLine);
  textarea.addEventListener('keyup', pickLine);

  // ---- the card ----------------------------------------------------------------------------------------------------
  const cardTitle = h('div', { class: 'f3-note' });
  const grid = bitGrid({
    rows: 12,
    cols: 80,
    look: 'hole',
    cell: 9,
    get: (r, c) => model.deck[selected]?.has(r, c) ?? false,
    rowLabel: (r) => String(CARD_ROWS[r]),
    colLabel: (c) => (c === 0 || c === 5 || c === 6 || c === 71 || c === 72 ? String(c + 1) : ''),
  });
  const renderCard = () => {
    const card = model.deck[selected];
    cardTitle.textContent = card ? `Card ${selected + 1} of ${model.deck.length}: “${model.cardTexts()[selected].trimEnd()}”` : '';
    grid.refresh();
  };

  // ---- the object program --------------------------------------------------------------------------------------------
  const objNote = h('div', { class: 'f3-note' });
  const objBox = h('div', { class: 'f3-scroll' });
  const objTable = h('table', { class: 'f3-listing' });
  objBox.append(objTable);
  let shownObject: Job['object'] | null = null;
  let rows: HTMLTableRowElement[] = [];
  /** Control cards ahead of the program in the deck (object listings number FORTRAN cards from the first after them). */
  let shownOffset = 0;
  const renderObject = () => {
    const job = [...model.runs].reverse().find((r) => r.object) ?? null;
    const obj = job?.object ?? null;
    if (obj === shownObject) return;
    shownObject = obj;
    shownOffset = job?.sourceOffset ?? 0;
    clear(objTable);
    rows = [];
    if (!obj) {
      objNote.textContent = 'Nothing compiled yet: hand the deck in, and FORTRAN compiles it when its turn comes on the 704.';
      return;
    }
    objNote.textContent = obj.ok
      ? `JOB ${job!.id}: ${obj.statements} statements became ${obj.instructions} instructions and ${obj.words.length - obj.instructions} words of constants, variables and FORMATs, from location ${obj.origin.toString(8)} (octal). Addresses are octal; a tag 1, 2 or 4 names index register A, B or C, which is SUBTRACTED from the address.`
      : `JOB ${job!.id}: ${obj.errors.length} error${obj.errors.length > 1 ? 's' : ''}; no object program was run.`;
    objTable.append(h('thead', null, h('tr', null, ['loc', 'word (octal)', 'instruction', 'card', 'note'].map((t) => h('th', null, t)))));
    const body = h('tbody');
    for (const l of obj.listing) {
      const tr = h('tr', null, h('td', null, l.addr.toString(8).padStart(5, '0')), h('td', null, octal12(l.word)), h('td', null, l.text), h('td', null, l.card >= 0 ? String(l.card + 1 + shownOffset) : ''), h('td', { class: 'cmt' }, l.note ?? ''));
      tr.dataset.addr = String(l.addr);
      rows.push(tr);
      body.append(tr);
    }
    objTable.append(body);
  };

  // ---- the printout --------------------------------------------------------------------------------------------------
  const printNote = h('div', { class: 'f3-note' });
  const print = h('div', { class: 'f3-print' });
  let shownPrint: Job | null = null;
  const renderPrint = () => {
    const job = model.collected;
    if (job === shownPrint) return;
    shownPrint = job;
    if (!job) {
      printNote.textContent = 'Your printout comes back to your pigeonhole; collect it there (the HUD, or click the pigeonholes).';
      print.textContent = '';
      return;
    }
    printNote.textContent = `JOB ${job.id}: ${job.result === 'ok' ? `${countLetters(job)} letters` : 'errors, nothing run'}; ${job.printout.length} lines as the 1403 printed them (a dashed line is a new form).`;
    const out: string[] = [];
    for (const l of job.printout) {
      const cc = l[0];
      if (cc === '1') out.push('- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -');
      else if (cc === '0') out.push('');
      else if (cc === '-') out.push('', '');
      out.push(center.printer.visible(l.slice(1)));
    }
    print.textContent = out.join('\n');
  };

  // ---- error marks ---------------------------------------------------------------------------------------------------
  let markedFor: Job | null = null;
  const renderMarks = () => {
    const job = model.collected;
    if (job === markedFor) return;
    markedFor = job;
    editor.clearMarks();
    for (const e of job?.errors ?? []) if (e.card < model.programCards) editor.mark(e.card + 1, e.message);
  };

  root.append(
    h(
      'div',
      { class: 'f3-cols' },
      h(
        'div',
        null,
        section(
          'Your deck: the program, one line a card',
          h('div', { class: 'f3-note' }, 'FORTRAN’s fixed form: columns 1–5 the statement number, 6 a continuation mark, 7–72 the statement; 73–80 are not read (the 704’s reader read 72 columns). C in column 1 is a comment. Change a line, then punch the changed cards: each is a new card, keyed a column at a time.'),
          ruler,
          editor.el,
          h('div', { class: 'f3-row' }, punchBtn, handBtn),
          note,
          dataNote,
        ),
        section('The card', cardTitle, grid.el),
      ),
      h('div', null, section('The object program (704 orders)', objNote, objBox), section('Your printout', printNote, print)),
    ),
  );

  let lastPc = -1;
  let lastKey = '';
  const refresh = rafThrottle(() => {
    const key = `${model.deck.map((c) => c.id).join(',')}:${model.programCards}`;
    if (key !== lastKey) {
      lastKey = key;
      if (document.activeElement !== textarea) editor.set(programText());
      renderCard();
    }
    dataNote.textContent = `Behind the program: ${model.deck.length - model.programCards} name and address cards (three for each person). Your deck is ${model.deckAt === 'centre' ? 'in the centre' : model.deckAt === 'keypunch' ? 'at the keypunch' : model.deckAt === 'walking' ? 'on its way to the window' : 'on your desk'}.`;
    renderObject();
    renderPrint();
    renderMarks();
  });
  const offs = [model.changed.on(refresh), center.changed.on(refresh)];
  refresh();

  return {
    update() {
      // follow the 704: the order it is obeying, and the card it came from
      const cur = center.runner.current;
      const pc = cur && center.running?.mine ? cur.preview.pc : -1;
      if (pc !== lastPc) {
        lastPc = pc;
        for (const r of rows) r.classList.toggle('pc', Number(r.dataset.addr) === pc);
        const src = pc >= 0 ? shownObject?.cardAt.get(pc) : undefined;
        const card = src !== undefined ? src + shownOffset : undefined;
        editor.highlight(card !== undefined && card < model.programCards ? card + 1 : null);
        const row = rows.find((r) => Number(r.dataset.addr) === pc);
        if (row && objBox.scrollHeight > objBox.clientHeight) {
          const top = row.offsetTop - objBox.clientHeight / 2;
          if (Math.abs(objBox.scrollTop - top) > objBox.clientHeight / 3) objBox.scrollTop = top;
        }
      }
    },
    dispose() {
      offs.forEach((o) => o());
    },
  };
}
