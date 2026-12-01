/**
 * Tapes for EDSAC under Initial Orders 1: letter, decimal address, S or L.
 *
 *  - SQUARES: the squares program of the June 1949 conference demonstration
 *    (attributed to Wilkes): prints the squares and first differences of 1 to
 *    100. Tape as transcribed in the QEdsac simulator (Squares.txt), from
 *    Worsley's "The EDSAC Demonstration" (1949).
 *  - PRIMES: Wheeler's primes program (May 1949), with the replica project's
 *    change of order 85 (five primes a row), as transcribed in QEdsac
 *    (Primes.txt). It runs until stopped.
 *  - MESSAGE: prints whatever follows it on the tape: reads rows with I, sets
 *    them up on the teleprinter with O, and stops at blank tape. Written for
 *    this bench in the 1949 order code (not a 1949 program).
 */

export interface EdsacProgram {
  id: string;
  title: string;
  when: string;
  source: string;
  tape: string;
}

export const SQUARES: EdsacProgram = {
  id: 'squares',
  title: 'Squares and first differences, 1 to 100',
  when: 'June 1949, the conference demonstration',
  source: 'B. H. Worsley, “The EDSAC Demonstration” (1949); tape as transcribed in the QEdsac simulator',
  tape:
    'T123SE84SPSPSP10000SP1000SP100SP10SP1SQS#SA40S!S&S@SO43SO33SPSA46ST65ST129SA35ST34SE61ST48SA47ST65SA33SA40ST33SA48SS34SE55SA34SPST48ST33SA52SA4SU52SS42SG51SA117ST52SPSPSPSPSPSE110SE118SP100SE95SO41ST129SO44SO45SA76SA4SU76ST48SA83ST75SE49SO43SO43SH76SV76SL64SL32SU77SS78ST79SA77SU78ST48SA80ST75SE49SO43SO43SA79ST48SA81ST75SE49SA35SA76SS82SG85SO41SZS',
};

export const PRIMES: EdsacProgram = {
  id: 'primes',
  title: 'Primes by repeated subtraction',
  when: 'May 1949 (D. J. Wheeler)',
  source: 'EDSAC Replica Project / M. Campbell-Kelly, EDSAC program documentation; tape as transcribed in the QEdsac simulator',
  tape:
    'T107SO92SO93SO94SS5ST6SO95SO95ST7SA96SR4SS97SE42SL4SA97SG45SS98SG100ST7SA97SA4ST97SH97SN97SL64SL64SA96SE39ST7SA96SU1SA4ST96SA99ST97SS88ST7SH91SA1SE72SV91SS89SE71SA89STLOSH90SV1SL4STLA7SA98SG67SA6SA4SG36SE33SP2SP500SJSP16S#S@S&S!SP2LP1LPLP1LT7SA99ST97SA4SA96ST96SE39S',
};

/** The message printer, laid out order by order (31–53). */
export const MESSAGE_LISTING: readonly { at: number; order: string; note: string }[] = [
  { at: 31, order: 'T54S', note: 'first on the tape: orders load into 31–53, then this one runs' },
  { at: 32, order: 'I50S', note: 'read a row of tape into 50' },
  { at: 33, order: 'A50S', note: 'the accumulator := the character' },
  { at: 34, order: 'S48S', note: '− 16' },
  { at: 35, order: 'G40S', note: 'below 16: a character, print it' },
  { at: 36, order: 'S49S', note: '− 1 more' },
  { at: 37, order: 'E40S', note: 'above 16: a character, print it' },
  { at: 38, order: 'O51S', note: '16 is blank tape, the end: one more O prints the last character' },
  { at: 39, order: 'ZS', note: 'stop, and the bell rings' },
  { at: 40, order: 'T52S', note: 'clear the accumulator (52 is a rubbish dump)' },
  { at: 41, order: 'A50S', note: 'the character again' },
  { at: 42, order: 'L32S', note: 'shift left 7' },
  { at: 43, order: 'L8S', note: 'shift left 5: the character in the top five digits' },
  { at: 44, order: 'T51S', note: 'into 51' },
  { at: 45, order: 'O51S', note: 'print the last character, set up this one' },
  { at: 46, order: 'E32S', note: 'the accumulator is 0: back for the next row' },
  { at: 47, order: 'PS', note: '' },
  { at: 48, order: 'P8S', note: '16' },
  { at: 49, order: 'P0L', note: '1' },
  { at: 50, order: 'PS', note: 'the row read' },
  { at: 51, order: 'PS', note: 'the character to print' },
  { at: 52, order: 'PS', note: 'rubbish' },
  { at: 53, order: 'PS', note: '' },
];

export const MESSAGE: EdsacProgram = {
  id: 'message',
  title: 'Print the message that follows on the tape',
  when: 'written for this bench in the 1949 order code',
  source: 'This bench (not a 1949 program)',
  tape: MESSAGE_LISTING.map((l) => l.order).join(''),
};

export const EDSAC_PROGRAMS = [SQUARES, PRIMES, MESSAGE];
