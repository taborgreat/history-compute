/**
 * G4's mission (spec: "Put a message where only your friend can read it. The
 * wall: big and slow to arrive."). Goals are read from state only: the tree,
 * the access lists, the message.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { minutes } from '../../core/time';
import { pathOf } from './fs';
import type { G4Model } from './model';

/** The message for the mission: capitals and small letters, which Multics keeps apart. */
export const FRIEND_MESSAGE = 'Meet me at the Coop at 5. Tell no one.';

type Ctx = MissionContext<G4Model>;

const node = (c: Ctx) => c.model.messageNode();

export const onlyYourFriendMission: MissionDef<G4Model> = {
  id: 'only-your-friend',
  brief:
    'Tuesday, 14 October 1969: Multics has just opened for service at MIT. Your friend Cole (Cole.Alpha) is in a lecture until about 3:20; leave a message that only Cole can read. ' +
    'At your Model 33 (tty1), letters are read as small letters and a backslash makes a capital: log in with LOGIN \\ADAMS \\ALPHA, password ROSE. ' +
    'Write the message with EDM NOTE (type it, then a line with only a period, then W and Q). Give Cole read access: SA NOTE R \\COLE.\\ALPHA (sa is set_acl), and check it with LA NOTE. Then LOGOUT and watch tty2.',
  setup(thread) {
    thread.setPlaces({ you: 'the terminal room, Building 39, MIT', friend: 'a lecture in Building 26, MIT' });
    thread.write(FRIEND_MESSAGE);
  },
  start(c) {
    c.sim.clockStart = 15;
    c.model.friendComes(minutes(20));
  },
  goals: [
    { text: 'Write the message into a segment of yours (edm, then w)', done: (c) => c.courier.allSent && !!node(c) },
    { text: 'Your friend Cole.Alpha may read it: every directory on the way searchable, the segment readable', done: (c) => !!node(c) && c.model.fs.canRead('Cole.Alpha', node(c)!) },
    {
      text: 'Nobody else may: Holt and Green, on your own project, are refused',
      done: (c) => {
        const n = node(c);
        return !!n && c.model.readers(n).every((u) => u === 'Adams.Alpha' || u === 'Cole.Alpha') && c.model.fs.canRead('Cole.Alpha', n);
      },
    },
    { text: 'Cole logs in later and prints it by its path', done: (c) => c.model.stats().friendReadAt !== null },
  ],
  wall: {
    text(c) {
      const s = c.model.stats();
      const n = node(c);
      const path = n ? pathOf(n) : 'your segment';
      return (
        `${path}: ${s.depth || 4} directories searched on the way, ${s.checks} access checks made at this bench, ${s.refused} of them refused. ` +
        `You typed ${s.typedChars} characters on the Model 33, ${s.escapes} of them backslashes for capitals it could not print. ` +
        `Multics did all of this, and much more, but it was big and slow to arrive: planned in 1964 for a working system by the end of 1965, it ran on its GE-645 only in 1967, opened for service at MIT in October 1969, and by then Bell Labs, after paying for its own 645 and staff for five years, had left the project (April 1969). ` +
        `Two of its people, Ken Thompson and Dennis Ritchie, started over small on a spare PDP-7.`
      );
    },
  },
  next: 'g5',
};

export const missions = [onlyYourFriendMission];
