/** C4's Then panel: the machines, every simplification, and the sources. */
import type { StationThen } from '../../contracts/station';

export const THEN: StationThen = {
  notes: [
    '**From Hollerith to IBM.** In 1911 Hollerith’s Tabulating Machine Company merged into the Computing-Tabulating-Recording Company, which renamed itself International Business Machines in 1924. By then a punched-card office had a machine for each job: a keypunch to punch the cards, a verifier to check them, a sorter, a collator, a reproducer, and an accounting machine (a tabulator) that added and printed.',
    '**The card.** In 1928 IBM brought out the 80-column card, with rectangular holes, on the card size Hollerith had settled on (7 3/8 × 3 1/4 in); from 1930 its twelve rows held letters as well as digits (a zone punch and a digit punch). Each field had its own columns, the same on every card.',
    '**The IBM 402 (1948).** An improved, smaller successor to the 405 of 1934: up to 150 cards a minute, printing up to 100 lines a minute on 88 typebars (43 alphamerical, 45 numerical), with 16 counters of 2, 4, 6 and 8 positions (80 in all). It rented for $290 a month in 1955, and one was still running a company’s accounts in Texas in 2010.',
    '**Programming was wiring.** What the machine added, compared and printed was set by the wires on its control panel. Once the panel could be lifted out with its wires in place, an office could keep a board for each regular job (the weekly payroll, the monthly statements, the day’s list) and wire new ones away from the machine. IBM’s bulletin *Pointers* passed on wirings customers had worked out.',
  ],
  simplifications: [
    'The control panel has only the hubs this Bench uses, laid out after the 402’s and named as IBM named them (SECOND READING, THIRD READING, COMPARING ENTRY and EXIT, PROGRAM START, PROGRAM, FINAL TOTAL, CARD CYCLES, ALL CYCLES, LIST, COUNTER ENTRY, COUNTER EXIT, COUNTER CONTROL PLUS, TOTAL, ALPHAMERICAL and NUMERICAL PRINT ENTRY). The real panel has many more (selectors, the digit emitter, minus and credit balance, zero print control, the carriage, the summary punch, the first reading station), and its hub spacing and size here are the Bench’s.',
    'A hub takes any number of wires here; on a real panel each hub took one wire tip, and an impulse went to several places through split wires and common hubs.',
    'On the real 402 a letter needs two wires to its typebar: the zone punch from SECOND READING to a ZONE ENTRY hub, a cycle before the digit from THIRD READING (the card is read 9-edge first). Here one wire from THIRD READING carries the whole character.',
    'Impulses are timed by the punch rows, as on the real machine, but modelled as a set of rows on each wire: a counter wheel starts at the first digit impulse (9-edge first) and stops at 0-time, so a column punched with two digits adds the larger, and two exits wired together mix their holes. The cycle points, the relays that pick up and hold, and the counter’s start magnets and clutches are not drawn.',
    'The first reading station is left out: cards go from the hopper to SECOND READING to THIRD READING. On the first cycle of a run (the first card only at second reading) nothing is emitted, prints or compares.',
    'Zeros to the left of a number’s first significant digit are not printed in a run of numerical typebars, and the total lines are marked * (minor), ** (intermediate), *** (major) and **** (final) automatically; on the 402 both were set by wiring (zero print control, the symbol hubs).',
    'A card cycle takes 400 ms (150 cards a minute) and a cycle that prints 600 ms (100 lines a minute); a total cycle prints and takes 600 ms. Paper spacing, skipping to a new form and the carriage tape are not modelled.',
    'The sorter is an IBM 082 at 650 cards a minute (1949). Its brush, chute blades and the zone switch are modelled; picking up the pockets is one step of 20 seconds (assumed).',
    'The keypunch is not on the bench: your letter is punched by an operator at an assumed 2.5 columns a second (an IBM 026 is the machine of the day), blank columns skipped by the program card. The day’s mail cards come already punched.',
    'The mail room, its town, its nine streets, the distances the carrier walks, the card layout and the day’s mail are the Bench’s own. The operator’s times to carry and load a deck (4 s and 3 s) are assumed.',
    'Cards are punched in the IBM 026 keypunch’s commercial character set (BCD-A): no lower case, and characters it has no key for (! ? : ; and others) are dropped.',
  ],
  sources: [
    'IBM, Functional Wiring Principles (A24-1007-1, 1966): the 402-403’s FIRST, SECOND and THIRD READING; comparing on SECOND and THIRD READING through COMPARING ENTRY, COMPARING EXIT to MINOR PROGRAM START; the four steps read, add, print, total; COUNTER ENTRY units to units, CARD CYCLES to COUNTER CONTROL PLUS, COUNTER EXIT to the print entries, TOTAL from the PROGRAM hubs, ALL CYCLES to LIST; 16 counters (2, 4, 6, 8 positions, A–D); 43 alphamerical and 45 numerical typebars; brushes read 9-edge first; control-panel wires colour-coded by length.',
    'K. Shirriff, “1950’s tax preparation: plugboard programming with an IBM 403 Accounting Machine” (righto.com, 2017): 16 counters, 150 cards a minute (about 400 ms a card), 100 lines a minute, comparing exit to program start, the removable plugboard.',
    'K. Shirriff, “Identifying the ‘Early IBM Computer’ in a Twitter photo: a 405 Accounting Machine” (righto.com, 2017): the 405 of 1934, 150 cards a minute, 16 accumulators, three levels of subtotals.',
    'K. Shirriff, “Inside card sorters: 1920s data processing with punched cards and relays” (righto.com, 2016): one brush on one column, rows met 9 to 0, chute blades and 13 pockets, the reject pocket, units column first, two passes for letters; Type 80 450, Type 82 650, Type 83 1,000 cards a minute.',
    'Wikipedia, “IBM 402”: 1948, 80 to 150 cards a minute, up to 100 lines a minute, 43 alphanumerical and 45 numerical typebars (88 print positions), a removable control panel, one still in use in 2010.',
    'Columbia University Computing History, “The IBM 402 accounting machine”: rental $290 a month in 1955; the panel sets which card columns go to which counters and how the report is printed.',
    'Wikipedia, “Tabulating machine” and “Unit record equipment”: the 405 (1934), the 402 and 403 (1948), counters of 2 to 8 positions coupled for longer numbers.',
    'D. W. Jones, “Punched Cards: A brief illustrated technical history” (University of Iowa): the 80-column card of 1928, 7 3/8 × 3 1/4 in.',
    'ETHW, “Early Punched Card Equipment, 1880–1951”: the plugboard moved to the front of the machine and became removable, so boards could be wired away from the machine; IBM’s customer bulletin “Pointers” shared panel wirings.',
  ],
};
