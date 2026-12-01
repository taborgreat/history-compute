/**
 * B2's mission (spec: "Reach your friend privately. The operator overhears.
 * The wall: A person in the middle of every call: slow, and not private.").
 * Goals are read from the message and the model's state only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { MISSION_TEXT, spokenWords } from './common';
import type { ExchangeModel } from './model';

type Ctx = MissionContext<ExchangeModel>;

const told = (c: Ctx) => {
  const words = spokenWords(c.message?.text ?? '').length;
  return c.courier.allSent && words > 0 && c.model.stats.messageWordsCaught >= Math.ceil(words * 0.9);
};

const secs = (a: number | null, b: number | null) => (a !== null && b !== null && b >= a ? ((b - a) / 1e6).toFixed(1) : null);

export const privateMission: MissionDef<ExchangeModel> = {
  id: 'privately',
  brief:
    'Your number is 12; your friend’s is 15. Lift your receiver and ask the operator for your friend. When your friend answers, tell them your secret, and hang up. Keep it between the two of you, if you can.',
  setup(thread) {
    thread.setPlaces({ you: 'Main Street', friend: 'Elm Street' });
    thread.write(MISSION_TEXT);
  },
  start(c) {
    c.model.configure({ operator: 'auto', traffic: true, listensIn: true });
  },
  goals: [
    { text: 'Lift your receiver: your lamp lights at the exchange', done: (c) => c.model.stats.lampLitAt !== null },
    { text: 'Ask the operator for your friend, number 15', done: (c) => c.model.stats.requested === '15' },
    { text: 'Tell your friend your secret', done: told },
    { text: 'Hang up: the operator takes down the cords', done: (c) => told(c) && c.model.stats.clearedAt !== null },
  ],
  wall: {
    hit: (c) => told(c) && c.model.stats.operatorHeard.length > 0,
    text(c) {
      const s = c.model.stats;
      const answer = secs(s.lampLitAt, s.answeredAt);
      const through = secs(s.requestedAt, s.connectedAt);
      const pickUp = secs(s.rangAt, s.friendAnsweredAt);
      const words = spokenWords(c.message?.text ?? '').length;
      const heard = s.operatorHeard;
      const on = (s.operatorOnLine / 1e6).toFixed(1);
      const total = (s.connectedFor / 1e6).toFixed(1);
      return (
        `Your lamp lit at the exchange${answer ? ` and the operator answered ${answer} s later` : ''}` +
        `${through ? `; she put the call through ${through} s after you asked` : ''}` +
        `${pickUp ? `, and your friend answered ${pickUp} s after the first ring` : ''}. ` +
        `In the ${total} s you and your friend were connected, the operator was on the line for ${on} s` +
        (heard.length ? `, and heard ${heard.length} of your ${words} words: “${heard.slice(0, 8).join(' ')}${heard.length > 8 ? ' …' : ''}”. ` : '. ') +
        'She knew who called whom, and when, whatever she heard. A person sat in the middle of every call: as quick as her hands, and never private. ' +
        'In 1891 Almon Strowger, an undertaker in Kansas City (who, the story goes, believed an operator was sending his callers to a rival), patented a switch that needed no operator.'
      );
    },
  },
  next: 'b3',
};

export const missions = [privateMission];
