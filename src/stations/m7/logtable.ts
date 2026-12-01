/**
 * A printed table of logarithms, and how a computer used it.
 *
 * The Bench's book is a table of COMMON logarithms (base 10), the kind Henry
 * Briggs began in 1617 and Adriaan Vlacq completed for 1 to 100,000 in 1628:
 * log 1 = 0, log 10 = 1, and log(ab) = log a + log b, so a product is a sum and
 * the decimal point is set by the whole-number part (the characteristic).
 * A seven-figure table gives the mantissa of every five-figure number; the
 * next two figures are found by proportion from the difference D between
 * neighbouring entries (the "proportional parts").
 *
 * Napier's own logarithms of 1614 were different: logarithms of SINES, on a
 * radius of 10,000,000, falling as the number rises (his logarithm of
 * 10,000,000 is 0), and the logarithm of a product is not the sum of the
 * logarithms without a correction. `napierLog` is his definition, for the Code
 * lens and the Then panel; the lookups use Briggs's kind.
 */

export interface LogTableOptions {
  /** Decimal places of the printed mantissas: 7 (the standard working table) or 5 (a pocket table). */
  figures?: 5 | 7;
}

/** Where an entry is printed: page, the row's label (the first figures), the column (the next figure). */
export interface Place {
  page: number;
  /** Row label, e.g. 4738 for N = 47382. */
  row: number;
  col: number;
  /** The first row on that page. */
  firstRow: number;
}

/** Looking up a logarithm, as written on the worksheet. */
export interface LogWork {
  x: number;
  /** The significant figures used (table figures). */
  digits: string;
  characteristic: number;
  /** The tabulated argument (first figures). */
  N: number;
  /** The figures beyond the table, as a fraction (0.15 for '15'). */
  rest: number;
  restDigits: string;
  entry: number;
  next: number;
  /** The tabular difference. */
  D: number;
  /** The proportional part, D × rest, rounded. */
  pp: number;
  /** The mantissa in units of the last figure. */
  mantissa: number;
  /** The whole logarithm in units of the last figure (characteristic × 10^figures + mantissa). */
  units: number;
  place: Place;
  text: string;
}

/** Finding a number from its logarithm. */
export interface AntilogWork {
  units: number;
  characteristic: number;
  mantissa: number;
  N: number;
  entry: number;
  next: number;
  D: number;
  /** The next two figures, by proportion: (mantissa − entry) / D. */
  extra: number;
  digits: string;
  value: number;
  place: Place;
}

export class LogTable {
  readonly figures: number;
  /** Figures of the tabulated argument: 5 in a seven-figure table (10000–99999), 4 in a five-figure one. */
  readonly argDigits: number;
  readonly unit: number;
  readonly rowsPerPage = 50;

  constructor(opts: LogTableOptions = {}) {
    this.figures = opts.figures ?? 7;
    this.argDigits = this.figures === 7 ? 5 : 4;
    this.unit = 10 ** this.figures;
  }

  get lowN(): number {
    return 10 ** (this.argDigits - 1);
  }

  get highN(): number {
    return 10 ** this.argDigits;
  }

  /** Figures a person keeps when looking up or reading back: the table's argument plus two by proportion (7 in a 7-figure table, 6… here argDigits + 2). */
  get sig(): number {
    return this.argDigits + 2;
  }

  /** The printed mantissa of N, in units of the last figure (correctly rounded). N = 10^argDigits gives one whole unit (log 10). */
  entry(N: number): number {
    if (N >= this.highN) return this.unit;
    return Math.round((Math.log10(N) - (this.argDigits - 1)) * this.unit);
  }

  place(N: number): Place {
    const row = Math.floor(N / 10);
    const first = 10 ** (this.argDigits - 2);
    const page = Math.floor((row - first) / this.rowsPerPage) + 1;
    return { page, row, col: N % 10, firstRow: first + (page - 1) * this.rowsPerPage };
  }

  /** Every row on a page: its label and its ten mantissas. */
  pageRows(page: number): { row: number; entries: number[] }[] {
    const first = 10 ** (this.argDigits - 2) + (page - 1) * this.rowsPerPage;
    const rows: { row: number; entries: number[] }[] = [];
    for (let r = first; r < first + this.rowsPerPage && r < 10 ** (this.argDigits - 1); r++) rows.push({ row: r, entries: Array.from({ length: 10 }, (_, c) => this.entry(r * 10 + c)) });
    return rows;
  }

  get pages(): number {
    return Math.ceil((10 ** (this.argDigits - 1) - 10 ** (this.argDigits - 2)) / this.rowsPerPage);
  }

  /** The figures of x a computer works with, and its characteristic. */
  sigDigits(x: number): { digits: number; characteristic: number } {
    if (!(x > 0)) throw new Error('logarithms are of positive numbers');
    let e = Math.floor(Math.log10(x));
    let d = Math.round((x / 10 ** e) * 10 ** (this.sig - 1));
    if (d >= 10 ** this.sig) {
      e += 1;
      d = Math.round(d / 10);
    }
    if (d < 10 ** (this.sig - 1)) {
      e -= 1;
      d *= 10;
    }
    return { digits: d, characteristic: e };
  }

  /** Look up log x: the entry for its first figures, plus the proportional part for the next two. */
  log(x: number): LogWork {
    const { digits, characteristic } = this.sigDigits(x);
    const N = Math.floor(digits / 100);
    const restN = digits % 100;
    const rest = restN / 100;
    const entry = this.entry(N);
    const next = this.entry(N + 1);
    const D = next - entry;
    const pp = Math.round(D * rest);
    const mantissa = entry + pp;
    const units = characteristic * this.unit + mantissa;
    return {
      x,
      digits: String(digits),
      characteristic,
      N,
      rest,
      restDigits: String(restN).padStart(2, '0'),
      entry,
      next,
      D,
      pp,
      mantissa,
      units,
      place: this.place(N),
      text: this.logText(units),
    };
  }

  /** Find the number whose logarithm is `units` (characteristic × 10^figures + mantissa). */
  antilog(units: number): AntilogWork {
    const characteristic = Math.floor(units / this.unit);
    const mantissa = units - characteristic * this.unit;
    // the largest tabulated N whose entry does not exceed the mantissa
    let lo = this.lowN;
    let hi = this.highN - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (this.entry(mid) <= mantissa) lo = mid;
      else hi = mid - 1;
    }
    let N = lo;
    let entry = this.entry(N);
    let next = this.entry(N + 1);
    const D = next - entry;
    let extra = Math.round(((mantissa - entry) / D) * 100);
    if (extra >= 100) {
      N += 1;
      extra = 0;
      entry = next;
      next = this.entry(N + 1);
    }
    let digits = N * 100 + extra;
    let c = characteristic;
    if (digits >= 10 ** this.sig) {
      digits = Math.round(digits / 10);
      c += 1;
    }
    const value = digits * 10 ** (c - (this.sig - 1));
    return { units, characteristic: c, mantissa, N, entry, next, D, extra, digits: String(digits), value: roundTo(value, this.sig), place: this.place(N) };
  }

  /** A logarithm as written: '3.6756239', or with a bar for a negative characteristic ('2̄.3010300'). */
  logText(units: number): string {
    const c = Math.floor(units / this.unit);
    const m = String(units - c * this.unit).padStart(this.figures, '0');
    return c < 0 ? `${String(-c)}̄.${m}` : `${c}.${m}`;
  }

  /** Multiply two numbers by the table: the whole worksheet. */
  multiply(a: number, b: number): { la: LogWork; lb: LogWork; sum: number; anti: AntilogWork; product: number } {
    const la = this.log(a);
    const lb = this.log(b);
    const sum = la.units + lb.units;
    const anti = this.antilog(sum);
    return { la, lb, sum, anti, product: anti.value };
  }

  /**
   * How close a product by this table comes to the true one, as a fraction: three
   * roundings of half a unit in the last figure of a logarithm (two lookups, one
   * interpolation each) and the result kept to its figures.
   */
  productTolerance(): number {
    return Math.LN10 * 2.5 * 10 ** -this.figures + 0.5 * 10 ** -(this.sig - 1);
  }
}

function roundTo(v: number, sig: number): number {
  if (v === 0) return 0;
  return Number(v.toPrecision(sig));
}

/** Napier's logarithm (1614), by his definition: 10^7 × ln(10^7 / x). Of 10,000,000 it is 0; it grows as x shrinks. */
export function napierLog(x: number): number {
  return 1e7 * Math.log(1e7 / x);
}

/** sin of an angle in degrees and minutes, on Napier's radius of 10,000,000. */
export function napierSine(deg: number, min = 0): number {
  return 1e7 * Math.sin(((deg + min / 60) * Math.PI) / 180);
}
