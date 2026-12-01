/**
 * Telephone lines and the noise they pick up, headless.
 *
 * LINE_KINDS: what a line was built of. The first telephone lines were single
 * iron wires with the earth as the return, as telegraph lines were. They were
 * noisy: "earth-potential differences at the ground plates", induction from
 * the telegraph wires on the same poles, and later the return currents of
 * electric railways and alternating-current lighting (Miller 1905 pp. 157–161).
 * John J. Carty's metallic circuit (two wires, no earth: Boston–Providence,
 * 10 January 1881; Fagen 1975 p. 204) left most of that behind, and
 * hard-drawn copper (Doolittle, 1877–78) cut the resistance to a sixth.
 *
 *  wire                          ohms a mile (one wire)       source
 *  No. 12 galvanized iron, B.B.  33.3                          Miller 1905 Table IV
 *  No. 12 hard-drawn copper      4.97                          Cyclopedia of Telephony 1911, vol. 3, Table XVIII
 *
 * LineNoise: the voltage the line picks up along its length, sample by
 * sample: clicks from a telegraph wire on the same poles (it keys real Morse),
 * crackle, a hiss, and a slow wander of the earth's potential. NO PERIOD FIGURE
 * WAS FOUND for how much noise a line picked up per mile (Miller says only that
 * it is "chiefly annoying on long lines"), so the sizes are assumed, chosen
 * by ear, and every part of it grows in proportion to the miles of wire
 * exposed. A metallic circuit picks up a tenth as much (assumed), copper a
 * little less.
 */
import { morseTiming, type KeyStep } from '../../codes';
import type { Rng } from '../../core/rng';
import type { WireType } from '../wire/model';
import { Biquad, OnePoleLow, SAMPLE_US, VOICE_RATE } from './dsp';

export const IRON_NO12: WireType = {
  id: 'iron-no12',
  name: 'No. 12 galvanized iron',
  ohmsPerMile: 33.3,
  source: 'Miller, American Telephone Practice 1905, Table IV (B.B. grade)',
};

export const COPPER_NO12: WireType = {
  id: 'copper-no12',
  name: 'No. 12 hard-drawn copper',
  ohmsPerMile: 4.97,
  source: 'Cyclopedia of Telephony and Telegraphy 1911, vol. 3, Table XVIII (104 mil, 173 lb a mile)',
};

export type LineKindId = 'iron-earth' | 'iron-pair' | 'copper-pair';

export interface LineKind {
  id: LineKindId;
  /** 'One iron wire, the earth for the return' */
  name: string;
  /** Short name for labels. */
  short: string;
  wire: WireType;
  wires: 1 | 2;
  /** Resistance of the whole loop for each mile of line, Ω. */
  loopOhmsPerMile: number;
  earthReturn: boolean;
  /** How much of an earth-return line's noise it picks up (assumed). */
  noiseFactor: number;
  since: string;
}

export const LINE_KINDS: Record<LineKindId, LineKind> = {
  'iron-earth': {
    id: 'iron-earth',
    name: 'One iron wire, the earth for the return',
    short: 'iron wire, earth return',
    wire: IRON_NO12,
    wires: 1,
    loopOhmsPerMile: IRON_NO12.ohmsPerMile,
    earthReturn: true,
    noiseFactor: 1,
    since: '1877: the first telephone lines, built like telegraph lines',
  },
  'iron-pair': {
    id: 'iron-pair',
    name: 'Two iron wires, a metallic circuit',
    short: 'two iron wires',
    wire: IRON_NO12,
    wires: 2,
    loopOhmsPerMile: 2 * IRON_NO12.ohmsPerMile,
    earthReturn: false,
    noiseFactor: 0.1,
    since: 'Carty, 1881: the second wire takes the place of the earth',
  },
  'copper-pair': {
    id: 'copper-pair',
    name: 'Two hard-drawn copper wires',
    short: 'two copper wires',
    wire: COPPER_NO12,
    wires: 2,
    loopOhmsPerMile: 2 * COPPER_NO12.ohmsPerMile,
    earthReturn: false,
    noiseFactor: 0.08,
    since: '1884: New York–Boston, hard-drawn copper on a metallic circuit',
  },
};

/** Noise picked up per mile of an earth-return line, volts (assumed; see the header). */
export const NOISE_PER_MILE = {
  /** Peak of each telegraph click. */
  telegraph: 0.006,
  /** Size of a crackle impulse. */
  crackle: 0.005,
  /** Crackles a second, per mile. */
  crackleRate: 0.4,
  /** RMS of the hiss, after the voice band. */
  hiss: 0.0012,
  /** RMS of the slow earth wander. */
  earth: 0.006,
};

/** What the telegraph next door is sending (made up for the bench). */
const NEIGHBOUR_TRAFFIC = [
  'WHEAT FIRM ONE TWELVE CORN STEADY',
  'ARRIVE TUESDAY NOON TRAIN MEET ME',
  'SHIP TEN BARRELS FLOUR AT ONCE',
  'MARKET CLOSED QUIET COTTON TEN',
  'WIRE FUNDS TO BANK BEFORE FRIDAY',
];

/** The neighbour operator's speed, words a minute. */
const NEIGHBOUR_WPM = 22;

export class LineNoise {
  miles: number;
  kind: LineKind;
  /** Also count the neighbouring telegraph (lines on telegraph poles). */
  telegraphNear = true;
  private telSteps: KeyStep[] = [];
  private telIdx = 0;
  private telNext = 0;
  private telPulse = 0;
  private telDown = false;
  private telMsg = 0;
  private crack = 0;
  private readonly hissBand = Biquad.bandpass(1100, 0.45);
  private readonly earthLp = new OnePoleLow(3);
  private earthV = 0;
  private readonly telDecay = Math.exp(-SAMPLE_US / 1500);
  private readonly crackDecay = Math.exp(-SAMPLE_US / 400);

  constructor(
    private readonly rng: Rng,
    opts: { miles: number; kind: LineKind; startSample?: number },
  ) {
    this.miles = opts.miles;
    this.kind = opts.kind;
    this.telMsg = Math.floor(rng.next() * NEIGHBOUR_TRAFFIC.length);
    this.telNext = (opts.startSample ?? 0) + Math.round(rng.range(0.2, 1.5) * VOICE_RATE);
    this.loadTelegram();
  }

  /** Volts picked up along the line at absolute sample n (call with n increasing). */
  next(n: number): number {
    const k = this.miles * this.kind.noiseFactor;
    const P = NOISE_PER_MILE;
    // the telegraph next door: a click each time its key makes or breaks
    if (this.telegraphNear) {
      while (n >= this.telNext) this.stepTelegraph();
      this.telPulse *= this.telDecay;
    }
    // crackle: impulses at random
    if (this.rng.next() < (P.crackleRate * this.miles) / VOICE_RATE) this.crack += (this.rng.next() * 2 - 1) * P.crackle;
    this.crack *= this.crackDecay;
    // hiss in the voice band, and the earth's slow wander
    const g = this.rng.normal();
    const hiss = this.hissBand.step(g) * P.hiss * 2.4;
    this.earthV = this.earthLp.step(this.rng.normal()) * P.earth * 25;
    if (k <= 0) return 0;
    return k * (P.telegraph * this.telPulse + this.crack + hiss + this.earthV);
  }

  /** RMS of the noise voltage this line picks up, roughly, V (for readouts). */
  roughRms(): number {
    const P = NOISE_PER_MILE;
    return this.miles * this.kind.noiseFactor * Math.sqrt(P.hiss ** 2 + P.earth ** 2 + (P.telegraph * 0.25) ** 2 + P.crackle ** 2 * 0.05);
  }

  private loadTelegram(): void {
    this.telSteps = morseTiming(NEIGHBOUR_TRAFFIC[this.telMsg % NEIGHBOUR_TRAFFIC.length], NEIGHBOUR_WPM, 'american');
    this.telIdx = 0;
  }

  private stepTelegraph(): void {
    if (this.telIdx >= this.telSteps.length) {
      // between telegrams the key is up and the wire is quiet for a few seconds
      if (this.telDown) this.telPulse -= 1;
      this.telDown = false;
      this.telMsg++;
      this.loadTelegram();
      this.telNext += Math.round(this.rng.range(2, 6) * VOICE_RATE);
      return;
    }
    const s = this.telSteps[this.telIdx++];
    // the induced voltage follows the change of the telegraph current: up on make, down on break
    if (s.down !== this.telDown) this.telPulse += s.down ? 1 : -1;
    this.telDown = s.down;
    this.telNext += Math.max(1, Math.round(s.us / SAMPLE_US));
  }
}
