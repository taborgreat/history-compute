/**
 * M8's Code lens. None of these machines is programmable: this is how they are
 * set up. The Pascaline's wheels (numbers, money or lengths), the reckoner's
 * places and the hand's times, Leibniz's table of numbers and a place to try
 * binary, and the letter's way across town.
 */
import type { ViewContext } from '../../contracts/station';
import { PASCAL_TIMING } from '../../parts/gear/model';
import { section, select, slider } from '../../ui/controls';
import { h } from '../../ui/dom';
import { addBinary, fromBinary, group, halving, numberTable, toBinary } from './arith';
import type { M8Model } from './model';
import { LAYOUTS, STYLUS, type PascalineLayout } from './pascaline';
import { HAND, RESULT_PLACES, SETTING_PLACES } from './reckoner';
import { BIN_PACE } from './binary';

const s = (us: number) => `${+(us / 1e6).toFixed(2)} s`;
const msx = (us: number) => `${Math.round(us / 1e3)} ms`;

export function mountM8Code(el: HTMLElement, _ctx: ViewContext, model: M8Model): () => void {
  const p = model.pascaline;
  const box = h('div', { class: 'm8-code' });
  el.append(box);

  // ---- the Pascaline ---------------------------------------------------------------------------
  const wheelsText = h('p', { class: 'm8-wheels' });
  const showWheels = () => {
    const d = LAYOUTS[p.layout];
    wheelsText.textContent = `Wheels, highest first: ${[...d.radix].reverse().join(' · ')}  (${[...d.names].reverse().join(', ')})`;
  };
  showWheels();
  const layout = select<PascalineLayout>({
    label: 'Wheels',
    value: p.layout,
    options: (Object.keys(LAYOUTS) as PascalineLayout[]).map((k) => ({ value: k, label: LAYOUTS[k].label })),
    hint: 'Pascal built machines for plain numbers, for money (12 deniers to the sol, 20 sols to the livre) and for surveyors. Changes when the machine is still.',
    onChange: (v) => {
      p.setLayout(v);
      layout.set(p.layout);
      showWheels();
    },
  });
  const pas = section(
    'The Pascaline (1642)',
    layout.el,
    wheelsText,
    h('p', null, `The carry: Pascal's sautoir, lifted by pins as a wheel turns from 4 to 9, released at 9 → 0. It falls in ${msx(PASCAL_TIMING.fall)} and its pawl turns the next wheel a step in ${msx(PASCAL_TIMING.kick)} (assumed from the size of the parts). A ripple through every wheel takes about ${msx((PASCAL_TIMING.fall + PASCAL_TIMING.kick) * 7)}.`),
    h('p', null, `The stylus (assumed): ${msx(STYLUS.place)} to put it in at a number, ${msx(STYLUS.step)} a step to the stop, ${msx(STYLUS.lift)} to lift it out.`),
    h('p', null, "To subtract: zero the machine, slide the bar to the complements, set the first number there (dial its nines' complement), dial the second as if adding, and read the difference in the complement row."),
  );

  // ---- the reckoner -------------------------------------------------------------------------------
  const rec = section(
    "The stepped reckoner (Leibniz, 1670s–1694)",
    h('p', null, `${SETTING_PLACES} setting places, each over a stepped drum with nine teeth of graded length; ${RESULT_PLACES} result places; a multiplier dial with ten holes and a stop; a carriage shifted a place at a time by a small crank and worm.`),
    h('p', null, `The carry goes one place in the turn; a carry that turns a 9 into 0 goes no further, its pentagon stands up, and the operator finishes it by hand.`),
    h('p', null, `The hand (assumed): ${s(HAND.turn)} a turn of the crank, ${s(HAND.shift)} a place to shift, ${s(HAND.setDial)} a setting dial, ${s(HAND.pin)} the pin, ${s(HAND.hand)} a pentagon by hand.`),
    model.reckoner ? null : h('p', { class: 'dim' }, 'On the bench from v2.'),
  );

  // ---- binary ------------------------------------------------------------------------------------
  const table = h('div', { class: 'm8-table' }, numberTable(32).map((r) => h('span', null, h('b', null, String(r.n)), ' ', r.bits.replace(/^0+(?=.)/, ''))));
  const nIn = h('input', { type: 'text', class: 'm8-input mono', value: '16921' }) as HTMLInputElement;
  const halvingOut = h('pre', { class: 'mono', style: 'font-size:12px; margin:4px 0; white-space:pre-wrap' });
  const showHalving = () => {
    const n = Math.floor(Number(nIn.value.replace(/[\s,]/g, '')));
    if (!Number.isFinite(n) || n < 0 || n > 1e15) return;
    const st = halving(n);
    halvingOut.textContent = st.map((x) => `${group(x.n)} = 2 × ${group(x.q)} + ${x.r}`).join('\n') + `\n\nthe remainders, read upward: ${toBinary(n)}`;
  };
  nIn.addEventListener('input', showHalving);
  showHalving();
  const aIn = h('input', { type: 'text', class: 'm8-input mono', value: '110' }) as HTMLInputElement;
  const bIn = h('input', { type: 'text', class: 'm8-input mono', value: '111' }) as HTMLInputElement;
  const sumOut = h('pre', { class: 'mono', style: 'font-size:12px; margin:4px 0' });
  const showSum = () => {
    const a = aIn.value.replace(/[^01]/g, '') || '0';
    const b = bIn.value.replace(/[^01]/g, '') || '0';
    const r = addBinary(a, b);
    const w = Math.max(a.length, b.length, r.result.length) + 1;
    const dots = Array.from({ length: w }, (_, i) => (r.columns.some((c) => c.carryOut && c.place + 1 === w - 1 - i) ? '·' : ' ')).join('');
    sumOut.textContent = `${a.padStart(w)}   ${fromBinary(a)}\n${b.padStart(w)}   ${fromBinary(b)}\n${dots}   carries\n${'─'.repeat(w)}\n${r.result.padStart(w)}   ${fromBinary(r.result)}`;
  };
  aIn.addEventListener('input', showSum);
  bIn.addEventListener('input', showSum);
  showSum();
  const bin = section(
    "Binary (Leibniz, 1703)",
    h('p', null, "Leibniz's table of numbers, 0 to 32, as on page 86 of the memoir:"),
    table,
    h('p', null, 'Write a number in binary by halving:'),
    h('div', { class: 'm8-row' }, nIn),
    halvingOut,
    h('p', null, 'Add two binary numbers (his first example is 110 + 111):'),
    h('div', { class: 'm8-row' }, aIn, h('span', { class: 'm8-times' }, '+'), bIn),
    sumOut,
    h('p', null, `On paper (assumed): ${s(BIN_PACE.halve)} a halving, ${s(BIN_PACE.column)} a column.`),
  );

  // ---- the letter -----------------------------------------------------------------------------------
  const km = slider({
    label: 'Across town',
    min: 0.3,
    max: 5,
    step: 0.1,
    value: model.post.places.km,
    unit: 'km',
    hint: 'How far the boy walks with each letter, at 5 km/h. Takes effect for the next letter.',
    onInput: (v) => (model.post.places = { ...model.post.places, km: v }),
  });
  const post = section('The letter', km.el, h('p', null, 'A person writes it out (about 1.5 characters a second), folds and seals it (a minute), and a boy carries it; at the far end the seal is broken and it is read (about 12 characters a second). All assumed.'));

  box.append(h('div', { class: 'm8-cols' }, pas, model.focus === 'binary' ? bin : rec), h('div', { class: 'm8-cols' }, model.focus === 'binary' ? rec : bin, post));
  return () => box.remove();
}
