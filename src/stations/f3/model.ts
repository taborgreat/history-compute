/**
 * F3 · Batch processing, punched cards and FORTRAN: the headless bench.
 *
 * Monday 13 June 1960, a university computing centre's IBM 704. Your mailing
 * program is on cards (punched from your coding sheet by the keypunch
 * operators) with the name-and-address cards behind it. You hand the deck in
 * at the window; the centre (center.ts) runs it in its turn; hours later the
 * printout is in your pigeonhole. A typo in one card means the whole wait
 * again.
 *
 * The message: the letter is punched into the program's FORMAT 4 (the
 * keypunch operator encodes it), handed in with the deck (send), carried by
 * the operators to the reader and on tape to the 1401 (carry), held on cards
 * and in core (hold), printed once for each of fifty people by the program
 * (route) on the 1403 (decode), filed in your pigeonhole (deliver); your
 * friend's copy is mailed and read.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { decodeCard, encodeCard } from '../../codes/card';
import { Emitter } from '../../core/emitter';
import { minutes, sec, type Time } from '../../core/time';
import { PunchedCard } from '../../parts/punched-card';
import { fortranText } from '../../systems/cpu/machines/ibm704-bcd';
import { col80 } from '../../systems/cpu/machines/ibm704-fortran';
import { trimWire } from '../../systems/cpu/trace';
import { Center, RENT_PER_HOUR, type Job } from './center';
import { dataCards, letterCardRange, letterLines, letterOf, PEOPLE, programCards, typo, TYPO_CARD } from './deck';
import { Keypunch, OPERATOR_KEY_US, PROGRAMMER_KEY_US, type Typist } from './keypunch';

export const YOU = 'A. PROGRAMMER';
export const JOB_TITLE = 'LETTERS TO FIFTY PEOPLE';
/** Walking a deck to the window, or to the pigeonholes and back (assumed). */
export const WINDOW_WALK: Time = minutes(1);

const DOES: Record<Step, Doer> = {
  write: 'none', // the letter was written before it came to the keypunch
  encode: 'person', // the keypunch operator punches it into FORMAT 4's Hollerith fields
  send: 'person', // you hand the deck in at the window
  carry: 'person', // the operators carry decks to the reader and the output tape to the 1401
  route: 'machine', // the program prints one letter for each name card
  hold: 'machine', // the cards, then the 704's core
  deliver: 'person', // the clerk files the printout in your pigeonhole
  decode: 'machine', // the 1403 prints the BCD characters as letters
  understand: 'person', // your friend reads the copy you mail
  reply: 'none',
};

export type DeckAt = 'desk' | 'keypunch' | 'walking' | 'centre';
export type YouAt = 'desk' | 'keypunch' | 'window' | 'pigeonholes';

export interface F3Model extends StationModel {
  readonly center: Center;
  readonly keypunch: Keypunch;
  readonly changed: Emitter<void>;
  /** Your deck, program then data. */
  readonly deck: PunchedCard[];
  /** How many of the deck's cards are the program (the rest are the name cards). */
  readonly programCards: number;
  deckAt: DeckAt;
  /** Where you are, and since when (for the figure). */
  you: { at: YouAt; from: YouAt; t0: Time; t1: Time };
  /** Each time you handed the deck in, newest last. */
  readonly runs: Job[];
  /** The job in the centre now, if any. */
  readonly current: Job | null;
  /** The printout you have collected from your pigeonhole (the last one). */
  collected: Job | null;
  /** The text of every card as punched (what the reader would read). */
  cardTexts(): string[];
  /** One card's text. */
  cardText(i: number): string;
  handIn(): boolean;
  /** Take your printout (and deck) out of the pigeonhole. */
  collect(): boolean;
  /** Punch new cards for the lines that differ from the deck's (you, at the keypunch); returns the cards to punch. */
  punchChanged(lines: string[], by?: Typist): number;
  /** Put the mission's mispunched card in the deck. */
  useTypo(): void;
  /** What is happening with your deck, in plain words. */
  status(): string;
  /** Hours and dollars: turnaround of a run, and the 704 time it used. */
  turnaround(job: Job): Time | null;
  cost(job: Job): number;
  setTrace(on: boolean): void;
}

export function createF3(ctx: ModelContext): F3Model {
  const { sim, courier, wire, paper } = ctx;
  sim.clockStart = 9;
  sim.calendar = { year: 1960, month: 6, day: 13 };
  const changed = new Emitter<void>();
  const center = new Center(sim, { paper }, { backlog: (ctx.params.backlog as number | undefined) ?? 6 });
  const keypunch = new Keypunch(sim);
  const friend = (): [string, string, string] => ['YOUR FRIEND', '1 FAR AWAY ROAD', 'ANYTOWN, U.S.A.'];

  // --- the deck, punched from your coding sheet this morning ---------------------------------------------
  const startText = courier.remaining() || courier.message?.text || 'MEET ME AT NOON.';
  let letterText = fortranText(startText);
  const prog = programCards(startText);
  const data = dataCards(PEOPLE, friend());
  const deck: PunchedCard[] = [...prog, ...data].map((t) => PunchedCard.ibm(t, '026-fortran', t.trimEnd()));
  let programLen = prog.length;
  if (courier.remaining()) courier.record('encode', 'person', 'the keypunch operator', `FORMAT 4: ${letterLines(startText).join(' / ')}`, 'punched from your coding sheet this morning');

  // --- the Wire lens: the deck's journey, the reader, the 704, the printer -------------------------------
  wire.span = minutes(30);
  const journey = wire.sequence({ id: 'deck', label: 'Your deck', lanes: ['You', 'In-tray', 'Card reader', '704', 'Output tape', '1403', 'Pigeonhole'] });
  const tReader = wire.track({ id: 'reader', label: 'Card reader (IBM 711)', kind: 'digital', high: 'card', low: '' });
  const tCpu = wire.track({ id: '704', label: 'IBM 704', kind: 'digital', high: 'busy', low: 'idle' });
  const tPrinter = wire.track({ id: '1403', label: '1403 line printer', kind: 'digital', high: 'printing', low: '' });
  tReader.push(0, 0);
  tCpu.push(center.running ? 1 : 0, 0);
  tPrinter.push(0, 0);
  const printedBytes = wire.bytes({ id: 'printed', label: 'Printed for you (1403)' });
  let sinceTrim = 0;
  center.reader.reader.sensed.on(({ card, t }) => {
    tReader.push(1, t - 200_000);
    tReader.push(0, t);
    tReader.mark(t - 200_000, t, (card.label || '').trim().slice(0, 12) || 'card', 1);
    if (++sinceTrim > 300) {
      sinceTrim = 0;
      trimWire(wire);
    }
  });
  let lastJob: Job | null = null;
  center.changed.on(() => {
    const busy = center.running;
    if (busy !== lastJob) {
      const t = sim.now;
      if (lastJob?.ended) tCpu.mark(lastJob.started ?? t, lastJob.ended, `JOB ${lastJob.id} ${lastJob.mine ? '(YOURS)' : lastJob.owner}`, 2);
      tCpu.push(busy ? 1 : 0, t);
      lastJob = busy;
    }
    changed.emit();
  });
  center.printer.printed.on((l) => {
    tPrinter.push(1, l.t0);
    tPrinter.push(0, l.t1);
    const mine = runs.find((r) => l.tag === `job ${r.id}`);
    if (mine) printedBytes.push(l.text + '\n', 'rx', l.t1);
  });

  // --- your jobs, and the message along with them ---------------------------------------------------------
  const runs: Job[] = [];
  let collected: Job | null = null;
  let deckAt: DeckAt = 'desk';
  let you: F3Model['you'] = { at: 'desk', from: 'desk', t0: 0, t1: 0 };
  /** Code points of the message the deck in the centre carries (advanced on the courier at hand-in). */
  let carrying: { chars: number; text: string; letter: string[]; job: Job | null; delivered?: boolean } | null = null;
  let pendingAdvance = 0;
  let trace = true;
  const moveYou = (to: YouAt, dur: Time) => {
    you = { at: to, from: you.at, t0: sim.now, t1: sim.now + dur };
    changed.emit();
  };

  const seen = new Set<string>();
  const first = (job: Job, what: string) => {
    const k = `${job.id}:${what}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  };
  const watchJob = (job: Job) => {
    const off = center.changed.on(() => {
      if (job.status === 'hopper' && job.collected !== undefined && first(job, 'collected')) {
        journey.send({ t0: job.handedIn, t1: job.collected, from: 'In-tray', to: 'Card reader', label: 'the operator carries the in-tray to the reader' });
        courier.record('carry', 'person', 'the 704 operator', 'decks carried from the window to the card reader');
      }
      if (job.status === 'compiling' && first(job, 'read')) {
        journey.send({ t0: job.started ?? sim.now, t1: sim.now, from: 'Card reader', to: '704', label: `${job.source?.length ?? 0} source cards, 250 a minute` });
        courier.record('hold', 'machine', 'the cards, then the 704’s core', `FORMAT 4 in core as BCD, six characters to a word`);
      }
      if (job.status === 'running' && first(job, 'run')) {
        courier.record('route', 'machine', 'the mailing program', 'one letter for each name card read');
      }
      if ((job.status === 'on-tape' || job.status === 'printing' || job.status === 'filed') && first(job, 'tape')) {
        journey.send({ t0: job.compiled ?? job.started ?? sim.now, t1: job.ended ?? sim.now, from: '704', to: 'Output tape', label: `${job.printout.length} lines (${job.result})` });
      }
      if (job.printed && first(job, 'printed')) {
        journey.send({ t0: job.ended ?? sim.now, t1: job.printed, from: 'Output tape', to: '1403', label: 'the tape goes to the 1401; the 1403 prints it' });
        if (carrying?.job === job) {
          const printed = friendsLetter(job, carrying.letter, carrying.text);
          if (printed !== null) {
            courier.receive(printed);
            courier.record('decode', 'machine', 'the 1403 line printer', printed.trim());
            carrying.delivered = true;
          }
        }
      }
      if (job.status === 'filed') {
        off();
        journey.send({ t0: job.printed ?? sim.now, t1: job.filed ?? sim.now, from: '1403', to: 'Pigeonhole', label: 'torn off and filed with the deck' });
        if (carrying?.job === job) {
          courier.record('deliver', 'person', 'the clerk', `the printout in ${YOU}'s pigeonhole`, job.result === 'ok' ? '50 letters' : 'an error listing: no letters');
          if (carrying.delivered) {
            if (courier.message?.received) courier.record('understand', 'person', 'your friend', courier.message.received, 'the copy addressed to your friend, mailed');
            carrying = null;
          } else carrying.job = null; // nothing printed: the letter is still in the deck, waiting for the next run
        }
        changed.emit();
      }
    });
  };

  /** The message as the 1403 printed it in your friend's letter (the name card's line, then DEAR FRIEND, then the letter). */
  const friendsLetter = (job: Job, letter: string[], sent: string): string | null => {
    if (job.result !== 'ok') return null;
    const lines = job.printout.map((l) => center.printer.visible(l.slice(1)));
    let at = -1;
    for (let i = lines.length - 1; i >= 0; i--)
      if (lines[i] === 'YOUR FRIEND') {
        at = i;
        break;
      }
    if (at < 0) return null;
    const dear = lines.indexOf('DEAR FRIEND,', at);
    if (dear < 0) return null;
    const body = lines.slice(dear + 1, dear + letter.length).map((l) => l.trim());
    // a line break in the letter stands where the message had a space; spaces at its ends are kept with it
    return (/^\s/.test(sent) ? ' ' : '') + body.join(' ') + (/\s$/.test(sent) && body.join('') ? ' ' : '');
  };

  const handIn = (): boolean => {
    if (deckAt !== 'desk' || keypunch.busy) return false;
    deckAt = 'walking';
    moveYou('window', WINDOW_WALK);
    sim.after(WINDOW_WALK, () => {
      const job: Job = { id: 0, owner: YOU, title: JOB_TITLE, mine: true, deck: [...deck], cards: deck.length, status: 'in-tray', handedIn: sim.now, machineUs: 0, printout: [] };
      center.handIn(job);
      runs.push(job);
      deckAt = 'centre';
      journey.send({ t0: you.t0, t1: sim.now, from: 'You', to: 'In-tray', label: `JOB ${job.id}: ${deck.length} cards` });
      // the letter goes out with the deck
      const letter = letterOf(deck.slice(...range()).map((c) => cardText(c)));
      if (pendingAdvance > 0) {
        const text = Array.from(courier.remaining()).slice(0, pendingAdvance).join('');
        courier.advance(pendingAdvance);
        carrying = { chars: pendingAdvance, text, letter, job };
        pendingAdvance = 0;
      } else if (carrying && !carrying.job) {
        carrying.job = job;
        carrying.letter = letter;
      }
      courier.record('send', 'person', 'you, at the window', `JOB ${job.id}: ${deck.length} cards, the letter in FORMAT 4`);
      watchJob(job);
      moveYou('desk', WINDOW_WALK);
      changed.emit();
    }, 'you hand the deck in at the window');
    changed.emit();
    return true;
  };

  const range = (): [number, number] => {
    const [a, b] = letterCardRange(deck.slice(0, programLen).map((c) => cardText(c)));
    return [a, b + 1];
  };

  const cardText = (c: PunchedCard): string => col80(c.ibmText('026-fortran').replace(/�/g, ' '));

  const collect = (): boolean => {
    const mine = center.pigeonholes.get(YOU);
    if (!mine?.length || deckAt !== 'centre') return false;
    const job = mine.shift()!;
    moveYou('pigeonholes', WINDOW_WALK);
    sim.after(WINDOW_WALK, () => {
      collected = job;
      deckAt = 'desk';
      moveYou('desk', WINDOW_WALK);
      changed.emit();
    }, 'you take your printout and deck from the pigeonhole');
    return true;
  };

  /** Replace the cards whose text differs; you (or the operator) punch them at the keypunch. */
  const punchChanged = (lines: string[], by: Typist = 'you'): number => {
    if (deckAt !== 'desk' || keypunch.busy) return 0;
    const now = deck.map((c) => cardText(c).replace(/\s+$/, ''));
    const want = lines.map((l) => col80(l).replace(/\s+$/, ''));
    const todo: { i: number; text: string }[] = [];
    for (let i = 0; i < want.length; i++) if (now[i] !== want[i]) todo.push({ i, text: want[i] });
    const extra = now.length - want.length;
    if (!todo.length && extra <= 0) return 0;
    deckAt = 'keypunch';
    moveYou('keypunch', sec(20));
    keypunch.punchCards(
      todo.map((t) => t.text),
      by,
      (cards) => {
        cards.forEach((c, k) => (todo[k].i < deck.length ? (deck[todo[k].i] = c) : deck.push(c)));
        if (extra > 0) deck.splice(want.length, extra);
        programLen = Math.min(programLen, deck.length);
        const end = deck.findIndex((c) => cardText(c).slice(6, 72).replace(/ /g, '') === 'END' && cardText(c)[0] !== 'C');
        if (end >= 0) programLen = end + 1;
        deckAt = 'desk';
        moveYou('desk', sec(20));
        changed.emit();
      },
      by === 'you' ? PROGRAMMER_KEY_US : OPERATOR_KEY_US,
    );
    changed.emit();
    return todo.length;
  };

  // --- auto-carry: the keypunch operator punches the letter, you hand the deck in --------------------------
  const carry = (opts: { maxChars?: number } = {}) => {
    const remaining = Array.from(courier.remaining());
    if (!remaining.length || carrying) return;
    const n = Math.min(remaining.length, opts.maxChars ?? remaining.length);
    const want = remaining.slice(0, n).join('');
    const go = () => {
      pendingAdvance = n;
      handIn();
    };
    // the cards as the coding sheet has them, with this letter in FORMAT 4
    const sheet = [...programCards(want), ...dataCards(PEOPLE, friend())];
    const current = deck.map((c) => cardText(c).replace(/\s+$/, ''));
    const differs = sheet.some((l, i) => current[i] !== col80(l).replace(/\s+$/, '')) || current.length !== sheet.length;
    const whenFree = () => {
      if (deckAt === 'centre') return; // already handed in: it carries what it carries
      if (deckAt !== 'desk' || keypunch.busy) return void sim.after(sec(5), whenFree, 'waiting for the keypunch');
      if (!differs) return go();
      punchChanged(sheet, 'the keypunch operator');
      courier.record('encode', 'person', 'the keypunch operator', `FORMAT 4: ${letterLines(want).join(' / ')}`);
      const wait = () => (deckAt === 'desk' ? go() : void sim.after(sec(1), wait, 'the keypunch operator punches'));
      sim.after(sec(1), wait, 'the keypunch operator punches');
    };
    whenFree();
  };

  // a deck handed in by hand carries whatever its FORMAT 4 says: the rest of the message, if it matches
  const handInByHand = handIn;
  const handInModel = (): boolean => {
    if (!carrying && deckAt === 'desk') {
      const letter = letterOf(deck.slice(...range()).map((c) => cardText(c)));
      const text = letter.slice(0, -1).map((l) => l.trim()).join(' ');
      const rem = fortranText(courier.remaining()).replace(/\s+/g, ' ').trim();
      if (rem && text && rem === text) pendingAdvance = Array.from(courier.remaining()).length;
    }
    return handInByHand();
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'IBM card code (026 FORTRAN), BCD in the 704',
    encode: (text) => encodeCard(fortranText(text), '026-fortran'),
    decode: (units) => decodeCard(units, '026-fortran'),
    carry,
  };

  const model: F3Model = {
    adapter,
    center,
    keypunch,
    changed,
    deck,
    get programCards() {
      return programLen;
    },
    get deckAt() {
      return deckAt;
    },
    set deckAt(v: DeckAt) {
      deckAt = v;
    },
    get you() {
      return you;
    },
    set you(v) {
      you = v;
    },
    runs,
    get current() {
      return runs.find((r) => r.status !== 'filed') ?? null;
    },
    get collected() {
      return collected;
    },
    set collected(v) {
      collected = v;
    },
    cardTexts: () => deck.map(cardText),
    cardText: (i) => (deck[i] ? cardText(deck[i]) : ''),
    handIn: handInModel,
    collect,
    punchChanged,
    useTypo() {
      const t = cardText(deck[TYPO_CARD]);
      deck[TYPO_CARD] = PunchedCard.ibm(typo(t), '026-fortran', typo(t).trimEnd());
      changed.emit();
    },
    status() {
      const job = model.current;
      if (deckAt === 'keypunch') return `At the keypunch: ${keypunch.typist === 'you' ? 'you are' : 'the keypunch operator is'} punching cards (column ${keypunch.column + 1}).`;
      if (deckAt === 'walking') return 'You are taking the deck to the window.';
      if (!job) {
        const waiting = center.pigeonholes.get(YOU)?.[0];
        if (waiting) return `JOB ${waiting.id} is back: your printout and deck have been in your pigeonhole since ${clock(sim, waiting.filed!)}. Collect them.`;
        if (collected) return collected.result === 'ok' ? `Your printout is on your desk: ${countLetters(collected)} letters. Turnaround ${fmtH(model.turnaround(collected))}.` : `Your printout came back with ${collected.errors?.length ?? 0} error${(collected.errors?.length ?? 0) === 1 ? '' : 's'}. Fix the card and hand the deck in again.`;
        return `Your deck (${deck.length} cards) is on your desk. Hand it in at the window.`;
      }
      switch (job.status) {
        case 'in-tray':
          return `JOB ${job.id} is in the in-tray (handed in ${clock(sim, job.handedIn)}). The operator collects it at ${center.nextCollection !== null ? clock(sim, center.nextCollection) : 'the next half hour'}.`;
        case 'hopper':
          return `JOB ${job.id} is in the card reader's hopper, ${center.ahead(job)} job${center.ahead(job) === 1 ? '' : 's'} ahead of it.`;
        case 'setup':
          return `JOB ${job.id}: the operator is loading your deck.`;
        case 'reading':
          return `JOB ${job.id}: the card reader is reading your source deck.`;
        case 'compiling':
          return `JOB ${job.id}: FORTRAN is compiling your program.`;
        case 'running':
          return `JOB ${job.id}: your program is running (${center.runner.count.toLocaleString('en-US')} orders).`;
        case 'on-tape':
          return `JOB ${job.id} finished at ${clock(sim, job.ended!)}; its printout is on the output tape, which goes to the 1401 at ${center.nextTapeChange !== null ? clock(sim, center.nextTapeChange) : 'the hour'}.`;
        case 'printing':
          return `JOB ${job.id} is printing on the 1403.`;
        default:
          return `JOB ${job.id} is in your pigeonhole.`;
      }
    },
    turnaround: (job) => (job.filed !== undefined ? job.filed - job.handedIn : null),
    cost: (job) => (job.machineUs / 3.6e9) * RENT_PER_HOUR,
    setTrace(on) {
      trace = on;
      center.runner.trace = on;
    },
    state() {
      const job = model.current ?? runs[runs.length - 1] ?? null;
      return {
        deckAt,
        cards: deck.length,
        programCards: programLen,
        runs: runs.length,
        job: job ? { id: job.id, status: job.status, result: job.result ?? null, errors: job.errors?.length ?? 0, handedIn: job.handedIn, filed: job.filed ?? null, machineUs: job.machineUs } : null,
        collected: collected ? { id: collected.id, result: collected.result ?? null, letters: countLetters(collected) } : null,
        status: model.status(),
        letter: letterText,
        trace,
      };
    },
    dispose() {
      keypunch.dispose();
      center.dispose();
      changed.clear();
    },
  };
  // keep the letter text the bench shows in step with the deck
  changed.on(() => {
    const l = letterOf(deck.slice(...range()).map((c) => cardText(c)));
    letterText = l.slice(0, -1).map((s) => s.trim()).join(' ');
  });
  return model;
}

/** How many letters a printout holds (pages that begin with a name, then DEAR FRIEND). */
export function countLetters(job: Job): number {
  let n = 0;
  for (const l of job.printout) if (l.slice(1).trim() === 'DEAR FRIEND,') n++;
  return n;
}

export function clock(sim: { timeOfDay(t?: number): number | null }, t: Time): string {
  const h = sim.timeOfDay(t) ?? 0;
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function fmtH(t: Time | null): string {
  if (t === null) return '—';
  const total = Math.round(t / 6e7);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}

