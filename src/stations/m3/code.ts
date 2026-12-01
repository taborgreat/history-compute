/**
 * M3's Code lens. A pen is not programmable: this is the code both ends share
 * (the alphabet, and how this script writes it), the scribe's pace and care,
 * and what that means for a page and for the library.
 */
import type { ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { section, segmented, slider, toggle } from '../../ui/controls';
import { h } from '../../ui/dom';
import type { CopyModel } from './model';
import { foldText } from './script';
import './m3.css';

/** Phoenician letter, its name, the Greek letter made from it, the Latin one. Vowels marked: the Greeks’ addition. */
const DESCENT: [string, string, string, string, boolean][] = [
  ['𐤀', 'aleph', 'Α', 'A', true],
  ['𐤁', 'bet', 'Β', 'B', false],
  ['𐤂', 'gimel', 'Γ', 'C, G', false],
  ['𐤃', 'dalet', 'Δ', 'D', false],
  ['𐤄', 'he', 'Ε', 'E', true],
  ['𐤅', 'waw', 'Υ, Ϝ', 'F, V', true],
  ['𐤆', 'zayin', 'Ζ', 'Z', false],
  ['𐤇', 'het', 'Η', 'H', false],
  ['𐤉', 'yod', 'Ι', 'I', true],
  ['𐤊', 'kaf', 'Κ', 'K', false],
  ['𐤋', 'lamed', 'Λ', 'L', false],
  ['𐤌', 'mem', 'Μ', 'M', false],
  ['𐤍', 'nun', 'Ν', 'N', false],
  ['𐤏', 'ayin', 'Ο', 'O', true],
  ['𐤐', 'pe', 'Π', 'P', false],
  ['𐤒', 'qof', 'Ϙ', 'Q', false],
  ['𐤓', 'resh', 'Ρ', 'R', false],
  ['𐤔', 'shin', 'Σ', 'S', false],
  ['𐤕', 'taw', 'Τ', 'T', false],
];

const RATES: { value: string; label: string; rate: number; title: string }[] = [
  { value: 'farnes', label: '0.22', rate: 0.222, title: 'The most careful copyist in Farnes’s study of direct copies: 2.22 slips per 1,000 words' },
  { value: 'royse-low', label: '1.0', rate: 1.0, title: 'The lowest rate among the early New Testament papyri (Royse 2008)' },
  { value: 'royse-mean', label: '4.2', rate: 4.2, title: 'The mean of the early papyri (Royse 2008)' },
  { value: 'royse-high', label: '7.9', rate: 7.9, title: 'The highest of the early papyri (Royse 2008)' },
];

export function mountConfig(el: HTMLElement, _ctx: ViewContext, model: CopyModel): () => void {
  const preview = h('div', { class: 'm3-preview' });
  const renderPreview = () => {
    const folded = foldText(model.exemplar ? model.exemplar : '', model.script).out;
    const shown = model.script === 'capitals' ? folded.replace(/ /g, '') : folded;
    preview.textContent = shown.slice(0, 400) + (shown.length > 400 ? '…' : '');
  };
  renderPreview();

  const timing = h('div', { class: 'm3-note' });
  const renderTiming = () => {
    const s = model.stats();
    const lib = model.library();
    timing.replaceChildren(
      h('div', null, `One line (${model.sheet.cols} letters): ${formatDuration(s.perLine)}. One full page (${model.sheet.lines} lines${model.sheet.columns > 1 ? ` in ${model.sheet.columns} columns` : ''}): ${formatDuration(s.perPage)}.`),
      h('div', null, `This text: ${Array.from(model.exemplar).filter((c) => c !== ' ' || model.script !== 'capitals').length} letters, about ${formatDuration((Array.from(model.exemplar).length * 3.6e9) / model.config.lettersPerHour)} to copy.`),
      h('div', null, `The library: a volume of 200 leaves every ${Math.round(lib.daysPerVolume)} days from three copyists.`),
    );
  };
  renderTiming();
  const off = model.changed.on(() => {
    renderPreview();
    renderTiming();
  });

  const nearest = RATES.reduce((a, b) => (Math.abs(b.rate - model.config.slipsPer100Words) < Math.abs(a.rate - model.config.slipsPer100Words) ? b : a));
  const rateSlider = slider({
    label: 'Slips',
    min: 0,
    max: 8,
    step: 0.01,
    value: model.config.slipsPer100Words,
    format: (v) => `${v.toFixed(2)} per 100 words`,
    onInput: (v) => model.configure({ slipsPer100Words: v }),
  });
  const scribe = section(
    'The scribe',
    slider({
      label: 'Pace',
      min: 200,
      max: 1500,
      step: 25,
      value: model.config.lettersPerHour,
      unit: 'letters an hour',
      hint: 'About 25 lines an hour of about 30 letters (Donald Jackson’s estimate for a twelfth-century scribe, in Gullick 1995).',
      onInput: (v) => {
        model.configure({ lettersPerHour: v });
        renderTiming();
      },
    }).el,
    segmented<string>({
      label: 'Care',
      value: nearest.value,
      options: RATES.map((r) => ({ value: r.value, label: r.label, title: r.title })),
      hint: 'Slips per 100 words, from the sources: 0.22 the most careful copyist known (Farnes 2019); 1.0–7.9 the early papyri (Royse 2008).',
      onChange: (v) => {
        const r = RATES.find((x) => x.value === v)!;
        model.configure({ slipsPer100Words: r.rate });
        rateSlider.set(r.rate);
      },
    }).el,
    rateSlider.el,
    toggle({
      label: 'A corrector checks every copy',
      value: model.config.check,
      hint: 'When you let them do it all: the corrector compares it letter by letter with the exemplar before it goes.',
      onChange: (v) => model.configure({ check: v }),
    }).el,
    timing,
  );

  const alphabet = section(
    'The code both ends share: the alphabet',
    h('p', { class: 'm3-note' }, 'The Phoenicians wrote 22 consonants and no vowels (about 1050 BCE). The Greeks made vowels of the signs for sounds they did not need (marked), so every sound was written; Latin took its letters from a Greek alphabet by way of the Etruscans.'),
    h(
      'div',
      { class: 'm3-descent' },
      DESCENT.map(([ph, name, gr, la, vowel]) =>
        h('div', { class: 'm3-letter' + (vowel ? ' vowel' : '') }, h('span', { class: 'm3-phoen', title: name }, ph), h('span', { class: 'm3-name' }, name), h('span', { class: 'm3-greek' }, gr), h('span', { class: 'm3-latin' }, la)),
      ),
    ),
    h('div', { class: 'm3-label' }, model.script === 'capitals' ? 'Your message in Roman book capitals, the words run together:' : 'Your message in Carolingian minuscule:'),
    preview,
  );

  el.append(h('div', { class: 'm3-code' }, alphabet, scribe));
  return () => off();
}
