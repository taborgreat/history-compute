/**
 * E4's Code lens: the drives are not programmed here, so this is how the
 * archive is laid out and how a lookup is made. Pick a record (by its number
 * or its date), find it on the tape, on the disk, or both at once; change it;
 * see what every lookup cost; the record layout and the two codes.
 */
import type { ViewContext } from '../../contracts/station';
import { fmtAddress, parseAddress } from '../../parts/disk-drive/model';
import { ramacForm, ramacSpots } from '../../parts/disk-drive/ramac-code';
import { univacCodeOf, univacForm } from '../../parts/tape-drive/univac-code';
import { numberInput, section } from '../../ui/controls';
import { clear, h, rafThrottle } from '../../ui/dom';
import { fmtDate, ITEMS_PER_BLOCK, RECORDS } from './archive';
import type { E4Model, Medium } from './model';
import './e4.css';

function fmtS(t: number): string {
  return t >= 1e6 ? `${(t / 1e6).toFixed(2)} s` : `${(t / 1000).toFixed(0)} ms`;
}

export function mountE4Code(el: HTMLElement, ctx: ViewContext, model: E4Model): () => void {
  const m = model;
  const root = h('div', { class: 'e4-code' });
  el.append(root);
  let n = m.wanted ?? m.recordOf({ year: m.today.year, month: 3, day: 14 });
  const where = h('div', { class: 'e4-note mono' });
  const recIn = numberInput({ label: 'Record', value: n, min: 0, max: RECORDS - 1, onChange: (v) => ((n = Math.max(0, Math.min(RECORDS - 1, Math.round(v)))), (m.wanted = n), render()) });
  const newText = h('input', { class: 'ctl-number mono', value: 'THE SPOOLS SHIP ON 9 MAY - BEN', style: 'width: 320px' }) as HTMLInputElement;
  const go = (medium: Medium | 'both') => () => {
    if (medium === 'both') m.findBoth(n);
    else m.find(medium, n);
  };
  const upd = (medium: Medium | 'both') => () => {
    const text = newText.value;
    if (medium === 'both') {
      m.update('tape', n, text);
      m.update('disk', n, text);
    } else m.update(medium, n, text);
  };
  const lookSec = section(
    'Find a record',
    h('div', { class: 'e4-note' }, `The archive: ${RECORDS} messages, one a day, the oldest first. On the tape, six to a block in date order; on the disk, each at the address its date gives (YMMDD: the year counted from ${m.firstYear}).`),
    recIn.el,
    h(
      'div',
      { class: 'e4-row' },
      h('button', { class: 'btn', onclick: () => ((n = m.recordOf({ year: m.today.year, month: 3, day: 14 })), recIn.set(n), (m.wanted = n), render()) }, 'Last March (the 14th)'),
      h('button', { class: 'btn', onclick: () => ((n = 900), recIn.set(n), (m.wanted = n), render()) }, 'Record 900'),
      h('button', { class: 'btn', onclick: () => ((n = 0), recIn.set(n), (m.wanted = n), render()) }, 'The first'),
    ),
    where,
    h('div', { class: 'e4-row' }, h('button', { class: 'btn primary', onclick: go('both') }, 'Find it on both'), h('button', { class: 'btn', onclick: go('tape') }, 'On the tape'), h('button', { class: 'btn', onclick: go('disk') }, 'On the disk')),
    h('div', { class: 'e4-row' }, h('span', { class: 'dim' }, 'New text:'), newText),
    h('div', { class: 'e4-row' }, h('button', { class: 'btn', onclick: upd('both') }, 'Change it on both'), h('button', { class: 'btn', onclick: upd('tape') }, 'On the tape (a new tape)'), h('button', { class: 'btn', onclick: upd('disk') }, 'On the disk (in place)')),
  );
  const jobsTable = h('table', { class: 'e4-table' });
  const jobsSec = section('Every lookup, and what it cost', jobsTable);
  const layout = h('pre', { class: 'e4-pre mono' });
  const codes = h('div', { class: 'e4-note mono' });
  const layoutSec = section('The record, and the two codes', layout, codes);
  root.append(h('div', { class: 'e4-cols' }, h('div', null, lookSec, layoutSec), jobsSec));

  const render = () => {
    const d = m.dateOf(n);
    const a = m.addressOf(n);
    const pa = parseAddress(a);
    where.textContent = `Record ${n}: ${fmtDate(d)}. On the tape: block ${Math.floor(n / ITEMS_PER_BLOCK)}, item ${(n % ITEMS_PER_BLOCK) + 1} of 6. On the disk: address ${fmtAddress(a)} (disk ${pa.disk}, track ${pa.track}, record ${pa.record}${pa.record >= 5 ? ', underneath' : ', on top'}).`;
    clear(jobsTable);
    jobsTable.append(
      h('tr', null, ['', 'on', 'what', 'record', 'date', 'took', 'work', 'what it did'].map((x) => h('th', null, x))),
      ...[...m.jobs].reverse().slice(0, 14).map((j) =>
        h(
          'tr',
          { class: j.medium },
          h('td', { class: 'mono' }, String(j.id)),
          h('td', null, j.medium),
          h('td', null, j.kind),
          h('td', { class: 'mono' }, String(j.record)),
          h('td', { class: 'mono' }, j.date),
          h('td', { class: 'mono' }, j.doneAt !== null ? fmtS(j.doneAt - j.startedAt) : 'under way'),
          h('td', { class: 'mono' }, j.medium === 'tape' ? `${j.blocksRead} read${j.blocksWritten ? `, ${j.blocksWritten} written` : ''}` : `${j.seeks} seek`),
          h('td', { class: 'dim' }, j.note),
        ),
      ),
    );
    const rec = m.records[n];
    const text = `${fmtDate(rec.date)} ${rec.from} → ${rec.to}: ${rec.text}`;
    layout.textContent = [
      'cols 1–10    the date        ' + fmtDate(rec.date),
      'cols 12–23   from            ' + rec.from,
      'cols 25–36   to              ' + rec.to,
      'cols 38–100  the text        ' + rec.text,
      '',
      'on tape: 6 records to a 720-character block (60 words), each a 10-word item;',
      '         the tape stops in the 2.4-inch gap after every block',
      'on disk: one record to a sector, 10 sectors a track, 100 tracks a face, 50 disks',
    ].join('\n');
    const ch = Array.from(text).find((c) => /[A-Z]/.test(c)) ?? 'A';
    const u = univacCodeOf(ch);
    const r = ramacSpots(ch);
    codes.textContent = `“${ch}” on UNIVAC’s tape: ${u !== null ? univacForm(u) : '—'} (check, zone, excess-three) and the sprocket · on the 305’s disk: ${r ? ramacForm(r) : '—'} (0, X, 1 2 4 8, check)`;
  };
  const refresh = rafThrottle(render);
  const off = m.changed.on(refresh);
  render();
  void ctx;
  return off;
}
