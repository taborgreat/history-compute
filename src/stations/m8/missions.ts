/**
 * M8's missions. The spec's mission in three parts, one per version: "Total the
 * merchant's accounts on the Pascaline; then multiply on the reckoner; then
 * write the total in binary. The wall: gears calculate, but a person still
 * sets every number and every step." Goals read the message, the clock and
 * the model only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, minutes } from '../../core/time';
import { ACCOUNTS, ACCOUNTS_TOTAL, addDecimalColumns, fromBinary, group, QUESTION, toBinary } from './arith';
import type { M8Model } from './model';

type Ctx = MissionContext<M8Model>;

export const ACCOUNTS_LETTER = `Pray total my accounts for the month and send me the sum: ${ACCOUNTS.slice(0, -1).join(', ')} and ${ACCOUNTS[ACCOUNTS.length - 1]} livres.`;
export const DAYS_LETTER = `How many days are there in ${QUESTION.a} years of ${QUESTION.b} days? I need it for my tables.`;
export const BINARY_LETTER = `I hear you reckon now with only 0 and 1. Pray send me the merchant's total written so: ${ACCOUNTS.slice(0, -1).join(', ')} and ${ACCOUNTS[ACCOUNTS.length - 1]} livres.`;

function totalShown(c: Ctx): bigint {
  const p = c.model.pascaline;
  return p.bar === 'sums' ? p.wheels.valueBig() / BigInt(p.def.perMain) : -1n;
}

function answerHas(c: Ctx, n: bigint | number): boolean {
  const l = c.model.answerRead;
  return !!l && l.plain.replace(/[\s ,.]/g, '').includes(String(n));
}

function walkMinutes(c: Ctx): number | null {
  const l = c.model.answerRead;
  return l ? Math.round((l.arrivesAt - l.departsAt) / minutes(1)) : null;
}

export const accountsMission: MissionDef<M8Model> = {
  id: 'accounts',
  version: 'v1',
  brief:
    "A merchant across town sends his month's accounts: twelve sums in livres. Total them on the Pascaline, dialling every figure with the stylus (the operator does it when you press Add, or click a wheel's rim yourself), and send the total back by letter.",
  setup(thread) {
    thread.setPlaces({ you: 'Rouen', friend: "Rouen, the merchant's house" });
    thread.write(ACCOUNTS_LETTER, { from: 'friend', to: 'you', station: 'm8', who: 'the merchant' });
  },
  start(c) {
    c.sim.clockStart = 9;
    c.model.post.people = { you: 'you', friend: 'the merchant', carrier: 'a boy' };
    c.model.post.places = { ...c.model.post.places, there: "the merchant's house" };
    c.model.letterArrives(16);
  },
  goals: [
    { text: "Read the merchant's letter", done: (c) => c.model.questionRead },
    { text: 'Dial all twelve entries into the Pascaline', done: (c) => c.model.entered >= ACCOUNTS.length },
    { text: `The windows show the total: ${group(ACCOUNTS_TOTAL)} livres`, done: (c) => totalShown(c) === BigInt(ACCOUNTS_TOTAL) },
    { text: 'Your answer reaches the merchant', done: (c) => answerHas(c, ACCOUNTS_TOTAL) },
  ],
  wall: {
    text(c) {
      const p = c.model.pascaline;
      const s = p.stats;
      const walk = walkMinutes(c);
      return (
        `You dialled ${s.dials} figures, ${s.steps} steps of the stylus, in ${formatDuration(s.stylusTime)}. ` +
        `The sautoirs made ${s.carries} carries by themselves${s.longestRipple > 1 ? `, ${s.longestRipple} wheels one after another in the longest` : ''}, and never once needed a hand. ` +
        `But you set every figure, read the windows and wrote the total out in ink${walk !== null ? `, and a boy walked ${walk} minutes across town with it` : ''}. ` +
        'Gears calculate; a person still sets every number and every step.'
      );
    },
  },
  next: 'c2',
};

export const daysMission: MissionDef<M8Model> = {
  id: 'days',
  version: 'v2',
  brief: `An astronomer asks how many days are ${group(QUESTION.a)} years of ${QUESTION.b} days. Multiply on Leibniz's stepped reckoner: set ${group(QUESTION.a)} on the dials, then turn the crank 5 times, shift the carriage, 6 times, shift, 3 times. Finish any carry the machine leaves standing, and send the answer.`,
  setup(thread) {
    thread.setPlaces({ you: 'Hanover', friend: "Hanover, the astronomer's house" });
    thread.write(DAYS_LETTER, { from: 'friend', to: 'you', station: 'm8', who: 'the astronomer' });
  },
  start(c) {
    c.sim.clockStart = 9;
    c.model.post.people = { you: 'you', friend: 'the astronomer', carrier: 'a boy' };
    c.model.post.places = { ...c.model.post.places, there: "the astronomer's house" };
    c.model.letterArrives(16);
  },
  goals: [
    { text: "Read the astronomer's letter", done: (c) => c.model.questionRead },
    {
      text: `The result windows show ${group(QUESTION.a)} × ${QUESTION.b}, with no pentagon left standing`,
      done: (c) => !!c.model.reckoner && c.model.reckoner.value() === BigInt(QUESTION.a * QUESTION.b) && c.model.reckoner.result.pending().length === 0,
    },
    { text: 'Your answer reaches the astronomer', done: (c) => answerHas(c, QUESTION.a * QUESTION.b) },
  ],
  wall: {
    text(c) {
      const r = c.model.reckoner;
      if (!r) return '';
      const s = r.stats;
      const t = s.startedAt !== null && s.finishedAt !== null ? formatDuration(s.finishedAt - s.startedAt) : null;
      return (
        `${s.turns} turns of the crank, ${s.shifts} shift${s.shifts === 1 ? '' : 's'} of the carriage and ${s.pins} pins in the multiplier dial gave ${group(r.value())}${t ? ` in ${t}` : ''}: ` +
        'a multiplication done by adding, again and again, in brass. ' +
        `${s.handCarries ? `But ${s.handCarries} carr${s.handCarries === 1 ? 'y' : 'ies'} the machine could not finish stood up as pentagons and had to be turned by hand, and ` : 'But '}` +
        'you set every digit, counted every turn and shifted the carriage. Gears calculate; a person still sets every number and every step.'
      );
    },
  },
  next: 'c2',
};

export const binaryMission: MissionDef<M8Model> = {
  id: 'binary',
  version: 'v3',
  brief:
    "A friend has heard of Leibniz's arithmetic of 0 and 1 and asks for the merchant's total written in it. Add the accounts on the Pascaline, add them again on paper in binary, check that the two totals agree, and send it.",
  setup(thread) {
    thread.setPlaces({ you: 'Hanover', friend: "Hanover, your friend's house" });
    thread.write(BINARY_LETTER, { from: 'friend', to: 'you', station: 'm8', who: 'your friend' });
  },
  start(c) {
    c.sim.clockStart = 9;
    c.model.letterArrives(16);
  },
  goals: [
    { text: 'Add the accounts on the Pascaline', done: (c) => c.model.entered >= ACCOUNTS.length && totalShown(c) === BigInt(ACCOUNTS_TOTAL) },
    { text: 'Add them again on paper, in binary', done: (c) => !!c.model.binary && c.model.binary.stats.entries >= ACCOUNTS.length && c.model.binary.stats.finishedAt !== null },
    {
      text: 'The binary total is the decimal total',
      done: (c) => !!c.model.binary?.total && fromBinary(c.model.binary.total) === BigInt(ACCOUNTS_TOTAL) && totalShown(c) === BigInt(ACCOUNTS_TOTAL),
    },
    { text: 'Send the total, written in binary', done: (c) => answerHas(c, ACCOUNTS_TOTAL) },
  ],
  wall: {
    text(c) {
      const b = c.model.binary;
      const bits = b?.total ?? toBinary(ACCOUNTS_TOTAL);
      let decCarries = 0;
      let run = 0;
      for (const e of ACCOUNTS) {
        decCarries += run ? addDecimalColumns(run, e).carries : 0;
        run += e;
      }
      return (
        `In binary the total, ${bits}, takes ${bits.length} digits where decimal takes ${String(ACCOUNTS_TOTAL).length}, ` +
        `and the hand made ${b?.stats.carries ?? 0} carries on paper where the same sums carry ${decCarries} times in decimal. ` +
        'Leibniz himself did not recommend it for everyday reckoning ("je ne recommande point cette manière de compter"): it is longer. ' +
        'But every step is only 0 or 1, and needs no table learned by heart. A switch can hold that: open or closed. ' +
        'Two and a half centuries later, relays and tubes did exactly this arithmetic.'
      );
    },
  },
  next: 'c2',
};

export const missions = [accountsMission, daysMission, binaryMission];
