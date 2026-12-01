/**
 * C4 · plugboard accounting machines (1920s–1950s): the headless bench.
 *
 * A mail room in about 1950. The day's mail is one IBM card per item, punched
 * in the card code; the operator sorts the deck on the street column (the
 * IBM 082 sorter), carries it to the IBM 402 accounting machine and runs it
 * under the control panel in the machine. What the 402 prints, and where it
 * totals, is only what the board is wired to do; to print another list, take
 * the board out and wire it (or put in another).
 *
 * The message: your letter is punched into cards (a line of it on each) for
 * your friend's street; the sorter puts it with that street's mail, the 402
 * prints it in the delivery list (if the board sends those columns to the
 * typebars), and the carrier walks the list round. Your friend reads what
 * was printed.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { decodeCard, encodeCard } from '../../codes/card';
import { travelTime } from '../../core/carry';
import { Emitter } from '../../core/emitter';
import { boolSignal } from '../../core/signal';
import type { EventHandle } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { ControlPanel } from '../../parts/plugboard';
import { CardPunch, IBM_80, PunchedCard, type CardPunchSpec } from '../../parts/punched-card';
import { AccountingMachine, lineText, numberAt, type CycleInfo, type PrintedLine } from './accounting';
import { cardText, CODE_SET, dayOfMail, field, keypunchable, messageLines, punchItem, readFieldOf, streetByCode, streetForPlace, STREETS, type Item, type Street } from './cards';
import { blankPanel, deliveryListPanel, hub, LIST_FORMAT, plainListingPanel } from './panel';
import { CardSorter, GATHER_US, SORTER_CPM } from './sorter';

/** The operator carries a deck from one machine to another (a few metres; assumed). */
export const WALK_US: Time = sec(4);
/** Jogging a deck square and setting it in a hopper (assumed). */
export const LOAD_US: Time = sec(3);
/**
 * The keypunch (IBM 026), worked by an operator: a column a keystroke. ASSUMED
 * pace (no period figure used): 0.28 s to the next key and 0.12 s a stroke,
 * about 2.5 columns a second; 1.5 s to feed and register a card and release it.
 * Blank columns are skipped by the program card at no cost.
 */
export const KEYPUNCH: CardPunchSpec = { mode: 'line', strokeUs: ms(120), moveUs: ms(280), loadUs: ms(1500) };
/** How far the carrier walks to each street (km; the town is the Bench's own). */
export const STREET_KM: Record<number, number> = { 1: 0.8, 2: 1.4, 3: 0.6, 4: 1.1, 5: 0.3, 6: 0.9, 7: 2.2, 8: 1.8, 9: 1.3 };
/** The carrier sets off with the list once it is torn off and checked (assumed). */
export const TEAR_OFF_US: Time = sec(60);
/** Your friend reads the lines of the list meant for them (assumed). */
export const READ_US: Time = sec(30);
/** The day's mail, without your letter. */
export const DAY_ITEMS = 120;
/** Your friend's house number on the cards. */
export const FRIEND_HOUSE = 12;

export type DeckPlace = 'tray' | 'to the sorter' | 'sorter' | 'pockets' | 'gathering' | 'to the 402' | '402';

const DOES: Record<Step, Doer> = {
  write: 'none', // you wrote the letter before it reached the mail room
  encode: 'person', // the keypunch operator punches it into cards, a column a keystroke
  send: 'none',
  carry: 'person', // the carrier walks the printed list round
  route: 'machine', // the sorter drops each card in the pocket for its street
  hold: 'machine', // the card file holds the day's cards
  deliver: 'person', // the carrier at the door
  decode: 'machine', // the accounting machine prints the holes as letters, where the board sends them
  understand: 'person',
  reply: 'none',
};

export interface Run {
  /** Which board ran it. */
  board: string;
  cards: number;
  t0: Time;
  t1: Time;
  /** The report lines of this run. */
  lines: PrintedLine[];
}

export interface StreetCheck {
  street: Street;
  cards: number;
  /** True sum of charges for the street, cents. */
  want: number;
  /** What its total line printed (NaN: no total line after its cards). */
  got: number;
}

export interface C4Model extends StationModel {
  readonly machine: AccountingMachine;
  readonly sorter: CardSorter;
  readonly keypunch: CardPunch;
  /** The deck in the tray, in its order now (empty while it is in a machine). */
  readonly deck: PunchedCard[];
  /** Cards just punched, waiting at the keypunch to be put in the deck. */
  readonly fresh: PunchedCard[];
  /** Your letter's cards, in order (made when the keypunch operator starts on them). */
  readonly letter: PunchedCard[];
  /** Every card of the day, wherever it is. */
  cardCount(): number;
  readonly place: DeckPlace;
  /** What each card stands for. */
  readonly items: Map<number, Item>;
  /** Boards on the rack (not in the machine, not on the wiring table). */
  readonly rack: ControlPanel[];
  /** The board on the wiring table, if any (the one you can wire). */
  readonly onTable: ControlPanel | null;
  readonly runs: Run[];
  readonly changed: Emitter<void>;
  /** The operator is busy (carrying, loading, gathering) or a machine is running. */
  readonly busy: boolean;
  /** Sort the deck on a column (the operator takes it to the sorter and runs it). */
  sortOn(column: number, zone?: boolean, then?: () => void): boolean;
  /** Gather the sorter's pockets, in order, back into the tray. */
  gather(then?: () => void): boolean;
  /** Run the deck through the accounting machine under the board in it. */
  runList(then?: () => void): boolean;
  /** Take the board out of the machine and lay it on the wiring table. */
  takeOut(): ControlPanel | null;
  /** Put a board into the machine (the one there goes to the rack). */
  insert(panel: ControlPanel): void;
  /** Lay a board from the rack on the wiring table. */
  toTable(panel: ControlPanel): void;
  /** A new blank board on the wiring table (the one there goes to the rack). */
  newBoard(): ControlPanel;
  /** Put the deck back in the order the mail came in. */
  unsort(): void;
  /** The keypunch operator punches a message into cards for your friend's street. */
  punchMessage(text: string, then?: () => void): boolean;
  /** Who your friend is and where they live (a mission sets it from the thread). */
  setFriend(name: string, place: string): void;
  friendStreet(): Street;
  /** Is the deck in the tray in order on the street column? */
  sortedByStreet(): boolean;
  /** For a run (default the latest): each street's true charges against its printed total. */
  streetTotals(run?: Run): StreetCheck[];
  /** The letter as printed in a run (what your friend will read). */
  printedMessage(run?: Run): string;
  /** When the list went out with the carrier, reached your friend, and was read. */
  readonly delivery: { departs: Time; arrives: Time; readAt: Time; street: Street; text: string } | null;
  /** Wires laid and pulled on the bench's boards, and the sim time of the first and last. */
  wiring(): { laid: number; pulled: number; first: Time | null; last: Time | null };
  /** The boards this bench has, by role. */
  readonly boards: { standard: ControlPanel; plain: ControlPanel; blank: ControlPanel };
}

export function createC4(ctx: ModelContext): C4Model {
  const { sim, courier, wire, paper, params } = ctx;
  sim.clockStart ??= 7.5;
  sim.calendar ??= { year: 1950, month: 3, day: 6 };
  const changed = new Emitter<void>();
  const machine = new AccountingMachine(sim);
  const sorter = new CardSorter(sim);
  const keypunch = new CardPunch(sim, { ...KEYPUNCH });
  const items = new Map<number, Item>();
  const messageIds = new Set<number>();
  const letter: PunchedCard[] = [];
  let deck: PunchedCard[] = [];
  let fresh: PunchedCard[] = [];
  let arrival: PunchedCard[] = [];
  let place: DeckPlace = 'tray';
  let busyUntil: Time = 0;
  const runs: Run[] = [];
  let delivery: C4Model['delivery'] = null;
  const pending: EventHandle[] = [];
  let firstWire: Time | null = null;
  let lastWire: Time | null = null;
  let friend = { name: 'FRIEND', street: STREETS[0] };

  // ---- the boards ----------------------------------------------------------------------------------
  const standard = deliveryListPanel();
  const plain = plainListingPanel();
  const blank = blankPanel();
  const rack: ControlPanel[] = [];
  let onTable: ControlPanel | null = null;
  if (params.board === 'plain') {
    machine.board.insert(plain);
    rack.push(standard, blank);
  } else {
    machine.board.insert(standard);
    rack.push(plain, blank);
  }
  const allBoards: ControlPanel[] = [standard, plain, blank];
  const watch = (p: ControlPanel) =>
    p.changed.on(() => {
      firstWire ??= sim.now;
      lastWire = sim.now;
      changed.emit();
    });
  const offs: (() => void)[] = allBoards.map(watch);

  // ---- the day's mail --------------------------------------------------------------------------------
  deck = dayOfMail(sim.rng, typeof params.items === 'number' ? (params.items as number) : DAY_ITEMS).map((it) => {
    const c = punchItem(it);
    items.set(c.id, it);
    return c;
  });
  arrival = [...deck];

  // ---- the Wire lens --------------------------------------------------------------------------------
  wire.span = sec(8);
  const cardSig = boolSignal(sim, 'card at third reading');
  const totalSig = boolSignal(sim, 'total cycle');
  const cmpSig = boolSignal(sim, 'comparing exit');
  const printSig = boolSignal(sim, 'printing');
  const brushSig = boolSignal(sim, 'sorter brush on a card');
  const tCard = wire.track({ id: 'card', label: '402 · card at third reading', high: 'card', low: '—' });
  tCard.bind(cardSig);
  const tCmp = wire.track({ id: 'cmp', label: '402 · comparing exit', high: 'unequal', low: 'equal', color: '#ffb347' });
  tCmp.bind(cmpSig);
  const tTotal = wire.track({ id: 'total', label: '402 · total cycle (program)', high: 'total', low: '—', color: '#7ee081' });
  tTotal.bind(totalSig);
  const tPrint = wire.track({ id: 'print', label: '402 · typebars print (LIST)', high: 'print', low: '—', color: '#e3c06b' });
  tPrint.bind(printSig);
  const tSort = wire.track({ id: 'sorter', label: '082 sorter · card under the brush', high: 'card', low: '—', color: '#6fd3ff' });
  tSort.bind(brushSig);

  // ---- the Paper lens: one row per 402 cycle ------------------------------------------------------------
  paper.define('The 402, cycle by cycle', [
    { key: 'n', label: 'Cycle', predict: false },
    { key: 'kind', label: 'Cycle', hint: 'card: a card passes third reading; total: the feed stops and counters read out' },
    { key: 'card', label: 'Card at third reading', predict: false },
    { key: 'next', label: 'Next card (second reading)', predict: false },
    { key: 'cmp', label: 'Comparing', hint: 'Unequal when the wired columns differ between the next card and this one' },
    { key: 'added', label: 'Added', hint: 'What each counter told to add took in' },
    { key: 'readout', label: 'Read out', hint: 'Counters impulsed to total: their value, then 0' },
    { key: 'line', label: 'Printed', predict: false },
  ]);
  const short = (c: PunchedCard | null) => {
    if (!c) return '—';
    const it = items.get(c.id);
    return it ? `${it.street} ${streetByCode(it.street)?.name ?? ''} ${it.house}` : c.label || `#${c.id}`;
  };
  let lowerAt: EventHandle | null = null;
  offs.push(
    machine.cycled.on((c: CycleInfo) => {
      const t1 = sim.now + c.duration * 0.9;
      cardSig.set(c.kind === 'card');
      totalSig.set(c.kind === 'total');
      cmpSig.set(c.unequal.length > 0);
      printSig.set(!!c.printed);
      if (c.kind === 'card') tCard.mark(sim.now, t1, short(c.third), 1);
      if (c.kind === 'total') tTotal.mark(sim.now, t1, c.readout.map((r) => `${r.counter} ${r.value}`).join(' ') || (c.level ?? ''), 1);
      if (c.programStart) tCmp.mark(sim.now, t1, `${c.programStart} start`, 1);
      if (c.printed) tPrint.mark(sim.now, t1, lineText(c.printed).replace(/\s+/g, ' ').trim().slice(0, 32), 1);
      sim.cancel(lowerAt);
      lowerAt = sim.at(t1, () => {
        cardSig.set(false);
        totalSig.set(false);
        cmpSig.set(false);
        printSig.set(false);
      }, 'the cycle ends');
      paper.row({
        n: c.n,
        kind: c.kind === 'total' ? `total (${c.level})` : c.kind,
        card: short(c.third),
        next: short(c.second),
        cmp: c.kind !== 'card' ? '' : c.unequal.length ? `unequal (${c.unequal.join(', ')})` : 'equal',
        added: c.added.map((a) => `${a.counter} +${a.value}`).join(', ') || '—',
        readout: c.readout.map((r) => `${r.counter} ${r.value}`).join(', ') || '—',
        line: c.printed ? lineText(c.printed).replace(/\s+/g, ' ').trim() : '',
      });
    }),
    sorter.reader.rowSensed.on(() => brushSig.set(true)),
    sorter.dropped.on((d) => {
      brushSig.set(false);
      tSort.mark(sim.now - (60e6 / SORTER_CPM) * 0.6, sim.now, d.pocket, 1);
    }),
  );

  // ---- the operator's work ----------------------------------------------------------------------------
  const later = (t: Time, fn: () => void, label: string) => {
    const h = sim.at(t, () => {
      const i = pending.indexOf(h);
      if (i >= 0) pending.splice(i, 1);
      fn();
    }, label);
    pending.push(h);
  };
  const busy = () => sim.now < busyUntil || sorter.running || machine.running || place === 'to the sorter' || place === 'to the 402' || place === 'gathering';
  const occupy = (dt: Time) => (busyUntil = Math.max(busyUntil, sim.now) + dt);
  /** Cards waiting at the keypunch go into the deck when the operator next picks it up. */
  const takeFresh = () => {
    if (!fresh.length) return;
    deck.push(...fresh);
    fresh = [];
  };

  const sortOn = (column: number, zone = false, then?: () => void): boolean => {
    if (busy() || place !== 'tray') return false;
    takeFresh();
    if (!deck.length) return false;
    sorter.column = Math.max(1, Math.min(80, Math.round(column)));
    sorter.zone = zone;
    place = 'to the sorter';
    const t = occupy(WALK_US + LOAD_US);
    changed.emit();
    later(t, () => {
      sorter.load(deck);
      deck = [];
      place = 'sorter';
      changed.emit();
      sorter.run(() => {
        place = 'pockets';
        if (messageIds.size && column === field('street').from) courier.record('route', 'machine', 'the IBM 082 sorter', `on column ${column}: your letter’s cards dropped in pocket ${friend.street.code} with the rest of ${friend.street.name}’s mail`);
        changed.emit();
        then?.();
      });
    }, 'the operator loads the sorter');
    return true;
  };

  const gather = (then?: () => void): boolean => {
    if (busy() || place !== 'pockets') return false;
    place = 'gathering';
    const t = occupy(GATHER_US);
    changed.emit();
    later(t, () => {
      deck = sorter.gather();
      place = 'tray';
      changed.emit();
      then?.();
    }, 'the operator gathers the pockets');
    return true;
  };

  const runList = (then?: () => void): boolean => {
    if (busy() || place !== 'tray' || !machine.board.panel) return false;
    takeFresh();
    if (!deck.length) return false;
    place = 'to the 402';
    const t = occupy(WALK_US + LOAD_US);
    changed.emit();
    later(t, () => {
      machine.reset();
      machine.load(deck);
      deck = [];
      place = '402';
      const run: Run = { board: machine.board.panel?.name ?? '—', cards: machine.hopper.length, t0: sim.now, t1: sim.now, lines: [] };
      runs.push(run);
      const off = machine.stopped.on(() => {
        off();
        run.t1 = sim.now;
        run.lines = [...machine.report];
        // the operator files the cards back in the tray, in the order they ran
        deck = [...machine.stacker];
        machine.stacker.length = 0;
        for (const c of [machine.third, machine.second]) if (c) deck.push(c);
        machine.second = machine.third = null;
        deck.push(...machine.hopper.cards);
        machine.hopper.clear();
        place = 'tray';
        afterRun(run);
        changed.emit();
        then?.();
      });
      machine.start();
      changed.emit();
    }, 'the operator loads the 402 and presses START');
    return true;
  };

  // ---- the message ------------------------------------------------------------------------------------
  /** The letter as printed: for each of its cards, the message columns, read off the typebars the board sends them to. */
  const printedMessage = (run?: Run): string => {
    const r = run ?? runs[runs.length - 1];
    if (!r) return '';
    const f = field('what');
    const lines = r.lines.filter((l) => l.card && messageIds.has(l.card.id));
    lines.sort((a, b) => (items.get(a.card!.id)!.messageLine ?? 0) - (items.get(b.card!.id)!.messageLine ?? 0));
    let text = '';
    for (const l of lines) {
      for (let c = f.from; c <= f.to; c++) {
        const bar = machine.board.joined(hub.third(c)).find((h) => h.startsWith('alpha.') || h.startsWith('num.'));
        if (!bar) {
          text += ' ';
          continue;
        }
        const k = Number(bar.split('.')[1]);
        text += l.text[bar.startsWith('alpha.') ? k - 1 : 43 + k - 1] ?? ' ';
      }
    }
    return text.replace(/\s+$/, '');
  };

  const afterRun = (run: Run) => {
    // the list goes out with the carrier, if your letter is on it
    if (delivery || !run.lines.some((l) => l.card && messageIds.has(l.card.id))) return;
    const st = friend.street;
    const text = printedMessage(run);
    courier.record('decode', 'machine', 'the IBM 402', text ? `printed in the delivery list under ${st.name}: “${text}”` : 'your letter’s cards ran through, but the board sends none of its columns to the typebars');
    const departs = sim.now + TEAR_OFF_US;
    const km = STREET_KM[st.code] ?? 1;
    const arrives = departs + travelTime(km, 'foot');
    delivery = { departs, arrives, readAt: arrives + READ_US, street: st, text };
    later(departs, () => courier.record('carry', 'person', 'the mail carrier', `the printed delivery list, walked ${km} km to ${st.name}`), 'the carrier sets off');
    later(arrives, () => courier.record('deliver', 'person', 'the mail carrier', `at your friend’s door, ${FRIEND_HOUSE} ${st.name}`), 'the carrier reaches your friend');
    later(arrives + READ_US, () => {
      if (text) courier.receive(text);
      courier.record('understand', 'person', 'your friend', text || '(nothing of your letter was printed)');
      changed.emit();
    }, 'your friend reads the list');
    changed.emit();
  };

  const punchMessage = (text: string, then?: () => void): boolean => {
    const n = Array.from(text).length;
    const body = keypunchable(text);
    if (!n || !body.trim()) return false;
    const lines = messageLines(body);
    const total = Array.from(body).length;
    const first = messageIds.size;
    let done = 0;
    let typed = 0;
    let advanced = 0;
    lines.forEach((ln, i) => {
      const it: Item = { street: friend.street.code, house: FRIEND_HOUSE, charge: 0, to: friend.name, what: ln, messageLine: first + i };
      const card = new PunchedCard(IBM_80, `your letter, card ${first + i + 1}`);
      items.set(card.id, it);
      messageIds.add(card.id);
      letter.push(card);
      const proto = PunchedCard.ibm(cardText(it), CODE_SET);
      const positions: [number, number][] = [];
      for (let c = 0; c < 80; c++) for (const r of proto.column(c)) positions.push([r, c]);
      keypunch.cut(card, positions, (cd) => {
        fresh.push(cd);
        arrival.push(cd);
        done++;
        typed += Array.from(ln).length;
        // the writer's characters have gone out as their cards are punched
        const want = Math.round((n * typed) / total);
        if (want > advanced) {
          courier.advance(want - advanced);
          advanced = want;
        }
        courier.record('encode', 'person', 'the keypunch operator', `${done} card${done === 1 ? '' : 's'} punched for ${FRIEND_HOUSE} ${friend.street.name}: “${lines.slice(0, done).join('').trimEnd()}”`);
        courier.record('hold', 'machine', 'the card file', `your letter on ${done} card${done === 1 ? '' : 's'} in the day’s deck`);
        changed.emit();
        if (done === lines.length) then?.();
      });
    });
    changed.emit();
    return true;
  };

  // ---- auto-carry: the mail room's round, with the standard board ----------------------------------------
  let autoBusy = false;
  const printsMessage = () => {
    const f = field('what');
    for (let c = f.from; c <= f.to; c++) if (machine.board.joined(hub.third(c)).some((h) => h.startsWith('alpha.'))) return true;
    return false;
  };
  /** Keep trying `act` until the operator can do it, then go on. */
  const when = (act: (next: () => void) => boolean, next: () => void) => {
    const go = () => {
      if (!act(next)) later(sim.now + sec(2), go, 'the operator waits');
    };
    go();
  };
  const carry = (opts: { maxChars?: number } = {}) => {
    if (autoBusy) return;
    const rest = Array.from(courier.remaining());
    if (!rest.length) return;
    const n = Math.min(rest.length, Math.max(1, Math.floor(opts.maxChars ?? rest.length)));
    autoBusy = true;
    const punched = punchMessage(rest.slice(0, n).join(''), () => {
      const toTray = (next: () => void) => {
        if (place === 'pockets') return gather(next);
        if (place === 'tray' && !busy()) {
          next();
          return true;
        }
        return false;
      };
      when(toTray, () =>
        when(
          (nx) => sortOn(field('street').from, false, nx),
          () =>
            when(
              (nx) => gather(nx),
              () => {
                if (!printsMessage()) insertPanel(standard);
                when(
                  (nx) => runList(nx),
                  () => (autoBusy = false),
                );
              },
            ),
        ),
      );
    });
    if (!punched) {
      // nothing the keypunch can punch (no keys for it): those characters are lost here
      courier.advance(n);
      courier.record('encode', 'person', 'the keypunch operator', 'no keys on the keypunch for these characters');
      autoBusy = false;
    }
  };

  // ---- boards --------------------------------------------------------------------------------------------------
  const insertPanel = (p: ControlPanel) => {
    if (machine.running || machine.board.panel === p) return;
    const i = rack.indexOf(p);
    if (i >= 0) rack.splice(i, 1);
    if (onTable === p) onTable = null;
    const out = machine.board.insert(p);
    if (out) rack.push(out);
    changed.emit();
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'IBM card code (026 keypunch, commercial set)',
    encode: (text) => encodeCard(keypunchable(text), CODE_SET),
    decode: (units) => decodeCard(units, CODE_SET),
    carry,
  };

  const streetTotals = (run?: Run): StreetCheck[] => {
    const r = run ?? runs[runs.length - 1];
    if (!r) return [];
    const want = new Map<number, number>();
    const cards = new Map<number, number>();
    for (const l of r.lines) {
      const it = l.card ? items.get(l.card.id) : undefined;
      if (!it) continue;
      want.set(it.street, (want.get(it.street) ?? 0) + it.charge);
      cards.set(it.street, (cards.get(it.street) ?? 0) + 1);
    }
    const from = LIST_FORMAT.charge.num;
    const width = field('charge').to - field('charge').from + 1;
    const out: StreetCheck[] = [];
    for (const st of STREETS) {
      if (!cards.has(st.code)) continue;
      // the total line straight after the street's last card line
      let got = NaN;
      for (let i = 0; i < r.lines.length; i++) {
        const l = r.lines[i];
        if (l.kind !== 'card' || !l.card || items.get(l.card.id)?.street !== st.code) continue;
        const nxt = r.lines[i + 1];
        if (nxt?.kind === 'total' && nxt.level !== 'final') {
          // where the standard board prints it; or else the first number on the total line, wherever it was wired
          got = numberAt(nxt, from, from + width - 1);
          if (Number.isNaN(got)) {
            const m = /\d+/.exec(nxt.text.slice(43)) ?? /\d+/.exec(nxt.text);
            got = m ? Number(m[0]) : NaN;
          }
        }
      }
      out.push({ street: st, cards: cards.get(st.code)!, want: want.get(st.code)!, got });
    }
    return out;
  };

  const sortedByStreet = () => {
    if (!deck.length) return false;
    let last = -1;
    for (const c of deck) {
      const v = Number(readFieldOf(c, field('street')));
      if (v < last) return false;
      last = v;
    }
    return true;
  };

  const inDeck = () => deck.length + fresh.length + sorter.hopper.length + sorter.inPockets + machine.hopper.length + machine.stacker.length + (machine.second ? 1 : 0) + (machine.third ? 1 : 0);

  return {
    machine,
    sorter,
    keypunch,
    get deck() {
      return deck;
    },
    get fresh() {
      return fresh;
    },
    letter,
    cardCount: () => inDeck() + (keypunch.queued > 0 ? letter.filter((c) => !fresh.includes(c) && !arrival.includes(c)).length : 0),
    get place() {
      return place;
    },
    items,
    rack,
    get onTable() {
      return onTable;
    },
    runs,
    changed,
    get busy() {
      return busy();
    },
    boards: { standard, plain, blank },
    sortOn,
    gather,
    runList,
    takeOut() {
      if (machine.running) return null;
      const p = machine.board.remove();
      if (!p) return null;
      if (onTable) rack.push(onTable);
      onTable = p;
      changed.emit();
      return p;
    },
    insert: insertPanel,
    toTable(p) {
      const i = rack.indexOf(p);
      if (i < 0) return;
      rack.splice(i, 1);
      if (onTable) rack.push(onTable);
      onTable = p;
      changed.emit();
    },
    newBoard() {
      const p = blankPanel(`New board ${allBoards.length - 2}`);
      allBoards.push(p);
      offs.push(watch(p));
      if (onTable) rack.push(onTable);
      onTable = p;
      changed.emit();
      return p;
    },
    unsort() {
      if (busy() || place !== 'tray') return;
      takeFresh();
      const set = new Set(deck);
      deck = arrival.filter((c) => set.has(c));
      changed.emit();
    },
    punchMessage,
    setFriend(name, placeName) {
      friend = { name: keypunchable(name).trim().slice(0, 10) || 'FRIEND', street: streetForPlace(placeName) ?? STREETS[0] };
      changed.emit();
    },
    friendStreet: () => friend.street,
    sortedByStreet,
    streetTotals,
    printedMessage,
    get delivery() {
      return delivery;
    },
    wiring() {
      const all = new Set(allBoards);
      let laid = 0;
      let pulled = 0;
      for (const p of all) {
        laid += p.laid;
        pulled += p.pulled;
      }
      return { laid, pulled, first: firstWire, last: lastWire };
    },
    adapter,
    state() {
      const last = runs[runs.length - 1];
      const checks = last ? streetTotals(last) : [];
      return {
        'cards in the day’s deck': inDeck(),
        'the deck is': place === 'tray' ? 'in the tray' : place === 'pockets' ? 'in the sorter’s pockets' : place,
        'in order by street': sortedByStreet(),
        'board in the 402': machine.board.panel?.name ?? 'none',
        'board on the wiring table': onTable?.name ?? '—',
        'sorter column': sorter.column,
        'sorter passes': sorter.passes,
        '402 runs': runs.length,
        'lines printed (last run)': last?.lines.length ?? 0,
        'street totals right (last run)': `${checks.filter((s) => s.got === s.want).length} of ${checks.length}`,
        'your letter': delivery ? (sim.now >= delivery.readAt ? 'read by your friend' : sim.now >= delivery.departs ? 'out with the carrier' : 'on the printed list') : messageIds.size ? 'punched, in the deck' : '—',
      };
    },
    dispose() {
      for (const h of pending) sim.cancel(h);
      sim.cancel(lowerAt);
      for (const o of offs) o();
      machine.dispose();
      sorter.dispose();
      keypunch.dispose();
      changed.clear();
    },
  };
}
