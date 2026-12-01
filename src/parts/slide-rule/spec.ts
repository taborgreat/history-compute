/** The slide rule, born at M7 and collected by src/parts/registry.ts. */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec = {
  id: 'slide-rule',
  name: 'Slide rule',
  bornAt: 'm7',
  showsUpAt: [],
  carried: false,
  rule: 'Numbers are marked at distances proportional to their logarithms. Sliding one scale along another adds two lengths, which adds two logarithms: it multiplies (and sliding back divides). Set the slide\'s 1 over the first number, move the cursor to the second on the slide, and read the product on the stock beneath. A person reads to a fraction of the smallest division, so a 25 cm rule gives about three figures, and you place the decimal point yourself.',
};
