/**
 * Clay tokens: small shaped pieces of clay, one for each unit of a good. In
 * Denise Schmandt-Besserat's reading (Before Writing, 1992; How Writing Came
 * About, 1996) the shapes kept their meanings for thousands of years: a cone
 * or a sphere for a measure of grain, an ovoid with a groove for a jar of oil,
 * a tetrahedron for a unit of labour, a flat disk with an incised cross for a
 * sheep. Counting was one-to-one: ten sheep were ten sheep tokens.
 *
 * That reading is debated. Zimansky (1993) notes that the sheep disk is known
 * from only fifteen examples in her catalogue, that virtually none of the
 * "complex" tokens has been found inside an envelope, and that there is no
 * reason to think a shape meant the same thing everywhere for millennia. The
 * bench uses her reading and says so in the Then lens. Headless.
 */
import type { Unit } from '../../../contracts/thread';
import { numberWord, parseNumber } from '../../../codes/cuneiform';

export type TokenKind = 'sheep' | 'grain' | 'oil' | 'labour';

export interface TokenType {
  kind: TokenKind;
  /** The shape, as described. */
  shape: 'disk-cross' | 'cone' | 'ovoid' | 'tetrahedron';
  /** What one token stands for, as read back: 'sheep', 'measure of grain'. */
  one: string;
  many: string;
  /** Words in a message that name this good. */
  words: string[];
  description: string;
}

export const TOKEN_TYPES: Record<TokenKind, TokenType> = {
  sheep: {
    kind: 'sheep',
    shape: 'disk-cross',
    one: 'sheep',
    many: 'sheep',
    words: ['sheep'],
    description: 'a flat disk with a cross incised on it: one sheep (Schmandt-Besserat; the circle with a cross is the archaic sign UDU, sheep)',
  },
  grain: {
    kind: 'grain',
    shape: 'cone',
    one: 'measure of grain',
    many: 'measures of grain',
    words: ['grain', 'barley', 'corn', 'wheat'],
    description: 'a small cone: one small measure of grain (Schmandt-Besserat)',
  },
  oil: {
    kind: 'oil',
    shape: 'ovoid',
    one: 'jar of oil',
    many: 'jars of oil',
    words: ['oil'],
    description: 'an ovoid with a groove around it: one jar of oil (Schmandt-Besserat)',
  },
  labour: {
    kind: 'labour',
    shape: 'tetrahedron',
    one: "day's work",
    many: "days' work",
    words: ['work', 'labour', 'labor', 'workers'],
    description: 'a tetrahedron: one unit of labour (Schmandt-Besserat)',
  },
};

const KIND_BY_WORD = new Map<string, TokenKind>();
for (const t of Object.values(TOKEN_TYPES)) for (const w of t.words) KIND_BY_WORD.set(w, t.kind);

/** Most tokens of one kind the bench will put in one envelope. */
export const MAX_PER_GOOD = 30;

export interface Counted {
  kind: TokenKind;
  count: number;
  /** The words of the message this count came from. */
  source: string;
}

/**
 * The goods a message counts, the only thing tokens can say: a number followed
 * (within a few words) by a good, or a good on its own (one). Everything else
 * in the message can't be made into tokens.
 */
export function countGoods(text: string): Counted[] {
  const words = text.toLowerCase().match(/[a-z0-9]+(?:-[a-z]+)?/g) ?? [];
  const out: Counted[] = [];
  let pending: { n: number; at: number; word: string } | null = null;
  words.forEach((w, i) => {
    const n = parseNumber(w);
    if (n !== null) {
      pending = { n, at: i, word: w };
      return;
    }
    const kind = KIND_BY_WORD.get(w);
    if (!kind) return;
    const p = pending as { n: number; at: number; word: string } | null;
    const count = p && i - p.at <= 3 ? p.n : 1;
    out.push({ kind, count: Math.max(1, Math.min(MAX_PER_GOOD, count)), source: p && i - p.at <= 3 ? `${p.word} … ${w}` : w });
    pending = null;
  });
  return out;
}

/** One unit per token, in the order they are counted out. */
export function encodeTokens(text: string): Unit[] {
  const units: Unit[] = [];
  for (const c of countGoods(text)) for (let i = 0; i < c.count; i++) units.push({ char: i === 0 ? c.source : '', code: c.kind, kind: 'char' });
  return units;
}

/** Count tokens back into words: 'ten sheep', 'three measures of grain'. */
export function decodeTokens(units: readonly Unit[]): string {
  const groups: { kind: TokenKind; n: number }[] = [];
  for (const u of units) {
    const kind = u.code as TokenKind;
    if (!TOKEN_TYPES[kind]) continue;
    const last = groups[groups.length - 1];
    if (last && last.kind === kind) last.n++;
    else groups.push({ kind, n: 1 });
  }
  return groups.map((g) => readCount(g.kind, g.n)).join(' ');
}

export function readCount(kind: TokenKind, n: number): string {
  const t = TOKEN_TYPES[kind];
  return `${numberWord(n)} ${n === 1 ? t.one : t.many}`;
}

/** A tally of tokens by kind, in the order kinds first appear. */
export function tally(kinds: readonly TokenKind[]): { kind: TokenKind; n: number }[] {
  const out: { kind: TokenKind; n: number }[] = [];
  for (const k of kinds) {
    const e = out.find((x) => x.kind === k);
    if (e) e.n++;
    else out.push({ kind: k, n: 1 });
  }
  return out;
}
