/**
 * The Jacquard loom, headless: a 16-hook Jacquard head on a hand loom.
 *
 * The head (after Nelson 1909 and Posselt 1888, scaled down to 16 hooks):
 *  - the card chain passes over the cylinder, a square wooden prism with a
 *    hole in its faces for every needle; at each pick the cylinder swings in
 *    and presses the next card against the needle points
 *  - sixteen horizontal needles, in rows of eight, each with an eye round one
 *    upright hook; a spring behind each needle (the spring box) holds it forward
 *  - where the card has a hole the needle goes into the hole (and the prism's
 *    hole behind it) and stays put, so its hook stays over the griffe's blade;
 *    where there is card the needle is pushed back and pushes its hook off the blade
 *  - the griffe (eight blades) rises: it lifts the hooks still over its blades,
 *    and each lifted hook lifts its warp thread through the neck cord, harness
 *    cord and heddle; the others stay down: the shed opens
 *  - the cylinder swings out and turns a quarter turn, bringing the next card
 *  - the weaver throws the shuttle through the shed and beats the weft in with
 *    the batten; the griffe falls and the shed closes. One card, one pick.
 *
 * Every motion is a Motion on the sim; the needles feel the card through the
 * punched-card part's CardReader (all at once).
 */
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { CardDeck, CardReader, jacquardFormat, PunchedCard } from '../../parts/punched-card';
import { readWoven, THREADS } from './font';

/** The card for this loom: 16 hooks, two short rows of eight, French index. */
export const LOOM_CARD = jacquardFormat({ hooks: THREADS });

/**
 * The weaver's pace. ASSUMED: about 48 picks a minute, a modern estimate for a
 * hand Jacquard loom (historyofinformation.com, after the 1839 woven portrait);
 * power looms of 1909 ran single-lift Jacquards at 90–130 (Nelson).
 */
export const PICK_US: Time = ms(1250);

/** Phases of one pick, as fractions of the pick. */
export const PHASES = {
  press: [0, 0.1],
  lift: [0.1, 0.3],
  out: [0.32, 0.46],
  shuttle: [0.34, 0.64],
  beat: [0.64, 0.8],
  drop: [0.8, 0.98],
} as const;

export interface WovenPick {
  /** 1-based pick number on this loom. */
  n: number;
  /** Which card wove it: its place in the chain then (0-based), and the card. */
  cardIndex: number;
  card: PunchedCard;
  /** Threads lifted: true shows the warp on the face. */
  lifted: boolean[];
  t: Time;
}

export interface Ribbon {
  id: number;
  picks: boolean[][];
  /** What it reads (the letters, twelve picks each). */
  text: string;
  /** Cloth picks it was cut from (0-based, end exclusive). */
  from: number;
  to: number;
  cutAt: Time;
}

export class JacquardLoom {
  readonly chain: CardDeck;
  /** The needles: they feel the whole card at once when the cylinder presses it. */
  readonly needles: CardReader;
  /** 0: cylinder swung out; 1: pressing the card to the needle board. */
  readonly cylinder: Motion;
  /** The prism's rotation, quarter turns (continuous). */
  readonly turn: Motion;
  /** The griffe's lift, 0 down to 1 up (the treadle follows it). */
  readonly griffe: Motion;
  /** The shuttle across the warp: −1 at the left box, +1 at the right. */
  readonly shuttle: Motion;
  /** The batten: 0 back, 1 beating the weft against the fell. */
  readonly batten: Motion;
  /** The card on the cylinder face toward the needles: its place in the chain. */
  position = 0;
  /** The card being pressed to the needles now, and what they found (null when the cylinder is out). */
  pressed: PunchedCard | null = null;
  felt: boolean[] | null = null;
  /** Hooks on the griffe this pick (true: lifted with it). */
  selected: boolean[] = Array.from({ length: THREADS }, () => false);
  readonly cloth: WovenPick[] = [];
  readonly ribbons: Ribbon[] = [];
  /** Where the cloth not yet cut off begins. */
  cutFrom = 0;
  /** Picks the weaver will still weave. */
  toWeave = 0;
  /** Times round the whole chain (a laced loop repeats). */
  passes = 0;
  /** A pick with no thread lifted: no shed for the shuttle (counted, for the Paper lens). */
  noShed = 0;
  readonly picked = new Emitter<WovenPick>();
  readonly changed = new Emitter<void>();
  private busy = false;
  private events: EventHandle[] = [];
  private weaveStart: Time | null = null;
  /** Time spent weaving (picks in progress), µs. */
  weavingTime = 0;

  constructor(
    private readonly sim: Sim,
    public pickUs: Time = PICK_US,
  ) {
    this.chain = new CardDeck({ laced: true });
    this.needles = new CardReader(sim, { mode: 'all-at-once', senseUs: pickUs * PHASES.press[1], cycleUs: pickUs });
    this.cylinder = new Motion(sim, 0);
    this.turn = new Motion(sim, 0);
    this.griffe = new Motion(sim, 0);
    this.shuttle = new Motion(sim, -1);
    this.batten = new Motion(sim, 0);
  }

  get weaving(): boolean {
    return this.busy;
  }

  /** The card that will be pressed next. */
  get nextCard(): PunchedCard | undefined {
    return this.chain.at(this.position);
  }

  /** Lift of thread k now, 0–1. */
  lift(k: number): number {
    return this.selected[k] ? this.griffe.at() : 0;
  }

  /** Weave `count` picks (default: to the end of the chain, or once round a looped chain). */
  weave(count?: number): void {
    const n = this.chain.length;
    if (!n) return;
    const left = this.chain.loop ? n : Math.max(0, n - this.position);
    this.toWeave = Math.max(0, Math.round(count ?? left));
    if (!this.busy) this.pick();
  }

  /** One pick (the treadle once). Returns false if there is no card on the cylinder. */
  pick(): boolean {
    if (this.busy) return false;
    const card = this.chain.at(this.position);
    if (!card) {
      this.toWeave = 0;
      this.changed.emit();
      return false;
    }
    this.busy = true;
    const P = this.pickUs;
    const t0 = this.sim.now;
    const at = (f: number) => t0 + P * f;
    const cardIndex = ((this.position % this.chain.length) + this.chain.length) % this.chain.length;
    if (this.weaveStart === null) this.weaveStart = t0;
    // the cylinder swings in: the needles feel the card
    this.pressed = card;
    this.cylinder.go(1, P * PHASES.press[1], 'in');
    this.needles.spec.senseUs = P * PHASES.press[1];
    this.needles.read(card, (s) => {
      this.felt = s.holes;
      this.changed.emit();
    });
    // the griffe rises with the hooks the needles left over its blades
    this.later(at(PHASES.lift[0]), () => {
      this.selected = (this.felt ?? card.pattern()).slice(0, THREADS);
      this.griffe.go(1, P * (PHASES.lift[1] - PHASES.lift[0]), 'inOut');
      this.changed.emit();
    }, 'the griffe rises: hooks lift their threads');
    // the cylinder swings out and turns a quarter: the next card comes round
    this.later(at(PHASES.out[0]), () => {
      this.cylinder.go(0, P * (PHASES.out[1] - PHASES.out[0]), 'inOut');
      this.turn.go(this.turn.target + 1, P * (PHASES.out[1] - PHASES.out[0]), 'inOut');
    }, 'the cylinder swings out and turns');
    this.later(at((PHASES.out[0] + PHASES.out[1]) / 2), () => {
      this.felt = null;
      this.pressed = null;
      this.position++;
      if (this.chain.loop && this.position >= this.chain.length) this.position = 0;
      this.changed.emit();
    }, 'the next card on the face');
    // the shuttle through the shed
    this.later(at(PHASES.shuttle[0]), () => {
      this.shuttle.go(this.shuttle.target > 0 ? -1 : 1, P * (PHASES.shuttle[1] - PHASES.shuttle[0]), 'inOut');
    }, 'the shuttle goes through the shed');
    // beat up: the pick is in the cloth
    this.later(at(PHASES.beat[0]), () => this.batten.go(1, P * 0.08, 'in'), 'the batten beats the weft');
    this.later(at(PHASES.beat[0] + 0.08), () => {
      this.batten.go(0, P * 0.08, 'out');
      const lifted = this.selected.slice();
      if (!lifted.some(Boolean)) this.noShed++;
      if (cardIndex === this.chain.length - 1) this.passes++;
      const w: WovenPick = { n: this.cloth.length + 1, cardIndex, card, lifted, t: this.sim.now };
      this.cloth.push(w);
      this.picked.emit(w);
      this.changed.emit();
    }, 'a pick is woven');
    // the griffe falls; the shed closes
    this.later(at(PHASES.drop[0]), () => this.griffe.go(0, P * (PHASES.drop[1] - PHASES.drop[0]), 'inOut'), 'the griffe falls');
    this.later(at(1), () => {
      this.selected = this.selected.map(() => false);
      this.busy = false;
      this.weavingTime += P;
      this.toWeave = Math.max(0, this.toWeave - 1);
      this.changed.emit();
      if (this.toWeave > 0) this.pick();
      else this.weaveStart = null;
    }, 'the pick is done');
    return true;
  }

  /** Stop after the pick under way. */
  stop(): void {
    this.toWeave = 0;
  }

  /** Turn the cylinder back to the chain's first card (to weave it all again). */
  rewind(): void {
    if (this.busy) return;
    this.position = 0;
    this.changed.emit();
  }

  /** Cut off the cloth woven since the last cut: a ribbon. Null if nothing new was woven. */
  cutRibbon(): Ribbon | null {
    if (this.cutFrom >= this.cloth.length) return null;
    const picks = this.cloth.slice(this.cutFrom).map((p) => p.lifted);
    const r: Ribbon = { id: this.ribbons.length + 1, picks, text: readWoven(picks), from: this.cutFrom, to: this.cloth.length, cutAt: this.sim.now };
    this.ribbons.push(r);
    this.cutFrom = this.cloth.length;
    this.changed.emit();
    return r;
  }

  /** The cloth not yet cut off, pick by pick. */
  uncut(): boolean[][] {
    return this.cloth.slice(this.cutFrom).map((p) => p.lifted);
  }

  dispose(): void {
    for (const e of this.events) this.sim.cancel(e);
    this.needles.dispose();
    this.picked.clear();
    this.changed.clear();
  }

  private later(t: Time, fn: () => void, label: string): void {
    const h = this.sim.at(t, () => {
      this.events = this.events.filter((x) => x !== h);
      fn();
    }, label);
    this.events.push(h);
  }
}
