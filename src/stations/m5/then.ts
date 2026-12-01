/** M5's Then panel: every simplification, named, and the sources. */
import type { StationThen } from '../../contracts/station';

export const THEN: StationThen = {
  notes: [
    'Counting boards are older than any written method: the Salamis tablet (marble, about 300 BCE) has its lines cut in; Romans moved calculi (pebbles, whence "calculate") on lined boards and carried small bronze hand abacuses with grooves for beads. In medieval Europe merchants and treasuries reckoned "on the lines" with brass counters (jetons), and the English Exchequer took its name from the chequered cloth its clerks counted on (Dialogus de Scaccario, about 1179). Adam Ries’s *Rechenung auff der linihen* (1518) still taught it.',
    'About 820 in Baghdad, Muhammad ibn Musa al-Khwarizmi wrote a book on reckoning with the Hindu figures: nine signs and a small circle for an empty place, so that where a figure stands gives its value. The Arabic is lost; it survives in 12th-century Latin versions that begin "Dixit Algorizmi" ("al-Khwarizmi said"), and his name became "algorism", then "algorithm". In 952 al-Uqlidisi adapted such methods from the dust board, where figures were rubbed out and rewritten, to pen and paper.',
    'Leonardo of Pisa (Fibonacci) learned the figures as a boy at his father’s customs post in Bugia (Béjaïa, in Algeria), and his *Liber Abaci* (1202; revised 1228) taught them to Italian merchants, with chapters on adding, subtracting, multiplying and dividing whole numbers, and checks by casting out nines. The board and the pen lived side by side for three centuries: Gregor Reisch’s *Margarita philosophica* (1503) shows an abacist at his lines racing an algorist with his pen.',
  ],
  simplifications: [
    'The counting board is the lines-and-spaces board of the medieval jeton reckoners (a counter on a line is one of its place, in the space above five of it; reduce when a line holds five or a space two), from the units line up. Roman boards and hand abacuses worked the same way with pebbles or beads; the bead frame here (one bead of five above the bar, four of one below) is the Roman hand abacus’s pattern. Fractions and the board’s other tricks (subtracting, doubling, halving) are left out.',
    'The written method adds a column of entries units first, digit by digit, writing the units of each column’s sum under it and carrying the tens to the next column, then checks by casting out nines: the method of the Latin algorisms and of Liber Abaci ch. 3. Al-Khwarizmi’s own procedures were written for a dust board, where the reckoner rubbed figures out and wrote over them (and some operations ran from the left); the bench writes in ink and keeps every step, as later paper methods did. The figures are drawn in their modern shapes.',
    'The merchant’s accounts are in one unit, the bezant, so that the place-value arithmetic stands alone. Real accounts mixed pounds, shillings and pence (lire, soldi, denari) and several currencies; Liber Abaci spends whole chapters converting them. The twenty entries and their goods are made up for the bench, from the trade between Pisa and Bugia.',
    'Every time is assumed, from no period source: 0.45 s to put down a counter, 1.1 s to take up five and put one in the space above, 0.9 s to carry, 0.3 s to read a figure off the book; 1 s to add a digit in the head, 1.5 s to write one, 1 s to note a carry, 0.4 s per figure to cast out nines. Adding a single digit to a sum takes adults about a second in modern measurements (Groen and Parkman 1972), which is the scale used.',
    'In v1 numbers are written in Roman numerals, additive as medieval scribes wrote them (CCCC, XXXX), with thousands past three written as a count of thousands (XV·M·CLXXXXVI); in v2 in the new figures. The letter is written at 750 letters an hour, as at M3 and M4 (Gullick 1995).',
    'The letter goes by ship from Pisa to Bugia, about 950 km, at 150 km a day around the clock (src/core/carry.ts, a period figure not yet sourced to a voyage).',
    'The merchant and his clerk are figurines; the board and the page are at full size.',
  ],
  sources: [
    'Leonardo of Pisa, *Fibonacci’s Liber Abaci*, translated by Laurence E. Sigler (Springer, 2002): the figures, addition of whole numbers (ch. 3), casting out nines, and merchants’ problems.',
    'J. N. Crossley and A. S. Henry, "Thus spake al-Khwārizmī: a translation of the text of Cambridge University Library Ms. Ii.vi.5", *Historia Mathematica* 17 (1990), pp. 103–131: the Latin "Dixit Algorizmi".',
    'A. S. Saidan, *The Arithmetic of al-Uqlīdisī* (Reidel, 1978): the Kitāb al-fuṣūl fī al-ḥisāb al-Hindī of 952, methods for pen and paper.',
    'Adam Ries, *Rechenung auff der linihen und federn* (Erfurt, 1522; first on the lines, 1518): setting out and reducing on the lines, and reckoning with the pen.',
    'Karl Menninger, *Number Words and Number Symbols: A Cultural History of Numbers* (MIT Press, 1969): the Salamis tablet, Roman calculi and hand abacus, the counting board and jetons, the Exchequer, and the abacists against the algorists (Reisch, 1503).',
    'Richard FitzNigel, *Dialogus de Scaccario* (about 1179): the Exchequer’s chequered cloth.',
    'G. J. Groen and J. M. Parkman, "A chronometric analysis of simple addition", *Psychological Review* 79 (1972), pp. 329–343: about a second to add two digits.',
  ],
};
