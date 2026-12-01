/**
 * D2's mission (spec: "Wire the routing rule so the right lamp lights. The
 * wall: Logic, but no memory: it forgets the moment the switches change.")
 * Goals are read from the board's wiring (as algebra), the office and the
 * message only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import type { D2Model } from './model';
import { RULES } from './model';
import { lineName } from './office';

type Ctx = MissionContext<D2Model>;

export const TELEGRAM = 'Arriving Thursday by the night train. Meet me at the station.';

export const routingMission: MissionDef<D2Model> = {
  id: 'routing',
  brief:
    'A telegram for Marseille is on the desk. The board’s switches already work three relays (L for Lyon, M for Marseille, C for after closing). Wire their contacts so lamp 1, the south line, lights exactly when the city is Lyon or Marseille and it is not after closing, and lamp 3 for every other city. Then let the clerk route it.',
  setup(thread) {
    thread.setPlaces({ you: 'Paris', friend: 'Marseille' });
    thread.write(TELEGRAM);
  },
  start(c) {
    c.sim.clockStart = 16;
    c.model.load('routing-start');
    c.model.office.setDestination(c.thread.person('friend')?.place ?? 'Marseille');
  },
  goals: [
    { text: 'Lamp 1 (south line) = (L + M)·C′: Lyon or Marseille, and not after closing', done: (c) => c.model.lampMeans(0, RULES.south) },
    { text: 'Lamp 3 (other lines) = L′·M′: every other city', done: (c) => c.model.lampMeans(2, RULES.other) },
    {
      text: 'The clerk sets the switches, the relays light the south lamp, and your telegram goes out on the south line',
      done: (c) => c.model.office.routed.some((r) => r.yours && r.route === 'south') && c.model.sender.charsSent > 0,
    },
  ],
  wall: {
    text(c: Ctx) {
      const r = c.model.reading();
      const yours = [...c.model.office.routed].reverse().find((x) => x.yours && x.route);
      const next = c.model.office.routed.find((x) => !x.yours && yours && x.setAt > yours.setAt);
      const ms = (x: number) => `${x.toFixed(0)} ms`;
      return (
        `Your wiring used ${r.relaysUsed} relays and ${r.contactsUsed} contacts. ` +
        (yours ? `When the clerk set the switches for Marseille, the relays settled in ${ms(yours.settleMs)} and lit the lamp for ${lineName(yours.route!, yours.destination)}: the rule applied itself, no one worked it out. ` : '') +
        (next
          ? `Then the clerk set the switches for the next telegram, for ${next.destination}, and ${ms(next.settleMs)} later your lamp was dark. `
          : 'But change one switch and the lamps change with it, in milliseconds. ') +
        'The board keeps nothing: it is logic without memory. A telegram held till morning had to be remembered by the clerk.'
      );
    },
  },
  next: 'd3',
};

export const missions = [routingMission];
