/**
 * M8's numbers: the merchant's accounts, the astronomer's question, and
 * Leibniz's binary arithmetic as he set it out in 1703 (pure functions; the
 * person who works them on paper is in binary.ts).
 */

/** A merchant's accounts in whole livres (sols and deniers left off). Made up for the Bench; arranged so two entries carry through several wheels at once. */
export const ACCOUNTS: number[] = [1247, 386, 2905, 74, 1716, 3672, 953, 488, 2559, 765, 1299, 857];
export const ACCOUNTS_TOTAL = ACCOUNTS.reduce((s, x) => s + x, 0);

/** The astronomer's question for the stepped reckoner: how many days are 4,738 years of 365 days? */
export const QUESTION = { a: 4738, b: 365 } as const;

/** Leibniz's own examples, from the memoir of 1703, p. 86 (verified against the printed page). */
export const LEIBNIZ_EXAMPLES = {
  addition: [
    ['110', '111', '1101'],
    ['101', '1011', '10000'],
    ['1110', '10001', '11111'],
  ],
  subtraction: [
    ['1101', '111', '110'],
    ['10000', '1011', '101'],
    ['11111', '10001', '1110'],
  ],
  multiplication: [
    ['11', '11', '1001'],
    ['101', '11', '1111'],
    ['101', '101', '11001'],
  ],
  division: [['1111', '11', '101']],
} as const;

export function toBinary(n: number | bigint): string {
  return BigInt(n).toString(2);
}

export function fromBinary(s: string): bigint {
  let v = 0n;
  for (const ch of s) v = v * 2n + (ch === '1' ? 1n : 0n);
  return v;
}

/** One step of writing a number in binary by halving: n = 2q + r; the remainders, read upward, are the binary digits. */
export interface HalvingStep {
  n: bigint;
  q: bigint;
  r: 0 | 1;
}

export function halving(n: number | bigint): HalvingStep[] {
  let v = BigInt(n);
  const steps: HalvingStep[] = [];
  if (v === 0n) return [{ n: 0n, q: 0n, r: 0 }];
  while (v > 0n) {
    const q = v / 2n;
    steps.push({ n: v, q, r: Number(v % 2n) as 0 | 1 });
    v = q;
  }
  return steps;
}

/** One column of a binary addition, from the right: the same carry rule as decimal, with two digits instead of ten. */
export interface BinaryColumn {
  /** Place, from 0 (the units). The column is worth 2^place. */
  place: number;
  a: 0 | 1;
  b: 0 | 1;
  carryIn: 0 | 1;
  sum: 0 | 1;
  carryOut: 0 | 1;
}

export interface BinarySum {
  a: string;
  b: string;
  columns: BinaryColumn[];
  result: string;
  /** How many carries (Leibniz marked each with a dot). */
  carries: number;
}

/** Add two binary numerals column by column: 1 + 1 makes 10, write 0 and carry 1. */
export function addBinary(a: string, b: string): BinarySum {
  const n = Math.max(a.length, b.length);
  const bit = (s: string, i: number): 0 | 1 => (s[s.length - 1 - i] === '1' ? 1 : 0);
  const columns: BinaryColumn[] = [];
  let carry: 0 | 1 = 0;
  for (let i = 0; i < n || carry; i++) {
    const x = bit(a, i);
    const y = bit(b, i);
    const s = x + y + carry;
    const col: BinaryColumn = { place: i, a: x, b: y, carryIn: carry, sum: (s % 2) as 0 | 1, carryOut: (s >= 2 ? 1 : 0) as 0 | 1 };
    columns.push(col);
    carry = col.carryOut;
  }
  const result = columns
    .map((c) => String(c.sum))
    .reverse()
    .join('')
    .replace(/^0+(?=.)/, '');
  return { a, b, columns, result, carries: columns.filter((c) => c.carryOut).length };
}

/** Decimal column addition, for the comparison (a person adding on paper the ordinary way). */
export function addDecimalColumns(a: number, b: number): { columns: number; carries: number } {
  let carries = 0;
  let carry = 0;
  let columns = 0;
  for (let x = a, y = b; x > 0 || y > 0 || carry; x = Math.floor(x / 10), y = Math.floor(y / 10)) {
    const s = (x % 10) + (y % 10) + carry;
    carry = s >= 10 ? 1 : 0;
    carries += carry;
    columns++;
  }
  return { columns, carries };
}

/** Leibniz's table of numbers, 0 to 32, as printed: binary with small zeros filling the columns. */
export function numberTable(max = 32): { n: number; bits: string }[] {
  const width = toBinary(max).length;
  return Array.from({ length: max + 1 }, (_, n) => ({ n, bits: toBinary(n).padStart(width, '0') }));
}

/** Split text into runs of digits and other characters (for writing numbers in binary inside a letter). */
export function splitNumbers(text: string): { text: string; number: boolean }[] {
  const out: { text: string; number: boolean }[] = [];
  for (const m of text.matchAll(/(\d+)|(\D+)/g)) out.push({ text: m[0], number: !!m[1] });
  return out;
}

/** Group digits in threes for reading ('16921' → '16 921'). */
export function group(n: number | bigint | string, sep = ' '): string {
  const s = String(n);
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}
