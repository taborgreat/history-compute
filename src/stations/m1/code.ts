/**
 * M1's Code lens. A bone is not programmable: this is how the count is kept
 * (grouping, the effort of one notch) and, for comparison, how the surviving
 * notched bones are cut.
 */
import type { ViewContext } from '../../contracts/station';
import { formatDuration, ms } from '../../core/time';
import type { Grouping } from '../../parts/writing/bone/model';
import { section, segmented, slider } from '../../ui/controls';
import { h } from '../../ui/dom';
import type { TallyModel } from './model';
import './m1.css';

/** The Ishango bone's three columns, as usually counted (de Heinzelin 1962). */
const ISHANGO: [string, number[]][] = [
  ['left (G)', [11, 13, 17, 19]],
  ['middle (M)', [3, 6, 4, 8, 10, 5, 5, 7]],
  ['right (D)', [11, 21, 19, 9]],
];

function bars(n: number): string {
  return '|'.repeat(n);
}

export function mountConfig(el: HTMLElement, _ctx: ViewContext, model: TallyModel): () => void {
  const per = h('div', { class: 'm1-note' });
  const live = h('div', { class: 'm1-note' });
  const update = () => {
    const c = model.config;
    per.textContent = `One notch: ${c.strokesPerNotch} passes × ${formatDuration(c.strokeTime)} = ${formatDuration(c.strokesPerNotch * c.strokeTime)} of sawing (a guess: no measured figure was found).`;
    const st = model.stats();
    live.textContent =
      model.purpose === 'days'
        ? `The bone reads ${model.bone.count}; ${model.nights()} nightfall${model.nights() === 1 ? '' : 's'} have passed. ${model.countMatches() ? 'The count is right.' : model.bone.count < model.nights() ? 'The count is behind: a notch is due.' : 'The count is ahead of the days.'} ${st.strokes} strokes so far.`
        : `Counting the letters of the message: ${model.bone.count} notches, a gap between words.`;
  };
  update();
  const off = model.changed.on(update);

  const keep = section(
    'How the count is kept',
    segmented<Grouping>({
      label: 'Grouping',
      value: model.config.grouping,
      options: [
        { value: 'fives', label: 'In fives', title: 'A wider gap after every fifth notch (the spec’s build note)' },
        { value: 'none', label: 'One row', title: 'One even row, as on the Lebombo bone' },
      ],
      hint: 'Grouping in fives makes a long count quick to read. The Lebombo bone has one row; the Ishango bone’s groups are of many sizes.',
      onChange: (v) => model.configure({ grouping: v }),
    }).el,
    slider({
      label: 'Strokes for one notch',
      min: 4,
      max: 60,
      value: model.config.strokesPerNotch,
      unit: 'strokes',
      hint: 'Passes of the flint edge, to and fro, to cut a notch clean.',
      onInput: (v) => {
        model.configure({ strokesPerNotch: v });
        update();
      },
    }).el,
    slider({
      label: 'One stroke',
      min: 0.2,
      max: 1.5,
      step: 0.1,
      value: model.config.strokeTime / 1e6,
      unit: 's',
      onInput: (v) => {
        model.configure({ strokeTime: ms(v * 1000) });
        update();
      },
    }).el,
    per,
  );

  const rule = section(
    'The second person’s rule',
    h(
      'p',
      { class: 'm1-note' },
      'Take the bone and count it. At every nightfall after that, cut one notch. On the night the moon is full, cut the last and stop. They know nothing else: not who cut the notches before, not whether tonight’s is already cut.',
    ),
    live,
  );

  const lebombo = h('div', { class: 'm1-bone-row mono' }, bars(29), h('span', { class: 'm1-dim' }, ' 29, broken off'));
  const ishango = h(
    'div',
    { class: 'm1-ishango mono' },
    ISHANGO.map(([name, groups]) =>
      h('div', { class: 'm1-col' }, h('span', { class: 'm1-dim' }, `${name}: `), groups.map((g) => h('span', { class: 'm1-group', title: String(g) }, bars(g))), h('span', { class: 'm1-dim' }, ` = ${groups.reduce((a, b) => a + b, 0)}`)),
    ),
  );
  const bones = section(
    'The bones that survive',
    h('div', { class: 'm1-label' }, 'Lebombo bone, about 43,000 years old: one row of notches, cut in four sets with four different edges'),
    lebombo,
    h('div', { class: 'm1-label' }, 'Ishango bone, about 20,000 years old: three columns of groups'),
    ishango,
    h('p', { class: 'm1-note' }, 'Whether either is a tally, a lunar count, arithmetic or decoration is debated (see the Then lens).'),
  );

  el.append(h('div', { class: 'm1-code' }, keep, rule, bones));
  return () => off();
}
