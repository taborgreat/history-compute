/**
 * D4's mission (spec: "Run the tally program on the day's messages. The wall:
 * Seconds per operation; relays are too slow."). The goals read the tally
 * sheet, where a total appears only when the machine produced it (the Z3's
 * lamps copied by the operator, the Mark I's typewriter).
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, sec } from '../../core/time';
import type { D4Model } from './model';
import { CITIES } from './office';

type Ctx = MissionContext<D4Model>;

export const TELEGRAM = 'Arriving Friday on the evening train. Meet me at the station.';

const typed = (c: Ctx, label: string) => c.model.sheet.totals.find((t) => t.label === label);
const right = (c: Ctx, label: string) => {
  const want = c.model.sheet.expected().find((e) => e.label === label)?.value;
  return typed(c, label)?.value === want;
};

export const tallyMission: MissionDef<D4Model> = {
  id: 'tally',
  version: 'v2',
  brief:
    'Run the tally program on the day’s messages. The day sheet has each city’s telegrams counted by the hour, and your telegram to New York makes one more. The program on the film totals each city and the whole day. On the Z3 a number gets in only by the keyboard: at each Lu the machine stops and the operator keys the next count; at each Ld it stops with a total on its lamps and the operator types it onto the tally sheet. Press “Run the tally” and watch the numbers move between the relay registers.',
  setup(thread) {
    thread.setPlaces({ you: 'the telegraph office', friend: 'New York' });
    thread.write(TELEGRAM);
  },
  start(c) {
    c.sim.clockStart = 17;
  },
  goals: [
    { text: 'Every city’s total is on the tally sheet, from the machine', done: (c) => CITIES.every((city) => right(c, city)) },
    { text: 'The day’s total is typed, and it is right', done: (c) => right(c, 'the day') },
  ],
  wall: {
    text(c) {
      const m = c.model;
      const s = m.stats();
      const rate = m.version === 'v3' ? 'a line every 0.3 s' : m.version === 'v2' ? '5.33 cycles a second' : 'a cycle a second';
      const people = Math.max(0, s.seconds - s.machineSeconds);
      const census = 62e6 * s.perAddition;
      return (
        `${m.machineName[0].toUpperCase()}${m.machineName.slice(1)} tallied the day in ${formatDuration(sec(s.seconds))}: ${s.instructions} instructions, ${s.additions} additions, ${s.cycles} cycles at ${rate}. ` +
        `Each addition took ${s.perAddition.toFixed(s.perAddition < 1 ? 2 : 1)} s of machine time; the machine computed for ${formatDuration(sec(s.machineSeconds))}, and ${formatDuration(sec(people))} more went on people keying the counts and copying the totals. ` +
        `At ${s.perAddition.toFixed(2)} s an addition, adding up one number for each of the 62 million people of the 1890 census would take ${(census / 3.15e7).toFixed(1)} years. ` +
        `Relays move in milliseconds. A vacuum tube switches in a microsecond: ENIAC (1945) did 5,000 additions a second, and the same census would take it ${(62e6 / 5000 / 3600).toFixed(1)} hours.`
      );
    },
  },
  next: 'd5',
};

export const missions = [tallyMission];
