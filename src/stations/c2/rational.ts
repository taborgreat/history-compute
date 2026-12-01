/** Exact fractions on BigInt, for the Analytical Engine's columns (Lovelace's table works in exact quantities). */

export class Q {
  readonly n: bigint;
  readonly d: bigint;

  constructor(n: bigint | number, d: bigint | number = 1n) {
    let nn = BigInt(n);
    let dd = BigInt(d);
    if (dd === 0n) throw new RangeError('division by zero');
    if (dd < 0n) {
      nn = -nn;
      dd = -dd;
    }
    const g = gcd(nn < 0n ? -nn : nn, dd);
    this.n = g > 1n ? nn / g : nn;
    this.d = g > 1n ? dd / g : dd;
  }

  static readonly ZERO = new Q(0n);
  static readonly ONE = new Q(1n);

  static of(n: number | bigint, d: number | bigint = 1n): Q {
    return new Q(n, d);
  }

  add(o: Q): Q {
    return new Q(this.n * o.d + o.n * this.d, this.d * o.d);
  }
  sub(o: Q): Q {
    return new Q(this.n * o.d - o.n * this.d, this.d * o.d);
  }
  mul(o: Q): Q {
    return new Q(this.n * o.n, this.d * o.d);
  }
  div(o: Q): Q {
    if (o.n === 0n) throw new RangeError('division by zero');
    return new Q(this.n * o.d, this.d * o.n);
  }
  neg(): Q {
    return new Q(-this.n, this.d);
  }
  get isZero(): boolean {
    return this.n === 0n;
  }
  get sign(): number {
    return this.n === 0n ? 0 : this.n < 0n ? -1 : 1;
  }
  eq(o: Q): boolean {
    return this.n === o.n && this.d === o.d;
  }

  /** '−1/30', '4', '7/18'. */
  toString(): string {
    const s = this.n < 0n ? '−' : '';
    const a = this.n < 0n ? -this.n : this.n;
    return this.d === 1n ? `${s}${a}` : `${s}${a}/${this.d}`;
  }

  /** Decimal to `places` places, truncated, as the engine's columns would hold it: '−0.0333333333'. */
  toDecimal(places = 10): string {
    const neg = this.n < 0n;
    const a = neg ? -this.n : this.n;
    const whole = a / this.d;
    let rem = a % this.d;
    let frac = '';
    for (let i = 0; i < places; i++) {
      rem *= 10n;
      frac += (rem / this.d).toString();
      rem %= this.d;
    }
    const body = places > 0 ? `${whole}.${frac}` : `${whole}`;
    return (neg && (whole !== 0n || /[1-9]/.test(frac)) ? '−' : '') + body;
  }

  toNumber(): number {
    return Number(this.n) / Number(this.d);
  }
}

function gcd(a: bigint, b: bigint): bigint {
  while (b) [a, b] = [b, a % b];
  return a || 1n;
}
