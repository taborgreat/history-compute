/**
 * D3's mission (spec: "Count the day's messages in binary on the relay adder.
 * The wall: It does one thing, slowly."). Goals are read from the day sheet,
 * which only ticks a line when the adder itself settles on the right sum.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { D3Model } from './model';
import { BATCHES } from './office';

type Ctx = MissionContext<D3Model>;

const DAY_TOTAL = BATCHES.reduce((s, n) => s + n, 0) + 1;

export const countMission: MissionDef<D3Model> = {
  id: 'count',
  brief: `Count the day’s messages in binary on the relay adder. The morning’s hourly counts are ${BATCHES.join(', ')}; then your telegram makes one more. For each line of the day sheet, set the total so far on the A switches and the line’s count on the B switches, and read the lamps. The adder keeps nothing: you copy each total back onto A yourself.`,
  setup(thread) {
    thread.setPlaces({ you: 'the office', friend: 'Chicago' });
    thread.write('All well here. Letter follows.');
  },
  start(c) {
    c.sim.clockStart = 13;
    c.model.sheet.reset(false);
    c.model.setA(0);
    c.model.setB(0);
  },
  goals: [
    { text: `Add the morning’s counts, ${BATCHES.join(' + ')}, copying each total back onto A`, done: (c) => c.model.sheet.batchesDone },
    {
      text: `Count your telegram: the lamps show the day’s total, ${DAY_TOTAL} (${DAY_TOTAL.toString(2).padStart(5, '0')})`,
      done: (c) => c.model.sheet.lines[BATCHES.length]?.done === true && c.model.sheet.running === DAY_TOTAL && c.model.adder.value() === DAY_TOTAL,
    },
  ],
  wall: {
    text(c: Ctx) {
      const done = c.model.sheet.lines.filter((l) => l.done && l.at !== null);
      const relayMs = done.map((l) => l.settleMs ?? 0);
      const maxRelay = relayMs.length ? Math.max(...relayMs) : 0;
      const first = done.length ? Math.min(...done.map((l) => l.at!)) : null;
      const lastAt = done.length ? Math.max(...done.map((l) => l.at!)) : null;
      const spent = first !== null && lastAt !== null ? lastAt - first : null;
      const lines = done.length;
      return (
        `You made ${lines} addition${lines === 1 ? '' : 's'}. Each time, the relays had the answer in ${maxRelay.toFixed(0)} ms or less, the carry rippling from column to column` +
        (spent !== null && lines > 1 ? `, but setting the switches and copying each total back took ${formatDuration(spent)} from the first sum to the last. ` : '. ') +
        `The adder does one thing, at relay speed: it adds two numbers it is given. It cannot hold the total, take the next count by itself, or do anything but add. A person set every switch and carried every result.`
      );
    },
  },
  next: 'd4',
};

export const missions = [countMission];
