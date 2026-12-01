/** The line printer's PartSpec (born at F3; the 1986 lab's `lpr` prints on it). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec = {
  id: 'line-printer',
  name: 'Line printer (IBM 1403 chain printer)',
  bornAt: 'f3',
  showsUpAt: ['f4', 'z'],
  carried: false,
  rule:
    'A whole line at a time. A chain of type slugs (five sets of 48 characters) runs sideways at 7.5 feet a second across the paper, behind an inked ribbon; behind the paper is a row of 132 hammers, one for each print position. Each hammer strikes the instant its character passes in front of it, so a line is printed in one pass of the chain, about a twelfth of a second. Then the paper spaces a line, or skips to the top of the next form, and the next line comes. 600 lines a minute on fanfold paper; a character the chain does not carry stays blank.',
};
