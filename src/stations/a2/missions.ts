/**
 * A2's missions (spec: "Send a 30-word telegram to Baltimore before the 5:00
 * train, keying at 15 words a minute. In v3, four senders share one wire.").
 * Goals are read from the message, the clock and the model's state only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, formatTimeOfDay, minutes, type Time } from '../../core/time';
import { asReceived } from './quad';
import { editDistance, wordCount } from './common';
import type { TelegraphModel } from './model';

/** Thirty words, written as your telegram blank would have them. */
export const TELEGRAM =
  'Arrived safely in Washington. Do not take the five oclock train. The meeting is put off until Monday. Stay at Barnums Hotel and wait for my letter. Love to Mother.';

/** 4:15 in the afternoon. */
const CLOCK_START = 16.25;
/** The 5:00 train. */
const TRAIN = 17;

type Ctx = MissionContext<TelegraphModel>;

const tod = (c: Ctx, t: Time) => c.sim.timeOfDay(t) ?? 0;

function errorsIn(c: Ctx): number {
  const m = c.message;
  if (!m) return 0;
  return editDistance(asReceived(m.text, c.model.config.variant), m.received.trim());
}

function deliveredAt(c: Ctx): Time | null {
  return c.model.desk.deliveredAt;
}

export const telegramMission: MissionDef<TelegraphModel> = {
  id: 'telegram',
  version: 'v2',
  setup(thread) {
    thread.setPlaces({ you: 'Washington', friend: 'Baltimore' });
    thread.write(TELEGRAM);
  },
  start(c) {
    c.sim.clockStart = CLOCK_START;
    c.model.configure({ wpm: 15 });
  },
  goals: [
    { text: 'Key the whole telegram (30 words)', done: (c) => c.courier.allSent && (c.message?.sent ?? 0) > 0 },
    {
      text: 'The Baltimore clerk copies it down by ear',
      done: (c) => ['finishing', 'with the boy', 'delivered'].includes(c.model.desk.phase),
    },
    {
      text: 'A messenger boy puts it in your friend’s hands before the 5:00 train',
      done: (c) => {
        const t = deliveredAt(c);
        return t !== null && tod(c, t) < TRAIN;
      },
    },
  ],
  wall: {
    text(c) {
      const s = c.model.stats();
      const words = wordCount(c.message?.text ?? '');
      const keyed = s.keyingTime !== null ? formatDuration(s.keyingTime) : 'a while';
      const wpm = s.wpm !== null ? Math.round(s.wpm) : c.model.config.wpm;
      const d = c.model.desk;
      const walk = d.boyDeparts !== null && d.boyArrives !== null ? Math.round((d.boyArrives - d.boyDeparts) / minutes(1)) : null;
      const at = d.deliveredAt !== null ? formatTimeOfDay(tod(c, d.deliveredAt)) : null;
      const errs = errorsIn(c);
      return (
        `You keyed ${words} words in ${keyed} (about ${wpm} words a minute)` +
        `${s.slips ? `, with ${s.slips} slip${s.slips > 1 ? 's' : ''} of the key` : ''}. ` +
        `In Baltimore a clerk copied every letter by ear${errs ? `, with ${errs} letter${errs > 1 ? 's' : ''} wrong` : ''}` +
        `${walk !== null ? `, and a boy walked ${walk} minutes to put it in your friend's hands${at ? ` at ${at}` : ''}` : ''}. ` +
        `That one wire carried one telegram at a time: at ${wpm} words a minute, about ${wpm * 60} words an hour, ` +
        `and only with a trained operator at each end for every letter.`
      );
    },
  },
  next: 'a3',
};

export const quadruplexMission: MissionDef<TelegraphModel> = {
  id: 'quadruplex',
  version: 'v3',
  brief: 'Send your telegram on the polar side of Edison’s quadruplex while three other operators send theirs on the same wire: one more each way from Washington, two from Baltimore.',
  setup(thread) {
    thread.setPlaces({ you: 'Washington', friend: 'Baltimore' });
    thread.write(TELEGRAM);
  },
  start(c) {
    c.sim.clockStart = CLOCK_START;
  },
  goals: [
    { text: 'Your telegram goes out on the polar side', done: (c) => c.courier.allSent && (c.message?.sent ?? 0) > 0 },
    {
      text: 'Three more telegrams cross the same wire at the same time',
      done: (c) => c.model.kind === 'quadruplex' && c.model.channels.slice(1).every((ch) => ch.source.allSent),
    },
    {
      text: 'All four are copied at the far ends',
      done: (c) => {
        if (c.model.kind !== 'quadruplex') return false;
        const v = c.model.config.variant;
        const okYours = ['finishing', 'with the boy', 'delivered'].includes(c.model.desk.phase);
        const okTraffic = c.model.channels.slice(1).every((ch) => {
          const want = asReceived(ch.traffic!.text, v);
          return ch.source.allSent && editDistance(want, ch.clerk.copy.trim()) <= Math.ceil(want.length * 0.05);
        });
        return okYours && okTraffic;
      },
    },
  ],
  wall: {
    text(c) {
      if (c.model.kind !== 'quadruplex') return '';
      const q = c.model;
      const words = q.channels.reduce((s, ch) => s + wordCount(ch.traffic ? ch.traffic.text : (c.message?.text ?? '')), 0);
      const starts = q.channels.map((ch) => ch.sender.startedAt).filter((t): t is number => t !== null);
      const ends = q.channels.map((ch) => ch.sender.finishedAt).filter((t): t is number => t !== null);
      const span = starts.length && ends.length ? Math.max(...ends) - Math.min(...starts) : null;
      const rate = span ? Math.round(words / (span / 60e6)) : null;
      return (
        `Four telegrams, ${words} words, crossed one wire${span ? ` in ${formatDuration(span)}` : ''}` +
        `${rate ? `: about ${rate} words a minute, where one circuit carried ${q.config.wpm}` : ''}. ` +
        `One wire did the work of four. But it took eight trained operators, four keying and four copying by ear, ` +
        `and the neutral relays let go ${q.kicks.B + q.kicks.W} times as the polarity reversed. Every letter still needed a person at both ends.`
      );
    },
  },
  next: 'a3',
};

export const missions = [telegramMission, quadruplexMission];
