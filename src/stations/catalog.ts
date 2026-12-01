/**
 * The catalog of every station: metadata from the spec (titles, five things,
 * versions, missions, leads-to), plus the few things the spec can't give
 * (a number year for the Map, short names). Owned by the lead.
 *
 * Station MODULES (the working machines) are found separately by
 * src/stations/load.ts: any folder src/stations/<id>/index.ts.
 */
import { branches, learnOrder, readingLinks, specStations } from '../spec/data';
import type { SpecStation } from '../spec/parse';

/** A year to place each station on the Map (negative = BCE). */
export const MAP_YEAR: Record<string, number> = {
  m1: -40000, m2: -3200, m3: -1050, m4: 725, m5: 820, m6: 1450, m7: 1614, m8: 1642,
  a1: 1794, a2: 1837, a3: 1867, a3b: 1874, a4: 1874, a5: 1910, a6: 1963, a7: 1963,
  b1: 1876, b2: 1878, b3: 1891, b4: 1938,
  c1: 1804, c2: 1822, c3: 1890, c4: 1920,
  d1: 1847, d1b: 1936, d2: 1937, d3: 1937, d4: 1941, d5: 1918, d6: 1943, d7: 1945,
  e1: 1948, e2: 1949, e3: 1947, e4: 1951,
  f1: 1955, f2: 1949, f3: 1957, f4: 1964,
  g1: 1951, g2: 1962, g3: 1961, g4: 1965, g5: 1969, g6: 1972,
  h1: 1962, h2: 1969, h3: 1973, h4: 1974, h5: 1962, h6: 1971, h7: 1983, h8: 1983, h9: 1989,
  i1: 1970, i2: 1963, i3: 1968, i4: 1973, i5: 1982, i6: 1984,
  j1: 1971, j2: 1971, j3: 1975,
  z: 1986, n: 2026,
};

export const BRANCH_NAMES: Record<string, string> = {
  M: 'Marks by hand',
  A: 'Messages over wire',
  B: 'The telephone and switching',
  C: 'Calculation by rules',
  D: 'Logic and switching',
  E: 'Memory and the stored program',
  F: 'Programming',
  G: 'Interactive computing',
  H: 'Networks',
  I: 'Screens and input',
  J: 'Chips and small machines',
  Z: 'The 1986 lab',
  N: 'Now',
};

export interface StationMeta extends SpecStation {
  /** Map year. */
  year: number;
  /** The Reading's name for it: 'The electric telegraph and Morse code'. */
  name: string;
  /** Position in the Learn order (0 = M1). */
  order: number;
}

const readingName = new Map<string, string>();
for (const l of readingLinks) {
  if (!l.version && !readingName.has(l.station)) readingName.set(l.station, l.text.replace(/^[A-Z]\d*b?\s*·\s*/, ''));
}

export const STATIONS: StationMeta[] = specStations.map((s) => ({
  ...s,
  year: MAP_YEAR[s.id] ?? 1900,
  name: readingName.get(s.id) ?? s.title,
  order: learnOrder.indexOf(s.id),
}));

const byId = new Map(STATIONS.map((s) => [s.id, s]));

export function station(id: string): StationMeta | undefined {
  return byId.get(id) ?? (id.startsWith('_') ? devMeta(id) : undefined);
}

/** Dev benches (folders starting with '_') get a minimal entry; they are not on the Map or in the Reading. */
function devMeta(id: string): StationMeta {
  return {
    id,
    code: id.toUpperCase(),
    branch: '_',
    title: `Dev bench ${id}`,
    when: 'dev',
    whatItIs: 'A bench for checking the harness. Not part of the history.',
    how: [],
    five: { input: 'a key', computing: 'none', medium: 'current', storage: 'none', output: 'a lamp' },
    versions: [],
    message: '',
    mission: { brief: 'Carry the message through all ten steps.', wall: 'This is only the test bench.' },
    onTheBench: '',
    lenses: {},
    build: '',
    doneWhen: [],
    leadsTo: [],
    leadsToText: '',
    tables: [],
    extra: {},
    year: 0,
    name: `Dev bench ${id}`,
    order: -1,
  };
}

export { branches, learnOrder, readingLinks };

/** 'A2 · The electric telegraph and Morse code' */
export function stationLabel(id: string): string {
  const s = byId.get(id);
  return s ? `${s.code} · ${s.name}` : id;
}

/** The version list for a station, with the spec's titles. */
export function versionsOf(id: string) {
  return byId.get(id)?.versions ?? [];
}
