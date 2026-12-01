/**
 * A3's mission (spec: "Send the day's prices to three offices. A single lost
 * pulse garbles one office's copy. The wall: counting pulses is fragile; every
 * character needs its own fixed code."). Goals read the message and the model.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, type Time } from '../../core/time';
import type { TickerModel } from './model';
import { asPrinted } from './wheels';

/** The day's prices: illustrative, near those of the week ending 15 November 1867 (see the Then panel). */
export const PRICES = 'ERIE 72 3/4. READ. 95 3/4. W.U. 73.';
/** The office whose pawl slips, and on which character of the first sending. */
export const FAULT_OFFICE = 2;
export const FAULT_AT_CHAR = 5;

type Ctx = MissionContext<TickerModel>;

const correct = (c: Ctx, k: number) => c.model.offices[k].ticker.reading.includes(asPrinted(PRICES));

export const pricesMission: MissionDef<TickerModel> = {
  id: 'prices',
  brief:
    'New York, 15 November 1867, ten in the morning. Send the day’s prices from the central office to the three offices on the circuit: Erie 72¾, Reading 95¾, Western Union 73. Every ticker must print them right, so watch the tapes. If one goes wrong, send the inspector to set it, and send the prices again.',
  setup(thread) {
    thread.setPlaces({ you: 'the Stock Exchange', friend: 'a broker’s office' });
    thread.write(PRICES);
  },
  start(c) {
    c.sim.clockStart = 10;
    c.sim.dateStart = '15 November 1867';
    // on the first sending, one office's letter pawl slips once
    const off = c.model.transmitter.started.on(({ index }) => {
      if (index < FAULT_AT_CHAR) return;
      off();
      c.model.losePulse(FAULT_OFFICE, 'L');
    });
  },
  goals: [
    { text: 'Send the day’s prices to the three offices', done: (c) => c.courier.allSent && (c.message?.sent ?? 0) > 0 },
    { text: 'Find the office whose tape is wrong and send the inspector to set its wheels', done: (c) => c.model.offices.some((o) => o.wrong > 0 && o.resets > 0) },
    { text: 'Every office has a correct copy of the prices', done: (c) => c.model.offices.every((o) => correct(c, o.index)) },
  ],
  wall: {
    text(c) {
      const m = c.model;
      const tx = m.transmitter;
      const chars = asPrinted(PRICES).length;
      const pulses = tx.pulses.L + tx.pulses.F;
      const bad = m.offices.filter((o) => o.wrong > 0);
      const worst = bad.sort((a, b) => b.wrong - a.wrong)[0];
      const walk = worst?.inspector ? formatDuration(worst.inspector.arrives - worst.inspector.departs) : null;
      const per = tx.jobsDone ? Math.round(pulses / tx.jobsDone) : 0;
      return (
        `The prices are ${chars} characters. To print them the transmitter sent ${pulses} pulses to turn the wheels (about ${per} a character) and ${tx.pulses.P} to print. ` +
        (worst
          ? `${worst.name} missed one pulse, and every letter after it came out one place wrong: ${worst.wrong} wrong character${worst.wrong === 1 ? '' : 's'} on its tape` +
            `${walk ? `, until the inspector walked over (${walk}) and set its wheels by hand` : ''}. `
          : 'No pulse was lost this time: every wheel stayed in step. ') +
        `Nothing in a count of pulses says which character it means: the ticker only knows where it thinks its wheel stands. ` +
        `Counting pulses was slow and fragile; there had to be a fixed code for every character.`
      );
    },
  },
  next: 'a4',
};

export const missions = [pricesMission];

export function wrongAt(c: Ctx): number[] {
  return c.model.offices.filter((o) => o.wrong > 0).map((o) => o.index);
}

export type { Time };
