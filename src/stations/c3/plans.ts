/**
 * How the tabulator is set up for a job: what each of the 40 counters counts
 * and which place opens each lid of the sorting box.
 *
 * 1890 (v1, v2): a plan wired at the switchboard's binding posts. The default
 * census plan follows Hollerith's account of the first count (1894): the
 * population by sex and age periods within the divisions native with native
 * parents, native with foreign parents, foreign white and coloured; homes and
 * farms hired, owned free or mortgaged; for the foreign, citizen or alien and
 * whether they speak English; for the coloured, black, mulatto, quadroon,
 * octoroon, Chinese, Japanese and Indian. The age periods here are built from
 * the card's five-year groups, so they are not quite his.
 *
 * 1906 (v3): the same jobs as wires on the removable panel.
 */
import { ControlPanel } from '../../parts/plugboard';
import { CENSUS, CITIES, question, type Job, type Pos } from './card';
import { COMPARTMENTS, COUNTERS, counterHub, HOLLERITH_PANEL, holeHub, lidHub, type CounterRule, type LidRule, type Plan } from './machine';

const pos = (qid: string, code: string): Pos => {
  const a = question('census', qid)?.answers.find((x) => x.code === code);
  if (!a) throw new Error(`no answer ${qid}:${code}`);
  return a.pos;
};
const ageGroups = (from: number, to: number): Pos[] => question('census', 'age')!.answers.slice(from / 5, Math.floor(to / 5) + 1).map((a) => a.pos);

/** The first count, after Hollerith (1894), on 40 counters. */
export function censusCounters(): CounterRule[] {
  const one = (label: string, qid: string, code: string): CounterRule => ({ label, all: [pos(qid, code)] });
  const sexAge = (sex: 'M' | 'F', from: number, to: number, text: string): CounterRule => {
    const g = ageGroups(from, to);
    return g.length === 1 ? { label: `${sex === 'M' ? 'Male' : 'Female'}, ${text}`, all: [pos('sex', sex), g[0]] } : { label: `${sex === 'M' ? 'Male' : 'Female'}, ${text}`, all: [pos('sex', sex)], any: g };
  };
  return [
    one('Male', 'sex', 'M'),
    one('Female', 'sex', 'F'),
    one('White', 'race', 'W'),
    one('Black', 'race', 'B'),
    one('Mulatto', 'race', 'Mu'),
    one('Quadroon', 'race', 'Qd'),
    one('Octoroon', 'race', 'Oc'),
    one('Chinese', 'race', 'Ch'),
    one('Japanese', 'race', 'Jp'),
    one('Indian', 'race', 'In'),
    { label: 'Native, native parents', all: [pos('born', 'US'), pos('father', 'US'), pos('mother', 'US')] },
    { label: 'Native, foreign father', all: [pos('born', 'US'), pos('father', 'Fn')] },
    { label: 'Foreign-born white', all: [pos('born', 'Fn'), pos('race', 'W')] },
    one('Single', 'conjugal', 'Sg'),
    one('Married', 'conjugal', 'Mr'),
    one('Widowed', 'conjugal', 'Wd'),
    one('Divorced', 'conjugal', 'Dv'),
    sexAge('M', 0, 4, 'under 5'),
    sexAge('F', 0, 4, 'under 5'),
    sexAge('M', 5, 9, '5–9'),
    sexAge('F', 5, 9, '5–9'),
    sexAge('M', 10, 19, '10–19'),
    sexAge('F', 10, 19, '10–19'),
    sexAge('M', 20, 44, '20–44'),
    sexAge('F', 20, 44, '20–44'),
    sexAge('M', 45, 99, '45 and over'),
    sexAge('F', 45, 99, '45 and over'),
    one('Alien', 'citizen', 'Al'),
    one('First papers', 'citizen', 'Pa'),
    one('Naturalized', 'citizen', 'Na'),
    one('Foreign-born, speaks English', 'english', 'En'),
    one('Foreign-born, no English', 'english', 'No'),
    one('Home hired', 'tenure', 'Hh'),
    one('Home owned free', 'tenure', 'Hf'),
    one('Home owned, mortgaged', 'tenure', 'Hm'),
    one('Farm hired', 'tenure', 'Fh'),
    one('Farm owned free', 'tenure', 'Ff'),
    one('Farm owned, mortgaged', 'tenure', 'Fm'),
    one('Reads and writes', 'literacy', 'RW'),
    one('Cannot read or write', 'literacy', 'Il'),
  ];
}

/** One counter for each city. */
export function telegramCounters(): CounterRule[] {
  return CITIES.map((c) => ({ label: c.name, all: [c.pos] }));
}

/** The lids for sorting by a question: compartment k opens for the question's answer k. */
export function lidsFor(job: Job, qid: string | null): (LidRule | null)[] {
  const lids: (LidRule | null)[] = Array.from({ length: COMPARTMENTS }, () => null);
  const q = qid ? question(job, qid) : undefined;
  q?.answers.slice(0, COMPARTMENTS).forEach((a, k) => (lids[k] = { label: a.label, pos: a.pos }));
  return lids;
}

/** Which question the lids sort by (null if they are not wired for one). */
export function sortedBy(job: Job, lids: (LidRule | null)[]): string | null {
  const qs = job === 'census' ? CENSUS : [question('telegrams', 'city')!];
  for (const q of qs) {
    const want = lidsFor(job, q.id);
    if (want.every((w, k) => (w === null ? lids[k] === null : !!lids[k] && lids[k]!.pos[0] === w.pos[0] && lids[k]!.pos[1] === w.pos[1]))) return q.id;
  }
  return null;
}

export function plan(job: Job, sortBy: string | null): Plan {
  const counters: (CounterRule | null)[] = Array.from({ length: COUNTERS }, () => null);
  (job === 'census' ? censusCounters() : telegramCounters()).slice(0, COUNTERS).forEach((r, i) => (counters[i] = r));
  return { name: job === 'census' ? 'The census: the first count' : 'Telegrams by city', counters, lids: lidsFor(job, sortBy) };
}

// --- the 1906 wiring panel ----------------------------------------------------------------------------------

/** A census board: one counter per answer for sex, race, conjugal condition, the twenty age groups, birthplace and literacy; lids sort by the age group. */
export function censusPanel(): ControlPanel {
  const p = new ControlPanel(HOLLERITH_PANEL, 'Census: counts by single answers', 'Sex, race, conjugal condition, the twenty age groups, born here or abroad, literacy; the lids sort by age group.');
  const list: Pos[] = [
    pos('sex', 'M'),
    pos('sex', 'F'),
    ...question('census', 'race')!.answers.map((a) => a.pos),
    ...question('census', 'conjugal')!.answers.map((a) => a.pos),
    ...question('census', 'age')!.answers.map((a) => a.pos),
    pos('born', 'US'),
    pos('born', 'Fn'),
    pos('literacy', 'RW'),
    pos('literacy', 'R'),
  ];
  list.slice(0, COUNTERS).forEach((pp, i) => p.connect(holeHub(pp), counterHub(i)));
  question('census', 'age')!.answers.forEach((a, k) => p.connect(holeHub(a.pos), lidHub(k)));
  p.laid = 0;
  return p;
}

/** The telegram board: a counter and a lid for each city. */
export function telegramPanel(): ControlPanel {
  const p = new ControlPanel(HOLLERITH_PANEL, 'Telegrams by city', 'A counter and a lid for each city.');
  CITIES.forEach((c, i) => {
    p.connect(holeHub(c.pos), counterHub(i));
    p.connect(holeHub(c.pos), lidHub(i));
  });
  p.laid = 0;
  return p;
}
