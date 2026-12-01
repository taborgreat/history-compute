/**
 * G4 · Multics (MIT, Bell Labs and GE, 1965–1969), headless.
 *
 *   two Model 33s ══ two lines ══ the GE-645 (the time-sharing supervisor) ── Multics commands (multics.ts)
 *       tty1  you (Adams.Alpha)                                               └─ one tree of directories (fs.ts),
 *       tty2  your friend (Cole.Alpha), who logs in later                        an access control list on every entry
 *
 * The part to feel: files in a tree of directories, reached by path names like
 * >udd>Alpha>Adams>notes; every directory and segment with an access control
 * list; walking a path means being allowed to search every directory on the
 * way. The message: you write it into a segment with edm, give your friend
 * (and nobody else) read access with set_acl, and your friend, logging in
 * later, prints it by its path.
 *
 * At a Model 33 Multics reads letters as small letters and a letter after a
 * backslash as a capital (escapes.ts): LOGIN \ADAMS \ALPHA is "login Adams Alpha".
 */
import { decodeAscii, encodeAscii, type Unit } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { minutes, ms, sec, type Time } from '../../core/time';
import { Model33, traceModel33, Typist } from '../../systems/terminal';
import { act, CtssMultiLevel, line, Operator, ResidentCore, Supervisor, think, until, type MachineSpec, type Session, type Step as OpStep } from '../../systems/timeshare';
import { canonical, render, typed, unrender } from './escapes';
import { FileSystem, pathOf, type FsNode } from './fs';
import { Multics, userId, type MulticsUser } from './multics';

export const GE_645: MachineSpec = {
  name: 'GE-645',
  wordBits: 36,
  cycle: 2.3,
  coreWords: 262_144,
  userWords: 262_144,
  supervisorWords: 0,
  describe: '36-bit words, memory in segments and 1,024-word pages, about 435,000 instructions a second',
};

export interface G4Seat {
  index: number;
  label: string;
  tty: Model33;
  typist: Typist;
  op: Operator;
  s: Session;
  user: MulticsUser;
  present: boolean;
  color: string;
}

export interface G4Stats {
  /** The segment holding the message, its path, and who may read it. */
  path: string | null;
  readers: string[];
  /** Characters typed at your terminal since the start, and how many were escapes (backslashes). */
  typedChars: number;
  escapes: number;
  /** Directories searched on the way to the message when your friend printed it. */
  depth: number;
  /** ACL checks made in all, and how many refused. */
  checks: number;
  refused: number;
  friendReadAt: Time | null;
  writtenAt: Time | null;
}

export interface G4Model extends StationModel {
  readonly fs: FileSystem;
  readonly multics: Multics;
  readonly sup: Supervisor;
  readonly machine: MachineSpec;
  readonly seats: G4Seat[];
  readonly you: MulticsUser;
  readonly friend: MulticsUser;
  readonly users: MulticsUser[];
  readonly changed: Emitter<void>;
  active: number;
  /** Your friend sits down at tty2 at time t (or now), logs in, and prints the message if it is there for them. */
  friendComes(at?: Time | null): void;
  readonly friendAt: Time | null;
  /** The segment that holds the message (the one written from it), if any. */
  messageNode(): FsNode | null;
  /** Every registered user who may read an entry (searching every directory on the way). */
  readers(n: FsNode): string[];
  /** Type a Multics line at a terminal through its operator (escapes added). */
  typeLine(seat: number, text: string): void;
  stats(): G4Stats;
}

const COLORS = ['#e8b04a', '#e07a9a'];

export function createG4(ctx: ModelContext): G4Model {
  const { sim, courier, wire, paper, params } = ctx;
  const changed = new Emitter<void>();
  const offs: (() => void)[] = [];
  const timers = new Set<EventHandle>();
  const later = (dt: Time, fn: () => void, label: string) => {
    const h = sim.after(
      dt,
      () => {
        timers.delete(h);
        fn();
      },
      label,
    );
    timers.add(h);
    return h;
  };
  sim.calendar = { year: 1969, month: 10, day: 14 };
  sim.clockStart = typeof params.clockStart === 'number' ? params.clockStart : 14;

  // ---- the tree -------------------------------------------------------------------------------------------------
  const fs = new FileSystem();
  fs.now = () => sim.now;
  const sys = 'Initializer.SysDaemon';
  const udd = fs.make(fs.root, 'user_dir_dir', 'dir', [{ who: '*.*', mode: 're' }], sys, [], ['udd']);
  const sss = fs.make(fs.root, 'system_library_standard', 'dir', [{ who: '*.*', mode: 're' }], sys, [], ['sss']);
  for (const c of ['print', 'list', 'edm', 'set_acl', 'list_acl', 'login']) fs.make(sss, c, 'seg', [{ who: '*.*', mode: 're' }], sys, ['(object segment: a procedure, run by being called)']);
  const alpha = fs.make(udd, 'Alpha', 'dir', [{ who: '*.Alpha', mode: 're' }, { who: '*.*', mode: 'e' }], sys);
  const home = (person: string, extra: { who: string; mode: string }[]) => fs.make(alpha, person, 'dir', [{ who: `${person}.Alpha`, mode: 'rewa' }, ...extra], sys);
  const adams = home('Adams', [{ who: '*.Alpha', mode: 'e' }]);
  const cole = home('Cole', [{ who: '*.Alpha', mode: 'e' }]);
  const holt = home('Holt', []);
  const green = home('Green', [{ who: '*.Alpha', mode: 'e' }]);
  fs.make(adams, 'notes', 'seg', [{ who: 'Adams.Alpha', mode: 'rw' }, { who: '*.Alpha', mode: 'r' }], 'Adams.Alpha', ['Notes for the Thursday meeting of project Alpha.', 'The 645 is down for maintenance Friday morning.']);
  fs.make(adams, 'plan', 'seg', [{ who: 'Adams.Alpha', mode: 'rw' }], 'Adams.Alpha', ['Finish the PL/I program by the end of the month.']);
  fs.make(cole, 'reading', 'seg', [{ who: 'Cole.Alpha', mode: 'rw' }], 'Cole.Alpha', ['Daley and Neumann, A General-Purpose File System for Secondary Storage, 1965.']);
  fs.make(holt, 'diary', 'seg', [{ who: 'Holt.Alpha', mode: 'rw' }], 'Holt.Alpha', ['Private.']);
  fs.make(green, 'results', 'seg', [{ who: 'Green.Alpha', mode: 'rw' }, { who: '*.Alpha', mode: 'r' }], 'Green.Alpha', ['Run 14: 2.31 seconds.']);
  void sss;

  // ---- the people and the machine ---------------------------------------------------------------------------
  const you: MulticsUser = { person: 'Adams', project: 'Alpha', password: 'rose', who: 'you', home: '>udd>Alpha>Adams', on: null };
  const friend: MulticsUser = { person: 'Cole', project: 'Alpha', password: 'iris', who: 'your friend', home: '>udd>Alpha>Cole', on: null };
  const holtU: MulticsUser = { person: 'Holt', project: 'Alpha', password: 'oak', who: 'Holt', home: '>udd>Alpha>Holt', on: null };
  const greenU: MulticsUser = { person: 'Green', project: 'Alpha', password: 'fern', who: 'Green', home: '>udd>Alpha>Green', on: null };
  const users = [you, friend, holtU, greenU];
  const multics = new Multics(sim, fs, GE_645, users);
  const sup = new Supervisor(sim, {
    name: 'Multics on the GE-645',
    core: new ResidentCore(GE_645.userWords),
    policy: new CtssMultiLevel<Session>(),
    clockPeriod: ms(200),
    overhead: { base: 0.01, perUser: 0.002 },
    background: null,
    outputBuffer: { chars: 216, resume: 72 },
    ...multics.hooks(),
  });
  multics.sup = sup;

  const cps = typeof params.cps === 'number' ? params.cps : 3.3;
  const seats: G4Seat[] = [you, friend].map((u, i) => {
    const label = `tty${i + 1}`;
    const tty = new Model33(sim, { set: 'KSR', ascii: 1963, duplex: 'full', name: label });
    const typist = new Typist(sim, tty, { cps });
    const s = sup.attach(tty.port, { label, color: COLORS[i], echo: true, canonical, render });
    const op = new Operator(sim, tty, typist, s, { reaction: sec(1.2) });
    return { index: i, label, tty, typist, op, s, user: u, present: i === 0, color: COLORS[i] };
  });

  // ---- Wire lens ---------------------------------------------------------------------------------------------------
  wire.span = sec(3);
  for (const seat of seats) offs.push(traceModel33(wire, seat.tty, { prefix: `${seat.label}: `, host: 'the GE-645', selector: false }));

  // ---- Paper lens: every directory searched and every list consulted ---------------------------------------------------
  paper.define('Walking a path: one row for each access check', [
    { key: 'who', label: 'Who', hint: 'Person.Project of the process asking', predict: false },
    { key: 'op', label: 'Command', predict: false },
    { key: 'at', label: 'Entry', hint: 'the directory searched, or the entry at the end of the path' },
    { key: 'need', label: 'Needs', hint: 'e: search a directory; r: read; w: write or change entries; a: add entries' },
    { key: 'acl', label: 'ACL entry that decides', hint: 'the most specific Person.Project entry that matches' },
    { key: 'have', label: 'Has' },
    { key: 'ok', label: 'Allowed?' },
  ]);
  let walked = fs.walks.length;
  let checks = 0;
  let refused = 0;
  const flushWalks = () => {
    for (; walked < fs.walks.length; walked++) {
      const w = fs.walks[walked];
      if (w.op === 'login') continue;
      for (const st of w.walk.steps) {
        checks++;
        if (!st.ok) refused++;
        paper.row({ who: w.user, op: w.op, at: st.path, need: st.need, acl: st.matched ? `${st.matched.mode || 'null'} ${st.matched.who}` : '(no entry matches)', have: st.have || 'null', ok: st.ok ? 'yes' : 'REFUSED' });
      }
    }
  };
  offs.push(sup.changed.on(flushWalks));

  // ---- the message --------------------------------------------------------------------------------------------------
  const youSeat = seats[0];
  const friendSeat = seats[1];
  let typedChars = 0;
  let escapes = 0;
  offs.push(
    youSeat.tty.sent.on((c) => {
      if (!c.toLine) return;
      typedChars++;
      if (c.code === 0x5c) escapes++;
    }),
  );
  /** Characters of the message the Model 33 can't type even with escapes here. */
  const unsendable = (ch: string) => /[`{|}~]/.test(ch) || ch.charCodeAt(0) > 0x7e;
  let msgNode: FsNode | null = null;
  let writtenAt: Time | null = null;
  let friendReadAt: Time | null = null;
  let depth = 0;
  let firstLine = true;
  /** Some of the message has gone into the segment edm is writing. */
  let composedSome = false;
  offs.push(
    multics.inputLine.on(({ s, line: text }) => {
      if (s !== youSeat.s) return;
      const m = courier.message;
      if (!m) return;
      const msg = Array.from(m.text);
      let i = m.sent;
      for (const c of text) {
        while (i < msg.length && unsendable(msg[i])) i++;
        if (i < msg.length && msg[i] === c) i++;
        else break;
      }
      if (i < msg.length && (msg[i] === ' ' || msg[i] === '\n')) i++;
      while (i < msg.length && unsendable(msg[i])) i++;
      if (i > m.sent) {
        composedSome = true;
        courier.advance(i - m.sent);
        if (firstLine) {
          firstLine = false;
          const sample = typed(Array.from(m.text).slice(0, 4).join(''));
          courier.record('encode', 'machine', 'the Model 33’s keyboard (ASCII), then Multics (capitals by escapes)', `typed ${sample}…; read as ${Array.from(m.text).slice(0, 4).join('')}…`);
          courier.record('send', 'machine', 'your Model 33’s distributor', '11 units a character at 110 baud');
          courier.record('carry', 'machine', 'your line to the GE-645', 'a Teletype line into the 645’s input-output controller');
        }
      }
      changed.emit();
    }),
  );
  offs.push(
    multics.wrote.on(({ s, node }) => {
      if (s !== youSeat.s || !composedSome || !node.lines.length) return;
      composedSome = false;
      msgNode = node;
      writtenAt = sim.now;
      courier.record('route', 'machine', 'its path name', `${pathOf(node)}: found by walking the tree from the root`);
      courier.record('hold', 'machine', 'a segment in the file system (on the 645’s drum and disk)', `${pathOf(node)}: ${node.lines.join(' / ').slice(0, 80)}`);
      changed.emit();
    }),
  );
  offs.push(
    multics.aclChanged.on(({ node }) => {
      if (node === msgNode) courier.record('hold', 'machine', 'a segment in the file system, with its access control list', `${pathOf(node)}: ${node.acl.map((e) => `${e.mode || 'null'} ${e.who}`).join(', ')}`);
      changed.emit();
    }),
  );
  // the far end: your friend's Model 33 prints it
  let sent2 = 0;
  let recv2 = 0;
  let watch: { start: number; end: number; lines: string[] } | null = null;
  offs.push(friendSeat.tty.port.sentByte.on(() => sent2++));
  offs.push(
    friendSeat.tty.received.on(() => {
      const k = recv2++;
      if (!watch || k !== watch.end - 1) return;
      const w = watch;
      watch = null;
      friendReadAt = sim.now;
      const printed = w.lines.map(render).join('\n');
      const read = unrender(printed);
      courier.receive(read);
      courier.record('deliver', 'machine', 'the print command, walking the path', `print ${msgNode ? pathOf(msgNode) : ''}`);
      courier.record('decode', 'machine', 'your friend’s Model 33 (capitals after a backslash)', printed.replace(/\n/g, ' / '));
      later(sec(4) + read.length * ms(60), () => courier.record('understand', 'person', 'your friend, reading the escapes', read.replace(/\n/g, ' ')), 'your friend reads it');
      changed.emit();
    }),
  );
  offs.push(
    multics.printing.on(({ s, node, lines }) => {
      if (s !== friendSeat.s || node !== msgNode || !lines.length) return;
      depth = (fs.walks.at(-1)?.walk.steps.length ?? 1) - 1;
      const p = friendSeat.tty.port;
      const start = sent2 + p.queued + (p.idle ? 0 : 1);
      const len = lines.reduce((a, l) => a + render(l).length + 2, 0);
      watch = { start, end: start + len, lines: [...lines] };
    }),
  );

  // ---- people at the terminals ------------------------------------------------------------------------------------
  const typeLine = (i: number, text: string) => seats[i].op.run([line(typed(text))]);
  const loginSteps = (seat: G4Seat): OpStep[] => (seat.s.user ? [] : [line(typed(`login ${seat.user.person} ${seat.user.project}`)), line(typed(seat.user.password))]);
  let friendAt: Time | null = null;
  let friendTimer: EventHandle | null = null;
  const friendComes = (at: Time | null = null) => {
    sim.cancel(friendTimer);
    const t = at === null ? sim.now : Math.max(sim.now, at);
    friendAt = t;
    friendTimer = later(
      t - sim.now,
      () => {
        friendTimer = null;
        friendSeat.present = true;
        changed.emit();
        friendSeat.op.run([
          think(sec(4)),
          ...loginSteps(friendSeat),
          until(() => !!friend.on, sec(60)),
          act(() => {
            // you told them where to look; they print it by its path
            const n = msgNode;
            if (n) friendSeat.op.run([line(typed(`print ${pathOf(n)}`))]);
          }),
        ]);
      },
      'your friend arrives at tty2',
    );
    changed.emit();
  };

  // ---- auto-carry: log in, write it with edm, give your friend read access, log out ------------------------------------
  const freeName = (): string => {
    for (let k = 1; ; k++) {
      const n = k === 1 ? 'note' : `note${k}`;
      if (!fs.child(adams, n)) return n;
    }
  };
  const splitLines = (text: string): string[] => {
    const out: string[] = [];
    for (const para of text.split('\n')) {
      let cur = '';
      for (const word of para.split(' ')) {
        if (cur && typed(`${cur} ${word}`).length > 64) {
          out.push(cur);
          cur = word;
        } else cur = cur ? `${cur} ${word}` : word;
      }
      out.push(cur);
    }
    return out;
  };
  const carry = (opts: { maxChars?: number } = {}) => {
    if (youSeat.op.busy) return;
    const m = courier.message;
    if (!m) return;
    const rest = Array.from(m.text).slice(m.sent);
    if (!rest.length) return;
    const chunk = rest
      .slice(0, Math.min(opts.maxChars ?? Infinity, rest.length))
      .filter((c) => !unsendable(c))
      .join('');
    const name = freeName();
    const body = splitLines(chunk).filter((l) => l !== '.');
    youSeat.present = true;
    youSeat.op.run(
      [
        ...loginSteps(youSeat),
        line(typed(`edm ${name}`)),
        ...body.map((l) => line(typed(l))),
        line('.'),
        line('W'),
        line('Q'),
        line(typed(`set_acl ${name} r ${userId(friend)}`)),
        line(typed('logout')),
      ],
      () => {
        if (friendAt === null && !friendSeat.present) friendComes(sim.now + minutes(3));
      },
    );
    changed.emit();
  };

  // ---- the adapter ---------------------------------------------------------------------------------------------------
  const does: Record<Step, Doer> = { write: 'none', encode: 'machine', send: 'machine', carry: 'machine', route: 'machine', hold: 'machine', deliver: 'machine', decode: 'machine', understand: 'person', reply: 'person' };
  // on the line: ASCII capitals, a backslash before each capital; read back by Multics with its case
  const encode = (text: string): Unit[] => {
    const units: Unit[] = [];
    for (const ch of text) {
      if (ch === '\n') units.push(...encodeAscii('\r\n', { version: 1963, parity: 'even' }).map((u) => ({ ...u, char: u.char === '\n' ? '\n' : '' })));
      else if (unsendable(ch)) continue;
      else units.push(...encodeAscii(typed(ch), { version: 1963, parity: 'even' }).map((u, k, all) => ({ ...u, char: k === all.length - 1 ? ch : '' })));
    }
    return units;
  };
  const decode = (units: Unit[]): string =>
    decodeAscii(units, { version: 1963, parity: 'even' })
      .replace(/\r/g, '')
      .split('\n')
      .map(canonical)
      .join('\n');
  const adapter: StationAdapter = { does, code: 'ASCII (capitals on the Model 33, with Multics’s escapes for case)', encode, decode, carry };

  const readers = (n: FsNode): string[] => users.map(userId).filter((u) => fs.canRead(u, n));
  const stats = (): G4Stats => ({
    path: msgNode ? pathOf(msgNode) : null,
    readers: msgNode ? readers(msgNode) : [],
    typedChars,
    escapes,
    depth,
    checks,
    refused,
    friendReadAt,
    writtenAt,
  });
  const state = (): Record<string, unknown> => ({
    'logged in': sup.loggedIn.map((s) => s.user),
    message: msgNode ? pathOf(msgNode) : null,
    readers: msgNode ? readers(msgNode) : [],
    'access checks': checks,
    refused,
    sent: courier.message?.sent ?? 0,
  });
  offs.push(sup.changed.on(() => changed.emit()));

  return {
    fs,
    multics,
    sup,
    machine: GE_645,
    seats,
    you,
    friend,
    users,
    changed,
    active: 0,
    friendComes,
    get friendAt() {
      return friendAt;
    },
    messageNode: () => msgNode,
    readers,
    typeLine,
    stats,
    adapter,
    state,
    dispose() {
      for (const off of offs) off();
      for (const h of timers) sim.cancel(h);
      sim.cancel(friendTimer);
      for (const s of seats) {
        s.op.dispose();
        s.typist.dispose();
      }
      sup.dispose();
      for (const s of seats) s.tty.dispose();
      changed.clear();
    },
  };
}

