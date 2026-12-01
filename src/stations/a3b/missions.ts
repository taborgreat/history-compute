/**
 * A3b's mission (spec: "Type a clean copy of the telegram for the office,
 * fast. Then try to send it. The wall: the typed page still has to be
 * carried. The keyboard needs a wire, which is the teleprinter.").
 * Goals are read from the message and the model's state only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, formatTimeOfDay, minutes, type Time } from '../../core/time';
import { DELIVER_KM, type TypewriterModel } from './model';

/** The telegram the office wants a clean copy of: twenty-one words. */
export const TELEGRAM = 'Arrived safely in Washington. Meeting put off until Monday. Stay at the hotel and wait for my letter. Love to Mother.';

type Ctx = MissionContext<TypewriterModel>;

/** Half past nine in the morning. */
const CLOCK_START = 9.5;

const tod = (c: Ctx, t: Time) => formatTimeOfDay(c.sim.timeOfDay(t) ?? 0);

export const cleanCopyMission: MissionDef<TypewriterModel> = {
  id: 'clean-copy',
  brief:
    'The telegraph office wants a clean copy of this telegram, fast. Type it on the 1874 Sholes & Glidden: capitals only, a treadle under the table for each new line (Enter), and no going back over a mistake: a spoilt copy means a fresh sheet. Strike two neighbouring typebars too close together and they tangle. Then send it.',
  setup(thread) {
    thread.setPlaces({ you: 'Washington', friend: 'Baltimore' });
    thread.write(TELEGRAM);
  },
  start(c) {
    c.sim.clockStart = CLOCK_START;
    c.model.setDestination('the telegraph office', false);
  },
  goals: [
    { text: 'Type every word of the telegram', done: (c) => c.courier.allSent && (c.message?.sent ?? 0) > 0 },
    { text: 'A clean copy: no wrong letters and no tangled typebars on the sheet', done: (c) => c.model.pageIsClean() },
    {
      text: 'Send it: the typewriter can’t, so hand the page to a messenger boy',
      done: (c) => c.model.page.fate !== 'in the machine',
    },
  ],
  wall: {
    text(c) {
      const s = c.model.stats();
      const pg = c.model.page;
      const walk = pg.departs !== null && pg.arrives !== null ? Math.round((pg.arrives - pg.departs) / minutes(1)) : null;
      const typed = s.elapsed !== null ? formatDuration(s.elapsed) : 'a while';
      const speed = s.wpm !== null ? `, about ${Math.round(s.wpm)} words a minute` : '';
      const trouble =
        s.tangles || s.errors
          ? ` On the way the typebars tangled ${s.tangles} time${s.tangles === 1 ? '' : 's'} and ${s.errors} key${s.errors === 1 ? '' : 's'} went wrong.`
          : '';
      return (
        `You typed ${s.words} words in ${typed}${speed}: clean, legible capitals, faster than a clerk’s pen.${trouble} ` +
        `But the page can’t go anywhere by itself. A boy walked it ${DELIVER_KM} km to the telegraph office` +
        `${walk !== null ? ` (${walk} minutes${pg.arrives !== null ? `, arriving at ${tod(c, pg.arrives)}` : ''})` : ''}, ` +
        `where an operator will key every letter again by hand. The keyboard needs a wire of its own: that is the teleprinter.`
      );
    },
  },
  next: 'a5',
};

export const missions = [cleanCopyMission];
