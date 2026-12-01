/**
 * The secondary memories user programs were swapped to, with their real
 * timing. A swap is two transfers (the program leaving core is dumped, the
 * next one is loaded); each transfer waits for the device (a tape starting, a
 * disk arm seeking, a drum turning to the right place) and then moves its
 * words one after another.
 *
 * Figures:
 *  - IBM 729 II tape (the 709 and 7090's tape drives): 75 inches a second at
 *    556 characters an inch, 41,700 six-bit characters a second, so a 36-bit
 *    word (six characters) every 144 µs. A transfer starts by crossing an
 *    inter-record gap of 3/4 inch: 10 ms at 75 in/s (derived; the drive's own
 *    start time is not modelled separately).
 *  - IBM 7320A drum (CTSS from fall 1963): a rotational delay uniformly 0 to
 *    17.2 ms, then 8.4 µs a word (Scherr 1965, the figures of his CTSS
 *    simulation). Capacity about 200,000 words (CTSS Programmer's Guide,
 *    1963: ".2 x 10^6 words").
 *  - IBM 1301 disk (CTSS from 1963): the arm positions in 50, 120 or 180 ms
 *    with probabilities .033, .134 and .833; a rotational delay uniformly 0 to
 *    34 ms; 66.6 µs a word; up to 9,320 words read without repositioning
 *    (Scherr 1965); a fifth of the programs loaded came from users' own files,
 *    scattered at about 650 words a seek. Two modules of 4.6 million words
 *    (Programmer's Guide 1963).
 */
import type { Rng } from '../../core/rng';
import { ms, type Time } from '../../core/time';

export interface SwapDevice {
  readonly id: 'tape' | 'drum' | 'disk' | string;
  /** 'IBM 7320A drum' */
  readonly name: string;
  /** Words it can hold for swapped programs (Infinity: as many as needed). */
  readonly capacity: number;
  /** Transmission time per 36-bit word, µs. */
  readonly perWord: Time;
  /** Time for one transfer of `words` words: waiting for the device, then transmission. */
  transfer(words: number, rng: Rng): Time;
  /** Its timing in a line, for Inside cards and the Then panel. */
  readonly describe: string;
}

/** IBM 729 II magnetic tape at 556 characters an inch. */
export const TAPE_729_II: SwapDevice = {
  id: 'tape',
  name: 'IBM 729 II tape',
  capacity: Infinity,
  perWord: 1e6 / (41_700 / 6),
  transfer(words) {
    if (words <= 0) return 0;
    return ms(10) + words * this.perWord;
  },
  describe: '75 in/s at 556 characters an inch: a 36-bit word every 144 µs, after a 10 ms start across the record gap',
};

/** IBM 7320A drum, as Scherr simulated it for CTSS. */
export const DRUM_7320A: SwapDevice = {
  id: 'drum',
  name: 'IBM 7320A drum',
  capacity: 200_000,
  perWord: 8.4,
  transfer(words, rng) {
    if (words <= 0) return 0;
    return rng.range(0, ms(17.2)) + words * this.perWord;
  },
  describe: 'waits up to 17.2 ms for the drum to turn, then 8.4 µs a word',
};

/** IBM 1301 disk file, as Scherr simulated it for CTSS. */
export const DISK_1301: SwapDevice = {
  id: 'disk',
  name: 'IBM 1301 disk',
  capacity: 9_200_000,
  perWord: 66.6,
  transfer(words, rng) {
    if (words <= 0) return 0;
    let t = 0;
    // one arm movement for every 9,320 words; a fifth of what CTSS read from the disk came from users'
    // own files, scattered at about 650 words a movement (Scherr 1965)
    const run = rng.chance(0.2) ? 650 : 9_320;
    for (let left = words; left > 0; left -= run) {
      const p = rng.next();
      t += p < 0.033 ? ms(50) : p < 0.033 + 0.134 ? ms(120) : ms(180);
      t += rng.range(0, ms(34));
    }
    return t + words * this.perWord;
  },
  describe: 'the arm moves in 50, 120 or 180 ms (mostly 180), waits up to 34 ms for the disk to turn, then 66.6 µs a word',
};
