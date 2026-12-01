/**
 * The Testery's part (Major Ralph Tester's section): with the χ settings that
 * Colossus found, the cipher text is "de-chi'd" (D = Z + χ, on a British
 * Tunny machine), and the ψ and motor settings are found from the de-chi by
 * hand. The Testery read the de-chi against a CRIB, a guess at the plain text:
 * wherever the plain text is known, D + P gives the ψ′ stream itself, where
 * the psis' stops show the motor and the rest shows each psi wheel's place.
 *
 * Here that hand work is done by trying every motor setting (61 × 37) and, for
 * each, every setting of each psi wheel against the crib: the setting that
 * makes the extended psi agree with D + P everywhere along the crib is the
 * one. (A named simplification: the codebreakers did this by reading, not by
 * trial; the time it takes is theirs.)
 */
import { CHI, keyStreams, MU37, MU61, PSI, WHEELS, type Patterns, type Settings } from './lorenz';

export interface CribResult {
  /** The full twelve settings, 0-based, or null if the crib fits no setting. */
  settings: Settings | null;
  /** Motor settings tried before the fit (for the paper and the HUD). */
  tried: number;
  /** How many characters of crib were used. */
  length: number;
}

/**
 * Set the ψ and motor wheels from a crib: `crib[i]` is the plain-text code
 * believed to be at place i of the message (from place 0).
 */
export function setFromCrib(z: ArrayLike<number>, patterns: Patterns, chiSettings: number[], crib: readonly number[], o: { limitation?: boolean } = {}): CribResult {
  const L = Math.min(crib.length, z.length);
  const lim = o.limitation ?? true;
  // the de-chi along the crib, and from it ψ′ = D + P
  const chiSet: Settings = WHEELS.map((_, w) => (w < 5 ? chiSettings[w] : 0));
  const chiOnly = keyStreams(patterns, chiSet, L, { limitation: lim });
  const psiPrime = new Uint8Array(L);
  for (let t = 0; t < L; t++) psiPrime[t] = (z[t] ^ chiOnly.chi[t] ^ crib[t]) & 31;
  // the limitation along the crib: χ2 one back (known now that χ2 is set)
  const p2 = patterns[CHI[1]];
  const n2 = p2.length;
  const limAt = (t: number) => (lim ? p2[(chiSettings[1] + t - 1 + n2 * 2) % n2] : 1);
  const m61 = patterns[MU61];
  const m37 = patterns[MU37];
  const steps = new Int32Array(L);
  let tried = 0;
  for (let a = 0; a < m61.length; a++) {
    for (let b = 0; b < m37.length; b++) {
      tried++;
      // run the motor along the crib
      let pa = a;
      let pb = b;
      let c = 0;
      let ok = true;
      for (let t = 0; t < L; t++) {
        steps[t] = c;
        const bm = m37[pb];
        const tm = bm === 0 && limAt(t) === 1 ? 0 : 1;
        // where the psis did not move, ψ′ must repeat
        if (tm === 0 && t + 1 < L && psiPrime[t + 1] !== psiPrime[t]) {
          ok = false;
          break;
        }
        if (tm === 1) c++;
        if (m61[pa] === 1) pb = (pb + 1) % m37.length;
        pa = (pa + 1) % m61.length;
      }
      if (!ok) continue;
      // each psi wheel: the one setting that agrees all along the crib
      const psiSet: number[] = [];
      for (let k = 0; k < 5; k++) {
        const pat = patterns[PSI[k]];
        const n = pat.length;
        let found = -1;
        for (let s = 0; s < n && found < 0; s++) {
          let fits = true;
          for (let t = 0; t < L; t++) {
            if (pat[(s + steps[t]) % n] !== ((psiPrime[t] >> k) & 1)) {
              fits = false;
              break;
            }
          }
          if (fits) found = s;
        }
        if (found < 0) break;
        psiSet.push(found);
      }
      if (psiSet.length < 5) continue;
      const settings: Settings = WHEELS.map((_, w) => (w < 5 ? chiSettings[w] : w < 10 ? psiSet[w - 5] : w === MU61 ? a : b));
      return { settings, tried, length: L };
    }
  }
  return { settings: null, tried, length: L };
}
