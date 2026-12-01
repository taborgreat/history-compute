/**
 * The computus: the date of Easter in the Julian calendar by the Alexandrian
 * rules, as Dionysius Exiguus tabled them (525) and Bede set them out in The
 * Reckoning of Time (725). Pure functions, no state.
 *
 *  1. The year of the 19-year cycle (the golden number): add one to the year
 *     of the Lord, divide by 19; the remainder (19 if none).
 *  2. The epact, the moon's age on 22 March (XI kal. Apr.): divide the year by
 *     19, multiply the remainder by 11, divide by 30; the remainder ("nullae"
 *     when nothing remains). It grows by 11 a year; after the 19th year it
 *     leaps by 12 (the saltus lunae) back to nothing.
 *  3. The concurrent, the weekday of 24 March (IX kal. Apr.), Sunday being 1:
 *     add to the year its fourth part and four, divide by 7; the remainder
 *     (7 if none).
 *  4. The Paschal full moon (luna XIIII, the moon's fourteenth day): from the
 *     epact, between 21 March and 18 April. The 19 dates repeat every cycle,
 *     and computists learned them by a verse ("Nonae Aprilis norunt quinos…").
 *  5. Easter is the Sunday after luna XIIII: luna XV to XXI, 22 March to 25 April.
 *
 * Everything is the ecclesiastical moon of the tables, not the moon in the sky.
 */

export interface DayMonth {
  /** 3 for March, 4 for April, 5 for May. */
  month: number;
  day: number;
}

/** Bede's Paschal terms (luna XIIII) for each year of the 19-year cycle (golden number 1 to 19). */
export const PASCHAL_TERMS: DayMonth[] = [
  { month: 4, day: 5 },
  { month: 3, day: 25 },
  { month: 4, day: 13 },
  { month: 4, day: 2 },
  { month: 3, day: 22 },
  { month: 4, day: 10 },
  { month: 3, day: 30 },
  { month: 4, day: 18 },
  { month: 4, day: 7 },
  { month: 3, day: 27 },
  { month: 4, day: 15 },
  { month: 4, day: 4 },
  { month: 3, day: 24 },
  { month: 4, day: 12 },
  { month: 4, day: 1 },
  { month: 3, day: 21 },
  { month: 4, day: 9 },
  { month: 3, day: 29 },
  { month: 4, day: 17 },
];

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** The year of the 19-year cycle (the golden number), 1–19. */
export function goldenNumber(year: number): number {
  return mod(year + 1, 19) || 19;
}

/** The epact: the moon's age on 22 March, 0 ("nullae") to 29. */
export function epact(year: number): number {
  return mod(11 * mod(year, 19), 30);
}

/** The concurrent: the weekday of 24 March, 1 (Sunday) to 7 (Saturday). */
export function concurrent(year: number): number {
  return mod(year + Math.floor(year / 4) + 4, 7) || 7;
}

/** The indiction, the year of the 15-year tax cycle Bede's tables also give: add three, divide by 15. */
export function indiction(year: number): number {
  return mod(year + 3, 15) || 15;
}

/** Days from 22 March to a date in March or April (negative before it). */
export function daysFrom22March(d: DayMonth): number {
  return d.month === 3 ? d.day - 22 : d.month === 4 ? d.day + 9 : d.day + 39;
}

/** The date that many days after 22 March. */
export function after22March(n: number): DayMonth {
  const dayOfMarch = 22 + n;
  if (dayOfMarch <= 31) return { month: 3, day: dayOfMarch };
  if (dayOfMarch <= 61) return { month: 4, day: dayOfMarch - 31 };
  return { month: 5, day: dayOfMarch - 61 };
}

/** Luna XIIII from the epact: 22 March plus (14 − epact) days, or plus (44 − epact) when the epact passes 15. */
export function paschalTermByEpact(year: number): DayMonth {
  const e = epact(year);
  return after22March(e <= 15 ? 14 - e : 44 - e);
}

/** Luna XIIII read from the table of Paschal terms by the golden number. */
export function paschalTermByTable(year: number): DayMonth {
  return PASCHAL_TERMS[goldenNumber(year) - 1];
}

/** The weekday (1 Sunday … 7 Saturday) of a day in March or April, counting on from 24 March's concurrent. */
export function feria(year: number, d: DayMonth): number {
  const fromThe24th = daysFrom22March(d) - 2;
  return mod(concurrent(year) - 1 + fromThe24th, 7) + 1;
}

export interface EasterResult {
  year: number;
  golden: number;
  epact: number;
  concurrent: number;
  indiction: number;
  /** Luna XIIII, the Paschal full moon. */
  term: DayMonth;
  /** Its weekday, 1 Sunday … 7 Saturday. */
  termFeria: number;
  easter: DayMonth;
  /** The moon's age on Easter Sunday (luna XV to XXI). */
  lunaOnEaster: number;
}

/** Easter by Bede's rules. */
export function easter(year: number): EasterResult {
  const term = paschalTermByEpact(year);
  const f = feria(year, term);
  const toSunday = 8 - f; // a Sunday term waits a week
  const e = after22March(daysFrom22March(term) + toSunday);
  return {
    year,
    golden: goldenNumber(year),
    epact: epact(year),
    concurrent: concurrent(year),
    indiction: indiction(year),
    term,
    termFeria: f,
    easter: e,
    lunaOnEaster: 14 + toSunday,
  };
}

/**
 * An independent check: Meeus's algorithm for the Julian Easter (Astronomical
 * Algorithms, 1991, p. 69). Not how a monk worked it; tests compare the two.
 */
export function meeusJulianEaster(year: number): DayMonth {
  const a = mod(year, 4);
  const b = mod(year, 7);
  const c = mod(year, 19);
  const d = mod(19 * c + 15, 30);
  const e = mod(2 * a + 4 * b - d + 34, 7);
  return { month: Math.floor((d + e + 114) / 31), day: mod(d + e + 114, 31) + 1 };
}

// --- how the dates were written ------------------------------------------------------

const MONTH = ['', 'Ian.', 'Feb.', 'Mart.', 'Apr.', 'Mai.', 'Iun.', 'Iul.', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];
const MONTH_EN = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const LENGTH = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function roman(n: number): string {
  const units = ['', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'VIIII'];
  const tens = ['', 'X', 'XX', 'XXX', 'XXXX'];
  return tens[Math.floor(n / 10)] + units[n % 10];
}

/**
 * A date the Roman way, counting back to the next kalends, nones or ides:
 * 24 March = 'IX kal. Apr.', 5 April = 'Non. Apr.', 4 April = 'pridie non. Apr.'.
 */
export function romanDate(d: DayMonth): string {
  const m = d.month;
  const nones = [3, 5, 7, 10].includes(m) ? 7 : 5;
  const ides = nones + 8;
  if (d.day === 1) return `Kal. ${MONTH[m]}`;
  if (d.day === nones) return `Non. ${MONTH[m]}`;
  if (d.day === ides) return `Id. ${MONTH[m]}`;
  if (d.day < nones) return d.day === nones - 1 ? `pridie non. ${MONTH[m]}` : `${roman(nones - d.day + 1)} non. ${MONTH[m]}`;
  if (d.day < ides) return d.day === ides - 1 ? `pridie id. ${MONTH[m]}` : `${roman(ides - d.day + 1)} id. ${MONTH[m]}`;
  const next = m === 12 ? 1 : m + 1;
  const back = LENGTH[m] - d.day + 2;
  return back === 2 ? `pridie kal. ${MONTH[next]}` : `${roman(back)} kal. ${MONTH[next]}`;
}

/** '24 March' */
export function plainDate(d: DayMonth): string {
  return `${d.day} ${MONTH_EN[d.month]}`;
}

export const FERIA = ['', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// --- the computist's working, step by step ----------------------------------------------

export interface ComputusStep {
  key: 'year' | 'golden' | 'epact' | 'concurrent' | 'term' | 'feria' | 'easter' | 'find' | 'read-term' | 'read-easter';
  label: string;
  /** The rule as Bede gives it. */
  rule: string;
  /** The working, as it would be done on the board or the fingers. */
  working: string;
  /** The result, as it would be written. */
  result: string;
  /** The number to set out on the counting board for this step (null: nothing to set). */
  board: number | null;
  /** How long it takes, µs (assumed). */
  us: number;
}

export type ComputusMethod = 'rule' | 'table';

/** The first year of the 19-year cycle that holds `year` (golden number 1). */
export function cycleStart(year: number): number {
  return year - (goldenNumber(year) - 1);
}

const S = 1e6;

/** The steps of working out Easter for `year`, by the rules or by reading the table. Times are assumed. */
export function computusSteps(year: number, method: ComputusMethod = 'rule'): ComputusStep[] {
  const r = easter(year);
  const termTxt = `${plainDate(r.term)} (${romanDate(r.term)})`;
  const easterTxt = `${plainDate(r.easter)} (${romanDate(r.easter)}), luna ${roman(r.lunaOnEaster)}`;
  if (method === 'table') {
    const start = cycleStart(year);
    return [
      {
        key: 'find',
        label: 'Find the year in the Easter table',
        rule: 'turn to the 19-year cycle that holds it',
        working: `the cycle of ${start}–${start + 18}; ${year} is its year ${r.golden}`,
        result: `row ${r.golden}`,
        board: null,
        us: 60 * S,
      },
      {
        key: 'read-term',
        label: 'Read luna XIIII',
        rule: 'the column of the Paschal terms',
        working: `epact ${r.epact || 'nullae'}, concurrent ${r.concurrent}`,
        result: termTxt,
        board: null,
        us: 15 * S,
      },
      {
        key: 'read-easter',
        label: 'Read Easter Sunday',
        rule: 'the column of the Lord’s day of Easter',
        working: `the Sunday after ${plainDate(r.term)}`,
        result: easterTxt,
        board: null,
        us: 15 * S,
      },
    ];
  }
  const q19 = Math.floor((year + 1) / 19);
  const rem = (year + 1) % 19;
  const yq = Math.floor(year / 19);
  const yr = year % 19;
  const x11 = yr * 11;
  const quarter = Math.floor(year / 4);
  const sum7 = year + quarter + 4;
  const n = daysFrom22March(r.term);
  const from24 = n - 2;
  const toSunday = 8 - r.termFeria;
  return [
    {
      key: 'year',
      label: 'The year of the Lord',
      rule: 'the year asked for',
      working: `${year}`,
      result: `${year}`,
      board: year,
      us: 10 * S,
    },
    {
      key: 'golden',
      label: 'Year of the 19-year cycle',
      rule: 'add one; divide by 19; the remainder (19 if none)',
      working: `${year} + 1 = ${year + 1} = ${q19} × 19 + ${rem}`,
      result: `${r.golden}`,
      board: r.golden,
      us: 60 * S,
    },
    {
      key: 'epact',
      label: 'Epact (the moon’s age on 22 March)',
      rule: 'divide the year by 19; the remainder times 11; divide by 30; the remainder',
      working: `${year} = ${yq} × 19 + ${yr}; ${yr} × 11 = ${x11} = ${Math.floor(x11 / 30)} × 30 + ${r.epact}`,
      result: r.epact ? `${r.epact}` : 'nullae',
      board: r.epact,
      us: 60 * S,
    },
    {
      key: 'concurrent',
      label: 'Concurrent (the weekday of 24 March)',
      rule: 'add its fourth part and four; divide by 7; the remainder (7 if none); 1 is Sunday',
      working: `${year} + ${quarter} + 4 = ${sum7} = ${Math.floor(sum7 / 7)} × 7 + ${sum7 % 7}`,
      result: `${r.concurrent} (${FERIA[r.concurrent]})`,
      board: r.concurrent,
      us: 60 * S,
    },
    {
      key: 'term',
      label: 'Luna XIIII, the Paschal full moon',
      rule: '22 March and (14 − epact) days; if the epact passes 15, (44 − epact) days',
      working: r.epact <= 15 ? `14 − ${r.epact} = ${n} days after 22 March` : `44 − ${r.epact} = ${n} days after 22 March`,
      result: termTxt,
      board: null,
      us: 40 * S,
    },
    {
      key: 'feria',
      label: 'Its weekday',
      rule: 'count on from 24 March, whose weekday is the concurrent; cast out sevens',
      working:
        from24 >= 0
          ? `${FERIA[r.concurrent]} and ${from24} day${from24 === 1 ? '' : 's'}`
          : `${FERIA[r.concurrent]} less ${-from24} day${from24 === -1 ? '' : 's'}`,
      result: `${r.termFeria} (${FERIA[r.termFeria]})`,
      board: null,
      us: 30 * S,
    },
    {
      key: 'easter',
      label: 'Easter Sunday',
      rule: 'the Sunday after luna XIIII (a week on if luna XIIII is a Sunday)',
      working: `${plainDate(r.term)} and ${toSunday} day${toSunday === 1 ? '' : 's'}`,
      result: easterTxt,
      board: null,
      us: 20 * S,
    },
  ];
}

/** The answer as a computist would write it in a letter. */
export function answerText(year: number): string {
  const r = easter(year);
  return `In the year of the Lord ${year} Easter falls on ${plainDate(r.easter)}, the ${romanDate(r.easter)}; the fourteenth moon is on ${plainDate(r.term)}.`;
}
