/**
 * The counting board and the bead frame: numbers held as counters or beads in
 * places, added by moving them and carrying ten as one. Headless (no DOM, no
 * three.js). Born at M5; the computist's board at M4 is the same part.
 *
 * THE COUNTING BOARD ("reckoning on the lines"). Lines across the board are the
 * places: units, tens, hundreds, thousands, from the reckoner's side outward.
 * A counter on a line is worth one of that place; a counter in the space above
 * a line is worth five of it. A number is SET OUT by putting down its counters,
 * place by place. The board is then REDUCED, from the units up:
 *   five counters on a line   → take them up, put one in the space above
 *   two counters in a space   → take them up, put one on the next line (the carry)
 * so no line holds more than four and no space more than one, and the board
 * can be read off. Adding is setting out the next number on top of the last
 * and reducing again. (Adam Ries, Rechenung auff der linihen, 1518; the same
 * lines-and-spaces board as the Roman calculi and the medieval jetons.)
 *
 * THE BEAD FRAME (the Roman hand abacus). One rod per place, with one bead
 * worth five above the bar and four worth one below. Adding a digit to a rod
 * that would pass nine takes the digit's complement to ten off this rod and
 * carries one to the next rod, which may carry again.
 *
 * Both plan their work as MOVES: one movement of the hand, with the counters
 * or beads it handles. The station times each move and applies it when the
 * hand has made it, so the board always shows what the hand has done so far.
 */

export type Spot = 'line' | 'space';

export interface BoardChange {
  place: number;
  spot: Spot;
  /** Counters put down (+) or taken up (−) here. */
  delta: number;
}

export interface BoardMove {
  /**
   * set: counters put down to set out a number · reduce: five on a line become
   * one in the space above · carry: two in a space become one on the next line
   * · take: counters taken up (clearing the board, or by hand).
   */
  kind: 'set' | 'reduce' | 'carry' | 'take';
  changes: BoardChange[];
  /** Counters the hand handles in this move (for timing). */
  counters: number;
  note: string;
}

/** How long each kind of move takes a practised hand, µs. Assumed: no period figure survives. */
export interface BoardPace {
  /** Putting down one counter. */
  counter: number;
  /** Taking up five from a line and putting one in the space above. */
  reduce: number;
  /** Taking up two from a space and putting one on the next line. */
  carry: number;
  /** Taking up one counter. */
  take: number;
}

export const BOARD_PACE: BoardPace = { counter: 450_000, reduce: 1_100_000, carry: 900_000, take: 250_000 };

/** The value of the place (0 = units) on a counting board: 1, 10, 100… for a line, 5, 50, 500… for a space. */
export function spotValue(place: number, spot: Spot): number {
  return (spot === 'line' ? 1 : 5) * 10 ** place;
}

/** Roman labels for the lines and spaces: I X C M, V L D. */
export function spotLabel(place: number, spot: Spot): string {
  const lines = ['I', 'X', 'C', 'M', 'X·M', 'C·M', 'M·M'];
  const spaces = ['V', 'L', 'D', 'V·M', 'L·M', 'D·M', 'V·M·M'];
  return (spot === 'line' ? lines : spaces)[place] ?? String(spotValue(place, spot));
}

export class CountingBoard {
  /** Counters on each line, from the units. */
  readonly lines: number[];
  /** Counters in the space above each line. */
  readonly spaces: number[];
  /** Moves applied so far. */
  movesMade = 0;
  /** Carries made so far (two in a space becoming one on the next line). */
  carries = 0;
  /** Bumps on every change, so a view can tell. */
  revision = 0;

  constructor(readonly places = 5) {
    this.lines = new Array(places).fill(0);
    this.spaces = new Array(places).fill(0);
  }

  value(): number {
    let v = 0;
    for (let p = 0; p < this.places; p++) v += this.lines[p] * spotValue(p, 'line') + this.spaces[p] * spotValue(p, 'space');
    return v;
  }

  /** No line holds more than four and no space more than one: the board can be read off. */
  get reduced(): boolean {
    return this.lines.every((n) => n <= 4) && this.spaces.every((n) => n <= 1);
  }

  /** Counters on the board. */
  get count(): number {
    return this.lines.reduce((a, b) => a + b, 0) + this.spaces.reduce((a, b) => a + b, 0);
  }

  /** What each place reads, units first (only meaningful once reduced). */
  digits(): number[] {
    return this.lines.map((n, p) => n + 5 * this.spaces[p]);
  }

  /** The largest number the board can hold reduced. */
  get capacity(): number {
    return 10 ** this.places - 1;
  }

  // --- planning -------------------------------------------------------------

  /** The moves that set out `n` (put its counters down), highest place first, as one reads a number. */
  planSetOut(n: number): BoardMove[] {
    const moves: BoardMove[] = [];
    const ds = digitsOf(n);
    for (let p = ds.length - 1; p >= 0; p--) {
      const d = ds[p];
      if (d >= 5)
        moves.push({ kind: 'set', changes: [{ place: p, spot: 'space', delta: 1 }], counters: 1, note: `one counter in the ${spotLabel(p, 'space')} space (${spotValue(p, 'space')})` });
      if (d % 5)
        moves.push({
          kind: 'set',
          changes: [{ place: p, spot: 'line', delta: d % 5 }],
          counters: d % 5,
          note: `${d % 5} on the ${spotLabel(p, 'line')} line (${(d % 5) * spotValue(p, 'line')})`,
        });
    }
    return moves;
  }

  /** The moves that reduce a board in this state, from the units up. */
  planReduce(): BoardMove[] {
    const lines = [...this.lines];
    const spaces = [...this.spaces];
    const moves: BoardMove[] = [];
    for (let p = 0; p < this.places; p++) {
      while (lines[p] >= 5) {
        lines[p] -= 5;
        spaces[p] += 1;
        moves.push({
          kind: 'reduce',
          changes: [
            { place: p, spot: 'line', delta: -5 },
            { place: p, spot: 'space', delta: 1 },
          ],
          counters: 6,
          note: `five on the ${spotLabel(p, 'line')} line make one ${spotLabel(p, 'space')}`,
        });
      }
      while (spaces[p] >= 2) {
        if (p + 1 >= this.places) throw new Error(`the board has only ${this.places} lines`);
        spaces[p] -= 2;
        lines[p + 1] += 1;
        moves.push({
          kind: 'carry',
          changes: [
            { place: p, spot: 'space', delta: -2 },
            { place: p + 1, spot: 'line', delta: 1 },
          ],
          counters: 3,
          note: `two ${spotLabel(p, 'space')} make one ${spotLabel(p + 1, 'line')}: carry`,
        });
        // the carry may fill the next line: reduced when the loop reaches it
      }
    }
    return moves;
  }

  /** Set out `n` on top of what is there, then reduce: the whole of adding it. */
  planAdd(n: number): BoardMove[] {
    const setOut = this.planSetOut(n);
    const scratch = this.clone();
    for (const m of setOut) scratch.apply(m);
    return [...setOut, ...scratch.planReduce()];
  }

  /** Take every counter up. */
  planClear(): BoardMove[] {
    const moves: BoardMove[] = [];
    for (let p = this.places - 1; p >= 0; p--) {
      if (this.spaces[p]) moves.push({ kind: 'take', changes: [{ place: p, spot: 'space', delta: -this.spaces[p] }], counters: this.spaces[p], note: `clear the ${spotLabel(p, 'space')} space` });
      if (this.lines[p]) moves.push({ kind: 'take', changes: [{ place: p, spot: 'line', delta: -this.lines[p] }], counters: this.lines[p], note: `clear the ${spotLabel(p, 'line')} line` });
    }
    return moves;
  }

  /** How long a move takes at a pace, µs. */
  static moveTime(m: BoardMove, pace: BoardPace = BOARD_PACE): number {
    switch (m.kind) {
      case 'set':
        return m.counters * pace.counter;
      case 'reduce':
        return pace.reduce;
      case 'carry':
        return pace.carry;
      case 'take':
        return Math.max(1, m.counters) * pace.take;
    }
  }

  // --- doing ------------------------------------------------------------------

  apply(m: BoardMove): void {
    for (const c of m.changes) {
      const arr = c.spot === 'line' ? this.lines : this.spaces;
      if (c.place < 0 || c.place >= this.places) throw new Error(`no place ${c.place} on the board`);
      arr[c.place] = Math.max(0, arr[c.place] + c.delta);
    }
    this.movesMade++;
    if (m.kind === 'carry') this.carries++;
    this.revision++;
  }

  /** A hand puts one counter on a spot (the Use lens). */
  put(place: number, spot: Spot): BoardMove {
    const m: BoardMove = { kind: 'set', changes: [{ place, spot, delta: 1 }], counters: 1, note: `one counter on ${spotLabel(place, spot)}` };
    this.apply(m);
    return m;
  }

  /** A hand takes one counter off a spot, if there is one there. */
  take(place: number, spot: Spot): BoardMove | null {
    const arr = spot === 'line' ? this.lines : this.spaces;
    if (!arr[place]) return null;
    const m: BoardMove = { kind: 'take', changes: [{ place, spot, delta: -1 }], counters: 1, note: `one counter off ${spotLabel(place, spot)}` };
    this.apply(m);
    return m;
  }

  reset(): void {
    this.lines.fill(0);
    this.spaces.fill(0);
    this.movesMade = 0;
    this.carries = 0;
    this.revision++;
  }

  clone(): CountingBoard {
    const b = new CountingBoard(this.places);
    b.lines.splice(0, this.places, ...this.lines);
    b.spaces.splice(0, this.places, ...this.spaces);
    return b;
  }

  /** '1 on X, 1 in V, 4 on I': the counters as they lie. */
  describe(): string {
    const parts: string[] = [];
    for (let p = this.places - 1; p >= 0; p--) {
      if (this.spaces[p]) parts.push(`${this.spaces[p]} in ${spotLabel(p, 'space')}`);
      if (this.lines[p]) parts.push(`${this.lines[p]} on ${spotLabel(p, 'line')}`);
    }
    return parts.join(', ') || 'empty';
  }
}

// --- the bead frame ---------------------------------------------------------------

export interface BeadMove {
  kind: 'beads';
  rod: number;
  /** Five-beads moved to the bar (+) or away (−). */
  up: number;
  /** One-beads moved to the bar (+) or away (−). */
  low: number;
  /** This move is a carry into the rod (from the rod below). */
  carry: boolean;
  note: string;
}

/** A finger stroke on a rod (thumb and forefinger together), µs. Assumed. */
export const BEAD_STROKE = 350_000;

export class BeadFrame {
  /** Five-beads at the bar, per rod (units first). */
  readonly ups: number[];
  /** One-beads at the bar, per rod. */
  readonly lows: number[];
  movesMade = 0;
  carries = 0;
  revision = 0;

  constructor(
    readonly rods = 6,
    readonly upper = 1,
    readonly lower = 4,
  ) {
    this.ups = new Array(rods).fill(0);
    this.lows = new Array(rods).fill(0);
  }

  rodValue(r: number): number {
    return 5 * this.ups[r] + this.lows[r];
  }

  value(): number {
    let v = 0;
    for (let r = 0; r < this.rods; r++) v += this.rodValue(r) * 10 ** r;
    return v;
  }

  digits(): number[] {
    return this.ups.map((_, r) => this.rodValue(r));
  }

  /** The moves that add `n`, highest place first, carrying as it goes. */
  planAdd(n: number): BeadMove[] {
    const scratch = this.clone();
    const moves: BeadMove[] = [];
    const ds = digitsOf(n);
    for (let p = ds.length - 1; p >= 0; p--) if (ds[p]) scratch.addDigit(p, ds[p], false, moves);
    return moves;
  }

  planClear(): BeadMove[] {
    const moves: BeadMove[] = [];
    for (let r = this.rods - 1; r >= 0; r--)
      if (this.ups[r] || this.lows[r]) moves.push({ kind: 'beads', rod: r, up: -this.ups[r], low: -this.lows[r], carry: false, note: `clear rod ${r + 1}` });
    return moves;
  }

  apply(m: BeadMove): void {
    this.ups[m.rod] = Math.max(0, Math.min(this.upper, this.ups[m.rod] + m.up));
    this.lows[m.rod] = Math.max(0, Math.min(this.lower, this.lows[m.rod] + m.low));
    this.movesMade++;
    if (m.carry) this.carries++;
    this.revision++;
  }

  reset(): void {
    this.ups.fill(0);
    this.lows.fill(0);
    this.movesMade = 0;
    this.carries = 0;
    this.revision++;
  }

  clone(): BeadFrame {
    const f = new BeadFrame(this.rods, this.upper, this.lower);
    f.ups.splice(0, this.rods, ...this.ups);
    f.lows.splice(0, this.rods, ...this.lows);
    return f;
  }

  private setRod(r: number, target: number, carry: boolean, note: string, out: BeadMove[]): void {
    const up = Math.floor(target / 5);
    const low = target % 5;
    const m: BeadMove = { kind: 'beads', rod: r, up: up - this.ups[r], low: low - this.lows[r], carry, note };
    if (m.up || m.low) {
      this.apply(m);
      out.push(m);
    }
  }

  private addDigit(r: number, d: number, carry: boolean, out: BeadMove[]): void {
    if (r >= this.rods) throw new Error(`the frame has only ${this.rods} rods`);
    const v = this.rodValue(r);
    if (v + d <= 9) {
      this.setRod(r, v + d, carry, carry ? `carry one onto rod ${r + 1}` : `${v} and ${d} make ${v + d}`, out);
      return;
    }
    this.setRod(r, v + d - 10, carry, `${v} and ${d}: take ${10 - d}, carry one`, out);
    this.addDigit(r + 1, 1, true, out);
  }
}

/** The decimal digits of a whole number, units first. */
export function digitsOf(n: number): number[] {
  let v = Math.floor(Math.abs(n));
  if (v === 0) return [0];
  const out: number[] = [];
  while (v > 0) {
    out.push(v % 10);
    v = Math.floor(v / 10);
  }
  return out;
}
