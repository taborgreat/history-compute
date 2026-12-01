/**
 * C3's cards: the 1890 census card, and what its places mean.
 *
 * Hollerith (1894): "In the United States Census we used cards of 3 1/4 inches
 * by 6 5/8 inches, the surface of which was divided into 288 imaginary spaces
 * 1/4 inch square. To each of these spaces some particular value or meaning is
 * assigned; a hole in one place meaning a white person, in another a black.
 * Here a hole means a certain age-group, there it gives the exact year in that
 * group. A combination of two holes in another part of the card indicates the
 * occupation." The enumeration district was gang-punched, the same for every
 * card of a district.
 *
 * The questions here are the 1890 schedule's (and the categories of the
 * first tabulation); WHERE each answer sits on the card is the Bench's own
 * layout, one question to a column. The real 1890 layout is not in the
 * sources used. The telegram job uses the same card stock with the
 * destination city in column 21.
 */
import { hollerithFormat, type CardFormat } from '../../parts/punched-card';

/**
 * The 1890 census card: the punched-card part's Hollerith card, 12 × 24 places of 1/4 in
 * (centred) on a 3 1/4 × 6 5/8 in card, round holes (their 3/16 in diameter assumed).
 */
export const CENSUS_CARD: CardFormat = hollerithFormat({ name: 'Census card, 1890 (288 places)' });

/** A place on the card: [row, col], from the top-left, 0-based. */
export type Pos = readonly [number, number];

export interface Answer {
  /** Short code, as on the punch's keyboard: 'M', 'Mu', '25'. */
  code: string;
  label: string;
  pos: Pos;
}

export interface Question {
  id: string;
  label: string;
  /** Who is asked (for the Code lens): 'every person', 'foreign-born men 21 and over'. */
  who: string;
  answers: Answer[];
}

const col = (c: number, codes: [string, string][], row0 = 0): Answer[] => codes.map(([code, label], i) => ({ code, label, pos: [row0 + i, c] as Pos }));

export const AGE_GROUPS = Array.from({ length: 20 }, (_, g) => (g === 19 ? '95+' : `${g * 5}–${g * 5 + 4}`));

/** The census questions, one column each (two for the age group and the occupation). */
export const CENSUS: Question[] = [
  { id: 'district', label: 'Enumeration district', who: 'every card of a district (gang-punched)', answers: col(0, Array.from({ length: 12 }, (_, i) => [`D${i + 1}`, `District ${i + 1}`])) },
  { id: 'sex', label: 'Sex', who: 'every person', answers: col(1, [['M', 'Male'], ['F', 'Female']]) },
  {
    id: 'race',
    label: 'Colour or race',
    who: 'every person',
    answers: col(2, [
      ['W', 'White'],
      ['B', 'Black'],
      ['Mu', 'Mulatto'],
      ['Qd', 'Quadroon'],
      ['Oc', 'Octoroon'],
      ['Ch', 'Chinese'],
      ['Jp', 'Japanese'],
      ['In', 'Indian'],
    ]),
  },
  { id: 'relation', label: 'Relation to head of family', who: 'every person', answers: col(3, [['Hd', 'Head'], ['Wf', 'Wife'], ['Mb', 'Member of the family'], ['O', 'Other (boarder, servant …)']]) },
  {
    id: 'age',
    label: 'Age group',
    who: 'every person',
    answers: AGE_GROUPS.map((g, i) => ({ code: g.replace('–', '-'), label: `Age ${g}`, pos: [i % 10, 4 + Math.floor(i / 10)] as Pos })),
  },
  { id: 'year', label: 'Year within the age group', who: 'every person', answers: col(6, [['+0', 'First year of the group'], ['+1', 'Second'], ['+2', 'Third'], ['+3', 'Fourth'], ['+4', 'Fifth']]) },
  { id: 'conjugal', label: 'Conjugal condition', who: 'every person', answers: col(7, [['Sg', 'Single'], ['Mr', 'Married'], ['Wd', 'Widowed'], ['Dv', 'Divorced']]) },
  { id: 'born', label: 'Born', who: 'every person', answers: col(8, [['US', 'In the United States'], ['Fn', 'Abroad']]) },
  { id: 'father', label: 'Father born', who: 'every person', answers: col(9, [['US', 'In the United States'], ['Fn', 'Abroad']]) },
  { id: 'mother', label: 'Mother born', who: 'every person', answers: col(10, [['US', 'In the United States'], ['Fn', 'Abroad']]) },
  { id: 'citizen', label: 'Naturalized?', who: 'foreign-born men 21 and over', answers: col(11, [['Al', 'Alien'], ['Pa', 'First papers'], ['Na', 'Naturalized']]) },
  { id: 'english', label: 'Speaks English?', who: 'the foreign-born, 10 and over', answers: col(12, [['En', 'Speaks English'], ['No', 'Does not']]) },
  { id: 'literacy', label: 'Can read and write?', who: 'persons 10 and over', answers: col(13, [['RW', 'Reads and writes'], ['R', 'Reads only'], ['Il', 'Neither']]) },
  {
    id: 'tenure',
    label: 'Home or farm: hired or owned',
    who: 'heads of families',
    answers: col(14, [
      ['Hh', 'Home, hired'],
      ['Hf', 'Home, owned free'],
      ['Hm', 'Home, owned mortgaged'],
      ['Fh', 'Farm, hired'],
      ['Ff', 'Farm, owned free'],
      ['Fm', 'Farm, owned mortgaged'],
    ]),
  },
  {
    id: 'class',
    label: 'Occupation: class',
    who: 'persons 10 and over (first of two holes)',
    answers: col(15, [
      ['Ag', 'Agriculture, fisheries and mining'],
      ['Pr', 'Professional service'],
      ['Ds', 'Domestic and personal service'],
      ['Tr', 'Trade and transportation'],
      ['Mf', 'Manufacturing and mechanical industries'],
      ['Ng', 'Not gainfully employed'],
    ]),
  },
  { id: 'occupation', label: 'Occupation: within the class', who: 'the second of the two holes', answers: col(16, [['1', 'First'], ['2', 'Second'], ['3', 'Third'], ['4', 'Fourth'], ['5', 'Fifth']]) },
];

/** The occupations: a class hole and a second hole (row in column 17). */
export const OCCUPATIONS: { cls: string; n: number; name: string }[] = [
  { cls: 'Ag', n: 1, name: 'Farmer' },
  { cls: 'Ag', n: 2, name: 'Farm laborer' },
  { cls: 'Ag', n: 3, name: 'Miner' },
  { cls: 'Pr', n: 1, name: 'Teacher' },
  { cls: 'Pr', n: 2, name: 'Physician' },
  { cls: 'Pr', n: 3, name: 'Clergyman' },
  { cls: 'Ds', n: 1, name: 'Servant' },
  { cls: 'Ds', n: 2, name: 'Laborer' },
  { cls: 'Tr', n: 1, name: 'Clerk' },
  { cls: 'Tr', n: 2, name: 'Merchant' },
  { cls: 'Tr', n: 3, name: 'Railroad employee' },
  { cls: 'Mf', n: 1, name: 'Carpenter' },
  { cls: 'Mf', n: 2, name: 'Blacksmith' },
  { cls: 'Mf', n: 3, name: 'Dressmaker' },
  { cls: 'Mf', n: 4, name: 'Mill hand' },
  { cls: 'Ng', n: 1, name: 'At school' },
  { cls: 'Ng', n: 2, name: 'At home' },
];

/** The telegram job: one hole for the city the telegram goes to (column 21). */
export interface City {
  name: string;
  /** Rail distance from Washington, km (rounded, approximate). */
  km: number;
  /** The mail train it goes by (hours of the day; the Bench's own timetable). */
  train: number;
  pos: Pos;
}

export const CITY_COL = 20;
export const CITIES: City[] = [
  { name: 'Baltimore', km: 64, train: 17.0 },
  { name: 'Philadelphia', km: 217, train: 17.25 },
  { name: 'New York', km: 365, train: 17.25 },
  { name: 'Boston', km: 730, train: 17.25 },
  { name: 'Richmond', km: 187, train: 17.5 },
  { name: 'Pittsburgh', km: 530, train: 17.75 },
  { name: 'Cincinnati', km: 830, train: 17.75 },
  { name: 'Chicago', km: 1270, train: 17.75 },
].map((c, i) => ({ ...c, pos: [i, CITY_COL] as Pos }));

export const TELEGRAM: Question[] = [
  {
    id: 'city',
    label: 'Destination',
    who: 'every telegram',
    answers: CITIES.map((c) => ({ code: c.name.slice(0, 3), label: c.name, pos: c.pos })),
  },
];

export type Job = 'census' | 'telegrams';
export const QUESTIONS: Record<Job, Question[]> = { census: CENSUS, telegrams: TELEGRAM };

export function question(job: Job, id: string): Question | undefined {
  return QUESTIONS[job].find((q) => q.id === id);
}

/** Every answer of a job by its place, for labelling holes. */
export function answerAt(job: Job, pos: Pos): { q: Question; a: Answer } | null {
  for (const q of QUESTIONS[job]) for (const a of q.answers) if (a.pos[0] === pos[0] && a.pos[1] === pos[1]) return { q, a };
  return null;
}

export const posKey = (p: Pos): string => `${p[0]},${p[1]}`;
