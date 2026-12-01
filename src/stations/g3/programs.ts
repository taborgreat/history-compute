/**
 * The users' own programs: small MAD programs kept in their files, run with
 * LOADGO (1965) or LOAD and START (1961). Each really computes its answer;
 * what it costs the machine is counted from its inner loop, in memory cycles
 * (an estimate per program, named below), times the machine's cycle: 2 µs on
 * the 7094, 12 µs on the 709, so the same program takes six times longer in
 * 1961.
 *
 * The sources are written in MAD (the Michigan Algorithm Decoder, the
 * language most CTSS users wrote in), after the forms in the CTSS
 * Programmer's Guide's sample session (1969) and the MAD manual: remarks
 * with R, THROUGH loops, WHENEVER, PRINT COMMENT and PRINT RESULTS.
 */
import { sec, type Time } from '../../core/time';
import { compute, exit, print, type Program } from '../../systems/timeshare';
import type { MachineSpec } from '../../systems/timeshare';

export interface UserProgram {
  /** File name: NAME1 (the BSS file is NAME1 BSS). */
  name: string;
  /** Core image, words. */
  words: number;
  /** What it does, in a line. */
  does: string;
  /** Memory cycles per step of its inner loop (an estimate). */
  cyclesPerStep: number;
  /** Its MAD source, for the Code lens. */
  source: string;
  /** Steps of the inner loop in all (for the Code lens). */
  steps(): number;
  /** Run it on a machine: the output lines and the processor time between them. */
  run(m: MachineSpec, out?: { lines: string[] }): Program;
  /** A long-running job (the heavy user). */
  heavy?: boolean;
}

/** Processor time for `steps` steps of `cycles` memory cycles on machine `m`. */
export function cost(m: MachineSpec, steps: number, cycles: number): Time {
  return steps * cycles * m.cycle;
}

function mad(lines: string[]): string {
  return lines.join('\n');
}

// ---- PRIMES: count the primes below 3,000 by trial division ------------------------------------------------
const PRIME_LIMIT = 3000;
function primes(): { count: number; last: number; divisions: number } {
  let count = 1; // 2
  let last = 2;
  let divisions = 0;
  for (let n = 3; n < PRIME_LIMIT; n += 2) {
    let prime = true;
    for (let d = 3; d * d <= n; d += 2) {
      divisions++;
      if (n % d === 0) {
        prime = false;
        break;
      }
    }
    if (prime) {
      count++;
      last = n;
    }
  }
  return { count, last, divisions: divisions + PRIME_LIMIT / 2 };
}

export const PRIMES: UserProgram = {
  name: 'PRIMES',
  words: 1_850,
  does: 'counts the primes below 3,000 by trial division',
  cyclesPerStep: 24, // load, divide (DVP), store, test the remainder, step the divisor, compare, branch
  source: mad([
    '           R PRIMES - COUNT THE PRIMES BELOW 3000 BY TRIAL DIVISION',
    '           NORMAL MODE IS INTEGER',
    '           COUNT = 1',
    '           THROUGH LOOP, FOR N = 3, 2, N .GE. 3000',
    '           THROUGH TEST, FOR D = 3, 2, D*D .G. N',
    '           WHENEVER N - N/D*D .E. 0, TRANSFER TO LOOP',
    'TEST       CONTINUE',
    '           COUNT = COUNT + 1',
    '           LAST = N',
    'LOOP       CONTINUE',
    "           PRINT COMMENT $PRIMES BELOW 3000$",
    '           PRINT RESULTS COUNT, LAST',
    '           EXECUTE EXIT.',
    '           END OF PROGRAM',
  ]),
  steps: () => primes().divisions,
  *run(m, out) {
    const r = primes();
    yield compute(cost(m, r.divisions, this.cyclesPerStep), 'trial divisions');
    const lines = ['PRIMES BELOW 3000', `COUNT = ${r.count}, LAST = ${r.last}`];
    out?.lines.push(...lines);
    for (const l of lines) yield print(`${l}\n`);
  },
};

// ---- ROOTS: square roots by Newton's method ----------------------------------------------------------------
const ROOTS_N = 2_000;
function roots(): { sum: number; steps: number } {
  let sum = 0;
  let steps = 0;
  for (let k = 1; k <= ROOTS_N; k++) {
    let x = k / 2 + 0.5;
    for (let i = 0; i < 40; i++) {
      const nx = 0.5 * (x + k / x);
      steps++;
      if (Math.abs(nx - x) < 1e-7 * nx) {
        x = nx;
        break;
      }
      x = nx;
    }
    sum += x;
  }
  return { sum, steps };
}

export const ROOTS: UserProgram = {
  name: 'ROOTS',
  words: 2_300,
  does: "adds the square roots of 1 to 2,000, each found by Newton's method",
  cyclesPerStep: 40, // floating divide (FDP), add (FAD), multiply (FMP), subtract, compare, branch
  source: mad([
    "           R ROOTS - SQUARE ROOTS BY NEWTON'S METHOD",
    '           FLOATING POINT X, NX, SUM, K',
    '           INTEGER I',
    '           SUM = 0.',
    '           THROUGH NEXT, FOR I = 1, 1, I .G. 2000',
    '           K = I',
    '           X = K/2. + .5',
    'AGAIN      NX = .5*(X + K/X)',
    '           WHENEVER .ABS.(NX - X) .L. 1.E-7*NX, TRANSFER TO DONE',
    '           X = NX',
    '           TRANSFER TO AGAIN',
    'DONE       SUM = SUM + NX',
    'NEXT       CONTINUE',
    "           PRINT COMMENT $SUM OF ROOTS OF 1 TO 2000$",
    '           PRINT RESULTS SUM',
    '           EXECUTE EXIT.',
    '           END OF PROGRAM',
  ]),
  steps: () => roots().steps,
  *run(m, out) {
    const r = roots();
    yield compute(cost(m, r.steps, this.cyclesPerStep), "Newton's method");
    const lines = ['SUM OF ROOTS OF 1 TO 2000', `SUM = ${madFloat(r.sum)}`];
    out?.lines.push(...lines);
    for (const l of lines) yield print(`${l}\n`);
  },
};

// ---- LEIBNZ: pi from Leibniz's series --------------------------------------------------------------------
const LEIBNIZ_TERMS = 25_000;
export const LEIBNZ: UserProgram = {
  name: 'LEIBNZ',
  words: 1_400,
  does: "sums 25,000 terms of Leibniz's series for pi",
  cyclesPerStep: 32, // float the counter, floating divide (FDP), add (FAD), change the sign, step, compare, branch
  source: mad([
    "           R LEIBNZ - PI FROM LEIBNIZ'S SERIES",
    '           FLOATING POINT S, SIGN, PI',
    '           INTEGER K',
    '           S = 0.',
    '           SIGN = 1.',
    '           THROUGH T, FOR K = 1, 2, K .G. 49999',
    '           S = S + SIGN/K',
    'T          SIGN = -SIGN',
    '           PI = 4.*S',
    "           PRINT COMMENT $PI FROM 25000 TERMS$",
    '           PRINT RESULTS PI',
    '           EXECUTE EXIT.',
    '           END OF PROGRAM',
  ]),
  steps: () => LEIBNIZ_TERMS,
  *run(m, out) {
    let s = 0;
    for (let k = 0; k < LEIBNIZ_TERMS; k++) s += (k % 2 ? -1 : 1) / (2 * k + 1);
    yield compute(cost(m, LEIBNIZ_TERMS, this.cyclesPerStep), "Leibniz's series");
    const lines = ['PI FROM 25000 TERMS', `PI = ${madFloat(4 * s)}`];
    out?.lines.push(...lines);
    for (const l of lines) yield print(`${l}\n`);
  },
};

// ---- SORT: three hundred numbers by exchanges -----------------------------------------------------------------
const SORT_N = 300;
function sorted(): { a: number[]; comparisons: number } {
  const a: number[] = [];
  let x = 12_345;
  for (let i = 0; i < SORT_N; i++) {
    x = (x * 3125) % 99_991;
    a.push(x);
  }
  let comparisons = 0;
  for (let i = SORT_N - 1; i >= 1; i--) {
    for (let j = 0; j < i; j++) {
      comparisons++;
      if (a[j] > a[j + 1]) [a[j], a[j + 1]] = [a[j + 1], a[j]];
    }
  }
  return { a, comparisons };
}

export const SORT: UserProgram = {
  name: 'SORT',
  words: 1_700,
  does: 'sorts 300 numbers by exchanges (a bubble sort)',
  cyclesPerStep: 22, // two loads, compare, branch, and half the time an exchange of three stores
  source: mad([
    '           R SORT - SORT 300 NUMBERS BY EXCHANGES',
    '           NORMAL MODE IS INTEGER',
    '           DIMENSION A(300)',
    '           X = 12345',
    '           THROUGH FILL, FOR I = 1, 1, I .G. 300',
    '           X = X*3125 - X*3125/99991*99991',
    'FILL       A(I) = X',
    '           THROUGH PASS, FOR I = 299, -1, I .L. 1',
    '           THROUGH PASS, FOR J = 1, 1, J .G. I',
    '           WHENEVER A(J) .G. A(J+1)',
    '           T = A(J)',
    '           A(J) = A(J+1)',
    '           A(J+1) = T',
    '           END OF CONDITIONAL',
    'PASS       CONTINUE',
    "           PRINT COMMENT $300 NUMBERS SORTED$",
    '           PRINT RESULTS A(1), A(300)',
    '           EXECUTE EXIT.',
    '           END OF PROGRAM',
  ]),
  steps: () => sorted().comparisons,
  *run(m, out) {
    const r = sorted();
    yield compute(cost(m, r.comparisons, this.cyclesPerStep), 'exchanges');
    const lines = ['300 NUMBERS SORTED', `A(1) = ${r.a[0]}, A(300) = ${r.a[SORT_N - 1]}`];
    out?.lines.push(...lines);
    for (const l of lines) yield print(`${l}\n`);
  },
};

// ---- ORBIT: a long integration (the heavy user) ------------------------------------------------------------
const MU = 398_600.4418; // km^3/s^2
const ORBITS = 20;
const STEP_S = 1;
export const ORBIT: UserProgram = {
  name: 'ORBIT',
  words: 12_000,
  does: 'follows a satellite 300 km up for 20 orbits in one-second steps, printing each orbit',
  cyclesPerStep: 250, // two square roots, a dozen floating multiplies and adds per step
  heavy: true,
  source: mad([
    '           R ORBIT - A SATELLITE 300 KM UP, ONE-SECOND STEPS',
    '           FLOATING POINT X, Y, VX, VY, R, A, T, MU',
    '           INTEGER N, STEP',
    '           MU = 398600.',
    '           X = 6678.',
    '           Y = 0.',
    '           VX = 0.',
    '           VY = SQRT.(MU/X)',
    '           THROUGH ORB, FOR N = 1, 1, N .G. 20',
    '           THROUGH STEP, FOR STEP = 1, 1, Y .L. 0. .AND. STEP .G. 10',
    '           R = SQRT.(X*X + Y*Y)',
    '           A = -MU/(R*R*R)',
    '           VX = VX + A*X',
    '           VY = VY + A*Y',
    '           X = X + VX',
    '           Y = Y + VY',
    'STEP       T = T + 1.',
    'ORB        PRINT RESULTS N, T, R',
    '           EXECUTE EXIT.',
    '           END OF PROGRAM',
  ]),
  steps: () => ORBITS * 5_440,
  *run(m, out) {
    let x = 6678;
    let y = 0;
    let vx = 0;
    let vy = Math.sqrt(MU / x);
    let t = 0;
    for (let n = 1; n <= ORBITS; n++) {
      let steps = 0;
      let crossed = false;
      let r = x;
      while (!crossed) {
        r = Math.sqrt(x * x + y * y);
        const a = -MU / (r * r * r);
        vx += a * x * STEP_S;
        vy += a * y * STEP_S;
        const py = y;
        x += vx * STEP_S;
        y += vy * STEP_S;
        t += STEP_S;
        steps++;
        crossed = py < 0 && y >= 0 && steps > 10;
      }
      yield compute(cost(m, steps, this.cyclesPerStep), `orbit ${n}`);
      const line = `N = ${n}, T = ${madFloat(t)}, R = ${madFloat(r)}`;
      out?.lines.push(line);
      yield print(`${line}\n`);
    }
  },
};

export const PROGRAMS: UserProgram[] = [PRIMES, ROOTS, LEIBNZ, SORT, ORBIT];

export function programNamed(name: string): UserProgram | undefined {
  return PROGRAMS.find((p) => p.name === name.toUpperCase());
}

/** A floating-point number as MAD's PRINT RESULTS printed it (about eight figures). */
export function madFloat(v: number): string {
  if (v === 0) return '0.';
  const a = Math.abs(v);
  if (a >= 1e8 || a < 1e-3) {
    const e = Math.floor(Math.log10(a));
    return `${(v / 10 ** e).toFixed(6)}E${e >= 0 ? ' ' : '-'}${Math.abs(e)}`;
  }
  const digits = Math.max(0, 8 - Math.max(1, Math.floor(Math.log10(a)) + 1));
  return v.toFixed(digits);
}

/** The processor time each program needs on a machine. */
export function programTime(p: UserProgram, m: MachineSpec): Time {
  return cost(m, p.steps(), p.cyclesPerStep);
}

/** Seconds, for readouts. */
export function seconds(t: Time): string {
  return `${(t / sec(1)).toFixed(1)} s`;
}
