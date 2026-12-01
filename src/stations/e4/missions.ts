/**
 * E4's mission (spec: "Find a message from last March, on tape and on disk.
 * The wall: Tape must be read in order; the disk can jump."). The goals are
 * read from the bench's own log of lookups: which record each found, and how
 * long it took.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { fmtDate } from './archive';
import { LAST_MARCH, type E4Model, type Job } from './model';

type Ctx = MissionContext<E4Model>;

const marchRecord = (c: Ctx) => c.model.recordOf({ year: c.model.today.year, month: 3, day: 14 });

const foundOn = (c: Ctx, medium: 'tape' | 'disk'): Job | undefined =>
  c.model.jobs.find((j) => j.medium === medium && j.kind === 'find' && j.record === marchRecord(c) && j.doneAt !== null && !!j.found && j.found.includes(LAST_MARCH.text));

function fmtS(t: number): string {
  return t >= 1e6 ? `${(t / 1e6).toFixed(1)} s` : `${(t / 1000).toFixed(0)} ms`;
}

export const marchMission: MissionDef<E4Model> = {
  id: 'last-march',
  version: 'v2',
  brief:
    'Your friend wrote last March, on the 14th, to say when the spools would ship, and you need the note now. The archive holds a message for every day of the last 1,000, on a UNIVAC tape and on IBM’s new RAMAC disk file. Find the message of 14 March on both: on the tape (the records lie in date order, six to a block), and on the disk (the date is the address). Watch what each has to do.',
  setup(thread) {
    thread.setPlaces({ you: 'the office', friend: 'the warehouse' });
    thread.write('Ben says the spools ship in May. Find his note of last March.');
  },
  start(c) {
    c.model.wanted = marchRecord(c);
  },
  goals: [
    { text: 'Find the message of 14 March on the tape', done: (c) => !!foundOn(c, 'tape') },
    { text: 'Find it on the disk', done: (c) => !!foundOn(c, 'disk') },
  ],
  wall: {
    text(c) {
      const t = foundOn(c, 'tape');
      const d = foundOn(c, 'disk');
      const n = marchRecord(c);
      const date = fmtDate(c.model.dateOf(n));
      const tape = t ? `${fmtS(t.doneAt! - t.startedAt)}, reading ${t.blocksRead} blocks one after another (${(t.blocksRead - 1) * 6} records it did not want) at a tenth of a second each` : 'a wind past every earlier record';
      const disk = d ? `${fmtS(d.doneAt! - d.startedAt)}: one seek of the arm to disk ${Math.floor(c.model.addressOf(n) / 1000)}, track ${Math.floor(c.model.addressOf(n) / 10) % 100}, then at most one turn (50 ms) for the record to come round` : 'one seek';
      const ratio = t && d ? ` The disk was ${Math.round((t.doneAt! - t.startedAt) / (d.doneAt! - d.startedAt))} times faster.` : '';
      return (
        `The message of ${date} is record ${n} of ${c.model.records.length}. On the tape it took ${tape}; on the disk ${disk}.${ratio} ` +
        `A tape has no addresses: the only block it can read is the one at the head, so it must be read in order, and changing one record means writing a whole new tape. The disk can jump to any record and rewrite it where it lies. ` +
        `Tapes stayed for the jobs that read everything in order (F3’s batch runs); the disk became the place a system keeps what it must reach at once (G5’s Unix files).`
      );
    },
  },
  next: 'f3',
};

export const missions = [marchMission];
