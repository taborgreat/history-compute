/**
 * C1's mission (spec): "Weave your friend's name into a ribbon from cards you
 * punch. The wall: the cards store and repeat, but the machine can't decide
 * anything." Goals read the model and the message only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { ThreadStore } from '../../thread/store';
import { weavable } from './font';
import type { C1Model } from './model';

type Ctx = MissionContext<C1Model>;

/** Your friend's name as the loom can weave it (the Bench's default friend is Ada). */
export function friendsName(thread: ThreadStore): string {
  const n = thread.person('friend')?.name ?? '';
  const w = weavable(n).trim();
  return !n || /^your friend$/i.test(n.trim()) || w.length < 2 || w.length > 12 ? 'ADA' : w;
}

const nameOf = (c: Ctx) => weavable(c.message?.text ?? 'ADA').trim() || 'ADA';

export const ribbonMission: MissionDef<C1Model> = {
  id: 'ribbon',
  brief:
    "Weave your friend's name into a ribbon from cards you punch. In the Code lens, draw the letters on the point paper (or type them) and have the card cutter cut a card for every row, or punch the holes yourself, card by card. Weave the chain, give the ribbon to your friend, then weave a second ribbon from the same cards.",
  setup(thread) {
    thread.setPlaces({ you: 'Lyon', friend: 'Lyon, across the Saône' });
    thread.write(friendsName(thread));
  },
  start(c) {
    c.model.clearAll();
  },
  goals: [
    {
      text: 'Punch the cards: the chain on the cylinder spells the name',
      done: (c) => c.model.chainText() === nameOf(c),
    },
    {
      text: 'Weave it, and give the ribbon to your friend',
      done: (c) => c.model.delivered.some((r) => r.text === nameOf(c)),
    },
    {
      text: 'Weave the name again from the same cards, without punching a hole',
      done: (c) => c.model.repeatsOf(nameOf(c)) >= 2,
    },
  ],
  wall: {
    text(c) {
      const s = c.model.stats();
      const name = nameOf(c);
      const holes = s.holesByHand + s.holesByCutter;
      const who = s.holesByHand && s.holesByCutter ? ` (${s.holesByHand} by your hand, ${s.holesByCutter} by the card cutter)` : s.holesByHand ? ' by hand' : ' at the card cutter’s plates';
      const cut = s.cutterTime > 0 ? `, ${formatDuration(s.cutterTime)} of cutting` : '';
      return (
        `You punched ${holes} holes${who} into ${s.cards} cards${cut}, and the loom wove ${s.picks} picks in ${formatDuration(s.weavingTime)}: ` +
        `«${name}» ${c.model.repeatsOf(name)} times from the same cards, without one new hole. The cards store the pattern and the loom repeats it exactly, as often as you like. ` +
        `But it only ever does what the next card says: it cannot count the letters, skip a card, choose a different card when a thread breaks, or weave anything you did not punch. ` +
        `The cards store and repeat; the machine can’t decide anything.`
      );
    },
  },
  next: 'c2',
};

export const missions = [ribbonMission];
