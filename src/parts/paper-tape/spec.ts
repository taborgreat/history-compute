/** PartSpecs for the tape punch and reader (the tape itself is 'paper-tape' in the registry). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'tape-punch',
    name: 'Tape punch',
    bornAt: 'a5',
    showsUpAt: ['a7', 'f1'],
    carried: false,
    rule: 'Pins are pushed through the paper for the channels that mark, all at once, one row per character; then a sprocket steps the tape on one row. A keyboard perforator punches as you type; a reperforator punches what comes in on the line. A wrong row can be punched over with every hole, which every machine reads as nothing (an erasure).',
  },
  {
    id: 'tape-reader',
    name: 'Tape reader',
    bornAt: 'a5',
    showsUpAt: ['a7', 'd6', 'f1'],
    carried: false,
    rule: 'Pins rise against each row: where there is a hole a pin goes through and closes its contact (a mark); where there is paper it stays down (a space). The reader holds the row until the line has taken it, then the sprocket steps the tape on. A tape goes out exactly as if it were typed, at the line’s full speed.',
  },
];
