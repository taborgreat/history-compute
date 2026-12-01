/**
 * A census of generated people, each turned into the holes of a census card.
 * The population is random (seeded by sim.rng, so the same every run); its
 * proportions are rough and the Bench's own, not the 1890 census's.
 */
import type { Rng } from '../../core/rng';
import { CENSUS, OCCUPATIONS, question, type Pos } from './card';

export interface Person {
  n: number;
  district: number;
  sex: 'M' | 'F';
  race: string;
  relation: string;
  age: number;
  conjugal: string;
  born: 'US' | 'Fn';
  father: 'US' | 'Fn';
  mother: 'US' | 'Fn';
  citizen: string | null;
  english: string | null;
  literacy: string | null;
  tenure: string | null;
  /** 'Ag 1' (class and number) or null under 10. */
  occupation: string | null;
}

const RACES: [string, number][] = [
  ['W', 0.86],
  ['B', 0.09],
  ['Mu', 0.03],
  ['Qd', 0.005],
  ['Oc', 0.003],
  ['Ch', 0.004],
  ['Jp', 0.001],
  ['In', 0.007],
];

function weighted<T>(rng: Rng, list: [T, number][]): T {
  const total = list.reduce((s, [, w]) => s + w, 0);
  let u = rng.next() * total;
  for (const [v, w] of list) {
    if (u < w) return v;
    u -= w;
  }
  return list[list.length - 1][0];
}

/** One person, with answers that hang together (a child is single, the questions only asked of some are left blank for the rest). */
export function makePerson(rng: Rng, n: number, district: number): Person {
  const sex = rng.chance(0.51) ? 'M' : 'F';
  const race = weighted(rng, RACES);
  // ages: more young people than old (an 1890-shaped pyramid, roughly)
  const age = Math.min(99, Math.floor(-Math.log(1 - rng.next() * 0.985) * 24));
  const born: 'US' | 'Fn' = rng.chance(0.15) ? 'Fn' : 'US';
  const father: 'US' | 'Fn' = born === 'Fn' ? (rng.chance(0.95) ? 'Fn' : 'US') : rng.chance(0.22) ? 'Fn' : 'US';
  const mother: 'US' | 'Fn' = father === 'Fn' ? (rng.chance(0.85) ? 'Fn' : 'US') : rng.chance(0.05) ? 'Fn' : 'US';
  const conjugal = age < 15 ? 'Sg' : age < 20 ? (rng.chance(0.9) ? 'Sg' : 'Mr') : weighted(rng, age > 60 ? [['Mr', 0.55], ['Wd', 0.38], ['Sg', 0.06], ['Dv', 0.01]] : [['Mr', 0.6], ['Sg', 0.33], ['Wd', 0.06], ['Dv', 0.01]]);
  const relation = age < 18 ? (rng.chance(0.9) ? 'Mb' : 'O') : conjugal === 'Mr' ? (sex === 'M' ? 'Hd' : 'Wf') : rng.chance(0.4) ? 'Hd' : rng.chance(0.5) ? 'Mb' : 'O';
  const citizen = born === 'Fn' && sex === 'M' && age >= 21 ? weighted(rng, [['Na', 0.6], ['Pa', 0.15], ['Al', 0.25]]) : null;
  const english = born === 'Fn' && age >= 10 ? (rng.chance(0.8) ? 'En' : 'No') : null;
  const literacy = age >= 10 ? weighted(rng, [['RW', 0.86], ['R', 0.03], ['Il', 0.11]]) : null;
  const tenure = relation === 'Hd' ? weighted(rng, [['Hh', 0.37], ['Hf', 0.2], ['Hm', 0.08], ['Fh', 0.12], ['Ff', 0.17], ['Fm', 0.06]]) : null;
  let occupation: string | null = null;
  if (age >= 10) {
    if (age < 16 || (sex === 'F' && rng.chance(0.75))) occupation = age < 16 && rng.chance(0.7) ? 'Ng 1' : 'Ng 2';
    else {
      const o = rng.pick(OCCUPATIONS.filter((x) => x.cls !== 'Ng' && (sex === 'M' ? x.name !== 'Dressmaker' : true)));
      occupation = `${o.cls} ${o.n}`;
    }
  }
  return { n, district, sex, race, relation, age, conjugal, born, father, mother, citizen, english, literacy, tenure, occupation };
}

/** `count` people in districts of about `perDistrict`. */
export function makeCensus(rng: Rng, count: number, perDistrict = 50): Person[] {
  return Array.from({ length: count }, (_, i) => makePerson(rng, i + 1, Math.min(12, 1 + Math.floor(i / perDistrict))));
}

const at = (qid: string, code: string): Pos | null => question('census', qid)?.answers.find((a) => a.code === code)?.pos ?? null;

/** The places a person's card is punched in. */
export function holesFor(p: Person): Pos[] {
  const out: (Pos | null)[] = [];
  out.push(question('census', 'district')!.answers[p.district - 1].pos);
  out.push(at('sex', p.sex), at('race', p.race), at('relation', p.relation));
  const g = Math.min(19, Math.floor(p.age / 5));
  out.push(question('census', 'age')!.answers[g].pos);
  out.push(question('census', 'year')!.answers[g === 19 ? Math.min(4, p.age - 95) : p.age % 5].pos);
  out.push(at('conjugal', p.conjugal), at('born', p.born), at('father', p.father), at('mother', p.mother));
  if (p.citizen) out.push(at('citizen', p.citizen));
  if (p.english) out.push(at('english', p.english));
  if (p.literacy) out.push(at('literacy', p.literacy));
  if (p.tenure) out.push(at('tenure', p.tenure));
  if (p.occupation) {
    const [cls, n] = p.occupation.split(' ');
    out.push(at('class', cls), at('occupation', n));
  }
  return out.filter((x): x is Pos => x !== null);
}

/** The person's answer to a question as its code, or null when the question was not asked of them. */
export function answerCode(p: Person, qid: string): string | null {
  switch (qid) {
    case 'district':
      return `D${p.district}`;
    case 'age':
      return CENSUS.find((q) => q.id === 'age')!.answers[Math.min(19, Math.floor(p.age / 5))].code;
    case 'year':
      return `+${p.age >= 95 ? Math.min(4, p.age - 95) : p.age % 5}`;
    case 'class':
      return p.occupation?.split(' ')[0] ?? null;
    case 'occupation':
      return p.occupation?.split(' ')[1] ?? null;
    default: {
      const v = (p as unknown as Record<string, unknown>)[qid];
      return typeof v === 'string' ? v : null;
    }
  }
}
