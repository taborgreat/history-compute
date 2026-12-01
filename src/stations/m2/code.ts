/**
 * M2's Code lens. Clay is not programmable: this is the code both ends share
 * (the token shapes, or the signs and their readings), what your message
 * becomes in it, and how the work and the road are set up.
 */
import { LOGOGRAMS, SIGNS, numberWord, type SignKey } from '../../codes/cuneiform';
import type { ViewContext } from '../../contracts/station';
import { travelTime } from '../../core/carry';
import { formatDuration, ms } from '../../core/time';
import { TOKEN_TYPES, readCount, tally } from '../../parts/writing/tokens/model';
import { section, segmented, slider } from '../../ui/controls';
import { h } from '../../ui/dom';
import { ROUTE, type ClayModel } from './model';
import './m2.css';

const CV_ROWS: [string, SignKey, SignKey, SignKey][] = [
  ['b', 'BA', 'BI', 'BU'],
  ['d', 'DA', 'DI', 'DU'],
  ['g', 'GA', 'GI', 'GU'],
  ['ḫ', 'ḪA', 'ḪI', 'ḪU'],
  ['k', 'KA', 'KI', 'KU'],
  ['l', 'LA', 'LI', 'LU'],
  ['m', 'MA', 'MI', 'MU'],
  ['n', 'NA', 'NI', 'NU'],
  ['p', 'PA', 'BI', 'BU'],
  ['r', 'RA', 'RI', 'RU'],
  ['s', 'SA', 'SI', 'SU'],
  ['š', 'ŠA', 'IGI', 'ŠU'],
  ['t', 'TA', 'TI', 'TU'],
  ['z', 'ZA', 'ZI', 'ZU'],
  ['w', 'PI', 'PI', 'PI'],
];

function glyph(k: SignKey, title?: string): HTMLElement {
  return h('span', { class: 'cuneiform-glyph m2-glyph', title: title ?? SIGNS[k].name }, SIGNS[k].glyph);
}

export function mountConfig(el: HTMLElement, _ctx: ViewContext, model: ClayModel): () => void {
  const yours = h('div', { class: 'm2-yours' });
  const renderYours = () => {
    yours.replaceChildren();
    if (model.version === 'v3') {
      const ws = model.words.filter((w) => w.word);
      if (!ws.length) {
        yours.append(h('p', { class: 'm2-note' }, 'Nothing in the message can be written in these signs.'));
        return;
      }
      yours.append(
        h(
          'div',
          { class: 'm2-words' },
          ws.map((w) =>
            h(
              'div',
              { class: 'm2-word' },
              h('div', { class: 'm2-word-glyphs cuneiform-glyph' }, w.word!.signs.map((s) => s.sign.glyph).join('')),
              h('div', { class: 'mono m2-translit' }, w.word!.translit),
              h('div', { class: 'm2-reading' }, `“${w.word!.reading}”`),
              h('div', { class: 'm2-src' }, w.chunk.trim()),
            ),
          ),
        ),
      );
    } else {
      const t = tally(model.tokenPlan);
      yours.append(
        h(
          'p',
          { class: 'm2-note' },
          t.length
            ? `Your message counts ${t.map((x) => readCount(x.kind, x.n)).join(' and ')}: ${model.tokenPlan.length} token${model.tokenPlan.length === 1 ? '' : 's'}. Everything else in it cannot be made into tokens.`
            : 'Your message counts no goods: tokens cannot say any of it. (Try a message like “ten sheep owed”.)',
        ),
      );
    }
  };
  renderYours();
  const off = model.changed.on(renderYours);

  const code =
    model.version === 'v3'
      ? section(
          'The code both ends share: cuneiform',
          h('div', { class: 'm2-label' }, 'Your message in signs'),
          yours,
          h('div', { class: 'm2-label' }, 'Numbers: a vertical wedge for each one, a corner wedge for each ten'),
          h(
            'div',
            { class: 'm2-grid' },
            (['DIŠ', 'MIN', '3DIŠ', '4DIŠ', '5DIŠ', '6DIŠ', '7DIŠ', '8DIŠ', '9DIŠ', 'U', '2U', '3U', '4U', '5U'] as SignKey[]).map((k, i) =>
              h('div', { class: 'm2-cell' }, glyph(k), h('span', { class: 'mono' }, String(i < 9 ? i + 1 : (i - 8) * 10))),
            ),
          ),
          h('div', { class: 'm2-label' }, 'Word signs (Sumerian readings, written in capitals in an Akkadian letter)'),
          h(
            'div',
            { class: 'm2-grid wide' },
            LOGOGRAMS.map((l) =>
              h('div', { class: 'm2-cell' }, h('span', { class: 'cuneiform-glyph m2-glyph' }, l.signs.map(([k]) => SIGNS[k].glyph).join('')), h('span', { class: 'mono' }, l.signs.map((s) => s[1]).join('.')), h('span', { class: 'm2-dim' }, `${l.sumerian}: ${l.gloss}`)),
            ),
          ),
          h('div', { class: 'm2-label' }, 'Syllables (Old Babylonian values): consonant + a, i, u'),
          h(
            'div',
            { class: 'm2-syll' },
            CV_ROWS.map(([c, a, i, u]) => h('div', { class: 'm2-syll-row' }, h('span', { class: 'mono m2-dim' }, c), glyph(a), glyph(i), glyph(u))),
          ),
          h('p', { class: 'm2-note' }, 'Vowels a, i, u have signs of their own (A, I, Ú); closing consonants use vowel + consonant signs (ab, ad, ak, al, am, an, ar, aš…). A sound with no vowel can’t be written: every sign has one.'),
        )
      : section(
          'The code both ends share: tokens',
          h('div', { class: 'm2-label' }, 'Your message in tokens'),
          yours,
          h(
            'div',
            { class: 'm2-tokens' },
            Object.values(TOKEN_TYPES).map((t) => h('div', { class: 'm2-token' }, h('b', null, t.one), h('span', { class: 'm2-dim' }, t.description))),
          ),
          h('p', { class: 'm2-note' }, 'These meanings are Schmandt-Besserat’s readings. Zimansky (1993) and others doubt that shapes kept fixed meanings, and note that envelopes held mostly plain tokens (see Then).'),
          model.version === 'v2'
            ? h('p', { class: 'm2-note' }, 'v2: each token is pressed into the wet outside before it goes in, so the outside says what the inside holds.')
            : h('p', { class: 'm2-note' }, 'v1: once it is sealed, only breaking it shows what it holds.'),
        );

  const roadNote = h('div', { class: 'm2-note' });
  const renderRoad = () => {
    const t = travelTime(ROUTE.km, model.config.carrier);
    roadNote.textContent = `${ROUTE.from} to ${ROUTE.to}, about ${ROUTE.km} km: ${formatDuration(t)} ${model.config.carrier === 'foot' ? 'on foot (30 km a day)' : 'with a donkey (25 km a day)'}, walking eight hours a day and resting at night.`;
  };
  renderRoad();
  const road = section(
    'The road',
    segmented<'foot' | 'donkey'>({
      label: 'The messenger',
      value: model.config.carrier,
      options: [
        { value: 'foot', label: 'On foot' },
        { value: 'donkey', label: 'With a donkey' },
      ],
      onChange: (v) => {
        model.configure({ carrier: v });
        renderRoad();
      },
    }).el,
    roadNote,
  );

  const hand =
    model.version === 'v3'
      ? section(
          'The scribe’s hand',
          slider({
            label: 'One wedge',
            min: 0.2,
            max: 1.5,
            step: 0.1,
            value: model.config.wedgeTime / 1e6,
            unit: 's',
            hint: 'Assumed: no measured writing speed for cuneiform survives. The proverb praises a hand that keeps up with the mouth.',
            onInput: (v) => model.configure({ wedgeTime: ms(v * 1000) }),
          }).el,
          h('p', { class: 'm2-note' }, `Your message: ${model.signPlan.length} signs, ${model.signPlan.reduce((n, s) => n + s.use.sign.wedges, 0)} wedges.`),
        )
      : section(
          'The trader’s hand',
          slider({
            label: 'One token',
            min: 0.5,
            max: 6,
            step: 0.5,
            value: model.config.tokenTime / 1e6,
            unit: 's',
            hint: 'Taking a token from the tray and setting it in the envelope (assumed).',
            onInput: (v) => model.configure({ tokenTime: ms(v * 1000) }),
          }).el,
          h('p', { class: 'm2-note' }, `Counting needs one token per thing: ${model.tokenPlan.length ? numberWord(model.tokenPlan.length) : 'no'} token${model.tokenPlan.length === 1 ? '' : 's'} for this message. There is no token for “ten”.`),
        );

  el.append(h('div', { class: 'm2-code' }, code, h('div', { class: 'm2-cols' }, road, hand)));
  return () => off();
}
