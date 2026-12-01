/**
 * The window system's programs (SunOS 3.x's names; the bench's own code):
 *
 *   /usr/bin/suntools   takes the screen and starts the tools listed in the
 *                       user's ~/.suntools (or the system's default), one
 *                       line a tool: "shelltool -Wp 16 40 -Ww 80 -Wh 24",
 *                       "mailtool -Wp 690 40 -Ws 446 600"; then starts what
 *                       the menu asks for, until "leave" is chosen
 *   /usr/bin/shelltool  a terminal in a window: takes a pseudo-terminal,
 *                       runs the shell (or the program named after its
 *                       options: "shelltool ed notes") on the slave, and
 *                       copies between it and the window
 *   /usr/bin/mailtool   reads the user's mailbox (/usr/spool/mail/user) and
 *                       shows it; looks for new mail every 30 seconds; Write
 *                       and Reply make a letter, Send gives it to the mail
 *                       host by SMTP over a TCP socket (port 25)
 *
 * The window options are SunView's (Windows and Window-Based Tools, 1986):
 * -Wp x y the window's place, -Ws w h its size in dots, -Ww and -Wh its
 * width and height in characters, -Wl its label. Where a SunView tool did
 * more (icons, its own menus, selections), this is less.
 */
import { ctime, zoneName } from '../unix/clock';
import type { Edition } from '../unix/editions';
import { close, compute, creat, eprint, fork, getuid, LineReader, open, passwd, read, readFile, stat, time, wait, write, type PasswdEntry } from '../unix/libc';
import { connect, gethostbyname, socket, writeAll } from '../unix/net/libnet';
import { sys, type Exec, type Gen, type NativeProgram, type Program } from '../unix/program';
import type { UnixPackage } from '../unix/system';
import { splitLetters } from '../unix/bin/users';
import type { MailView } from './tools';

/** How often the mail tool looks for new mail (the bench's choice), µs. */
export const MAIL_CHECK_US = 30e6;

/** The default tools, when a user has no ~/.suntools (the bench's: a shell and a mail tool). */
export const DEFAULT_SUNTOOLS = 'shelltool -Wp 16 40 -Ww 80 -Wh 24\nmailtool -Wp 690 40 -Ws 446 600\n';

export interface ToolArgs {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  cols?: number;
  rows?: number;
  label?: string;
  /** What follows the options: a program and its arguments. */
  rest: string[];
}

/** Split a line the way the shell would, keeping "quoted words" whole. */
export function words(line: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  for (let m = re.exec(line); m; m = re.exec(line)) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

/** A tool's -W options, and the program after them. */
export function toolArgs(argv: string[]): ToolArgs {
  const o: ToolArgs = { rest: [] };
  let i = 0;
  const n = (s: string | undefined) => (s === undefined || !Number.isFinite(Number(s)) ? undefined : Number(s));
  while (i < argv.length) {
    const a = argv[i];
    if (a === '-Wp') {
      o.x = n(argv[i + 1]);
      o.y = n(argv[i + 2]);
      i += 3;
    } else if (a === '-Ws') {
      o.w = n(argv[i + 1]);
      o.h = n(argv[i + 2]);
      i += 3;
    } else if (a === '-Ww') {
      o.cols = n(argv[i + 1]);
      i += 2;
    } else if (a === '-Wh') {
      o.rows = n(argv[i + 1]);
      i += 2;
    } else if (a === '-Wl') {
      o.label = argv[i + 1];
      i += 2;
    } else if (/^-W[PLIitbfg]$/.test(a)) {
      // icon places, labels and colours: taken and not used here
      i += a === '-WP' ? 3 : a === '-Wi' ? 1 : 2;
    } else {
      o.rest = argv.slice(i);
      break;
    }
  }
  return o;
}

/** The lines of a .suntools file: each a tool and its arguments. */
export function parseSuntools(text: string): string[][] {
  return text
    .split('\n')
    .map((l) => l.replace(/#.*/, '').trim())
    .filter(Boolean)
    .map(words);
}

function* whoAmI(e: Edition): Gen<PasswdEntry | null> {
  const uid = yield* getuid();
  return (yield* passwd(e)).find((u) => u.uid === uid) ?? null;
}

const PATHS = ['/usr/bin', '/bin', '/usr/ucb', '/etc'];

function* findProgram(name: string): Gen<string | null> {
  if (name.includes('/')) return name;
  for (const d of PATHS) {
    const st = yield* stat(`${d}/${name}`);
    if (typeof st !== 'number') return `${d}/${name}`;
  }
  return null;
}

function envFor(me: PasswdEntry, x: Exec): Record<string, string> {
  return { HOME: me.dir, USER: me.name, LOGNAME: me.name, PATH: ':/usr/ucb:/bin:/usr/bin', SHELL: me.shell || '/bin/sh', TERM: 'sun', ...x.envp };
}

// ---- suntools ------------------------------------------------------------------------------------------------------------------------

export function* suntools(x: Exec): Program {
  yield* compute(5000);
  const me = yield* whoAmI(x.edition);
  if (!me) {
    yield* eprint('suntools: who are you?\n');
    return 1;
  }
  const r = (yield { sys: 'suntools', op: 'enter' }) as number;
  if (r < 0) {
    yield* eprint('suntools: the window system is already running\n');
    return 1;
  }
  yield sys.chdir(me.dir);
  const env = envFor(me, x);
  const start = function* (argv: string[]): Gen<void> {
    const path = yield* findProgram(argv[0]);
    if (!path) return;
    yield* fork(function* (): Program {
      yield sys.exec(path, argv, env);
      return 1;
    });
  };
  // the user's tools: ~/.suntools (on the server, if home is mounted), or the default
  let spec = yield* readFile(`${me.dir}/.suntools`);
  if (typeof spec !== 'string') spec = yield* readFile('/usr/lib/suntools');
  for (const argv of parseSuntools(typeof spec === 'string' ? spec : DEFAULT_SUNTOOLS)) yield* start(argv);
  // then whatever the menu asks for, until "leave"
  for (;;) {
    const pick = (yield { sys: 'suntools', op: 'wait' }) as string;
    if (pick === 'exit') break;
    yield* start(words(pick));
  }
  // every tool is told to go (their windows close; a shell on a pty hears its line hang up)
  const table = (yield sys.kmem('proc')) as { pid: number; ppid: number }[] | number;
  const mine = (yield sys.getpid()) as number;
  if (typeof table !== 'number') for (const p of table) if (p.ppid === mine) yield sys.kill(p.pid, 9);
  for (;;) {
    const w = yield* wait();
    if (typeof w === 'number') break;
  }
  yield { sys: 'suntools', op: 'leave' };
  return 0;
}

// ---- shelltool --------------------------------------------------------------------------------------------------------------------

export function* shelltool(x: Exec): Program {
  yield* compute(8000);
  const me = yield* whoAmI(x.edition);
  if (!me) return 1;
  const o = toolArgs(x.argv.slice(1));
  const env = envFor(me, x);
  const argv = o.rest.length ? o.rest : [env.SHELL];
  const label = o.label ?? `${(x.argv[0] ?? 'shelltool').split('/').pop()}: ${argv.join(' ')}`;
  const fd = (yield { sys: 'wincreate', kind: 'tty', title: label, x: o.x ?? 40, y: o.y ?? 40, cols: o.cols ?? 80, rows: o.rows ?? 24 }) as number;
  if (fd < 0) {
    yield* eprint('shelltool: no window system\n');
    return 1;
  }
  // the first free pseudo-terminal
  let m = -1;
  let line = '';
  for (const c of '0123456789abcdef') {
    m = yield* open(`/dev/ptyp${c}`, 2);
    if (m >= 0) {
      line = `ttyp${c}`;
      break;
    }
    if (m === -2) break;
  }
  if (m < 0) {
    yield* write(fd, 'shelltool: no pseudo-terminal is free\r\n');
    yield sys.sleep(5);
    return 1;
  }
  const path = (yield* findProgram(argv[0])) ?? argv[0];
  // the shell (or the program) runs on the slave, its own terminal
  yield* fork(function* (): Program {
    yield { sys: 'notty' };
    yield sys.close(fd);
    yield sys.close(m);
    const t = yield* open(`/dev/${line}`, 2);
    if (t < 0) return 1;
    for (const k of [0, 1, 2]) if (k !== t) yield sys.dup2(t, k);
    if (t > 2) yield sys.close(t);
    yield sys.exec(path, argv[0] === env.SHELL ? [argv[0].split('/').pop() ?? 'sh'] : argv, env);
    yield* write(1, `shelltool: can't run ${argv[0]}\n`);
    return 1;
  });
  // what the shell prints goes onto the window, by a second process
  yield* fork(function* (): Program {
    for (;;) {
      const d = yield* read(m, 1024);
      if (typeof d !== 'string' || !d) break;
      yield* write(fd, d);
    }
    yield { sys: 'winctl', fd, op: 'close' };
    return 0;
  });
  // what is typed in the window goes to the shell
  for (;;) {
    const d = yield* read(fd, 256);
    if (typeof d !== 'string' || !d) break;
    yield* writeAll(m, d);
  }
  yield* close(m);
  yield* close(fd);
  return 0;
}

// ---- mailtool -----------------------------------------------------------------------------------------------------------------------

/** A letter's one line in the list: who from, when, and its subject (or its first words). */
export function letterLine(letter: string, width = 48): string {
  const lines = letter.split('\n');
  const m = /^From (\S+)\s+\w{3} (\w{3}) +(\d+) (\d\d:\d\d)/.exec(lines[0] ?? '');
  const from = m ? m[1] : '?';
  const when = m ? `${m[2]} ${m[3].padStart(2)} ${m[4]}` : '';
  const blank = lines.indexOf('', 1);
  const subj = lines.find((l, i) => i > 0 && (blank < 0 || i < blank) && /^Subject:/i.test(l));
  const body = blank >= 0 ? lines.slice(blank + 1).find((l) => l.trim()) : lines.slice(1).find((l) => l.trim() && !/^\S+:/.test(l));
  const what = (subj ? subj.replace(/^Subject:\s*/i, '') : (body ?? '')).trim();
  return `${from.padEnd(16).slice(0, 16)} ${when.padEnd(12)}  ${what}`.slice(0, width);
}

/** A letter as the mail tool shows it: its header lines and text (the mailbox's "From " line left off). */
export function letterShown(letter: string): string {
  return letter.replace(/^From .*\n/, '').replace(/\n+$/, '\n');
}

/**
 * A letter being written, taken apart: its "To:" and "Subject:" lines at the
 * top (in either order), then (after a blank line, if there is one) the text.
 */
export function parseDraft(draft: string): { to: string; subject: string; body: string } {
  const lines = draft.replace(/\r/g, '').split('\n');
  let to = '';
  let subject = '';
  let i = 0;
  for (; i < lines.length; i++) {
    const m = /^(To|Subject):\s*(.*)$/i.exec(lines[i]);
    if (!m) break;
    if (m[1].toLowerCase() === 'to') to = m[2].trim().split(/[\s,]+/)[0] ?? '';
    else subject = m[2].trim();
  }
  if (lines[i] === '') i++;
  return { to, subject, body: lines.slice(i).join('\n') };
}

/** RFC 822's date, from the machine's clock: "Tue, 14 Oct 86 10:02:33 EDT". */
export function rfc822Date(t: number, tz: Edition['tz']): string {
  const c = ctime(t, tz);
  // 'Tue Oct 14 10:02:33 1986\n'
  const [wd, mon, day, hms, year] = c.trim().split(/\s+/);
  return `${wd}, ${day} ${mon} ${year.slice(2)} ${hms} ${zoneName(t, tz)}`;
}

/** Give a letter to the mail host by SMTP: '' when it took it, else what went wrong. */
export function* smtpSend(host: string, me: string, from: string, to: string, data: string): Gen<string> {
  const h = yield* gethostbyname(host);
  if (typeof h === 'string') return `${host}: unknown host (not in /etc/hosts)`;
  const s = yield* socket();
  if (s < 0) return 'no socket';
  const r = yield* connect(s, h.addr, 25);
  if (r < 0) {
    yield* close(s);
    return `${host}: the connection was refused`;
  }
  const lines = new LineReader(s);
  const reply = function* (): Gen<number> {
    // a reply's last line has a space after its code ("250 Ok"; "250-…" lines come first)
    for (;;) {
      const l = yield* lines.line();
      if (l === null) return 0;
      const m = /^(\d{3})([ -])/.exec(l.replace(/\r$/, ''));
      if (m && m[2] === ' ') return Number(m[1]);
    }
  };
  const say = function* (line: string): Gen<number> {
    yield* writeAll(s, line + '\r\n');
    return yield* reply();
  };
  let why = '';
  if ((yield* reply()) !== 220) why = `${host} did not greet`;
  else if ((yield* say(`HELO ${me}`)) !== 250) why = 'HELO refused';
  else if ((yield* say(`MAIL FROM:<${from}>`)) !== 250) why = 'MAIL refused';
  else if ((yield* say(`RCPT TO:<${to}>`)) !== 250) why = `${to}: no such user at ${host}`;
  else if ((yield* say('DATA')) !== 354) why = 'DATA refused';
  else {
    const text = data.split('\n').map((l) => (l.startsWith('.') ? '.' + l : l)).join('\r\n');
    yield* writeAll(s, text + (text.endsWith('\r\n') ? '' : '\r\n'));
    if ((yield* say('.')) !== 250) why = 'the letter was refused';
    else yield* say('QUIT');
  }
  yield* close(s);
  return why;
}

export function* mailtool(x: Exec): Program {
  yield* compute(10000);
  const e = x.edition;
  const me = yield* whoAmI(e);
  if (!me) return 1;
  const o = toolArgs(x.argv.slice(1));
  const box = e.mailbox(me.name, me.dir);
  const hostname = (yield sys.kmem('hostname')) as string;
  const fd = (yield { sys: 'wincreate', kind: 'mail', title: o.label ?? `mailtool: ${me.name}@${hostname}`, x: o.x ?? 690, y: o.y ?? 40, w: o.w ?? 446, h: o.h ?? 600 }) as number;
  if (fd < 0) return 1;
  let letters: string[] = [];
  let cur = -1;
  let seen = '';
  let status = '';
  const at = function* (): Gen<string> {
    const t = yield* time();
    return ctime(t, e.tz).slice(11, 16);
  };
  const show = function* (mode: MailView['mode'] = 'read', draft?: string): Gen<void> {
    const v: Partial<MailView> = { headers: letters.map((l) => letterLine(l)), current: cur, letter: cur >= 0 ? letterShown(letters[cur]) : '', status, mode };
    if (draft !== undefined) v.draft = draft;
    yield { sys: 'winctl', fd, op: 'mail', arg: v };
  };
  /** Read the mailbox again (it may be on the server: every read is NFS). */
  const load = function* (): Gen<boolean> {
    const st = yield* stat(box);
    const sig = typeof st === 'number' ? 'none' : `${st.size}/${st.mtime}`;
    if (sig === seen) return false;
    const before = letters.length;
    seen = sig;
    const s = yield* readFile(box);
    letters = typeof s === 'string' && s.length ? splitLetters(s) : [];
    yield* compute(2000 + letters.length * 400);
    if (letters.length > before) cur = letters.length - 1;
    if (cur >= letters.length) cur = letters.length - 1;
    status = `${letters.length} letter${letters.length === 1 ? '' : 's'}${letters.length > before && before >= 0 ? `; new at ${yield* at()}` : ''} in ${box}`;
    return true;
  };
  yield* load();
  status = `${letters.length} letter${letters.length === 1 ? '' : 's'} in ${box}`;
  yield* show();
  let writing = false;
  for (;;) {
    const ev = (yield { sys: 'winevent', fd, timeout: writing ? null : MAIL_CHECK_US }) as Record<string, unknown> | null | number;
    if (typeof ev === 'number' || ev?.kind === 'closed') break;
    if (ev === null) {
      if (yield* load()) yield* show();
      continue;
    }
    const name = String(ev.name ?? '');
    if (ev.kind === 'select') {
      cur = Math.max(0, Math.min(letters.length - 1, Number(ev.index)));
      yield* show();
      continue;
    }
    switch (name) {
      case 'next':
        if (cur < letters.length - 1) cur++;
        yield* show();
        break;
      case 'back':
        if (cur > 0) cur--;
        yield* show();
        break;
      case 'check':
        yield* load();
        yield* show();
        break;
      case 'delete': {
        if (cur < 0) break;
        // the mailbox rewritten without it (on the server, over NFS, if that is where it is)
        letters.splice(cur, 1);
        const fdw = yield* creat(box, 0o600);
        if (fdw >= 0) {
          yield* write(fdw, letters.join(''));
          yield* close(fdw);
        }
        const st = yield* stat(box);
        seen = typeof st === 'number' ? 'none' : `${st.size}/${st.mtime}`;
        if (cur >= letters.length) cur = letters.length - 1;
        status = fdw >= 0 ? `Deleted. ${letters.length} left.` : `Could not rewrite ${box}.`;
        yield* show();
        break;
      }
      case 'write':
        // a new letter starts at its address: the name, Return, then the text
        writing = true;
        yield* show('write', 'To: ');
        break;
      case 'reply': {
        if (cur < 0) break;
        const from = /^From (\S+)/.exec(letters[cur])?.[1] ?? '';
        const subj = /^Subject:\s*(.*)$/im.exec(letters[cur].split('\n\n')[0])?.[1] ?? '';
        writing = true;
        yield* show('write', `To: ${from}\nSubject: ${subj && !/^re:/i.test(subj) ? 'Re: ' + subj : subj}\n\n`);
        break;
      }
      case 'cancel':
        writing = false;
        yield* show();
        break;
      case 'send': {
        const { to, subject, body } = parseDraft(String(ev.draft ?? ''));
        if (!to) {
          status = 'Who is it to? Put a name after "To:".';
          yield* show('write');
          break;
        }
        const t = yield* time();
        const fromAddr = `${me.name}@${hostname}`;
        const data = `Date: ${rfc822Date(t, e.tz)}\nFrom: ${fromAddr}\nTo: ${to}\n${subject ? `Subject: ${subject}\n` : ''}\n${body.replace(/\n*$/, '\n')}`;
        status = `Sending to ${to}...`;
        yield* show('write');
        const why = yield* smtpSend('mailhost', hostname, fromAddr, to, data);
        writing = !!why;
        status = why ? `Not sent: ${why}` : `Sent to ${to} at ${yield* at()}: the mail host has it.`;
        yield* show(writing ? 'write' : 'read');
        break;
      }
      default:
        break;
    }
  }
  return 0;
}

// ---- the package -----------------------------------------------------------------------------------------------------------------------

export const WINDOW_PROGRAMS: NativeProgram[] = [
  { name: 'suntools', main: suntools, text: 90_000, data: 12_000, bss: 20_000 },
  { name: 'shelltool', main: shelltool, text: 120_000, data: 14_000, bss: 30_000 },
  { name: 'mailtool', main: mailtool, text: 160_000, data: 18_000, bss: 40_000 },
];

/** The window system's programs (the kernel's calls come from installWindowSystem). */
export function windowsPackage(o: { defaultTools?: string } = {}): UnixPackage {
  return {
    programs: WINDOW_PROGRAMS,
    placements: [
      { path: '/usr/bin/suntools', program: 'suntools' },
      { path: '/usr/bin/shelltool', program: 'shelltool' },
      { path: '/usr/bin/mailtool', program: 'mailtool' },
    ],
    install(s) {
      s.fs.mkdir('/usr/lib', { mode: 0o755, uid: 3, gid: 3 });
      s.fs.writeFile('/usr/lib/suntools', o.defaultTools ?? DEFAULT_SUNTOOLS, { mode: 0o644 });
    },
  };
}

