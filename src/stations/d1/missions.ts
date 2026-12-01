/**
 * D1's mission (spec: "Write the routing rule as an expression and check its
 * truth table. The wall: It's only on paper; a person still has to apply it.").
 * Goals are read from the board, the clerk's sheet and the message only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { D1Model } from './model';

type Ctx = MissionContext<D1Model>;

export const TELEGRAM = 'Arriving Thursday by the night train. Meet me at the station.';

export const ruleMission: MissionDef<D1Model> = {
  id: 'rule',
  brief:
    'The office’s routing rule: send by the south line if the city is Lyon or Marseille, and it is not after closing. Write it on the board as an expression (L for Lyon, M for Marseille, C for after closing), let the clerk work its truth table, then let him apply it to the telegram for Marseille on his desk.',
  setup(thread) {
    thread.setPlaces({ you: 'Paris', friend: 'Marseille' });
    thread.write(TELEGRAM);
  },
  start(c) {
    c.sim.clockStart = 15.5;
    c.model.setNotation('modern');
    c.model.write('');
    c.model.office.setDestination(c.thread.person('friend')?.place ?? 'Marseille');
  },
  goals: [
    { text: 'The rule is on the board: true exactly when the city is Lyon or Marseille and it is not after closing', done: (c) => c.model.ruleOnBoard() },
    { text: 'The clerk has worked its truth table, every row', done: (c) => c.model.ruleOnBoard() && c.model.checked },
    { text: 'The clerk applies it to your telegram, and it goes by the south line', done: (c) => c.model.office.route === 'south' && c.model.sender.charsSent > 0 },
  ],
  wall: {
    text(c: Ctx) {
      const m = c.model;
      const rows = m.reading.results.length;
      const check = m.checkTime !== null ? formatDuration(m.checkTime) : null;
      const apply = m.office.applyTime !== null ? formatDuration(m.office.applyTime) : null;
      return (
        `The rule is exact: ${rows} rows, and your telegram’s row says the south line. ` +
        (check ? `But the clerk took ${check} to work the table by hand` : 'But the table is worked by hand') +
        (apply ? `, and ${apply} to read the address and the clock and apply it to one telegram` : '') +
        '. Every telegram needs the same again, by a person, all day. The rule lives on paper; nothing applies it by itself. Shannon, in 1937, saw that relays could (D2).'
      );
    },
  },
  next: 'd2',
};

export const missions = [ruleMission];
