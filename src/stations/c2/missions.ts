/**
 * C2's missions. The spec's: "A letter asks for a table of squares. Compute it
 * with no mistakes. The wall: it was never built in its day; gears were too
 * slow and too costly. It needed electricity." On Difference Engine No. 2 (v2).
 * And on the Analytical Engine (v3): run Lovelace's Note G to its Bernoulli number.
 * Goals read the message, the clock and the model only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, hours } from '../../core/time';
import { bName } from './analytical';
import type { C2Model } from './model';
import { Q } from './rational';

type Ctx = MissionContext<C2Model>;

export const SQUARES_WANTED = 50;

export const SQUARES_LETTER =
  'Dear friend, they say your engine makes tables by wheels alone, without a single error. Pray send me the squares of the numbers from 1 to 50: every table of squares I can buy is full of misprints. Your friend in Birmingham.';

/** The engine's printed table holds the squares 1² … n² in order, every one right. */
export function squaresPrinted(c: Ctx, n = SQUARES_WANTED): boolean {
  const lines = c.model.tableLines();
  if (lines.length < n) return false;
  return lines.slice(0, n).every((l, i) => l.x === BigInt(i + 1) && l.value === BigInt((i + 1) * (i + 1)));
}

function answerHasSquares(c: Ctx): boolean {
  const l = c.model.answerRead;
  if (!l) return false;
  for (let i = 1; i <= SQUARES_WANTED; i++) if (!l.text.includes(`${i}: ${i * i}`)) return false;
  return true;
}

export const squaresMission: MissionDef<C2Model> = {
  id: 'squares',
  version: 'v2',
  brief:
    'A letter from Birmingham asks for a table of the squares from 1 to 50, without a single error. Set Difference Engine No. 2 for squares (the Code lens or the panel), turn the crank (four turns a result: hold the space bar, or press Run), let it print fifty lines, and send the printed table back by post.',
  setup(thread) {
    thread.setPlaces({ you: 'London', friend: 'Birmingham' });
    thread.write(SQUARES_LETTER, { from: 'friend', to: 'you', station: 'c2', who: 'your friend' });
  },
  start(c) {
    c.model.setupPreset('euler');
    c.model.letterArrives(hours(20));
  },
  goals: [
    { text: 'Read the letter', done: (c) => c.model.questionRead },
    { text: 'Set the engine for squares, starting at 1', done: (c) => !!c.model.de.table && c.model.de.table.x0 === 1n && [1n, 2n, 7n, 12n].every((x) => c.model.de.table!.f(x) === x * x) },
    { text: `The engine prints the squares of 1 to ${SQUARES_WANTED}, without one error`, done: (c) => squaresPrinted(c) },
    { text: 'Your table reaches Birmingham', done: (c) => answerHasSquares(c) },
  ],
  wall: {
    text(c) {
      const de = c.model.de;
      const cs = de.carryStats();
      const per = de.turnUs * 4;
      return (
        `You turned the crank ${de.turns} times for ${de.results} results. The engine made ${cs.carries} carries by itself, the longest running ${cs.longest} wheels up a column in one sweep, ` +
        `and printed every square without an error, ${formatDuration(de.results * per)} of cranking at ${formatDuration(per)} a result (one result every 6 seconds at best, Swade). ` +
        `A table of 10,000 squares would be 40,000 turns, nearly 17 hours at the crank. And Babbage never had this engine: the Treasury stopped paying for Difference Engine No. 1 after £17,500, ` +
        `with only a demonstration piece of about 2,000 parts finished; No. 2, 8,000 parts and five tons, waited until the Science Museum built it in 1991. ` +
        `Gears were too slow and too costly to make in his day: tables of numbers waited for electricity.`
      );
    },
  },
  next: 'c3',
};

export const bernoulliMission: MissionDef<C2Model> = {
  id: 'note-g',
  version: 'v3',
  brief:
    'Run Lovelace’s Note G on the Analytical Engine: step through her table (the Code lens) until B7, her name for the eighth Bernoulli number, comes out on V24. Then run the table exactly as it was printed in 1843 and see what its error does.',
  start(c) {
    c.model.aeLoad(4);
  },
  goals: [
    { text: 'B7 = −1/30 comes out on V24, from her table as she meant it', done: (c) => !!c.model.ae?.results.some((r) => r.n === 4 && r.value.eq(Q.of(-1, 30)) && r.options.op4 === 'corrected') },
    { text: 'Run it with operation 4 as printed in 1843, and compare', done: (c) => !!c.model.ae?.results.some((r) => r.n === 4 && r.options.op4 === 'printed') },
  ],
  wall: {
    text(c) {
      const ae = c.model.ae;
      if (!ae) return '';
      const runs = ae.log.filter((e) => e.n === 25).length || 1;
      const t = ae.tally();
      return (
        `The engine read ${t.ops} operation cards and about ${t.ops * 3} variable cards: ${t.mul + t.div} multiplications and divisions at a minute each and ${t.add} additions and subtractions at a second, ` +
        `${formatDuration(t.time)} of the mill by Babbage’s own estimate, about ${formatDuration(t.time / runs)} for one Bernoulli number. ` +
        `${ae.results.length ? `It found ${ae.results.map((r) => `${bName(r.n)} = ${r.value}`).join(', ')}. ` : ''}` +
        `The program was right, once its printed slips are mended; the engine was never built. Babbage planned a store for a thousand numbers of fifty figures, moved by gears at forty feet a minute: too slow and too costly to make. It needed electricity.`
      );
    },
  },
  next: 'c3',
};

export const missions = [squaresMission, bernoulliMission];
