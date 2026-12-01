/**
 * Programs for the Manchester Baby, line by line, as their authors wrote them.
 *
 *  - Kilburn's highest factor routine, the ORIGINAL (17 instructions): the
 *    program of the 52-minute run on 2^18 ("The instruction table in the
 *    machine contained 17 entries", Williams & Kilburn, Nature, 1948), as
 *    Kilburn and Tootill reconstructed it on 31 March 1996 (Tootill,
 *    Resurrection 20, 1998). At the Stop, line 20 holds one less than the
 *    answer.
 *  - Kilburn's highest factor routine (AMENDED), from Tootill's notebook page
 *    of 18 July 1948: initialised from line 24, so it can be rerun; at the Stop
 *    the answer is in line 27.
 *  - A search: the message's letters as numbers (teleprinter code), one to a
 *    line, and a program that finds one letter by changing its own
 *    instruction to step along them. Written for this bench, in the Baby's
 *    seven instructions (it is not a 1948 program).
 */
import { babyLine, babyNumber } from './baby';

export interface BabyListingLine {
  line: number;
  /** 'LDN 24', 'NUM -3', '' (blank) */
  src: string;
  comment?: string;
}

export interface BabyProgram {
  id: string;
  title: string;
  /** When and who. */
  when: string;
  source: string;
  listing: BabyListingLine[];
  /** Where the answer is, in words. */
  answerAt: string;
}

/** The 32 words of a listing (lines not listed are 0). */
export function programImage(p: BabyProgram): number[] {
  const words = new Array<number>(32).fill(0);
  for (const l of p.listing) words[l.line] = babyLine(l.src);
  return words;
}

const A = 262144; // 2^18

export const KILBURN_ORIGINAL: BabyProgram = {
  id: 'kilburn-original',
  title: 'Kilburn’s highest factor routine (original, 17 instructions)',
  when: 'June 1948: the 52-minute run on 2¹⁸',
  source: 'Reconstructed by Kilburn and Tootill, 31 March 1996 (G. C. Tootill, “The Original Original Program”, Resurrection 20, 1998)',
  answerAt: 'line 20 holds one less than the answer; line 22 its negative; line 24 the remainder, 0',
  listing: [
    { line: 1, src: 'LDN 18', comment: 'clear accumulator' },
    { line: 2, src: 'LDN 19', comment: 'load +a' },
    { line: 3, src: 'SUB 20', comment: 'trial subtraction' },
    { line: 4, src: 'CMP', comment: 'is difference negative?' },
    { line: 5, src: 'JRP 21', comment: 'still positive: jump back two lines' },
    { line: 6, src: 'SUB 22', comment: 'overshot, so add back bₙ' },
    { line: 7, src: 'STO 24', comment: 'store +rₙ' },
    { line: 8, src: 'LDN 22', comment: 'load bₙ' },
    { line: 9, src: 'SUB 23', comment: 'form bₙ₊₁ = bₙ − 1' },
    { line: 10, src: 'STO 20', comment: 'store bₙ₊₁' },
    { line: 11, src: 'LDN 20', comment: 'load −bₙ₊₁' },
    { line: 12, src: 'STO 22', comment: 'store it' },
    { line: 13, src: 'LDN 24', comment: 'load −rₙ' },
    { line: 14, src: 'CMP', comment: 'is remainder zero?' },
    { line: 15, src: 'JMP 25', comment: 'yes: jump to line 17' },
    { line: 16, src: 'JMP 23', comment: 'no: jump to line 2' },
    { line: 17, src: 'STP', comment: 'stop' },
    { line: 18, src: 'NUM 0', comment: '0' },
    { line: 19, src: `NUM ${-A}`, comment: '−a = −2¹⁸' },
    { line: 20, src: `NUM ${A - 1}`, comment: 'b₁ = a − 1' },
    { line: 21, src: 'NUM -3', comment: '−3: the jump back' },
    { line: 22, src: `NUM ${-(A - 1)}`, comment: '−b₁' },
    { line: 23, src: 'NUM 1', comment: '1' },
    { line: 24, src: '', comment: 'rₙ (blank to start)' },
    { line: 25, src: 'NUM 16', comment: '16: the jump to line 17' },
  ],
};

export const KILBURN_AMENDED: BabyProgram = {
  id: 'kilburn-amended',
  title: 'Kilburn’s highest factor routine (amended, 19 instructions)',
  when: '18 July 1948, Tootill’s notebook',
  source: 'Tootill’s notebook, “18/7/48 Kilburn Highest Factor Routine (amended)”',
  answerAt: 'line 27 holds the answer; line 26 its negative; line 25 the remainder, 0',
  listing: [
    { line: 1, src: 'LDN 24', comment: 'load −b₁' },
    { line: 2, src: 'STO 26', comment: 'store −b₁' },
    { line: 3, src: 'LDN 26', comment: 'load +b₁' },
    { line: 4, src: 'STO 27', comment: 'store +b₁' },
    { line: 5, src: 'LDN 23', comment: 'load a' },
    { line: 6, src: 'SUB 27', comment: 'trial subtraction' },
    { line: 7, src: 'CMP', comment: 'is difference negative?' },
    { line: 8, src: 'JRP 20', comment: 'still positive: jump back two lines' },
    { line: 9, src: 'SUB 26', comment: 'overshot, so add back bₙ' },
    { line: 10, src: 'STO 25', comment: 'store +rₙ' },
    { line: 11, src: 'LDN 25', comment: 'load −rₙ' },
    { line: 12, src: 'CMP', comment: 'is remainder zero?' },
    { line: 13, src: 'STP', comment: 'yes: stop' },
    { line: 14, src: 'LDN 26', comment: 'no: load +bₙ' },
    { line: 15, src: 'SUB 21', comment: 'form bₙ₊₁ = bₙ − 1' },
    { line: 16, src: 'STO 27', comment: 'store bₙ₊₁' },
    { line: 17, src: 'LDN 27', comment: 'load −bₙ₊₁' },
    { line: 18, src: 'STO 26', comment: 'store it' },
    { line: 19, src: 'JMP 22', comment: 'jump to line 5' },
    { line: 20, src: 'NUM -3', comment: '−3: the jump back' },
    { line: 21, src: 'NUM 1', comment: '1' },
    { line: 22, src: 'NUM 4', comment: '4: the jump to line 5' },
    { line: 23, src: `NUM ${-A}`, comment: '−a = −2¹⁸' },
    { line: 24, src: `NUM ${A - 1}`, comment: 'b₁ = a − 1' },
  ],
};

/** The first line of the message in the search program, and its last. */
export const SEARCH_FIRST = 22;
export const SEARCH_LAST = 31;
/** The line holding the letter to find, as a negative number. */
export const SEARCH_TARGET_LINE = 20;

/** The search program, with no message yet and no letter to find. */
export const SEARCH: BabyProgram = {
  id: 'search',
  title: 'Find a letter in the message',
  when: 'written for this bench, in the Baby’s seven instructions',
  source: 'This bench (not a 1948 program)',
  answerAt: 'line 1 is LDN n: n is the line where the letter is; A is −1',
  listing: [
    { line: 1, src: `LDN ${SEARCH_FIRST}`, comment: 'load −m: the letter on line n (this instruction is changed as the search goes on)' },
    { line: 2, src: 'SUB 20', comment: 'A = −m − (−t) = t − m' },
    { line: 3, src: 'CMP', comment: 't < m? then skip line 4' },
    { line: 4, src: 'JRP 18', comment: 't ≥ m: on to line 7' },
    { line: 5, src: 'JMP 19', comment: 't < m: not this letter, to line 11' },
    { line: 6, src: '', comment: '(never reached)' },
    { line: 7, src: 'SUB 17', comment: 'A = t − m − 1' },
    { line: 8, src: 'CMP', comment: 'negative only if m = t: then skip line 9' },
    { line: 9, src: 'JMP 19', comment: 't > m: not this letter, to line 11' },
    { line: 10, src: 'STP', comment: 'found it: line 1 says where' },
    { line: 11, src: 'LDN 1', comment: 'load −(line 1): the instruction itself, as a number' },
    { line: 12, src: 'SUB 17', comment: '−(line 1) − 1' },
    { line: 13, src: 'STO 21', comment: 'into the working line' },
    { line: 14, src: 'LDN 21', comment: 'line 1 + 1: LDN of the next line' },
    { line: 15, src: 'STO 1', comment: 'line 1 now looks at the next letter' },
    { line: 16, src: '', comment: 'JMP 0: an all-zero word jumps to line 1 (line 0 holds 0)' },
    { line: 17, src: 'NUM 1', comment: '1' },
    { line: 18, src: 'NUM 2', comment: '2: the jump forward' },
    { line: 19, src: 'NUM 10', comment: '10: the jump to line 11' },
    { line: 20, src: '', comment: '−t: the letter to find, as a negative number' },
    { line: 21, src: '', comment: 'working line' },
  ],
};

/** Store image for the search: the program, the letters (codes) from line 22, and the letter to find. */
export function searchImage(codes: readonly number[], target: number): number[] {
  const w = programImage(SEARCH);
  codes.slice(0, SEARCH_LAST - SEARCH_FIRST + 1).forEach((c, i) => (w[SEARCH_FIRST + i] = c >>> 0));
  w[SEARCH_TARGET_LINE] = -target >>> 0;
  return w;
}

/** Where the search stopped: the line line 1 points at, and what is there. */
export function searchResult(store: readonly number[]): { line: number; code: number } {
  const line = store[1] & 31;
  return { line, code: babyNumber(store[line]) };
}

export const BABY_PROGRAMS = [KILBURN_ORIGINAL, KILBURN_AMENDED, SEARCH];

/** The answer of a highest-factor program from the store at its Stop. */
export function highestFactorAnswer(p: BabyProgram, store: readonly number[]): number {
  return p.id === 'kilburn-original' ? babyNumber(store[20]) + 1 : babyNumber(store[27]);
}
