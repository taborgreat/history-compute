/** The front panel: switches and lamps (spec 2.3's "lamp panel, toggle switch panel"). Born at F1, reused by J3's Altair. */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec = {
  id: 'front-panel',
  name: 'Front panel (switches and lamps)',
  bornAt: 'f1',
  showsUpAt: ['j3'],
  carried: false,
  rule: 'A row of toggle switches sets a binary word by hand: up is 1, down is 0, each switch one bit, grouped in threes so the word reads in octal. Spring-return keys act once each time they are worked: load the switches into the address, deposit them into memory and step on, examine, start, stop. A lamp behind the panel for every bit of every register lights for a 1, so you can read the machine’s state; while it runs, the lamps shimmer at the average of bits changing faster than the eye can follow.',
};
