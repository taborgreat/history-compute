/**
 * M5's mission (spec: "Total a merchant's accounts of 20 entries on the board,
 * then again on paper, and send back the total. The wall: every step is by
 * hand, and the time grows with every digit."). It runs on v2, where the
 * board and the paper sit side by side. Goals are read from the model only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import { BOARD_PACE, CountingBoard } from '../../parts/abacus/model';
import type { M5Model } from './model';
import { digitCount, entriesOf, PEN_PACE, stepTime, total, writtenSteps, type Entry } from './written';

type Ctx = MissionContext<M5Model>;

export const QUESTION = 'From your partner at Bugia: send me the total of our twenty accounts for this season, so that we may settle before the ships sail.';

/** Time on the board for twenty entries, by the same planner and pace as the bench, µs. */
export function boardTimeFor(entries: Entry[]): number {
  const b = new CountingBoard(9);
  let t = 0;
  for (const e of entries) {
    t += String(e.amount).length * 300_000;
    for (const m of b.planAdd(e.amount)) {
      b.apply(m);
      t += CountingBoard.moveTime(m, BOARD_PACE);
    }
  }
  return t;
}

/** Time on paper for twenty entries, step by step, µs. */
export function paperTimeFor(entries: Entry[]): number {
  const d = digitCount(entries);
  return writtenSteps(entries).reduce((t, s) => t + stepTime(s, PEN_PACE, d), 0);
}

export const accountsMission: MissionDef<M5Model> = {
  id: 'accounts',
  version: 'v2',
  brief:
    'A letter from your partner at Bugia asks for the total of your twenty accounts. Total them on the counting board, then again in writing with the new figures, check that the two agree, and send the total back by ship.',
  setup(thread) {
    thread.setPlaces({ you: 'Pisa', friend: 'Bugia' });
    thread.write(QUESTION, { from: 'friend', to: 'you', who: 'your partner at Bugia' });
  },
  start(c) {
    c.model.setQuestion();
  },
  goals: [
    { text: 'Total the twenty entries on the counting board', done: (c) => c.model.reckoner.phase === 'done' },
    { text: 'Total them again in writing, column by column', done: (c) => c.model.pen?.phase === 'done' },
    { text: 'The board and the paper give the same total', done: (c) => c.model.reckoner.result !== null && c.model.reckoner.result === c.model.pen?.result },
    { text: 'The total reaches Bugia by ship', done: (c) => c.model.answerDelivered },
  ],
  wall: {
    text(c: Ctx) {
      const m = c.model;
      const d = digitCount(m.entries);
      const b = m.reckoner.took;
      const p = m.pen?.took ?? null;
      const six = entriesOf(6);
      const j = m.letter.journey;
      return (
        `Twenty entries, ${d} figures, total ${total(m.entries)} bezants. ` +
        `${b !== null ? `On the board it took ${formatDuration(b)}: ${m.reckoner.moves} moves of the hand and ${m.reckoner.carries} carries. ` : ''}` +
        `${p !== null ? `On paper, ${formatDuration(p)}: ${m.pen!.steps.length} steps, every digit added and every carry written. ` : ''}` +
        `Every step is a hand's, and the time grows with every digit: twenty entries of six figures would take about ${formatDuration(boardTimeFor(six))} on the board and ${formatDuration(paperTimeFor(six))} on paper. ` +
        `${j ? `The answer then spent ${((j.arrivesAt - j.departsAt) / 8.64e10).toFixed(1)} days at sea. ` : ''}` +
        `The figures made the work checkable and the record permanent, but every sum still waited for a person.`
      );
    },
  },
  next: 'm7',
};

export const missions = [accountsMission];
