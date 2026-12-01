/** D1b's Then panel: what Turing wrote, what this bench changes, and the sources. */
import type { StationThen } from '../../contracts/station';

export const THEN: StationThen = {
  notes: [
    'Alan Turing, aged 23 and a fellow of King’s College, Cambridge, sent “On Computable Numbers, with an Application to the Entscheidungsproblem” to the London Mathematical Society; it was received on 28 May 1936 and read on 12 November 1936, and printed in its Proceedings (2nd series, vol. 42), with a short correction the next year. He was answering Hilbert’s question whether there is a definite method that decides, for any statement of logic, whether it can be proved. To answer it he had to say exactly what a “definite method” is.',
    'His answer was a picture of a person computing. In §1 he compares “a man in the process of computing a real number” to a machine with a finite number of conditions, its “m-configurations”. In §9 he argues for it: computing is done by writing symbols on paper divided into squares “like a child’s arithmetic book”; the computer observes only a few squares at once, and what he does depends on the symbols he observes and his “state of mind”. Stripped down, that is the machine: one square scanned, a finite number of states, and a table that says, for each state and symbol, what to write, which way to move, and which state comes next.',
    'He then showed that one machine, U, given the table of any other machine written on its tape (his “standard description”), does what that machine would do. One machine, many programs: the universal machine. Every stored-program computer since is this idea in hardware.',
    'Turing’s own tables are not in the five-column form used here. His machines compute the digits of a number and never stop; they print the digits (“figures”) on every other square and use the squares between for rough notes; one line of his table may hold several operations (“Pə, R, Pə, R, P0, R, R, P0, L, L” in his second example), and he built big tables from abbreviated ones (his “skeleton tables”, like f(C, B, α), “find”). His U reads a machine written in the letters D, A and C: state q₁ is DA, q₂ is DAA; the symbols are D, DC, DCC; with L, R and N for the moves and a semicolon between instructions; replace the letters by digits and every machine has a “description number”.',
    'The five-column halting form (state, read, write, move, next) is the one later textbooks normalised; the busy beaver is Tibor Radó’s question of 1962: of all the machines with n states that halt on a blank tape, which writes the most 1s? For three states the answer is six, proved by Lin and Radó in 1965.',
  ],
  simplifications: [
    'The rule table is in the later five-column form: one write and one move a line, and machines that halt (or stop when no line fits). Turing’s 1936 machines put several operations on one line, never halted, and printed their figures on alternate squares.',
    'The clerk’s pace is assumed: about 5 seconds a step (read the square, find the line, write, move, change state), and 2 seconds a square to write a message onto the tape by hand. Turing gives no times. The pace can be changed in the Code lens.',
    'The clerk’s state of mind is shown on a card beside the scanned square. Turing’s computer keeps it in his head, or, if he breaks off, writes a “note of instructions” to pick up from (§9).',
    'The `*` in a table is shorthand for “any other symbol” (read) and “the same symbol” (write). It is expanded into ordinary lines when the table is loaded, the way Turing’s abbreviated tables stand for full ones; the machine only runs ordinary lines.',
    'The universal machine here is not Turing’s U. It is a small one built for this bench (50 states; 142 lines as written, 501 once the `*` lines are expanded), and it is itself an ordinary table worked by the same clerk. It reads machines whose squares hold 0, 1 or blank, numbers their states with tallies (I I I is state 3), and compares a rule’s state with the current one by ticking tallies off in pairs, much as Turing’s U compares by marking. Turing’s U took any symbols, used his standard description, and printed its results on alternate squares; as printed in 1936 it had a few mistakes, found by later readers.',
    'The message is written on the tape in ITA2, the teleprinter code of 1932, five squares a letter (unit 1 first), and copied as 0s and 1s. Turing’s machines wrote 0s and 1s, but not a teleprinter code.',
    'The tape is drawn large (squares about 4 cm wide) so the symbols can be read from the bench; the clerk is a figurine at the scale of the bench.',
    'Copying is the only way the message moves here: the far end is the copy on the same strip, read back by the same clerk.',
  ],
  sources: [
    'A. M. Turing, “On Computable Numbers, with an Application to the Entscheidungsproblem”, Proceedings of the London Mathematical Society, series 2, vol. 42 (1936–37), pp. 230–265 (received 28 May 1936, read 12 November 1936); “A Correction”, vol. 43 (1937), pp. 544–546.',
    'Charles Petzold, The Annotated Turing: A Guided Tour through Alan Turing’s Historic Paper on Computability and the Turing Machine (Wiley, 2008): the paper line by line, its tables, skeleton tables and the universal machine, and the mistakes in U.',
    'Marvin L. Minsky, Computation: Finite and Infinite Machines (Prentice-Hall, 1967): Turing machines written as quintuples (state, symbol, new state, new symbol, direction), and universal machines.',
    'Tibor Radó, “On Non-Computable Functions”, Bell System Technical Journal, vol. 41 (1962), pp. 877–884: the busy beaver.',
    'Shen Lin and Tibor Radó, “Computer Studies of Turing Machine Problems”, Journal of the ACM, vol. 12 (1965), pp. 196–212: the three-state busy beaver writes at most six 1s.',
    'ITU-T Recommendation S.1, International Telegraph Alphabet No. 2 (the code the message is written in; see src/codes/ita2.ts).',
  ],
};
