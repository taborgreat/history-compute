/**
 * The card sorter: an IBM 082 (1949), 650 cards a minute. Headless.
 *
 * One brush reads one column, set by hand. The card passes it 9-edge first,
 * so the brush meets the rows in the order 9, 8 … 1, 0, 11, 12; the first hole
 * it finds pulls a magnet that drops the chute blades, and the card rides over
 * the blades into that row's pocket. A column with no hole goes under every
 * blade into the reject pocket. Thirteen pockets: 9 … 0, 11, 12 and R.
 *
 * A field of several columns is sorted one column at a time, units column
 * first; the operator gathers the pockets in order after each pass, and the
 * deck ends up in order on the whole field (a radix sort: each pass keeps the
 * order of the one before). Letters take two passes a column: the digit rows,
 * then the zone rows with the ZONE switch on (digits ignored).
 *
 * Sources: K. Shirriff, "Inside card sorters: 1920s data processing with
 * punched cards and relays" (righto.com, 2016): the brush and roller, rows met
 * 9 to 0, the chute blades, 13 pockets, the reject pocket, units column first,
 * two passes for letters; Type 80 450, Type 82 650, Type 83 1000 cards a minute.
 */
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { CardDeck, CardReader, IBM_NINE_EDGE_FIRST, type PunchedCard } from '../../parts/punched-card';

/** The pockets, left to right as the operator gathers them for ascending order. */
export const POCKETS = ['12', '11', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'R'] as const;
export type Pocket = (typeof POCKETS)[number];

/** IBM 082: 650 cards a minute. */
export const SORTER_CPM = 650;
/** Gathering 13 pockets and squaring the deck back into the hopper (assumed: no figure found). */
export const GATHER_US: Time = ms(20_000);

export class CardSorter {
  /** The column the brush reads (1–80). */
  column = 1;
  /** The zone switch: ignore the digit rows 1–9, so letters fall by their zone (12, 11, 0). */
  zone = false;
  readonly hopper = new CardDeck();
  readonly pockets = new Map<Pocket, PunchedCard[]>(POCKETS.map((p) => [p, []]));
  readonly reader: CardReader;
  /** Fires when a card drops into a pocket. */
  readonly dropped = new Emitter<{ card: PunchedCard; pocket: Pocket; t: Time }>();
  readonly done = new Emitter<{ t: Time; cards: number }>();
  passes = 0;
  sorted = 0;
  /** The pocket the card now passing the brush is heading for (null until a hole is found). */
  bound: Pocket | null = null;
  /** The card passing the brush now. */
  current: PunchedCard | null = null;
  /** Sim time the running pass started. */
  passStart: Time = 0;
  private runDeck: CardDeck | null = null;
  private offs: (() => void)[] = [];

  constructor(private readonly sim: Sim) {
    const cycle = 60e6 / SORTER_CPM;
    this.reader = new CardReader(sim, { mode: 'row-by-row', senseUs: cycle * 0.6, cycleUs: cycle, rowOrder: IBM_NINE_EDGE_FIRST });
    // the brush meets the rows one by one: the first hole in the column decides the pocket
    this.offs.push(
      this.reader.rowSensed.on((s) => {
        if (this.bound !== null || !s.cols.includes(this.column - 1)) return;
        const row = Number(s.label);
        if (this.zone && row >= 1 && row <= 9) return;
        this.bound = s.label as Pocket;
      }),
    );
  }

  get running(): boolean {
    return this.reader.running;
  }

  /** Cards waiting in the hopper (including the running pass's, not yet read: the reader's count). */
  get waiting(): number {
    return this.hopper.length + this.reader.remaining;
  }

  /** Those cards, the next one first. */
  waitingCards(): PunchedCard[] {
    const run = this.runDeck ? this.runDeck.cards.slice(this.runDeck.length - this.reader.remaining) : [];
    return [...run, ...this.hopper.cards];
  }

  /** Cards in the pockets. */
  get inPockets(): number {
    let n = 0;
    for (const p of this.pockets.values()) n += p.length;
    return n;
  }

  /** Put a deck in the hopper (on top of what is there). */
  load(cards: readonly PunchedCard[]): void {
    this.hopper.addAll([...cards]);
  }

  /** Run the hopper through on the set column. */
  run(onEnd?: () => void): void {
    if (this.reader.running || !this.hopper.length) return;
    const deck = new CardDeck({ cards: [...this.hopper.cards] });
    this.hopper.clear();
    this.passStart = this.sim.now;
    this.passes++;
    this.runDeck = deck;
    this.reader.run(deck, {
      onCard: (s) => {
        const pocket: Pocket = this.bound ?? 'R';
        this.bound = null;
        this.pockets.get(pocket)!.push(s.card);
        this.sorted++;
        this.dropped.emit({ card: s.card, pocket, t: this.sim.now });
      },
      onEnd: () => {
        this.runDeck = null;
        this.current = null;
        this.done.emit({ t: this.sim.now, cards: deck.length });
        onEnd?.();
      },
    });
  }

  /** Take the cards out of the pockets in order (12, 11, 0 … 9, then the rejects): ascending on the column. */
  gather(): PunchedCard[] {
    const out: PunchedCard[] = [];
    for (const p of POCKETS) {
      out.push(...this.pockets.get(p)!);
      this.pockets.get(p)!.length = 0;
    }
    return out;
  }

  /** How many cards are in a pocket. */
  count(p: Pocket): number {
    return this.pockets.get(p)!.length;
  }

  stop(): void {
    this.reader.stop();
  }

  dispose(): void {
    this.reader.dispose();
    for (const o of this.offs) o();
    this.dropped.clear();
    this.done.clear();
  }
}
