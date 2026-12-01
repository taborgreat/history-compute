/**
 * F3's deck: the mailing program as it was written on a FORTRAN coding sheet
 * and punched one line to a card, the letter (the shared message) punched
 * into a FORMAT's Hollerith fields, and the three cards of name and address
 * for each of the fifty people.
 *
 * The program is 1957 FORTRAN. The language had no way to read letters into
 * variables (the A field came with FORTRAN IV), but its manual gives the
 * trick it used instead: "If the FORMAT statement is being used with an input
 * statement, the Hollerith text in the FORMAT statement will be replaced with
 * whatever text is read from the corresponding field". So READ 11 reads a
 * name card into FORMAT 11's 30H field, and PRINT 11 prints it back.
 */
import { col80, compileFortran } from '../../systems/cpu/machines/ibm704-fortran';
import { fortranText } from '../../systems/cpu/machines/ibm704-bcd';

/** One FORTRAN card: statement number (columns 1–5), continuation (6), statement (7–72), identification (73–80). */
export function fcard(label: string | number, text: string, cont = ' ', ident = ''): string {
  const l = String(label).padStart(5, ' ').slice(-5);
  return col80(`${l}${cont}${text}`.slice(0, 72).padEnd(72, ' ') + ident.padEnd(8, ' ').slice(0, 8));
}

/** A comment card. */
export function ccard(text: string): string {
  return col80(`C${text}`.slice(0, 72));
}

/** Statement number of the letter's FORMAT. */
export const LETTER_FORMAT = 4;
/** Each person's three cards are read into these FORMATs. */
export const NAME_FORMATS = [11, 12, 13];
/** Characters of the letter on one printed line (the 716 and the off-line printers took 120; a letter reads better at 60). */
export const LETTER_WIDTH = 60;

/** The letter's lines, word-wrapped (folded to what the 026 FORTRAN keypunch can punch). */
export function letterLines(text: string): string[] {
  const words = fortranText(text).split(' ').filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    let word = w;
    while (word.length > LETTER_WIDTH) {
      if (cur) lines.push(cur);
      lines.push(word.slice(0, LETTER_WIDTH));
      word = word.slice(LETTER_WIDTH);
      cur = '';
    }
    if (!cur) cur = word;
    else if (cur.length + 1 + word.length <= LETTER_WIDTH) cur += ' ' + word;
    else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

/**
 * A FORMAT statement for `records` (each printed as one line, after its
 * carriage-control character), split over a card and its continuation
 * cards as a programmer would punch it: the H fields simply run on into
 * column 7 of the next card.
 */
export function formatCards(label: number, records: { cc: string; text: string }[]): string[] {
  const parts = records.map((r) => `${r.text.length + 1}H${r.cc}${r.text}`);
  const body = `FORMAT (${parts.join('/')})`;
  const cards: string[] = [];
  const width = 66;
  for (let i = 0, k = 0; i < body.length; i += width, k++) cards.push(fcard(k === 0 ? label : '', body.slice(i, i + width), k === 0 ? ' ' : String(k % 10)));
  return cards;
}

/** The letter's FORMAT cards for a message: a blank line, the text, the signature. */
export function letterCards(message: string, signature = 'YOUR FRIEND'): string[] {
  const lines = letterLines(message);
  return formatCards(LETTER_FORMAT, [
    ...lines.map((t, i) => ({ cc: i === 0 ? '0' : ' ', text: t })),
    { cc: '0', text: `${' '.repeat(30)}${fortranText(signature)}` },
  ]);
}

/** What the letter's FORMAT says, read back from its cards (the H fields' text, line by line). */
export function letterOf(cards: readonly string[]): string[] {
  const text = cards.map((c) => col80(c).slice(6, 72)).join('');
  const out: string[] = [];
  const re = /(\d+)H/g;
  let m: RegExpExecArray | null;
  let i = text.indexOf('(') + 1;
  while ((m = re.exec(text)) && m.index >= i) {
    const n = Number(m[1]);
    const start = m.index + m[0].length;
    out.push(text.slice(start + 1, start + n));
    re.lastIndex = start + n;
    i = re.lastIndex;
  }
  return out;
}

/**
 * The centre's control cards, in the style of the monitor systems of the
 * time (a '*' in column 1, read by the monitor, not by FORTRAN): who the job
 * is, compile what follows, and run it on the data behind.
 */
export function jobCard(who: string, title: string): string {
  return col80(`* JOB    ${who.padEnd(18).slice(0, 18)}${title}`.slice(0, 72));
}
export const FORTRAN_CARD = col80('* FORTRAN');
export const DATA_CARD = col80('* DATA');
/** Control cards before the program's first card. */
export const CONTROL_BEFORE = 2;

/** Is this a control card (a '*' in column 1)? */
export function isControl(card: string): boolean {
  return col80(card)[0] === '*';
}

/** The program, card by card, around the letter's FORMAT, after its job card and * FORTRAN. */
export function programCards(message: string, people = PEOPLE.length, who = 'A. PROGRAMMER'): string[] {
  const name = () => `FORMAT (1H ,30H${' '.repeat(30)})`;
  return [
    jobCard(who, 'LETTERS TO FIFTY PEOPLE'),
    FORTRAN_CARD,
    ccard('     LETTERS TO FIFTY PEOPLE. EACH ONE HAS THREE CARDS'),
    ccard('     BEHIND THE PROGRAM: NAME, STREET AND TOWN.'),
    fcard('', `DO 20 K = 1, ${people}`),
    fcard('', 'READ 11'),
    fcard('', 'READ 12'),
    fcard('', 'READ 13'),
    fcard('', 'PRINT 2'),
    fcard('', 'PRINT 11'),
    fcard('', 'PRINT 12'),
    fcard('', 'PRINT 13'),
    fcard('', 'PRINT 3'),
    fcard('', 'PRINT 4'),
    fcard('20', 'CONTINUE'),
    fcard('', 'STOP'),
    fcard('2', 'FORMAT (1H1)'),
    fcard('11', name()),
    fcard('12', name()),
    fcard('13', name()),
    fcard('3', 'FORMAT (13H0DEAR FRIEND,)'),
    ...letterCards(message),
    fcard('', 'END'),
  ];
}

/** Where the letter's FORMAT cards are in the program deck (deck indices). */
export function letterCardRange(program: readonly string[]): [number, number] {
  const first = program.findIndex((c) => col80(c).slice(0, 5).trim() === String(LETTER_FORMAT));
  let last = first;
  while (last + 1 < program.length && col80(program[last + 1])[5] !== ' ' && col80(program[last + 1])[0] !== 'C') last++;
  return [first, last];
}

/**
 * The fifty people on the mailing list (the Bench's own: an office's list in
 * about 1960), your friend among them. Each person is three cards: column 1
 * blank (it becomes the carriage control when the card is printed back),
 * the text in columns 2–31.
 */
export const PEOPLE: readonly [string, string, string][] = [
  ['MRS. A. LOVELACE', '12 OCKHAM PARK', 'RIPLEY, SURREY'],
  ['MR. C. BABBAGE', '1 DORSET STREET', 'LONDON W.1'],
  ['DR. G. HOPPER', '88 HARVARD SQUARE', 'CAMBRIDGE, MASS.'],
  ['MR. J. BACKUS', '590 MADISON AVENUE', 'NEW YORK 22, N.Y.'],
  ['MISS I. ZILLER', '590 MADISON AVENUE', 'NEW YORK 22, N.Y.'],
  ['MR. R. NUTT', '400 MAIN STREET', 'EAST HARTFORD, CONN.'],
  ['MR. H. HERRICK', '12 ELM STREET', 'POUGHKEEPSIE, N.Y.'],
  ['MRS. L. MITCHELL', '9 PINE ROAD', 'BOSTON 15, MASS.'],
  ['MR. P. SHERIDAN', '27 OAK LANE', 'WHITE PLAINS, N.Y.'],
  ['DR. H. STERN', '4 RIVER DRIVE', 'PRINCETON, N.J.'],
  ['MR. D. SAYRE', '61 HILL STREET', 'ITHACA, N.Y.'],
  ['MRS. R. GOLDBERG', '15 MAPLE AVENUE', 'BERKELEY 4, CALIF.'],
  ['MR. R. NELSON', '300 LAKE SHORE DRIVE', 'CHICAGO 11, ILL.'],
  ['DR. R. HUGHES', '2 RADIATION LAB ROAD', 'LIVERMORE, CALIF.'],
  ['MR. S. BEST', '18 CHURCH STREET', 'CAMBRIDGE 39, MASS.'],
  ['MRS. M. WILKES', '7 FREE SCHOOL LANE', 'CAMBRIDGE, ENGLAND'],
  ['MR. T. KILBURN', '20 OXFORD ROAD', 'MANCHESTER 13'],
  ['DR. K. MCNULTY', '33 WALNUT STREET', 'PHILADELPHIA 4, PA.'],
  ['MRS. J. BARTIK', '45 CHESTNUT STREET', 'PHILADELPHIA 4, PA.'],
  ['MR. J. ECKERT', '3747 RIDGE AVENUE', 'PHILADELPHIA 29, PA.'],
  ['DR. J. MAUCHLY', '100 SPRUCE STREET', 'AMBLER, PA.'],
  ['MR. H. AIKEN', '11 OXFORD STREET', 'CAMBRIDGE 38, MASS.'],
  ['MRS. B. HOLBERTON', '6 GREEN STREET', 'WASHINGTON 25, D.C.'],
  ['MR. J. FORRESTER', '211 MASS. AVENUE', 'CAMBRIDGE 39, MASS.'],
  ['DR. M. WILKES', '1 CORN EXCHANGE STREET', 'CAMBRIDGE, ENGLAND'],
  ['MR. A. TURING', '20 ADLINGTON ROAD', 'WILMSLOW, CHESHIRE'],
  ['MRS. M. HAMILTON', '75 CAMBRIDGE PARKWAY', 'CAMBRIDGE 42, MASS.'],
  ['MR. F. CORBATO', '545 TECHNOLOGY SQUARE', 'CAMBRIDGE 39, MASS.'],
  ['DR. J. MCCARTHY', '10 LONGFELLOW PARK', 'CAMBRIDGE 38, MASS.'],
  ['MR. K. IVERSON', '19 PROSPECT STREET', 'CAMBRIDGE 39, MASS.'],
  ['MRS. E. SAMMET', '235 BROADWAY', 'BURLINGTON, MASS.'],
  ['MR. G. AMDAHL', '33 POUGHKEEPSIE ROAD', 'POUGHKEEPSIE, N.Y.'],
  ['DR. F. BROOKS', '28 SOUTH ROAD', 'POUGHKEEPSIE, N.Y.'],
  ['MR. G. BLAAUW', '9 CANAL STREET', 'POUGHKEEPSIE, N.Y.'],
  ['MISS L. HOFFMAN', '14 MILL ROAD', 'ENDICOTT, N.Y.'],
  ['MR. W. BUCHHOLZ', '6 DUTCHESS TURNPIKE', 'POUGHKEEPSIE, N.Y.'],
  ['MRS. D. JOHNSON', '1 LANGLEY FIELD', 'HAMPTON, VA.'],
  ['MR. J. VON NEUMANN', '1 EINSTEIN DRIVE', 'PRINCETON, N.J.'],
  ['DR. H. GOLDSTINE', '22 MERCER STREET', 'PRINCETON, N.J.'],
  ['MRS. K. JOHNSON', '4 ARMISTEAD AVENUE', 'HAMPTON, VA.'],
  ['MR. M. STONE', '17 BANK STREET', 'NEW YORK 14, N.Y.'],
  ['DR. W. WARE', '1700 MAIN STREET', 'SANTA MONICA, CALIF.'],
  ['MR. S. CRAY', '1 ST. PAUL AVENUE', 'ST. PAUL 4, MINN.'],
  ['MRS. F. ALLEN', '8 TACONIC ROAD', 'POUGHKEEPSIE, N.Y.'],
  ['MR. B. SQUIRES', '50 TOWER ROAD', 'ITHACA, N.Y.'],
  ['MISS M. KELLER', '1 DOWNING STREET', 'DUBUQUE, IOWA'],
  ['MR. W. NORRIS', '2750 W. 7TH BLVD.', 'ST. PAUL 16, MINN.'],
  ['MRS. N. WIRTH', '24 FOREST ROAD', 'PALO ALTO, CALIF.'],
  ['DR. D. KNUTH', '1 SERRA STREET', 'PASADENA 4, CALIF.'],
  ['YOUR FRIEND', '1 FAR AWAY ROAD', 'ANYTOWN, U.S.A.'],
];

/** The * DATA card and the name and address cards behind it: three for each person, text from column 2. */
export function dataCards(people: readonly [string, string, string][] = PEOPLE, friend?: [string, string, string]): string[] {
  const list = people.map((p, i) => (i === people.length - 1 && friend ? friend : p));
  return [DATA_CARD, ...list.flatMap((p) => p.map((line) => col80(` ${fortranText(line).slice(0, 30)}`)))];
}

/** The whole deck: program, then the data. */
export function mailingDeck(message: string, friend?: [string, string, string]): { program: string[]; data: string[] } {
  return { program: programCards(message), data: dataCards(PEOPLE, friend) };
}

/** A card with one wrong column, as a tired keypunch operator might punch it: READ 12 punched RAED 12. */
export function typo(card: string): string {
  const c = col80(card);
  return c.replace('READ', 'RAED');
}

/** The card the mission's deck gets wrong (the second READ, the 7th card of the deck). */
export const TYPO_CARD = CONTROL_BEFORE + 4;

/** Check the program compiles (its FORTRAN cards, after the control cards). */
export function programOk(program: readonly string[]): boolean {
  return compileFortran(program.filter((c) => !isControl(c))).ok;
}
