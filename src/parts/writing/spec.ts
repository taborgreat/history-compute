/**
 * The writing parts, born on Branch M (M1–M3): the tools and surfaces people
 * made marks with before any machine. The registry collects this list.
 */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'flint-blade',
    name: 'Flint blade',
    bornAt: 'm1',
    showsUpAt: [],
    carried: false,
    rule: 'A flake struck from flint has an edge thinner than a steel knife’s. Drawn to and fro across bone in the same groove, it cuts a little deeper with every stroke, until the notch is clean.',
  },
  {
    id: 'notched-bone',
    name: 'Notched bone',
    bornAt: 'm1',
    showsUpAt: [],
    carried: false,
    rule: 'One notch for each thing counted. The notches stay after the moment that made them, and anyone can count them again later. They say how many, and how they were grouped; never of what, or who cut them.',
  },
  {
    id: 'clay-token',
    name: 'Clay tokens',
    bornAt: 'm2',
    showsUpAt: [],
    carried: false,
    rule: 'Small shaped pieces of clay, one for each unit of a good. In Schmandt-Besserat’s reading a disk with a cross is a sheep, a cone a measure of grain, an ovoid a jar of oil (a reading other scholars dispute). Ten sheep are ten tokens: there is no separate sign for ten.',
  },
  {
    id: 'reed-stylus',
    name: 'Reed stylus',
    bornAt: 'm2',
    showsUpAt: [],
    carried: false,
    rule: 'A reed cut square at the end. Pressed into wet clay at a slant it leaves a wedge, a deep head and a thin tail; pressed with its corner, a corner wedge. Every cuneiform sign is a few wedges pressed in a set order.',
  },
  {
    id: 'clay-tablet',
    name: 'Clay tablet',
    bornAt: 'm2',
    showsUpAt: [],
    carried: false,
    rule: 'Wet clay takes a wedge and keeps it. In a few hours in the air it stiffens and takes no new signs; dried, its signs last for years; fired in a kiln, for thousands of years. A damp cloth keeps it workable longer.',
  },
  {
    id: 'clay-envelope',
    name: 'Clay envelope',
    bornAt: 'm2',
    showsUpAt: [],
    carried: false,
    rule: 'A skin of clay wrapped around tokens or a tablet and sealed. What is inside can’t be seen or changed without breaking it. Marks pressed on the outside before closing say what is inside, so you can check them when you break it.',
  },
  {
    id: 'brush',
    name: 'Rush brush and palette',
    bornAt: 'm3',
    showsUpAt: [],
    carried: false,
    rule: 'The Egyptian scribe’s pen: a rush stem cut or chewed at the end into a brush, wetted and rubbed on a cake of soot ink (black) or ochre (red) on a palette. Written with the brush held upright, a few words to a dip.',
  },
  {
    id: 'reed-pen',
    name: 'Reed pen and ink',
    bornAt: 'm3',
    showsUpAt: [],
    carried: false,
    rule: 'A hard reed cut to a point and split, so ink runs down the slit to the page: the Greek and Roman kalamos. It holds a few words of ink; then it goes back to the ink pot.',
  },
  {
    id: 'quill',
    name: 'Quill and ink pot',
    bornAt: 'm3',
    showsUpAt: [],
    carried: false,
    rule: 'A goose or swan flight feather, hardened and cut to a split nib, dipped in iron-gall or soot ink. It writes a few words to a dip and is recut with a penknife as it wears; the same knife scrapes away a slip.',
  },
  {
    id: 'papyrus-scroll',
    name: 'Papyrus scroll',
    bornAt: 'm3',
    showsUpAt: [],
    carried: false,
    rule: 'Strips of papyrus pith laid in two layers crosswise and pressed into sheets; about twenty sheets glued end to end make a roll. The text runs in narrow columns; you unroll with one hand and roll up with the other. Every copy is written out by hand.',
  },
  {
    id: 'parchment-page',
    name: 'Parchment page',
    bornAt: 'm3',
    showsUpAt: [],
    carried: false,
    rule: 'Calf, sheep or goat skin soaked in lime, scraped and dried stretched thin, then ruled with lines. Written with a quill one letter at a time; a slip can be scraped off with a knife and written again. Every copy is written out by hand, and every copy can drift from the one it was copied from.',
  },
];
