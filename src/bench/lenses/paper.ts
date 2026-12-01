/**
 * The Paper lens: a desk-check sheet. Rows fill in as the machine steps. In
 * desk-check mode the machine waits while you write the next row yourself,
 * then steps and marks each cell right or wrong, the way engineers checked a
 * machine by hand. Owned by the lead.
 */
import type { PaperRecorder, PaperRow } from '../../core/paper';
import { formatClock } from '../../core/time';
import { h, clear } from '../../ui/dom';
import type { LensHandle } from './wire';

export interface PaperControls {
  /** Pause the machine. */
  pause(): void;
  /** Step until the sheet gets a new row (bounded). Returns whether one came. */
  stepToRow(): boolean;
}

const SHOW = 400;

export function mountPaperLens(el: HTMLElement, paper: PaperRecorder, ctl: PaperControls): LensHandle {
  let check = false;
  let rendered = -1;
  let stick = true;
  const guesses = new Map<string, HTMLInputElement>();
  const results = new Map<number, Record<string, boolean>>();

  const title = h('span', { class: 'paper-title' });
  const checkBtn = h('button', { class: 'btn small', title: 'Write the next row yourself, then let the machine check it' }, 'Desk-check');
  const stepBtn = h('button', { class: 'btn small', title: 'Step the machine to its next row' }, 'Next row ▸');
  const score = h('span', { class: 'paper-score' });
  const table = h('table', { class: 'paper-table' });
  const scroller = h('div', { class: 'paper-scroll' }, table);
  const empty = h('div', { class: 'lens-empty' }, 'This machine has no desk-check sheet yet.');
  const box = h('div', { class: 'paper-lens' }, h('div', { class: 'lens-toolbar' }, title, stepBtn, checkBtn, score), scroller, empty);
  el.append(box);

  scroller.addEventListener('scroll', () => {
    stick = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 8;
  });

  checkBtn.addEventListener('click', () => {
    check = !check;
    checkBtn.classList.toggle('on', check);
    if (check) ctl.pause();
    render(true);
  });

  stepBtn.addEventListener('click', () => {
    ctl.pause();
    if (check) {
      const guess: Record<string, string> = {};
      for (const [k, inp] of guesses) guess[k] = inp.value.trim();
      const before = paper.rows.length;
      ctl.stepToRow();
      const row = paper.rows[paper.rows.length - 1];
      if (row && paper.rows.length > before) {
        const res: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(guess)) if (v !== '') res[k] = normalise(v) === normalise(row.cells[k] ?? '');
        results.set(row.n, res);
      }
    } else ctl.stepToRow();
    render(true);
  });

  const render = (force = false) => {
    const n = paper.rows.length ? paper.rows[paper.rows.length - 1].n : 0;
    if (!force && n === rendered) return;
    rendered = n;
    title.textContent = paper.title || 'Paper';
    empty.style.display = paper.columns.length ? 'none' : '';
    table.style.display = paper.columns.length ? '' : 'none';
    clear(table);
    guesses.clear();
    const cols = paper.columns;
    table.append(
      h(
        'thead',
        null,
        h('tr', null, h('th', { class: 'n' }, '#'), h('th', { class: 't' }, 'time'), cols.map((c) => h('th', { title: c.hint ?? '' }, c.label))),
      ),
    );
    const body = h('tbody');
    const rows = paper.rows.slice(-SHOW);
    for (const r of rows) body.append(rowEl(r));
    if (check) {
      body.append(
        h(
          'tr',
          { class: 'guess-row' },
          h('td', { class: 'n' }, '?'),
          h('td', { class: 't' }, ''),
          cols.map((c) => {
            if (c.predict === false) return h('td');
            const inp = h('input', { class: 'guess', placeholder: '…', 'aria-label': `Predict ${c.label}` }) as HTMLInputElement;
            guesses.set(c.key, inp);
            return h('td', null, inp);
          }),
        ),
      );
    }
    table.append(body);
    let right = 0;
    let total = 0;
    for (const res of results.values())
      for (const ok of Object.values(res)) {
        total++;
        if (ok) right++;
      }
    score.textContent = total ? `${right} of ${total} cells right` : '';
    if (stick) scroller.scrollTop = scroller.scrollHeight;
  };

  const rowEl = (r: PaperRow) => {
    const res = results.get(r.n);
    return h(
      'tr',
      { title: r.note ?? '' },
      h('td', { class: 'n' }, String(r.n)),
      h('td', { class: 't mono' }, formatClock(r.t)),
      paper.columns.map((c) =>
        h('td', { class: 'mono' + (res && c.key in res ? (res[c.key] ? ' right' : ' wrong') : '') }, r.cells[c.key] ?? ''),
      ),
    );
  };

  // render at most once per frame (fast machines add hundreds of rows a second)
  let dirty = false;
  const offAdd = paper.added.on(() => {
    if (!check) dirty = true;
  });
  const offReset = paper.reset.on(() => {
    results.clear();
    dirty = true;
  });
  render(true);
  return {
    update: () => {
      if (dirty) {
        dirty = false;
        render(true);
      }
    },
    dispose() {
      offAdd();
      offReset();
      box.remove();
    },
  };
}

function normalise(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}
