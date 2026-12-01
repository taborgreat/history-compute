/**
 * C4's mission (spec): "Print the day's delivery list grouped by street. The
 * wall: every new job means rewiring the board." Goals read the model and the
 * message only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import { keypunchable, STREETS } from './cards';
import type { C4Model } from './model';

type Ctx = MissionContext<C4Model>;

export const LETTER = 'The parcel came today. Come to supper on Friday at six, and bring the photographs.';

const want = (c: Ctx) => keypunchable(c.message?.text ?? '').trim();
const lastRun = (c: Ctx) => c.model.runs[c.model.runs.length - 1];

export const deliveryMission: MissionDef<C4Model> = {
  id: 'delivery-list',
  brief:
    'The day’s mail is punched, one card an item, and your letter to your friend is being punched too. The board in the 402 only lists the cards. Sort the deck on the street (column 1), take the board out and wire it to total the charges to collect after every street, put it back and print the day’s delivery list. The carrier walks it round.',
  setup(thread) {
    thread.setPlaces({ you: 'the mail room on Main St', friend: 'Elm St' });
    thread.write(LETTER);
  },
  start(c) {
    const m = c.model;
    const friend = c.thread.person('friend');
    m.setFriend(friend?.name && !/^your friend$/i.test(friend.name) ? friend.name : 'ADA', friend?.place ?? 'Elm St');
    // the plain listing board is in the machine; the mail room's street board is not on the bench
    m.insert(m.boards.plain);
    const i = m.rack.indexOf(m.boards.standard);
    if (i >= 0) m.rack.splice(i, 1);
    m.punchMessage(c.courier.remaining());
  },
  goals: [
    {
      text: 'Sort the day’s cards, your letter with them, into street order',
      done: (c) => c.model.sortedByStreet() && c.model.fresh.length === 0 && c.model.letter.length > 0 && c.model.letter.every((card) => c.model.deck.includes(card)),
    },
    {
      text: 'Print the delivery list with the charges to collect totaled after every street',
      done: (c) => {
        const r = lastRun(c);
        if (!r) return false;
        const checks = c.model.streetTotals(r);
        return checks.length === STREETS.length && checks.every((s) => s.got === s.want) && r.cards === c.model.cardCount();
      },
    },
    {
      text: 'Your letter is printed in the list, under your friend’s street',
      done: (c) => {
        const r = lastRun(c);
        return !!r && !!want(c) && c.model.printedMessage(r) === want(c);
      },
    },
    {
      text: 'The carrier brings the list round and your friend reads your letter',
      done: (c) => !!want(c) && (c.message?.received ?? '').trim() === want(c),
    },
  ],
  wall: {
    text(c) {
      const m = c.model;
      const w = m.wiring();
      const r = lastRun(c);
      const span = w.first !== null && w.last !== null && w.last > w.first ? formatDuration(w.last - w.first) : null;
      const cards = r?.cards ?? 0;
      const secs = r ? (r.t1 - r.t0) / 1e6 : 0;
      const cpm = secs > 0 ? Math.round((cards / secs) * 60) : 0;
      const totals = r ? r.lines.filter((l) => l.kind === 'total').length : 0;
      return (
        `You laid ${w.laid} wire${w.laid === 1 ? '' : 's'}${w.pulled ? ` and pulled ${w.pulled}` : ''} on the board${span ? `, over ${span}` : ''}. ` +
        (r ? `The 402 then ran ${cards} cards and printed ${r.lines.length} lines, ${totals} of them totals, in ${formatDuration(r.t1 - r.t0)} (about ${cpm} cards a minute). ` : '') +
        `It did exactly what the wires said and nothing else. To print the list by addressee, to count parcels instead of adding charges, or to make the week’s C.O.D. summary, someone has to pull the board and wire it again, or wire another board for the rack. ` +
        `Every new job meant rewiring the board. ENIAC (D7) was programmed the same way, with cables between its units; the next idea was to put the program in the machine’s memory.`
      );
    },
  },
  next: 'd7',
};

export const missions = [deliveryMission];
