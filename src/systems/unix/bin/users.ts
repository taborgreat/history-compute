/**
 * Commands about the people on the machine: who, ps, mail, write, mesg, su.
 *
 *   who reads the utmp file login keeps (/tmp/utmp to V4, /etc/utmp from V5):
 *     "ken     tty0 Sep 16 01:03" (V4–V6), "ken      tty00   Feb 13 10:21" (V7).
 *   ps reads the process table (out of /dev/mem, with the kernel's name list):
 *     V6 "TTY  PID COMMAND", V7 "   PID TTY TIME CMD"; your own processes,
 *     a for everyone's, x for those with no terminal, l for the long form.
 *   mail leaves a letter in the person's mailbox file (V1–V4 "mailbox" in the
 *     home directory, V6 ".mail", V7 /usr/spool/mail/name) under a "From"
 *     line; with no arguments it prints yours (V4–V6 all of it, then "Save?";
 *     V7 a letter at a time, newest first, asking "?" after each).
 *   write prints on the other person's terminal at once: "Message from …",
 *     then each line you type, then EOT (V1–V6) or EOF (V7).
 */
import { ctime as ctimeOf } from '../clock';
import type { Edition } from '../editions';
import { close, compute, creat, crypt, eprint, getuid, LineReader, open, passwd, print, read, readFile, stat, time, ttyname, write, type PasswdEntry } from '../libc';
import { sys, type Exec, type Gen, type Program, type PsEntry } from '../program';
import { parseUtmp } from './init';
import { STARTUP } from './cmds';

export function* who(x: Exec): Program {
  const e = x.edition;
  yield* compute(STARTUP);
  const amI = x.argv.length === 3;
  const bytes = yield* readFile(x.argv.length === 2 ? x.argv[1] : e.utmp);
  if (typeof bytes !== 'string') {
    yield* print('cannot open wtmp\n');
    return 1;
  }
  const me = amI ? yield* ttyname(0) : null;
  let out = '';
  for (const u of parseUtmp(e, bytes)) {
    yield* compute(300);
    if (!u.name) continue;
    if (amI && u.line !== me) continue;
    const c = ctimeOf(u.time, e.tz);
    if (e.who === 'v7') out += `${u.name.padEnd(8).slice(0, 8)} ${u.line.padEnd(8).slice(0, 8)}${c.slice(4, 16)}\n`;
    else out += `${u.name.padEnd(8).slice(0, 8)}${u.line}${c.slice(3, 16)}\n`;
  }
  if (amI && !out) out = 'Nobody.\n';
  yield* print(out);
  return 0;
}

/** The last character of a terminal's name, as V6 ps printed it ('0' for tty0, '8' for the console tty8). */
const ttyChar = (t: string) => (t ? t.slice(-1) : '?');

export function* ps(x: Exec): Program {
  const e = x.edition;
  yield* compute(STARTUP + 3000);
  const arg = (x.argv[1] ?? '').replace(/^-/, '');
  const all = arg.includes('a');
  const noTty = arg.includes('x');
  const long = arg.includes('l');
  const uid = yield* getuid();
  const mine = yield* ttyname(0);
  const table = (yield sys.kmem('proc')) as PsEntry[] | number;
  if (typeof table === 'number') {
    yield* print('No mem\n');
    return 1;
  }
  let out = '';
  if (e.ps === 'v6') out += long ? 'TTY F S UID   PID PRI ADDR  SZ  WCHAN COMMAND\n' : 'TTY  PID COMMAND\n';
  if (e.ps === 'v7') out += long ? ' F S UID   PID  PPID CPU PRI NICE  ADDR  SZ  WCHAN TTY TIME CMD\n' : '   PID TTY TIME CMD\n';
  for (const p of table) {
    yield* compute(800);
    if (p.pid === 0 && !noTty) continue;
    if (!p.tty && !noTty) continue;
    if (p.uid !== uid && !all) continue;
    // V4 showed only the processes on your own terminal unless a
    if (e.ps === 'v4' && !all && p.tty !== mine) continue;
    const cmd = p.stat === 'Z' ? '<defunct>' : p.pid === 0 ? 'swapper' : p.args;
    const t = Math.floor(p.time);
    const mmss = `${String(Math.floor(t / 60)).padStart(2)}:${String(t % 60).padStart(2, '0')}`;
    if (e.ps === 'v7') {
      const tt = p.tty ? p.tty.replace(/^tty/, '').slice(0, 2).padEnd(2) : '? ';
      if (long) out += `${p.flag.toString(8).padStart(2)} ${p.stat}${String(p.uid).padStart(4)}${String(p.pid).padStart(6)}${String(p.ppid).padStart(6)}${String(p.cpu).padStart(4)}${String(p.pri).padStart(4)}${String(p.nice).padStart(5)}${p.addr.toString(8).padStart(6)}${String(p.size).padStart(4)}${p.wchan ? p.wchan.toString(8).padStart(7) : '       '} ${tt} ${mmss} ${cmd.slice(0, 30)}\n`;
      else out += `${String(p.pid).padStart(6)} ${tt} ${mmss} ${cmd.slice(0, 60)}\n`;
    } else if (e.ps === 'v6') {
      const c = ttyChar(p.tty);
      const lead = long || p.tty !== mine ? `${c}:` : '  ';
      if (long) out += `${lead}${p.flag.toString(8).padStart(3)} ${p.stat}${String(p.uid).padStart(4)}${String(p.pid).padStart(6)}${String(p.pri).padStart(4)}${p.addr.toString(8).padStart(5)}${String(Math.ceil(p.size / 8)).padStart(4)}${p.wchan ? p.wchan.toString(8).padStart(7) : '       '} ${cmd.slice(0, 16)}\n`;
      else out += `${lead}${String(p.pid).padStart(6)} ${cmd.slice(0, 64)}\n`;
    } else {
      // V3 and V4: no heading
      const c = all ? ttyChar(p.tty).padStart(2) : '';
      out += `${c}${String(p.pid).padStart(6)} ${cmd.slice(0, 32)}\n`;
    }
  }
  yield* print(out);
  return 0;
}

/** The sender's name: the password file's entry for the real user id. */
function* whoAmI(e: Edition): Gen<PasswdEntry | null> {
  const uid = yield* getuid();
  const users = yield* passwd(e);
  return users.find((u) => u.uid === uid) ?? null;
}

/** Split a V7 mailbox into letters (each starts with a line "From …"). */
export function splitLetters(box: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (const line of box.split(/(?<=\n)/)) {
    if (line.startsWith('From ') && cur) {
      out.push(cur);
      cur = '';
    }
    cur += line;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

export function* mail(x: Exec): Program {
  const e = x.edition;
  yield* compute(STARTUP + 1500);
  const me = yield* whoAmI(e);
  if (!me) {
    yield* print('Who are you?\n');
    return 1;
  }
  const args = x.argv.slice(1);
  const home = me.dir;
  const isTty = typeof (yield* ttyname(0)) === 'string';
  // ---- reading ----------------------------------------------------------------------------------
  if (!args.length || (args.length === 1 && /^-[yn]$/.test(args[0]))) {
    const boxPath = e.mailbox(me.name, home);
    const box = yield* readFile(boxPath);
    if (typeof box !== 'string' || !box.length) {
      yield* print(e.mail === 'v4' ? 'No mail\n' : 'No mail.\n');
      return 0;
    }
    yield* compute(box.length * 4);
    if (e.mail !== 'v7') {
      yield* print(box);
      let ans = args[0]?.[1] ?? '';
      if (!ans && isTty) {
        yield* print(e.mail === 'v4' ? 'Save? ' : 'Save?');
        const s = yield* read(0, 64);
        ans = typeof s === 'string' ? s.trim() : '';
      }
      if (ans.startsWith('y')) {
        const old = yield* readFile(`${home}/mbox`);
        const fd = yield* creat(`${home}/mbox`, 0o644);
        if (fd >= 0) {
          yield* write(fd, box + (typeof old === 'string' ? old : ''));
          yield* close(fd);
        }
        yield* print(e.mail === 'v4' ? "Old mail in `mbox'\n" : "Saved mail in 'mbox'\n");
      }
      const fd = yield* creat(boxPath, 0o644);
      if (fd >= 0) yield* close(fd);
      return 0;
    }
    // V7: a letter at a time, newest first, "? " after each
    const letters = splitLetters(box);
    const keep = letters.map(() => true);
    const input = new LineReader(0);
    let k = letters.length - 1;
    let changed = false;
    while (k >= 0) {
      yield* print(letters[k]);
      let cmd: string | null;
      for (;;) {
        yield* print('? ');
        cmd = yield* input.line();
        if (cmd === null) cmd = 'q';
        cmd = cmd.trim();
        if (cmd === 'p') {
          yield* print(letters[k]);
          continue;
        }
        if (cmd === '?') {
          yield* eprint('q\tquit\nx\texit without changing mail\np\tprint\ns[file]\tsave (default mbox)\nw[file]\tsame without header\n-\tprint previous\nd\tdelete\n+\tnext (no delete)\nm user\tmail to user\n! cmd\texecute cmd\n');
          continue;
        }
        break;
      }
      if (cmd === '' || cmd === '+' || cmd === 'n') {
        k--;
        continue;
      }
      if (cmd === '-') {
        k = Math.min(letters.length - 1, k + 1);
        continue;
      }
      if (cmd === 'd') {
        keep[k] = false;
        changed = true;
        k--;
        continue;
      }
      if (cmd.startsWith('s') || cmd.startsWith('w')) {
        const file = cmd.slice(1).trim() || 'mbox';
        const text = cmd.startsWith('w') ? letters[k].replace(/^From .*\n/, '') : letters[k];
        const old = yield* readFile(file);
        const fd = yield* creat(file, 0o644);
        if (fd < 0) yield* print(`mail: cannot append to ${file}\n`);
        else {
          yield* write(fd, (typeof old === 'string' ? old : '') + text);
          yield* close(fd);
          keep[k] = false;
          changed = true;
        }
        continue;
      }
      if (cmd === 'x') return 0;
      if (cmd === 'q') break;
      yield* print('invalid command\n');
    }
    if (changed) {
      const fd = yield* creat(boxPath, 0o644);
      if (fd >= 0) {
        yield* write(fd, letters.filter((_l, i) => keep[i]).join(''));
        yield* close(fd);
      }
    }
    return 0;
  }
  // ---- sending -----------------------------------------------------------------------------------
  let body = '';
  const input = new LineReader(0);
  for (;;) {
    const l = yield* input.line();
    if (l === null) break;
    // V7: a line with only a full stop ends the letter too
    if (e.mail === 'v7' && l === '.') break;
    body += l + '\n';
  }
  yield* compute(body.length * 10);
  const t = yield* time();
  const c = ctimeOf(t, e.tz);
  const letter = e.mail === 'v4' ? `\nFrom ${me.name} ${c}${body}` : e.mail === 'v6' ? `From ${me.name} ${c}${body}\n` : `From ${me.name} ${c}${body}`;
  const users = yield* passwd(e);
  let status = 0;
  for (const to of args) {
    const u = users.find((v) => v.name === to);
    if (!u) {
      yield* print(e.mail === 'v7' ? `mail: can't send to ${to}\n` : `Can't send to ${to}.\n`);
      status = 1;
      continue;
    }
    const path = e.mailbox(u.name, u.dir);
    const old = yield* readFile(path);
    const prev = typeof old === 'string' ? old : '';
    // V4 and V6 put the new letter in front; V7 appends it
    const text = e.mail === 'v7' ? prev + letter : letter + prev;
    const fd = yield* creat(path, 0o644);
    if (fd < 0) {
      yield* print(e.mail === 'v7' ? `mail: cannot append to ${path}\n` : `Can't send to ${to}.\n`);
      status = 1;
      continue;
    }
    yield* write(fd, text);
    yield* close(fd);
    if (u.uid !== me.uid) yield sys.chown(path, u.uid, u.gid);
  }
  return status;
}

export function* writeCmd(x: Exec): Program {
  const e = x.edition;
  yield* compute(STARTUP + 800);
  const to = x.argv[1];
  if (!to) {
    yield* print('usage: write user [ttyname]\n');
    return 1;
  }
  const me = yield* whoAmI(e);
  const myTty = yield* ttyname(0);
  const bytes = yield* readFile(e.utmp);
  const lines = typeof bytes === 'string' ? parseUtmp(e, bytes) : [];
  const target = lines.find((u) => u.name === to && (!x.argv[2] || u.line === x.argv[2]));
  if (!target) {
    yield* print(e.write.notOn(to));
    return 1;
  }
  const fd = yield* open(`/dev/${target.line}`, 1);
  if (fd < 0) {
    yield* print(e.write.denied);
    return 1;
  }
  yield* write(fd, e.write.banner(me?.name ?? '?', typeof myTty === 'string' ? myTty : '?'));
  const input = new LineReader(0);
  for (;;) {
    const l = yield* input.line();
    if (l === null) break;
    yield* compute(200 + l.length * 4);
    yield* write(fd, l + '\n');
  }
  yield* write(fd, e.write.end);
  yield* close(fd);
  return 0;
}

export function* mesg(x: Exec): Program {
  const e = x.edition;
  yield* compute(STARTUP);
  const t = yield* ttyname(1);
  if (typeof t !== 'string') return 1;
  const path = `/dev/${t}`;
  const st = yield* stat(path);
  if (typeof st === 'number') return 1;
  const was = (st.mode & 0o022) !== 0;
  const arg = x.argv[1];
  let now = was;
  if (arg === 'y') now = true;
  else if (arg === 'n') now = false;
  else if (e.mesg !== 'is') now = !was;
  if (now !== was) yield sys.chmod(path, now ? 0o622 : 0o600);
  if (e.mesg === 'is') yield* print(`is ${now ? 'y' : 'n'}\n`);
  else yield* print(`was ${was ? 'y' : 'n'}\n`);
  return 0;
}

export function* su(x: Exec): Program {
  const e = x.edition;
  yield* compute(STARTUP);
  const name = x.argv[1] ?? 'root';
  const users = yield* passwd(e);
  const u = users.find((v) => v.name === name);
  if (!u) {
    yield* print('Unknown id: ' + name + '\n');
    return 1;
  }
  const uid = yield* getuid();
  if (u.password && uid !== 0) {
    yield sys.stty(0, { echo: false });
    yield* print('Password:');
    const s = yield* read(0, 64);
    yield sys.stty(0, { echo: true });
    yield* print('\n');
    const pw = typeof s === 'string' ? s.replace(/\n$/, '') : '';
    if (crypt(pw, u.password.slice(0, 2)) !== u.password) {
      yield* print('Sorry\n');
      return 1;
    }
  }
  yield sys.setgid(u.gid);
  yield sys.setuid(u.uid);
  yield sys.exec(u.shell || '/bin/sh', ['su'], e.passwdFormat === 'v7' ? { HOME: u.dir, PATH: ':/bin:/usr/bin' } : {});
  yield* print('No shell\n');
  return 1;
}

