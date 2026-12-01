/**
 * G5 · Unix (Bell Labs, 1969–1979), headless.
 *
 *   four Teletype Model 33s ══ four lines ══ the PDP-11 running Unix (src/systems/unix)
 *       tty0     you (pat)                     init, a getty on every line, login, the shell
 *       tty1     your friend (sam)             fork, exec, wait, pipes, the scheduler, the swapper
 *       tty2     a colleague (lou)             files on the disk pack: /etc/passwd, /usr/pat…
 *       console  the operator                  cron, from the Sixth Edition
 *
 * v1, the First Edition (1971): a PDP-11/20, one user program in core at a
 * time (swapped to the fixed-head disk on every switch), the "@" prompt, no
 * pipes. v3 (1973): pipes, written ">wc>". v4 (1973): the kernel in C on a
 * PDP-11/45 with memory management, pipes written | or ^. v6 (1975): the
 * version in Lions' commentary; cron. v7 (1979): a PDP-11/70, the Bourne
 * shell, mail in /usr/spool/mail.
 *
 * The message: mail leaves it in your friend's mailbox file, where it waits
 * on the disk until they log in ("You have mail.") and run mail; write
 * prints it on their terminal at once. In v6 and v7 a script run by cron
 * can answer mail while you are away.
 */
import { decodeAscii, encodeAscii, type Unit } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { minutes, ms, sec, type Time } from '../../core/time';
import { Model33, traceModel33, Typist } from '../../systems/terminal';
import { act, line, Operator, think, until, type Step as OpStep } from '../../systems/timeshare';
import { EDITIONS, inspect, uidNames, UnixSystem, type Edition, type EditionId, type Kernel, type KernelView, type SyscallRecord, type Tty } from '../../systems/unix';
import { lineBytes, MessageDesk } from '../../systems/unix/desk';

export type G5Version = 'v1' | 'v3' | 'v4' | 'v6' | 'v7';

export function versionOf(v: string | null): G5Version {
  return v === 'v1' || v === 'v3' || v === 'v4' || v === 'v6' ? v : 'v7';
}

/** The people at the bench: their login names and ids (made up, in Unix's style). */
export const USERS = {
  you: { name: 'pat', uid: 10 },
  friend: { name: 'sam', uid: 11 },
  colleague: { name: 'lou', uid: 12 },
};
export const ROOT_PASSWORD = 'bell';

export interface Seat {
  index: number;
  /** The line's name ('tty0', 'tty00', 'console'). */
  label: string;
  who: string;
  /** Login name of the person who sits here (null: the operator at the console). */
  user: string | null;
  uid: number | null;
  tty: Model33;
  typist: Typist;
  op: Operator;
  line: Tty;
  present: boolean;
  color: string;
}

export interface G5Stats {
  loggedIn: string[];
  /** Characters of the message typed into a letter. */
  composed: number;
  /** When the letter went into your friend's mailbox (mail) or onto their terminal (write). */
  mailedAt: Time | null;
  /** When your friend was told "You have mail." */
  toldAt: Time | null;
  /** When the letter printed on your friend's roll. */
  readAt: Time | null;
  /** Your friend's reply reached your mailbox. */
  repliedAt: Time | null;
  /** A script run by cron answered (a letter from daemon in your friend's mailbox). */
  answeredAt: Time | null;
  /** When you last logged out (asleep, for the mission). */
  youLoggedOutAt: Time | null;
  /** You were logged out when the answer went. */
  answeredWhileAway: boolean;
  /** The crontab has a line of yours. */
  cronLine: string | null;
  util: { run: number; swap: number; idle: number };
  /** Processes alive now (users' and the system's). */
  processes: number;
}

export interface PipeSighting {
  t: Time;
  id: number;
  writers: string[];
  readers: string[];
}

export interface G5Model extends StationModel {
  readonly version: G5Version;
  readonly edition: Edition;
  readonly unix: UnixSystem;
  readonly kernel: Kernel;
  readonly seats: Seat[];
  readonly changed: Emitter<void>;
  /** The terminal your keyboard types on. */
  active: number;
  /** Every pipe seen with processes at both ends (the Inside board draws them). */
  readonly pipesSeen: PipeSighting[];
  /** The Paper lens's rows as data. */
  readonly calls: SyscallRecord[];
  /** What the Inside board draws. */
  inspect(): KernelView;
  /** The others come to their terminals and get on with their work. */
  wake(): void;
  readonly awake: boolean;
  /** You and your friend log in; who shows you both, ps your processes. */
  twoLogIn(): void;
  /** The pipe demonstration on your terminal: who | wc -l (in this edition's notation). */
  pipeDemo(): void;
  /** The command line that is the pipe demonstration here ('' for none: V1 had no pipes). */
  readonly pipeCommand: string;
  /** Your friend walks in at time t (or now), logs in and reads their mail. */
  friendComes(at?: Time | null, opts?: { reply?: string }): void;
  readonly friendAt: Time | null;
  /** The mission's set-up for you: mail, a script that answers, cron, log out. */
  setUpAnswer(opts?: { mail?: boolean }): void;
  /** The answering script and its crontab line. */
  readonly answerScript: string[];
  readonly cronEntry: string;
  stats(): G5Stats;
  readonly operatorBusy: boolean;
  stopOperators(): void;
}

const SEAT_COLORS = ['#e8b04a', '#5fb0e0', '#79d08a', '#c58ae0'];

export function createG5(ctx: ModelContext): G5Model {
  const { sim, courier, wire, paper, params } = ctx;
  const version = versionOf(ctx.version);
  const edition = EDITIONS[version as EditionId];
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

  sim.calendar = edition.calendar;
  sim.clockStart = typeof params.clockStart === 'number' ? params.clockStart : 10;

  // ---- the machine ----------------------------------------------------------------------------------------------
  const hello =
    version === 'v7'
      ? 'main(argc, argv)\nchar **argv;\n{\n\tint i;\n\n\tfor (i = 1; i < argc; i++)\n\t\tprintf("hello, %s\\n", argv[i]);\n\tif (argc < 2)\n\t\tprintf("hello, world\\n");\n}\n'
      : 'main()\n{\n\tprintf("hello, world\\n");\n}\n';
  const unix = new UnixSystem(sim, {
    hostname: 'research',
    edition,
    users: [
      { name: USERS.you.name, uid: USERS.you.uid, files: edition.hasCc ? { 'hello.c': hello } : {} },
      { name: USERS.friend.name, uid: USERS.friend.uid },
      { name: USERS.colleague.name, uid: USERS.colleague.uid, files: edition.hasCc ? { 'count.c': COUNT_C } : { notes: 'pick up the new disk packs\n' } },
    ],
    lines: 3,
    consoleLogin: true,
    rootPassword: ROOT_PASSWORD,
    boot: false,
  });
  const kernel = unix.kernel;
  kernel.userColors.set(USERS.you.uid, SEAT_COLORS[0]);
  kernel.userColors.set(USERS.friend.uid, SEAT_COLORS[1]);
  kernel.userColors.set(USERS.colleague.uid, SEAT_COLORS[2]);
  kernel.userColors.set(0, '#9aa3ad');
  kernel.userColors.set(1, '#8d96a0');

  // ---- four Model 33s on four lines ---------------------------------------------------------------------------
  const cps = typeof params.cps === 'number' ? params.cps : 3.3;
  const people = [
    { who: 'you', user: USERS.you, present: true },
    { who: 'your friend', user: USERS.friend, present: false },
    { who: 'a colleague', user: USERS.colleague, present: false },
    { who: 'the operator', user: null, present: true },
  ];
  const seats: Seat[] = people.map((p, i) => {
    const label = i < 3 ? unix.lineName(i) : edition.console;
    const tty = new Model33(sim, { set: i === 3 ? 'ASR' : 'KSR', ascii: 1963, duplex: 'full', name: label });
    const tline = unix.attach(i < 3 ? i : edition.console, tty.port, { upperOnly: true });
    const typist = new Typist(sim, tty, { cps });
    const op = new Operator(sim, tty, typist, tline, { reaction: sec(1.2), newline: '\r' });
    return { index: i, label, who: p.who, user: p.user?.name ?? null, uid: p.user?.uid ?? null, tty, typist, op, line: tline, present: p.present, color: SEAT_COLORS[i] };
  });
  const you = seats[0];
  const friend = seats[1];
  const colleague = seats[2];
  unix.boot();

  // ---- Wire lens: four serial lines ------------------------------------------------------------------------------
  wire.span = sec(3);
  for (const s of seats) offs.push(traceModel33(wire, s.tty, { prefix: `${s.label}: `, host: `the PDP-11 (${version === 'v7' ? 'DH11' : 'DC11'})`, selector: false }));

  // ---- Paper lens: the system calls that make processes and plumbing ------------------------------------------------
  paper.define('System calls, as the kernel sees them (fork, exec, wait, exit, pipe, open, close, dup…)', [
    { key: 't', label: 'Time', hint: 'seconds since the bench opened', predict: false },
    { key: 'pid', label: 'Pid', hint: 'the process making the call', predict: false },
    { key: 'cmd', label: 'Program', hint: 'what that process is running (after exec, the new one)', predict: false },
    { key: 'call', label: 'Call', predict: false },
    { key: 'args', label: 'Arguments', predict: false },
    { key: 'result', label: 'Returns', hint: 'fork: the child’s pid to the parent; pipe: the read and write descriptors; open: the lowest free descriptor' },
    { key: 'fds', label: 'Its descriptors after', hint: 'descriptor number and what it points at: 0 is standard input, 1 standard output, 2 the diagnostic output' },
  ]);
  const calls: SyscallRecord[] = [];
  offs.push(
    kernel.syscalled.on((r) => {
      calls.push(r);
      if (calls.length > 4000) calls.splice(0, calls.length - 3000);
      paper.row({ t: (r.t / 1e6).toFixed(3), pid: r.pid, cmd: r.name, call: r.call, args: r.args, result: r.result, fds: r.fds });
    }),
  );

  // ---- pipes with a process at each end (what the Inside board shows) -----------------------------------------------
  const names = uidNames(unix);
  const pipesSeen: PipeSighting[] = [];
  const lookPipes = () => {
    const v = inspect(kernel, { names });
    for (const p of v.pipes) {
      if (!p.writers.length || !p.readers.length) continue;
      const w = p.writers.map((b) => b.name);
      const r = p.readers.map((b) => b.name);
      const last = pipesSeen[pipesSeen.length - 1];
      if (last && last.id === p.id && last.writers.join() === w.join() && last.readers.join() === r.join()) continue;
      pipesSeen.push({ t: sim.now, id: p.id, writers: w, readers: r });
      if (pipesSeen.length > 200) pipesSeen.shift();
    }
  };
  offs.push(kernel.execed.on(() => lookPipes()));
  offs.push(kernel.piped.on(() => lookPipes()));

  // ---- the message ----------------------------------------------------------------------------------------------
  const desk = new MessageDesk(courier, you.tty);
  let composed = 0;
  let composing: number | null = null;
  let composingTo = '';
  let composingWith = '';
  let typedText = '';
  let mailedAt: Time | null = null;
  let toldAt: Time | null = null;
  let readAt: Time | null = null;
  let repliedAt: Time | null = null;
  let answeredAt: Time | null = null;
  let youLoggedOutAt: Time | null = null;
  let answeredWhileAway = false;
  const friendBox = () => edition.mailbox(USERS.friend.name, `/usr/${USERS.friend.name}`);
  const yourBox = () => edition.mailbox(USERS.you.name, `/usr/${USERS.you.name}`);
  let friendBoxBefore = '';

  offs.push(
    kernel.execed.on(({ p, argv }) => {
      // a letter being written on your terminal: mail or write, to someone
      if (p.tty === you.line && (p.name === 'mail' || p.name === 'write') && argv.length > 1) {
        composing = p.pid;
        composingTo = argv[1];
        composingWith = p.name;
        friendBoxBefore = unix.fs.readFile(friendBox()) ?? '';
      }
    }),
  );
  offs.push(
    you.tty.port.received.on((c) => {
      if (c.framingError || composing === null) return;
      if (!desk.typed(c.code)) return;
      composed++;
      typedText += c.code === 0x0d ? '\n' : String.fromCharCode(c.code);
      const sample = Array.from(courier.message?.text ?? '')
        .slice(0, 3)
        .join('');
      const asc = encodeAscii(sample, { version: 1963, parity: 'even', lowercase: 'fold' })
        .map((u) => `${u.char === ' ' ? 'SP' : u.char.toUpperCase()} ${(u.bits ?? []).slice(0, 7).reverse().join('')}`)
        .join(' · ');
      courier.record('encode', 'machine', 'your Model 33’s keyboard (ASCII, capitals only)', `on the line: ${asc}; in the file in small letters (the driver’s upper-case mode)`);
      courier.record('send', 'machine', 'your Model 33’s distributor', '11 units a character at 110 baud, 10 characters a second');
      courier.record('carry', 'machine', `your line, ${you.label}, to the PDP-11`, `a current loop into the ${version === 'v7' ? 'DH11' : 'DC11'} line interface`);
      changed.emit();
    }),
  );
  offs.push(
    kernel.exited.on((p) => {
      if (p.pid === composing) {
        composing = null;
        if (composingWith === 'mail' && composingTo === USERS.friend.name && typedText) {
          const box = unix.fs.readFile(friendBox()) ?? '';
          if (box !== friendBoxBefore) {
            mailedAt = sim.now;
            courier.record('route', 'machine', 'mail, by the password file', `mail ${USERS.friend.name}: to the mailbox of ${USERS.friend.name} (home ${`/usr/${USERS.friend.name}`})`);
            courier.record('hold', 'machine', `the mailbox file ${friendBox()} on the disk`, box.slice(0, 120));
          }
        }
        if (composingWith === 'write' && composingTo === USERS.friend.name && typedText) {
          mailedAt = sim.now;
          courier.record('route', 'machine', 'write, by the utmp file', `write ${USERS.friend.name}: to the terminal ${USERS.friend.name} is logged in on`);
        }
        changed.emit();
      }
      // you logged out (your login shell ended): asleep, for the mission
      if (p.tty === you.line && p.uid === USERS.you.uid && (p.name === '-' || p.name === '-sh')) youLoggedOutAt = sim.now;
    }),
  );

  // the far end: what prints on your friend's roll
  let recvCount = 0;
  let watch: { start: number; end: number; got: string; onDone: (got: string) => void } | null = null;
  offs.push(
    friend.tty.received.on((cyc) => {
      const k = recvCount++;
      const w = watch;
      if (!w || k < w.start || k >= w.end) return;
      const code = cyc.code & 0x7f;
      const ch = code === 0x0d ? '' : code === 0x0a ? '\n' : String.fromCharCode(code);
      if (ch) {
        w.got += ch;
        courier.receive(ch);
      }
      if (k === w.end - 1) {
        watch = null;
        w.onDone(w.got);
      }
    }),
  );
  const escapes = edition.lcaseOutput;
  offs.push(
    friend.line.wrote.on(({ p, data, start }) => {
      if (watch) return;
      const letter = typedText.toLowerCase().replace(/\n$/, '');
      if (!letter) return;
      let bodyAt = -1;
      let body = '';
      if (p.name === 'mail' && p.ruid === USERS.friend.uid) {
        // the letter in what mail printed: after its "From" line
        const at = data.indexOf(letter.split('\n')[0].slice(0, 20));
        if (at < 0) return;
        bodyAt = at;
        body = data.slice(at, at + letter.length);
      } else if (p.name === 'write' && p.ruid === USERS.you.uid) {
        bodyAt = 0;
        body = data.replace(/\n$/, '');
        if (body.startsWith('\nMessage') || body.startsWith('Message') || body.startsWith('\nmessage') || body === edition.write.end.trim()) return;
      } else return;
      const s0 = start + lineBytes(data.slice(0, bodyAt), escapes);
      watch = {
        start: s0,
        end: s0 + lineBytes(body, escapes),
        got: '',
        onDone: (got) => {
          readAt = sim.now;
          courier.record('deliver', 'machine', p.name === 'mail' ? `mail, run by ${USERS.friend.name}` : 'write, at once', p.name === 'mail' ? 'printed from the mailbox on your friend’s terminal' : 'printed on your friend’s terminal as you typed it');
          courier.record('decode', 'machine', 'your friend’s Model 33', got.trim());
          later(sec(4) + got.length * ms(60), () => courier.record('understand', 'person', `${USERS.friend.name}, reading the roll`, got.replace(/\n/g, ' ').trim()), 'your friend reads it');
          changed.emit();
        },
      };
    }),
  );
  // "You have mail." on your friend's terminal at login
  offs.push(
    friend.line.wrote.on(({ p, data }) => {
      if (p.name === 'login' && /you have mail/i.test(data) && mailedAt !== null && toldAt === null) {
        toldAt = sim.now;
        changed.emit();
      }
    }),
  );
  // your friend's reply, and a script's answer
  let yourBoxBefore = unix.fs.readFile(yourBox()) ?? '';
  let replyText = '';
  offs.push(
    kernel.exited.on((p) => {
      if (p.name !== 'mail' || p.args.length < 2) return;
      if (p.ruid === USERS.friend.uid && p.args[1] === USERS.you.name) {
        const box = unix.fs.readFile(yourBox()) ?? '';
        if (box !== yourBoxBefore) {
          repliedAt = sim.now;
          yourBoxBefore = box;
          if (replyText && courier.message && courier.message.step === 'understand') courier.reply(replyText, 'person', USERS.friend.name);
          changed.emit();
        }
      }
      if (p.ruid === 1 && p.args[1] === USERS.friend.name) {
        const box = unix.fs.readFile(friendBox()) ?? '';
        const m = /From daemon [^\n]*\n([\s\S]*?)(?=\nFrom |$)/.exec(box);
        if (m && answeredAt === null) {
          answeredAt = sim.now;
          const away = !kernel.live.some((q) => q.uid === USERS.you.uid);
          answeredWhileAway = away;
          if (courier.message && courier.message.from !== 'you') courier.reply(m[1].trim(), 'machine', 'your script, run by cron as daemon');
          changed.emit();
        }
      }
    }),
  );

  // ---- the people ------------------------------------------------------------------------------------------------
  const loggedIn = (s: Seat) => s.uid !== null && kernel.live.some((p) => p.tty === s.line && p.uid === s.uid);
  const eof = (s: Seat): OpStep[] => [until(() => s.line.wantsLine && !s.typist.busy && s.tty.canType, sec(30)), act(() => s.typist.type('\u0004')), until(() => !s.typist.busy, sec(5)), think(ms(600))];
  const loginSteps = (s: Seat): OpStep[] => (loggedIn(s) || !s.user ? [] : [line(s.user)]);
  const logoutSteps = (s: Seat): OpStep[] => eof(s);
  /** End a letter: V7's mail takes a line with a full stop; the others read to the end of file. */
  const endLetter = (s: Seat): OpStep[] => (edition.mail === 'v7' ? [line('.')] : eof(s));
  /** Lines of at most 60 characters, broken at spaces (a Model 33 line is 72). */
  const wrap = (text: string): string[] => {
    const out: string[] = [];
    for (const para of text.split('\n')) {
      let cur = '';
      for (const word of para.split(' ')) {
        if (cur && cur.length + 1 + word.length > 60) {
          out.push(cur);
          cur = word;
        } else cur = cur ? `${cur} ${word}` : word;
      }
      out.push(cur);
    }
    return out;
  };
  /** Reading mail: V7 asks "?" after each letter (q keeps them); V4–V6 ask "Save?" once. */
  const readMail = (): OpStep[] => [line('mail'), think(sec(8)), line(edition.mail === 'v7' ? 'q' : 'y')];

  let awake = false;
  const COLLEAGUE_WORK: string[] = version === 'v1' ? ['ls -l', 'who', 'date', 'cat notes'] : version === 'v3' ? ['ls -l', 'who', 'cc count.c', 'a.out <count.c', '/usr/adm/ps'] : ['ls -l', 'who', 'cc count.c', 'a.out <count.c', 'ps', 'date'];
  const work = () => {
    let k = 0;
    const cycle = () => {
      if (!awake || !colleague.present) return;
      const wait = sim.rng.range(sec(25), sec(70));
      const cmd = COLLEAGUE_WORK[k++ % COLLEAGUE_WORK.length];
      colleague.op.run([...loginSteps(colleague), think(wait), line(cmd)], () => later(ms(10), cycle, 'the colleague’s next command'));
    };
    cycle();
  };
  const wake = () => {
    if (awake) return;
    awake = true;
    colleague.present = true;
    later(sec(6), work, 'your colleague sits down');
    changed.emit();
  };

  let friendAt: Time | null = null;
  let friendTimer: EventHandle | null = null;
  const friendComes = (at: Time | null = null, opts: { reply?: string } = {}) => {
    sim.cancel(friendTimer);
    const t = at === null ? sim.now : Math.max(sim.now, at);
    friendAt = t;
    replyText = opts.reply ?? '';
    friendTimer = later(
      t - sim.now,
      () => {
        friendTimer = null;
        friend.present = true;
        changed.emit();
        const steps: OpStep[] = [think(sec(4)), ...loginSteps(friend), ...readMail()];
        if (opts.reply) steps.push(line(`mail ${USERS.you.name}`), ...wrap(opts.reply).map((l) => line(l)), ...endLetter(friend));
        steps.push(think(sec(5)), ...logoutSteps(friend), act(() => later(sec(3), () => ((friend.present = false), changed.emit()), 'your friend leaves')));
        friend.op.run(steps);
      },
      'your friend arrives',
    );
    changed.emit();
  };

  const pipeCommand = edition.pipes === 'none' ? '' : edition.pipes === 'filter' ? 'who >wc>' : version === 'v7' ? 'who \\! wc -l' : 'who ^ wc';
  const twoLogIn = () => {
    you.present = true;
    friend.present = true;
    you.op.stop();
    friend.op.stop();
    friend.op.run([...loginSteps(friend)]);
    you.op.run([...loginSteps(you), think(sec(6)), line('who'), line(edition.ps === 'none' ? 'date' : edition.ps === 'v3' ? `${edition.psPath} x` : edition.ps === 'v7' ? 'ps a' : 'ps a')]);
    changed.emit();
  };
  const pipeDemo = () => {
    if (!pipeCommand) return;
    you.present = true;
    you.op.stop();
    if (!loggedIn(friend)) {
      friend.present = true;
      friend.op.run([...loginSteps(friend)]);
    }
    you.op.run([...loginSteps(you), think(sec(4)), line(pipeCommand)]);
    changed.emit();
  };

  // ---- the answering script (the mission runs on v7: the Bourne shell and cron every minute) -------------------------
  // \! is how a Model 33 types the pipe bar in upper-case mode
  const answerScript = edition.shell === 'bourne' ? [`if test -s ${yourBox()}`, 'then', 'if test ! -f /tmp/ans', 'then', `echo Asleep. Back at nine. \\! mail ${USERS.friend.name}`, '>/tmp/ans', 'fi', 'fi'] : [];
  const cronEntry = `* * * * * sh /usr/${USERS.you.name}/answer`;
  const setUpAnswer = (opts: { mail?: boolean } = {}) => {
    if (!answerScript.length) return;
    you.present = true;
    you.op.stop();
    const steps: OpStep[] = [...loginSteps(you)];
    if (opts.mail !== false) {
      const rest = desk.remainingText();
      if (rest) steps.push(line(`mail ${USERS.friend.name}`), ...wrap(rest).map((l) => line(l)), ...endLetter(you));
    }
    steps.push(line('ed answer'), line('a'), ...answerScript.map((l) => line(l)), line('.'), line('w'), line('q'));
    steps.push(line('su'), line(ROOT_PASSWORD), line('ed /usr/lib/crontab'), line('a'), line(cronEntry), line('.'), line('w'), line('q'), ...eof(you), ...logoutSteps(you));
    you.op.run(steps);
    changed.emit();
  };

  // ---- auto-carry: the way it was done -------------------------------------------------------------------------------
  const carry = (opts: { maxChars?: number } = {}) => {
    if (you.op.busy) return;
    const rest = Array.from(desk.remainingText());
    if (!rest.length) return;
    const chunk = rest.slice(0, Math.min(opts.maxChars ?? Infinity, rest.length)).join('');
    you.present = true;
    const steps: OpStep[] = [...loginSteps(you), line(`mail ${USERS.friend.name}`), ...wrap(chunk).map((l) => line(l)), ...endLetter(you), ...logoutSteps(you)];
    you.op.run(steps, () => {
      // your friend comes in a few minutes later and reads it, if nobody has asked them already
      if (friendAt === null && !friend.present) friendComes(sim.now + minutes(3));
    });
    changed.emit();
  };

  // ---- the adapter ------------------------------------------------------------------------------------------------
  const scripts = edition.cron !== 'none';
  const does: Record<Step, Doer> = { write: 'none', encode: 'machine', send: 'machine', carry: 'machine', route: 'machine', hold: 'machine', deliver: 'machine', decode: 'machine', understand: 'person', reply: scripts ? 'machine' : 'person' };
  const encode = (text: string): Unit[] => {
    const units: Unit[] = [];
    for (const ch of text) {
      if (ch === '\n') units.push(...encodeAscii('\r', { version: 1963, parity: 'even' }).map((u) => ({ ...u, char: '\n' })));
      else if (/[`{|}~]/.test(ch)) continue;
      else units.push(...encodeAscii(ch, { version: 1963, parity: 'even', lowercase: 'fold' }));
    }
    return units;
  };
  // what reaches the far end: the Model 33 sends and prints capitals only
  const decode = (units: Unit[]): string => decodeAscii(units, { version: 1963, parity: 'even' }).replace(/\r/g, '\n').toUpperCase();
  const adapter: StationAdapter = { does, code: 'ASCII on the line (the Model 33, capitals only); small letters in the mailbox file', encode, decode, carry };

  // ---- readouts --------------------------------------------------------------------------------------------------------
  const stats = (): G5Stats => {
    const crontab = unix.fs.readFile('/usr/lib/crontab') ?? '';
    const mine = crontab.split('\n').find((l) => l.includes(`/usr/${USERS.you.name}/`) || /mail/.test(l)) ?? null;
    return {
      loggedIn: [...new Set(kernel.live.filter((p) => (p.name === '-' || p.name === '-sh') && p.uid >= 10).map((p) => names.get(p.uid) ?? String(p.uid)))],
      composed,
      mailedAt,
      toldAt,
      readAt,
      repliedAt,
      answeredAt,
      youLoggedOutAt,
      answeredWhileAway,
      cronLine: mine,
      util: kernel.utilization(),
      processes: kernel.live.length,
    };
  };

  const state = (): Record<string, unknown> => ({
    version,
    edition: edition.name,
    machine: unix.machine.name,
    scheduler: kernel.policy.name,
    running: kernel.running ? `${kernel.running.pid} ${kernel.running.name}` : 'idle',
    processes: kernel.live.map((p) => `${p.pid} ${p.args.join(' ')}`),
    seats: seats.map((s) => ({ tty: s.label, user: s.user, printed: s.tty.printedChars().length })),
    mailbox: unix.fs.readFile(friendBox()) ?? '',
    sent: courier.message?.sent ?? 0,
  });

  offs.push(kernel.changed.on(() => changed.emit()));

  const model: G5Model = {
    version,
    edition,
    unix,
    kernel,
    seats,
    changed,
    active: 0,
    pipesSeen,
    calls,
    // processes that have just ended stay on the board for 6 s (a pipeline is over in a fraction of a second)
    inspect: () => inspect(kernel, { names, keep: 6e6 }),
    wake,
    get awake() {
      return awake;
    },
    twoLogIn,
    pipeDemo,
    pipeCommand,
    friendComes,
    get friendAt() {
      return friendAt;
    },
    setUpAnswer,
    answerScript,
    cronEntry,
    stats,
    get operatorBusy() {
      return seats.some((s) => s.op.busy);
    },
    stopOperators() {
      for (const s of seats) s.op.stop();
    },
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
      unix.dispose();
      for (const s of seats) s.tty.dispose();
      changed.clear();
    },
  };
  return model;
}

/** The colleague's program: counts the characters on its standard input, as wc -c would. */
const COUNT_C = 'main()\n{\n\tint c, n;\n\n\tn = 0;\n\twhile ((c = getchar()) >= 0)\n\t\tn++;\n\tprintf("%d characters\\n", n);\n}\n';

