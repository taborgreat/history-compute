/**
 * The programs that run the machine for its users: init (process 1),
 * getty and login on each terminal line, and cron, the clock daemon.
 *
 *   init: starts cron (as /etc/rc did), then a getty on every line /etc/ttys
 *     enables, and waits; when a line's process dies (its user logged out) it
 *     clears that line's entry in utmp and starts a new getty there (V6
 *     init.c).
 *   getty: types the edition's login message and reads a name; a name in
 *     capitals only means a terminal without small letters, so it turns on
 *     upper-case mode; then it runs login (V6 getty.c).
 *   login: looks the name up in /etc/passwd, asks for the password with the
 *     echo off, writes the user into utmp, changes to the home directory,
 *     prints /etc/motd and "You have mail.", gives the terminal to the user
 *     and becomes their shell (V6 and V7 login.c; the words are the
 *     edition's).
 *   cron: every minute, runs the lines of /usr/lib/crontab whose minute,
 *     hour, day, month and weekday match now, with sh -c, as the daemon user
 *     (V6 and V7 cron.c; it forks twice so that init collects the command).
 */
import { localtime } from '../clock';
import type { Edition } from '../editions';
import { close, crypt, dup, fork, gtty, open, passwd, print, read, readFile, seek, stat, time, ttyname, wait, write, type PasswdEntry } from '../libc';
import { sys, type Exec, type Gen, type Program } from '../program';

/** A line of /etc/ttys. */
export interface TtysLine {
  enabled: boolean;
  /** The line's name ('tty0', 'tty00', 'console'). */
  line: string;
  /** The argument getty is given (V6: the speed table; V7: the same). */
  arg: string;
}

/** /etc/ttys in an edition's format: V1–V6 three characters ('10-': enabled, tty0, table '-'); V7 'enabled, arg, name' ('14console'). */
export function ttysText(lines: TtysLine[], e: Edition): string {
  return lines
    .map((l) => {
      if (e.id === 'v7' || e.id === '4.3bsd') return `${l.enabled ? 1 : 0}${l.arg}${l.line}`;
      const last = l.line === e.console && e.console === 'tty' ? '8' : l.line.slice(-1);
      return `${l.enabled ? 1 : 0}${last}${l.arg}`;
    })
    .join('\n')
    .concat('\n');
}

export function parseTtys(text: string, e: Edition): TtysLine[] {
  const out: TtysLine[] = [];
  for (const raw of text.split('\n')) {
    const l = raw.trim();
    if (l.length < 3) continue;
    if (e.id === 'v7' || e.id === '4.3bsd') out.push({ enabled: l[0] === '1', arg: l[1], line: l.slice(2) });
    else {
      const ch = l[1];
      const line = ch === '8' && e.console !== 'tty' ? e.console : e.console === 'tty' && ch === '8' ? 'tty' : `tty${ch}`;
      out.push({ enabled: l[0] === '1', line, arg: l[2] });
    }
  }
  return out;
}

/** The utmp record: V1–V6 16 bytes (name[8], tty character, pad, time as two words high first, pad); V7 20 (line[8], name[8], time). */
export function utmpRecord(e: Edition, name: string, line: string, t: number): string {
  const nm = (s: string) => (s.slice(0, 8) + '\0'.repeat(8)).slice(0, 8);
  const hi = (t >>> 16) & 0xffff;
  const lo = t & 0xffff;
  const tb = String.fromCharCode(hi & 0xff, hi >> 8, lo & 0xff, lo >> 8);
  if (e.who === 'v7') return nm(line) + nm(name) + tb;
  return nm(name) + line.slice(-1) + '\0' + tb + '\0\0';
}

export function parseUtmp(e: Edition, bytes: string): { name: string; line: string; time: number }[] {
  const size = e.who === 'v7' ? 20 : 16;
  const out: { name: string; line: string; time: number }[] = [];
  const str = (s: string) => s.replace(/\0.*$/s, '').replace(/ +$/, '');
  const word = (i: number) => bytes.charCodeAt(i) | (bytes.charCodeAt(i + 1) << 8);
  for (let i = 0; i + size <= bytes.length; i += size) {
    if (e.who === 'v7') {
      const line = str(bytes.slice(i, i + 8));
      const name = str(bytes.slice(i + 8, i + 16));
      out.push({ name, line, time: ((word(i + 16) << 16) >>> 0) + word(i + 18) });
    } else {
      const name = str(bytes.slice(i, i + 8));
      const ch = bytes[i + 8];
      out.push({ name, line: `tty${ch}`, time: ((word(i + 10) << 16) >>> 0) + word(i + 12) });
    }
  }
  return out;
}

/** Which utmp slot a line has: V1–V6 its last character's value ('0' → 0, 'a' → 10); V7 its place in /etc/ttys. */
export function utmpSlot(e: Edition, line: string, ttys: TtysLine[]): number {
  if (e.who === 'v7') return Math.max(0, ttys.findIndex((t) => t.line === line));
  const c = line.slice(-1);
  return c >= 'a' ? c.charCodeAt(0) - 'a'.charCodeAt(0) + 10 : c.charCodeAt(0) - 48;
}

function* writeUtmp(e: Edition, slot: number, rec: string): Gen<void> {
  const fd = yield* open(e.utmp, 1);
  if (fd < 0) return;
  yield* seek(fd, slot * rec.length, 0);
  yield* write(fd, rec);
  yield* close(fd);
}

// ---- init -------------------------------------------------------------------------------------------------------
export function* init(x: Exec): Program {
  const e = x.edition;
  yield sys.signal(2, 'ignore');
  yield sys.signal(3, 'ignore');
  // what /etc/rc did at the end: start the clock daemon
  if (e.cron !== 'none') {
    yield* fork(function* (): Program {
      yield sys.exec('/etc/cron', ['/etc/cron']);
      return 1;
    });
  }
  const tt = yield* readFile('/etc/ttys');
  const lines = parseTtys(typeof tt === 'string' ? tt : '', e).filter((l) => l.enabled);
  const serving = new Map<number, TtysLine>();
  const spawn = function* (l: TtysLine): Gen<void> {
    const pid = yield* fork(function* (): Program {
      for (let fd = 0; fd < 3; fd++) yield sys.close(fd);
      const fd = yield* open(`/dev/${l.line}`, 2);
      if (fd < 0) return 1;
      yield* dup(0);
      yield* dup(0);
      yield sys.exec('/etc/getty', ['-', l.arg]);
      return 1;
    });
    if (pid > 0) serving.set(pid, l);
  };
  for (const l of lines) yield* spawn(l);
  for (;;) {
    const r = yield* wait();
    if (typeof r === 'number') {
      yield sys.sleep(60);
      continue;
    }
    const l = serving.get(r.pid);
    if (!l) continue;
    serving.delete(r.pid);
    // the user has gone: clear the line's utmp entry, and start a getty there again
    yield* writeUtmp(e, utmpSlot(e, l.line, lines), '\0'.repeat(e.who === 'v7' ? 20 : 16));
    yield* spawn(l);
  }
}

// ---- getty ------------------------------------------------------------------------------------------------------
export function* getty(x: Exec): Program {
  const e = x.edition;
  // a greeting may name the machine and the line, as 4.3BSD's gettytab's im did: %h the host, %t the terminal
  let prompt = e.login.prompt;
  if (prompt.includes('%')) {
    const host = (yield sys.kmem('hostname')) as string | number;
    const tty = yield* ttyname(0);
    prompt = prompt.replace(/%h/g, typeof host === 'string' ? host : '').replace(/%t/g, typeof tty === 'string' ? tty : '');
  }
  for (;;) {
    yield sys.stty(0, { echo: true, crmod: true, xtabs: true, raw: false, erase: e.chars.erase, kill: e.chars.kill });
    yield* print(prompt);
    const s = yield* read(0, 64);
    if (typeof s !== 'string' || s === '') return 0; // end of file: init starts another getty
    const name = s.replace(/\n$/, '').trim();
    if (!name) continue;
    // a name in capitals only: the terminal has no small letters, so map case from now on
    if (/[A-Z]/.test(name) && !/[a-z]/.test(name)) yield sys.stty(0, { lcase: true });
    yield sys.exec('/bin/login', ['login', name.toLowerCase()]);
    return 1;
  }
}

// ---- login ------------------------------------------------------------------------------------------------------
export function* login(x: Exec): Program {
  const e = x.edition;
  yield sys.signal(2, 'ignore');
  yield sys.signal(3, 'ignore');
  const tn = yield* ttyname(0);
  if (typeof tn !== 'string') {
    yield* print('Sorry.\n');
    return 1;
  }
  const v7 = e.passwdFormat === 'v7';
  let name = (x.argv[1] ?? '').trim();
  for (;;) {
    if (!name) {
      yield* print(e.login.again);
      const s = yield* read(0, 64);
      if (typeof s !== 'string' || !s) return 0;
      name = s.replace(/\n$/, '').trim();
      continue;
    }
    const users = yield* passwd(e);
    const u: PasswdEntry | undefined = users.find((p) => p.name === name);
    let ok = !!u;
    if ((u && u.password) || (!u && v7)) {
      const modes = yield* gtty(0);
      yield sys.stty(0, { echo: false });
      yield* print(e.login.password);
      const s = yield* read(0, 64);
      if (typeof modes !== 'number') yield sys.stty(0, { echo: modes.echo });
      else yield sys.stty(0, { echo: true });
      yield* print('\n');
      if (typeof s !== 'string' || !s) return 0;
      const typed = s.replace(/\n$/, '');
      ok = !!u && crypt(typed, u.password.slice(0, 2)) === u.password;
    }
    if (!ok || !u) {
      yield* print(e.login.incorrect);
      name = '';
      continue;
    }
    const home = u.dir || '/';
    if ((yield sys.chdir(home)) !== 0) {
      yield* print(e.login.noDir);
      name = '';
      continue;
    }
    // who is on which line
    const t = yield* time();
    const tt = yield* readFile('/etc/ttys');
    const lines = parseTtys(typeof tt === 'string' ? tt : '', e);
    yield* writeUtmp(e, utmpSlot(e, tn, lines), utmpRecord(e, u.name, tn, t));
    // the message of the day, and the mail
    const motd = yield* readFile('/etc/motd');
    if (typeof motd === 'string') yield* print(motd);
    const box = e.mailbox(u.name, home);
    const st = yield* stat(box);
    if (typeof st !== 'number' && st.size > 0) yield* print(e.login.mail);
    // the terminal is the user's now
    yield sys.chown(`/dev/${tn}`, u.uid, u.gid);
    yield sys.setgid(u.gid);
    yield sys.setuid(u.uid);
    const shell = u.shell || '/bin/sh';
    const env: Record<string, string> = v7 ? { HOME: home, PATH: ':/bin:/usr/bin', LOGNAME: u.name } : {};
    yield sys.exec(shell, [v7 ? '-sh' : '-'], env);
    yield* print(e.login.noShell);
    return 1;
  }
}

// ---- cron -------------------------------------------------------------------------------------------------------
/** Does a crontab field ('*', '5', '1,15', '0-30') match a value? */
export function cronMatch(field: string, v: number): boolean {
  if (field === '*') return true;
  for (const part of field.split(',')) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) continue;
    const a = Number(m[1]);
    const b = m[2] !== undefined ? Number(m[2]) : a;
    if (v >= a && v <= b) return true;
  }
  return false;
}

/** The commands of a crontab due at a time: minute hour day-of-month month day-of-week (1–7, 1 = Monday). */
export function cronDue(tab: string, t: { minute: number; hour: number; day: number; month: number; weekday: number }): string[] {
  const out: string[] = [];
  for (const raw of tab.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const f = line.split(/\s+/);
    if (f.length < 6) continue;
    const cmd = line.replace(/^(\S+\s+){5}/, '');
    const wd = t.weekday === 0 ? 7 : t.weekday;
    if (cronMatch(f[0], t.minute) && cronMatch(f[1], t.hour) && cronMatch(f[2], t.day) && cronMatch(f[3], t.month) && cronMatch(f[4], wd)) out.push(cmd);
  }
  return out;
}

export function* cron(x: Exec): Program {
  const e = x.edition;
  yield sys.setuid(1);
  for (let fd = 0; fd < 3; fd++) yield sys.close(fd);
  let tab = '';
  let mtime = -1;
  let readAt = -Infinity;
  for (;;) {
    const now = yield* time();
    const st = yield* stat('/usr/lib/crontab');
    // V7 reads the file again when it changes; V6 every hour
    const due = e.cron === 'v7' ? typeof st !== 'number' && st.mtime !== mtime : now - readAt >= 3600 || (typeof st !== 'number' && st.mtime !== mtime && mtime < 0);
    if (due) {
      const s = yield* readFile('/usr/lib/crontab');
      tab = typeof s === 'string' ? s : '';
      mtime = typeof st !== 'number' ? st.mtime : -1;
      readAt = now;
    }
    const l = localtime(now, e.tz);
    for (const cmd of cronDue(tab, l)) {
      // % stands for a new line: what follows the first one is the command's input
      const [line, ...rest] = cmd.split('%');
      const input = rest.join('\n');
      yield* fork(function* (): Program {
        // the second fork: init, not cron, collects the command
        const pid = yield* fork(function* (): Program {
          // its input: what followed the %, or nothing; its output goes nowhere
          let in0 = -1;
          if (input) {
            const pr = (yield sys.pipe()) as [number, number] | number;
            if (typeof pr !== 'number') {
              yield sys.write(pr[1], input + '\n');
              yield sys.close(pr[1]);
              in0 = pr[0];
            }
          }
          if (in0 < 0) in0 = yield* open('/dev/null', 0);
          const out = yield* open('/dev/null', 1);
          if (in0 !== 0) yield sys.dup2(in0, 0);
          if (out !== 1) yield sys.dup2(out, 1);
          yield sys.dup2(1, 2);
          for (const fd of [in0, out]) if (fd > 2) yield sys.close(fd);
          yield sys.exec('/bin/sh', ['sh', '-c', line]);
          return 1;
        });
        return pid > 0 ? 0 : 1;
      });
      yield* wait();
    }
    const after = yield* time();
    yield sys.sleep(60 - (after % 60) || 60);
  }
}
