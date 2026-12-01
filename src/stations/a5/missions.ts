/**
 * A5's mission (spec: "Get a message to a firm in another city overnight,
 * while their office is closed. Their machine prints it with no one there.
 * The wall: messages pile up as paper: no one can search them, sort them or
 * answer them automatically."). Goals are read from state only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, formatTimeOfDay, hours, type Time } from '../../core/time';
import { FIRM_NUMBER } from './common';
import { NIGHT_CALLS, type TeleprinterModel } from './model';

/** The order to Hamburg. */
export const ORDER = 'Please ship forty cases of type metal by Friday’s train. Confirm by telex. Mueller and Sons, Berlin.';

/** Nine in the evening. */
const CLOCK_START = 21;

type Ctx = MissionContext<TeleprinterModel>;

const tod = (c: Ctx, t: Time) => formatTimeOfDay(c.sim.timeOfDay(t) ?? 0);

export const telexMission: MissionDef<TeleprinterModel> = {
  id: 'overnight-telex',
  version: 'v3',
  brief:
    `Nine in the evening in Berlin. Hartmann & Co. in Hamburg must have this order tonight. Their office is shut until eight, but their telex is not. ` +
    `Punch the message on tape first (switch to LOCAL), then switch to LINE, press CALL and dial their number, ${FIRM_NUMBER}. ` +
    `Ask who is there (FIGS, then D: "who are you?"), send the tape, and clear the call.`,
  setup(thread) {
    thread.setPlaces({ you: 'Berlin', friend: 'Hamburg' });
    thread.write(ORDER);
  },
  start(c) {
    c.sim.clockStart = CLOCK_START;
    c.model.startNight(NIGHT_CALLS);
  },
  goals: [
    { text: `Get through to Hamburg: dial ${FIRM_NUMBER}`, done: (c) => (c.model.exchange?.calls ?? 0) > 0 },
    { text: 'Their machine answers by itself: its answerback prints on yours', done: (c) => /HARTMANN/.test(c.model.answerback.text) },
    {
      text: 'Your whole order prints in Hamburg with no one in the office',
      done: (c) => c.courier.allSent && c.model.farOffice.yoursPrintedAt !== null && c.model.farOffice.attendedWhenPrinted === false,
    },
    { text: 'In the morning a clerk finds it on the roll and takes it in', done: (c) => c.model.farOffice.deliveredAt !== null },
  ],
  wall: {
    text(c) {
      const m = c.model;
      const s = m.stats();
      const f = m.farOffice;
      const others = f.messages.filter((x) => x.from !== 'you').length;
      const printed = f.yoursPrintedAt !== null ? tod(c, f.yoursPrintedAt) : null;
      const waited = f.yoursPrintedAt !== null && f.deliveredAt !== null ? Math.round((f.deliveredAt - f.yoursPrintedAt) / hours(1)) : null;
      return (
        `Your ${c.message?.text.length ?? 0}-character order went down the line in ${s.lineTime !== null ? formatDuration(s.lineTime) : 'a few seconds'} ` +
        `at ${Math.round(s.cpm)} characters a minute, and printed in Hamburg${printed ? ` at ${printed}` : ''} with nobody there. ` +
        `Then it sat on the roll${waited !== null ? ` for ${waited} hours` : ''}` +
        `${others ? `, with ${others} other telex${others > 1 ? 'es' : ''} that came in during the night,` : ''} ` +
        `until a clerk came in at eight, tore off the paper and sorted it by hand. ` +
        `The machines carry and print the message, but it piles up as paper: no one can search it, sort it or answer it automatically.`
      );
    },
  },
  next: 'a7',
};

export const missions = [telexMission];
