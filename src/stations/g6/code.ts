/**
 * G6's Code lens: SCCS is configured and used, not programmed. It shows the
 * s-file exactly as it is on the disk (^A for the SOH character that starts
 * each control line), the p-file, and what each kind of line means.
 */
import type { ViewContext } from '../../contracts/station';
import { codeEditor, section } from '../../ui/controls';
import { h } from '../../ui/dom';
import { PFILE, SFILE, type G6Model } from './model';

export function mountG6Code(el: HTMLElement, _ctx: ViewContext, model: G6Model): { update(): void; dispose(): void } {
  const show = () => model.sfileText().replace(/\u0001/g, '^A');
  const file = codeEditor({ value: show(), rows: 22, readOnly: true });
  const pfile = h('div', { class: 'mono', style: 'font-size:13px; margin:4px 0; white-space:pre;' });
  const legend: [string, string][] = [
    ['^AhDDDDD', 'the checksum: the sum of every byte after this line, modulo 65536 (a damaged file is noticed: corrupted file (co6))'],
    ['^As i/d/u', 'lines the delta inserted, deleted, and left unchanged'],
    ['^Ad D sid date time user serial pred', 'one delta: its SID (release.level), when, who, its serial number and its predecessor’s'],
    ['^Ac …', 'the comments typed at delta’s "comments?"'],
    ['^Ae', 'the end of that delta’s entry (the table is newest first)'],
    ['^Au … ^AU', 'who may make deltas (none listed: anyone)'],
    ['^At … ^AT', 'descriptive text about the file'],
    ['^AI n … ^AE n', 'lines delta n inserted'],
    ['^AD n … ^AE n', 'lines delta n deleted (they stay, for the versions before n)'],
  ];
  el.append(
    section(
      `The s-file, ${SFILE}, as it is on the disk`,
      h('p', null, 'Every version of the letter is in this one file. get reads it from top to bottom once, keeping the lines of the deltas that make the version asked for: the delta itself and its predecessors.'),
      file.el,
    ),
    section(`The lock, ${PFILE}`, h('p', null, 'get -e writes a line here (the version taken, the version it will become, who, when); delta takes it away. While it is here, another get -e of that version is refused.'), pfile),
    section(
      'What the lines mean (sccsfile, PWB/UNIX 1977)',
      h(
        'table',
        { style: 'border-collapse:collapse; font-size:13px;' },
        legend.map(([a, b]) => h('tr', null, h('td', { class: 'mono', style: 'padding:2px 12px 2px 0; vertical-align:top; white-space:nowrap;' }, a), h('td', { style: 'padding:2px 0;' }, b))),
      ),
    ),
  );
  let last = '';
  return {
    update() {
      const t = show() + '\n' + model.pfile().join('\n');
      if (t === last) return;
      last = t;
      file.set(show());
      pfile.textContent = model.pfile().join('\n') || '(none: nobody is editing)';
    },
    dispose() {},
  };
}
