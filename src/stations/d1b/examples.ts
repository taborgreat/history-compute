/**
 * The rule tables on the bench: binary increment, copying (the message), a
 * 3-state busy beaver, and the universal machine running the increment
 * machine from its tape. Each is plain text in the five-column form (tm.ts).
 */
import { UTM_TABLE, encodeForUtm } from './utm';
import { loadTable, splitSquares } from './tm';

export type ExampleId = 'increment' | 'copy' | 'beaver' | 'universal';

export interface Example {
  id: ExampleId;
  name: string;
  /** What it does, in a sentence. */
  about: string;
  table: string;
  /** The starting tape, as a person would write it (see splitSquares). */
  input: string;
}

export const INCREMENT_TABLE = `// BINARY INCREMENT: add one to a binary number.
// Start on its first (left-hand) digit.
start right
right   0   0   R   right    // run along to the right-hand end
right   1   1   R   right
right   _   _   L   carry    // one past the end: step back onto the last digit
carry   1   0   L   carry    // 1 + 1 = 10: write 0, carry one to the left
carry   0   1   N   halt     // 0 + 1 = 1: done
carry   _   1   N   halt     // ran off the left end: a new first digit 1`;

/** The copying rules that handle a 0, shared by the full table and the mission's unfinished one. */
const COPY_HEAD = `// COPY: copy the 0s and 1s before the # to the right of it.
// The message is on the tape in teleprinter code (ITA2), five
// squares a letter. Start on the first square of the message.
// The clerk marks the square he is copying (0 → X, 1 → Y), carries
// the symbol in his head along the tape to the first blank square
// after the #, writes it there, and walks back to his mark.
start find`;

export const COPY_TABLE = `${COPY_HEAD}
find     0   X   R   carry0   // take a 0 (mark it X)
find     1   Y   R   carry1   // take a 1 (mark it Y)
find     #   #   L   restore  // nothing left to copy
carry0   0   0   R   carry0   // carry the 0 along the message …
carry0   1   1   R   carry0
carry0   #   #   R   place0   // … past the # …
place0   0   0   R   place0   // … past what is copied so far …
place0   1   1   R   place0
place0   _   0   L   back     // … and write it in the first blank
carry1   0   0   R   carry1   // the same for a 1
carry1   1   1   R   carry1
carry1   #   #   R   place1
place1   0   0   R   place1
place1   1   1   R   place1
place1   _   1   L   back
back     0   0   L   back     // back over the copy and the message …
back     1   1   L   back
back     #   #   L   back
back     X   X   R   find     // … to the mark, and on to the next square
back     Y   Y   R   find
restore  X   0   L   restore  // all copied: rub out the marks
restore  Y   1   L   restore
restore  _   _   R   halt`;

/** The mission's starting table: it can copy a 0, but nobody has written the rules for a 1. */
export const COPY_TABLE_UNFINISHED = `${COPY_HEAD}
// This table only knows what to do with a 0. Write the rules for a 1:
// taking it, carrying it, placing it, and rubbing out its mark.
find     0   X   R   carry0   // take a 0 (mark it X)
find     #   #   L   restore  // nothing left to copy
carry0   0   0   R   carry0   // carry the 0 along the message …
carry0   1   1   R   carry0
carry0   #   #   R   place0   // … past the # …
place0   0   0   R   place0   // … past what is copied so far …
place0   1   1   R   place0
place0   _   0   L   back     // … and write it in the first blank
back     0   0   L   back     // back over the copy and the message …
back     1   1   L   back
back     #   #   L   back
back     X   X   R   find     // … to the mark, and on to the next square
back     Y   Y   R   find
restore  X   0   L   restore  // all copied: rub out the marks
restore  _   _   R   halt`;

export const BEAVER_TABLE = `// A 3-STATE BUSY BEAVER: of all the machines with three states that
// write only 1s on a blank tape and then halt, none writes more 1s than
// this (six; Lin and Radó proved it in 1965). A blank square is the 0
// of the usual tables. Start anywhere on a blank tape.
start A
A   _   1   R   B
A   1   1   R   halt
B   _   _   R   C
B   1   1   R   B
C   _   1   L   C
C   1   1   L   A`;

/** The universal machine's starting tape: the increment machine and the number 1011, written as U reads them. */
export function universalTape(machineTable = INCREMENT_TABLE, input = '1011'): string {
  const m = loadTable(machineTable);
  return encodeForUtm(m, splitSquares(input)).squares.join(' ');
}

export const EXAMPLES: Example[] = [
  { id: 'increment', name: 'Binary increment', about: 'Adds one to a binary number.', table: INCREMENT_TABLE, input: '1011' },
  { id: 'copy', name: 'Copy (the message)', about: 'Copies the 0s and 1s before the # to the right of it.', table: COPY_TABLE, input: '0110101#' },
  { id: 'beaver', name: '3-state busy beaver', about: 'Writes six 1s on a blank tape in 14 steps, then halts.', table: BEAVER_TABLE, input: '' },
  {
    id: 'universal',
    name: 'Universal machine (running the increment machine)',
    about: 'Reads the increment machine’s table from its own tape and does what it would do to 1011.',
    table: UTM_TABLE,
    input: universalTape(),
  },
];

export function example(id: ExampleId): Example {
  return EXAMPLES.find((e) => e.id === id)!;
}
