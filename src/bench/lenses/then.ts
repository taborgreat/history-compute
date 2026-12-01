/**
 * The Then lens: the year, the place, the people, what it replaced, which
 * limit pushed the next machine, the simplifications and the sources.
 * Built from the spec plus the station module's `then`. Owned by the lead.
 */
import type { StationDef, StationModel } from '../../contracts/station';
import { station, stationLabel, type StationMeta } from '../../stations/catalog';
import { isBuilt } from '../../stations/load';
import { h, md, mdInline } from '../../ui/dom';
import type { LensHandle } from './wire';

export function mountThenLens(el: HTMLElement, meta: StationMeta, def: StationDef<StationModel> | null, version: string | null): LensHandle {
  const v = meta.versions.find((x) => x.id === version);
  const box = h(
    'div',
    { class: 'then-lens' },
    h('div', { class: 'then-head' }, h('span', { class: 'then-code' }, meta.code), h('span', { class: 'then-when' }, meta.when)),
    md('p', meta.whatItIs, { class: 'then-what' }),
    v
      ? h(
          'div',
          { class: 'then-version' },
          h('div', { class: 'label' }, `This version: ${v.id}`),
          md('p', `**${v.title}.** ${v.detail}`),
        )
      : null,
    meta.how.map((blk) =>
      h(
        'section',
        null,
        h('h4', null, blk.heading),
        blk.steps.length ? h('ol', null, blk.steps.map((s) => md('li', s))) : md('p', blk.text),
      ),
    ),
    meta.versions.length
      ? h(
          'section',
          null,
          h('h4', null, 'Versions'),
          h(
            'ul',
            { class: 'then-versions' },
            meta.versions.map((x) => {
              const li = h('li', { class: x.id === version ? 'current' : '' });
              li.innerHTML = `<a href="#/bench/${meta.id}@${x.id}"><code>${x.id}</code></a> ${mdInline(`**${x.title}.** ${x.detail}`)}`;
              return li;
            }),
          ),
        )
      : null,
    meta.message ? h('section', null, h('h4', null, 'The message'), md('p', meta.message)) : null,
    meta.mission
      ? h(
          'section',
          null,
          h('h4', null, 'The wall'),
          md('p', meta.mission.wall),
          meta.leadsToText ? md('p', `**Leads to:** ${linkIds(meta.leadsToText)}`, { class: 'then-leads' }) : null,
        )
      : null,
    def?.then.notes?.length ? h('section', null, def.then.notes.map((n) => md('p', n))) : null,
    h(
      'section',
      null,
      h('h4', null, 'Simplifications'),
      def
        ? def.then.simplifications.length
          ? h('ul', null, def.then.simplifications.map((s) => md('li', s)))
          : h('p', { class: 'dim' }, 'None: this Bench works as the real machine did.')
        : h('p', { class: 'dim' }, 'This Bench is not built yet.'),
    ),
    def?.then.sources.length ? h('section', null, h('h4', null, 'Sources'), h('ul', { class: 'then-sources' }, def.then.sources.map((s) => md('li', s)))) : null,
    meta.doneWhen.length
      ? h(
          'details',
          { class: 'then-done' },
          h('summary', null, `Done when (${isBuilt(meta.id) ? 'built' : 'not built yet'})`),
          h('ul', null, meta.doneWhen.map((d) => md('li', d))),
        )
      : null,
  );
  el.append(box);
  return { update() {}, dispose: () => box.remove() };
}

/** Turn 'A3, B1, D2. One message…' into linked codes. */
function linkIds(text: string): string {
  return text.replace(/\b([A-JMZN]\d+b?|Z|N)\b/g, (m) => {
    const s = station(m.toLowerCase());
    return s ? `[${m}](#/bench/${s.id} "${stationLabel(s.id).replace(/"/g, '')}")` : m;
  });
}
