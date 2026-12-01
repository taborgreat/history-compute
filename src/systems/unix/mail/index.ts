/**
 * Mail on 4.3BSD, as a Unix package (for Z, the 1986 lab): Berkeley Mail
 * to write a letter, sendmail (Eric Allman, 1981–83) to route it, and
 * UUCP's uux, rmail and uucico to carry it to machines not on any network
 * but the telephone.
 *
 *   /usr/ucb/Mail, mail   Mail user…: asks "Subject: ", reads the letter to a
 *                         line with a full stop (or end of file), and gives it
 *                         to sendmail; with no names it reads your mail
 *                         (the Seventh Edition's /bin/mail does that here)
 *   /usr/lib/sendmail     expands /usr/lib/aliases (team: ann, sam, pat@sun),
 *                         then for each address:
 *                           user        appends to /usr/spool/mail/user
 *                           host!rest   runs uux - host!rmail (rest): a UUCP job
 *                           user@host   finds host in /etc/hosts and speaks
 *                                       SMTP to it over TCP/IP (port 25)
 *                         and returns what it can't deliver to the sender
 *   /usr/bin/uux          queues the job in /usr/spool/uucp for the night's call
 *   /bin/rmail            what uuxqt runs for mail that came in: it turns the
 *                         "From x … remote from host" line into host!x and
 *                         hands the letter to sendmail
 *   /usr/lib/uucp/uucico  run by cron; calls the systems in L.sys whose hours
 *                         allow it now ("Night") and that have work waiting
 *                         (uucico -sname calls that one anyway: a poll)
 *
 * The network side is the bench's: the package takes `hooks` (Z gives
 * them) and reaches them through system calls of its own (uux, smtp,
 * uucall). Named simplifications: the real sendmail opened a socket and
 * spoke SMTP itself, the real uux wrote C., D. and X. files and uucico
 * dialled through the ACU device and spoke on a tty line; here the bench's
 * UUCP (systems/net/uucp: the spool, UucpCall and the Bell 103 modems) and
 * SMTP (systems/net/smtp) do that work while the process sleeps in the call.
 *
 * On a machine with sockets (systems/unix/net's UnixInet), `mailPackage({
 * sockets: true })` gives it 4.3BSD's own way for SMTP instead of the hook:
 * sendmail's IPC mailer ("P=[IPC] … A=IPC $h", Sendmail Installation and
 * Operation Guide, SMM:7). Its makeconnection (daemon.c 5.19, 1986) looks
 * the host up with gethostbyname, takes the port from getservbyname("smtp",
 * "tcp"), and makes a socket(AF_INET, SOCK_STREAM, 0) and connects it; then
 * usersmtp.c (5.7, 1986) speaks: HELO, MAIL From:<…>, RCPT To:<…>, DATA, the
 * letter with CR LF line ends and a leading "." doubled, ".", QUIT. Every
 * step is a system call of the sendmail process, which sleeps in its reads
 * while the far machine answers. A letter the far end refuses comes back to
 * its sender at once, as with the hook (the real sendmail queued a letter it
 * could not deliver yet in /usr/spool/mqueue and tried again later: not built).
 */
import { ctime, localtime, zoneName } from '../clock';
import { close, compute, creat, eprint, fork, getuid, LineReader, open, passwd, print, readAll, readFile, time, ttyname, wait, write } from '../libc';
import { connect, gethostbyname, getservbyname, socket, writeAll } from '../net/libnet';
import { netErrText } from '../net/errno';
import { sys, type Exec, type Gen, type NativeProgram, type Program } from '../program';
import type { UnixPackage } from '../system';
import { kio } from '../program';

export interface MailHooks {
  /** UUCP: put a letter for `address` (host!…) in this machine's spool. '' if queued, else why not. */
  uux?(from: string, address: string, letter: string): string;
  /** SMTP: give the letter to the sendmail at `addr` (`host` by name); `done` with the outcome. */
  smtp?(addr: string, host: string, from: string, to: string, data: string, done: (ok: boolean, reply: string) => void): void;
  /** Place a UUCP call to `system` now; `done` when it hangs up. */
  call?(system: string, done: (ok: boolean, summary: string) => void): void;
  /** Jobs waiting in the spool for `system` (uucico calls only a system with work, unless told to poll it with -s). */
  work?(system: string): number;
}

/** One line of L.sys: system, when it may be called, device, speed, phone, the login chat. */
export interface LsysEntry {
  system: string;
  when: string;
  device: string;
  speed: string;
  phone: string;
  chat: string;
}

export function parseLsys(text: string): LsysEntry[] {
  const out: LsysEntry[] = [];
  for (const raw of text.split('\n')) {
    const l = raw.trim();
    if (!l || l.startsWith('#')) continue;
    const f = l.split(/\s+/);
    out.push({ system: f[0], when: f[1] ?? 'Never', device: f[2] ?? 'ACU', speed: f[3] ?? '300', phone: f[4] ?? '', chat: f.slice(5).join(' ') });
  }
  return out;
}

/**
 * May L.sys's time field call now? "Any", "Never", "Night" (weekdays 23:00–08:00, and all weekend: 4.3BSD
 * UUCP's "Night"), or days and hours as "Wk1700-0800", "SaSu", "Any2300-0700".
 */
export function callAllowed(when: string, weekday: number, hour: number, minute: number): boolean {
  const hhmm = hour * 100 + minute;
  for (const part of when.split(',')) {
    if (part === 'Never') continue;
    if (part === 'Night') {
      if (weekday === 0 || weekday === 6) return true;
      if (hhmm >= 2300 || hhmm < 800) return true;
      continue;
    }
    const m = /^([A-Za-z]*)(\d{4})?-?(\d{4})?$/.exec(part);
    if (!m) continue;
    const days = m[1];
    const dayOk =
      days === '' || days === 'Any' || (days.includes('Wk') && weekday >= 1 && weekday <= 5) || ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].some((d, i) => days.includes(d) && i === weekday);
    if (!dayOk) continue;
    if (!m[2] || !m[3]) return true;
    const a = Number(m[2]);
    const b = Number(m[3]);
    if (a <= b ? hhmm >= a && hhmm < b : hhmm >= a || hhmm < b) return true;
  }
  return false;
}

/** /etc/hosts: address, name, aliases. */
export function parseHosts(text: string): { addr: string; names: string[] }[] {
  return text
    .split('\n')
    .map((l) => l.replace(/#.*$/, '').trim())
    .filter(Boolean)
    .map((l) => {
      const [addr, ...names] = l.split(/\s+/);
      return { addr, names };
    });
}

/** /usr/lib/aliases: "name: a, b, c" (a line starting with white space goes on). */
export function parseAliases(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let last: string | null = null;
  for (const raw of text.split('\n')) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (/^\s/.test(raw) && last) {
      out.get(last)!.push(...raw.split(',').map((s) => s.trim()).filter(Boolean));
      continue;
    }
    const i = raw.indexOf(':');
    if (i < 0) continue;
    last = raw.slice(0, i).trim().toLowerCase();
    out.set(last, raw.slice(i + 1).split(',').map((s) => s.trim()).filter(Boolean));
  }
  return out;
}

/** RFC 822's date as sendmail wrote it: 'Tue, 14 Oct 86 16:02:11 EDT'. */
export function arpaDateOf(t: number, tz: Exec['edition']['tz']): string {
  const l = localtime(t, tz);
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][l.weekday];
  const mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][l.month - 1];
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${wd}, ${l.day} ${mo} ${p2(l.year % 100)} ${p2(l.hour)}:${p2(l.minute)}:${p2(l.second)} ${zoneName(t, tz)}`;
}

/** Split a letter into its header lines and its text. */
export function splitHeaders(letter: string): { headers: string[]; body: string } {
  const lines = letter.split('\n');
  const headers: string[] = [];
  let i = 0;
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (l === '') {
      i++;
      break;
    }
    if (/^[A-Za-z-]+:/.test(l) || (/^\s/.test(l) && headers.length)) headers.push(l);
    else return { headers: [], body: letter };
  }
  return { headers, body: lines.slice(i).join('\n') };
}

function* hostname(): Gen<string> {
  const h = (yield sys.kmem('hostname')) as string | number;
  return typeof h === 'string' ? h : 'localhost';
}

function* me(x: Exec): Gen<string> {
  const uid = yield* getuid();
  const users = yield* passwd(x.edition);
  return users.find((u) => u.uid === uid)?.name ?? String(uid);
}

/** Run a program with `input` on its standard input and wait for it: its exit status. */
function* runWith(path: string, argv: string[], input: string, env: Record<string, string>): Gen<number> {
  const pr = (yield sys.pipe()) as [number, number] | number;
  if (typeof pr === 'number') return 1;
  const [r, w] = pr;
  const pid = yield* fork(function* (): Program {
    yield sys.close(w);
    if (r !== 0) {
      yield sys.dup2(r, 0);
      yield sys.close(r);
    }
    yield sys.exec(path, argv, env);
    yield* eprint(`${argv[0]}: can't run ${path}\n`);
    return 1;
  });
  yield sys.close(r);
  yield* write(w, input);
  yield sys.close(w);
  if (pid < 0) return 1;
  for (;;) {
    const res = yield* wait();
    if (typeof res === 'number') return 1;
    if (res.pid === pid) return res.status;
  }
}

// ---- sendmail ------------------------------------------------------------------------------------------------------------------
/** What sendmail's SMTP mailer said: the letter was taken, or why not (a reply as sendmail words it: '550 pat@sun... User unknown'). */
type SmtpResult = { ok: boolean; reply: string };

/**
 * How sendmail hands a letter to another machine by SMTP: `addr` and `host`
 * as /etc/hosts gave them, `me` this machine's name (for HELO).
 */
type SmtpMailer = (addr: string, host: string, me: string, from: string, to: string, data: string) => Gen<SmtpResult | number>;

/** The package's own system call: the station's `smtp` hook does the work while the process sleeps. */
const smtpByHook: SmtpMailer = function* (addr, host, _me, from, to, data) {
  return (yield { sys: 'smtp', addr, host, from, to, data }) as SmtpResult | number;
};

/** One SMTP reply: its code and its last line (the lines of a reply but its last have a '-' after the code). 0 if the connection ended. */
function* smtpReply(r: LineReader): Gen<{ code: number; text: string }> {
  for (;;) {
    const l = yield* r.line();
    if (l === null) return { code: 0, text: 'Connection closed' };
    const s = l.replace(/\r$/, '');
    const m = /^(\d{3})(-?)\s?(.*)$/.exec(s);
    if (m && !m[2]) return { code: Number(m[1]), text: m[3] };
  }
}

/**
 * 4.3BSD sendmail's IPC mailer: makeconnection (daemon.c) and the SMTP
 * conversation (usersmtp.c), through the machine's own sockets. The
 * replies it needs: 2xx to the greeting, HELO and RCPT, 250 to MAIL and to
 * the letter, 354 to DATA.
 */
const smtpOverSocket: SmtpMailer = function* (_addr, host, me, from, to, data) {
  const h = yield* gethostbyname(host);
  if (typeof h === 'string') return { ok: false, reply: `550 ${to}... Host unknown` };
  const port = (yield* getservbyname('smtp', 'tcp')) ?? 25;
  const s = yield* socket();
  if (s < 0) return { ok: false, reply: `554 ${to}... ${netErrText(s)}` };
  const c = yield* connect(s, h.addr, port);
  if (c < 0) {
    yield* close(s);
    return { ok: false, reply: `554 ${to}... ${netErrText(c)} (${host})` };
  }
  const replies = new LineReader(s);
  /** A command (stdio flushed after each: one write), then its reply. */
  const say = function* (line: string): Gen<{ code: number; text: string }> {
    yield* writeAll(s, `${line}\r\n`);
    return yield* smtpReply(replies);
  };
  let fail: { code: number; text: string } | null = null;
  const want = (r: { code: number; text: string }, ok: (code: number) => boolean) => {
    if (!ok(r.code)) fail = r;
    return !fail;
  };
  const two = (code: number) => code >= 200 && code < 300;
  // each step only if every one before it was answered as it should be
  const ready =
    want(yield* smtpReply(replies), two) &&
    want(yield* say(`HELO ${me}`), two) &&
    want(yield* say(`MAIL From:<${from}>`), (k) => k === 250) &&
    want(yield* say(`RCPT To:<${to}>`), two) &&
    want(yield* say('DATA'), (k) => k === 354);
  if (ready) {
    // the letter: CR LF line ends, a "." at the start of a line doubled, then "." alone; stdio's 1024-byte buffer at a time
    const lines = data.replace(/\n$/, '').split('\n');
    const text = lines.map((l) => (l.startsWith('.') ? '.' + l : l) + '\r\n').join('') + '.\r\n';
    for (let i = 0; i < text.length; i += 1024) yield* writeAll(s, text.slice(i, i + 1024));
    want(yield* smtpReply(replies), (k) => k === 250);
  }
  // QUIT whatever happened (its reply is read and not looked at), unless the far end has gone; then the connection is closed
  const f = fail as { code: number; text: string } | null;
  if (!f || f.code) yield* say('QUIT');
  yield* close(s);
  if (!f) return { ok: true, reply: '250 Ok' };
  return { ok: false, reply: f.code ? `${f.code} ${to}... ${f.text}` : `451 ${to}... ${f.text} (${host})` };
};

export function* sendmail(x: Exec): Program {
  return yield* sendmailBy(x, smtpByHook);
}

/** sendmail as 4.3BSD's: its SMTP mailer opens a TCP socket to the far machine and speaks SMTP itself (`mailPackage({ sockets: true })`). */
export function* sendmailIpc(x: Exec): Program {
  return yield* sendmailBy(x, smtpOverSocket);
}

function* sendmailBy(x: Exec, smtp: SmtpMailer): Program {
  yield* compute(12_000);
  const args = x.argv.slice(1);
  let from = '';
  let ignoreDots = false;
  const rcpts: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-f' || a === '-r') from = args[++i] ?? '';
    else if (a.startsWith('-f') && a.length > 2) from = a.slice(2);
    else if (a === '-i' || a === '-oi') ignoreDots = true;
    else if (a.startsWith('-')) continue;
    else rcpts.push(...a.split(',').map((s) => s.trim()).filter(Boolean));
  }
  if (!from) from = yield* me(x);
  // the letter: to the end, or (without -i) to a line with only a full stop
  const input = new LineReader(0);
  const lines: string[] = [];
  for (;;) {
    const l = yield* input.line();
    if (l === null) break;
    if (!ignoreDots && l === '.') break;
    lines.push(l);
  }
  let letter = lines.join('\n') + '\n';
  const host = yield* hostname();
  const t = yield* time();
  const { headers, body } = splitHeaders(letter);
  const have = (n: string) => headers.some((h) => h.toLowerCase().startsWith(n.toLowerCase() + ':'));
  const added: string[] = [];
  if (!have('Date')) added.push(`Date: ${arpaDateOf(t, x.edition.tz)}`);
  if (!have('From')) added.push(`From: ${from.includes('!') || from.includes('@') ? from : `${from}@${host}`}`);
  letter = [...added, ...headers].join('\n') + '\n\n' + body;
  yield* compute(letter.length * 6);
  // aliases, expanded until nothing changes (a name that expands to itself is a mailbox)
  const aliasText = yield* readFile('/usr/lib/aliases');
  const aliases = parseAliases(typeof aliasText === 'string' ? aliasText : '');
  const out: string[] = [];
  const seen = new Set<string>();
  const expandAddr = (a: string, depth: number) => {
    const k = a.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    const to = aliases.get(k);
    if (to && depth < 10) for (const b of to) expandAddr(b, depth + 1);
    else out.push(a);
  };
  for (const r of rcpts) expandAddr(r, 0);
  const hostsText = yield* readFile('/etc/hosts');
  const hosts = parseHosts(typeof hostsText === 'string' ? hostsText : '');
  const users = yield* passwd(x.edition);
  const failed: { addr: string; why: string }[] = [];
  for (let addr of out) {
    yield* compute(4_000);
    // a bang path through this machine, or a name @ this machine, is local
    while (addr.startsWith(`${host}!`)) addr = addr.slice(host.length + 1);
    const at = addr.lastIndexOf('@');
    if (at >= 0) {
      const h = addr.slice(at + 1).toLowerCase();
      const entry = hosts.find((e) => e.names.some((n) => n.toLowerCase() === h));
      if (h === host.toLowerCase() || (entry && entry.names.some((n) => n.toLowerCase() === host.toLowerCase()))) addr = addr.slice(0, at);
      else if (!entry) {
        failed.push({ addr, why: `550 ${addr}... Host unknown` });
        continue;
      } else {
        const r = yield* smtp(entry.addr, entry.names[0], host, `${from}@${host}`, addr, letter);
        if (typeof r === 'number' || !r.ok) failed.push({ addr, why: typeof r === 'number' ? `554 ${addr}... Service unavailable` : r.reply });
        continue;
      }
    }
    if (addr.includes('!')) {
      // the UUCP mailer: uux - host!rmail (user)
      const [next, ...rest] = addr.split('!');
      const st = yield* runWith('/usr/bin/uux', ['uux', '-', '-r', `${next}!rmail`, `(${rest.join('!')})`, from], letter, x.envp);
      if (st !== 0) failed.push({ addr, why: `554 ${addr}... unknown host ${next}` });
      continue;
    }
    // a user here: the letter appended to the mailbox, after a "From" line
    const u = users.find((v) => v.name === addr);
    if (!u) {
      failed.push({ addr, why: `550 ${addr}... User unknown` });
      continue;
    }
    yield* appendMailbox(x, u.name, u.uid, u.gid, `From ${from} ${ctime(t, x.edition.tz)}${letter}\n`);
  }
  if (failed.length && from !== 'MAILER-DAEMON') {
    // returned mail: back to the sender, here or the way it came
    const back = `Subject: Returned mail: ${failed[0].why.replace(/^\d+ \S+ /, '')}\n\n   ----- Transcript of session follows -----\n${failed.map((f) => f.why).join('\n')}\n\n   ----- Unsent message follows -----\n${letter}`;
    yield* runWith('/usr/lib/sendmail', ['sendmail', '-i', '-f', 'MAILER-DAEMON', from], back, x.envp);
  }
  return failed.length ? 1 : 0;
}

/** Add a letter to a user's mailbox in /usr/spool/mail, making it (theirs, private) if need be. */
function* appendMailbox(x: Exec, user: string, uid: number, gid: number, text: string): Gen<void> {
  const path = x.edition.mailbox(user, `/usr/${user}`);
  let fd = yield* open(path, 1);
  if (fd < 0) {
    fd = yield* creat(path, 0o600);
    if (fd < 0) return;
    yield sys.chown(path, uid, gid);
  } else yield sys.seek(fd, 0, 2);
  yield* write(fd, text);
  yield* close(fd);
}

// ---- Berkeley Mail (the sending side) -------------------------------------------------------------------------------------------
export function* bsdMail(x: Exec): Program {
  yield* compute(9_000);
  const args = x.argv.slice(1);
  let subject: string | null = null;
  const to: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-s') subject = args[++i] ?? '';
    else if (!args[i].startsWith('-')) to.push(args[i]);
  }
  if (!to.length) return yield* readMail(x);
  const tty = typeof (yield* ttyname(0)) === 'string';
  const input = new LineReader(0);
  if (subject === null && tty) {
    yield* print('Subject: ');
    subject = (yield* input.line()) ?? '';
  }
  const body: string[] = [];
  let eof = false;
  for (;;) {
    const l = yield* input.line();
    if (l === null) {
      eof = true;
      break;
    }
    if (l === '.') break;
    body.push(l);
  }
  if (tty && eof) yield* print('EOT\n');
  const letter = `To: ${to.join(', ')}\n${subject ? `Subject: ${subject}\n` : ''}\n${body.join('\n')}\n`;
  yield* compute(letter.length * 4);
  // sendmail is left to deliver it (Mail doesn't wait unless sendwait is set)
  yield* fork(function* (): Program {
    return yield* runWithExit('/usr/lib/sendmail', ['sendmail', '-i', ...to], letter, x.envp);
  });
  return 0;
}

/** One letter in a mailbox, as Mail lists it. */
interface MailMsg {
  text: string;
  from: string;
  date: string;
  subject: string;
  lines: number;
  deleted: boolean;
  read: boolean;
}

/** Split a mailbox into letters at each "From " line (the Seventh Edition's form, which 4.3BSD kept). */
export function splitMailbox(box: string): string[] {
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

/**
 * Berkeley Mail reading (4.3BSD ucb/Mail: lex.c, cmd1.c): the greeting, the
 * mailbox's line, a summary line for each letter ("%c%c%3d %-8s %16.16s %s
 * \"%s\""), the & prompt. RETURN or + the next letter, a number that one,
 * p the current, d delete, h the headers, q quit (the letters read go to
 * mbox, the rest are held), x leave everything as it was.
 */
function* readMail(x: Exec): Gen<number> {
  const name = yield* me(x);
  const users = yield* passwd(x.edition);
  const home = users.find((u) => u.name === name)?.dir ?? '/';
  const boxPath = x.edition.mailbox(name, home);
  const box = yield* readFile(boxPath);
  if (typeof box !== 'string' || !box.trim()) {
    yield* print(`No mail for ${name}\n`);
    return 1;
  }
  const msgs: MailMsg[] = splitMailbox(box).map((text) => {
    const first = text.split('\n')[0];
    const m = /^From (\S+) (.*)$/.exec(first);
    const { headers } = splitHeaders(text.slice(first.length + 1));
    const subject = headers.find((h) => /^subject:/i.test(h))?.replace(/^subject:\s*/i, '') ?? '';
    return { text, from: m?.[1] ?? '?', date: (m?.[2] ?? '').slice(0, 16), subject, lines: text.split('\n').length - 1, deleted: false, read: false };
  });
  yield* compute(box.length * 3);
  const n = msgs.length;
  const head = (i: number, cur: number) => {
    const g = msgs[i];
    const wcount = ` ${g.lines}/${g.text.length}`.padEnd(7);
    const disp = g.read ? ' ' : 'N';
    return `${i === cur ? '>' : ' '}${disp}${String(i + 1).padStart(3)} ${g.from.padEnd(8)} ${g.date.padEnd(16).slice(0, 16)} ${wcount}${g.subject ? ` "${g.subject.slice(0, 28)}"` : ''}\n`;
  };
  const headers = (cur: number) => msgs.map((g, i) => (g.deleted ? '' : head(i, cur))).join('');
  yield* print(`Mail version 5.2 6/21/85.  Type ? for help.\n"${boxPath}": ${n} message${n === 1 ? '' : 's'} ${n} new\n`);
  let cur = 0;
  yield* print(headers(cur));
  const input = new LineReader(0);
  let printedCur = false;
  const show = function* (i: number): Gen<void> {
    cur = i;
    printedCur = true;
    msgs[i].read = true;
    yield* print(`Message ${String(i + 1).padStart(2)}:\n${msgs[i].text}`);
  };
  const nextLive = (from: number) => {
    for (let i = from; i < n; i++) if (!msgs[i].deleted) return i;
    return -1;
  };
  for (;;) {
    yield* print('& ');
    const l = yield* input.line();
    const cmd = (l ?? 'q').trim();
    if (cmd === '' || cmd === '+' || cmd === 'n') {
      const i = printedCur ? nextLive(cur + 1) : nextLive(cur);
      if (i < 0) yield* print('At EOF\n');
      else yield* show(i);
    } else if (/^\d+$/.test(cmd)) {
      const i = Number(cmd) - 1;
      if (i < 0 || i >= n || msgs[i].deleted) yield* print(`${cmd}: Invalid message number\n`);
      else yield* show(i);
    } else if (/^[pt]( \d+)?$/.test(cmd)) {
      const i = cmd.length > 2 ? Number(cmd.slice(2)) - 1 : cur;
      if (msgs[i] && !msgs[i].deleted) yield* show(i);
    } else if (/^d( \d+)?$/.test(cmd)) {
      const i = cmd.length > 2 ? Number(cmd.slice(2)) - 1 : cur;
      if (msgs[i]) {
        msgs[i].deleted = true;
        const nx = nextLive(i + 1);
        if (nx >= 0) {
          cur = nx;
          printedCur = false;
        }
      }
    } else if (cmd === 'h') yield* print(headers(cur));
    else if (cmd === 'x' || cmd === 'ex' || cmd === 'exit') return 0;
    else if (cmd === '?') yield* print('    Mail   Commands\nt <message list>\t\ttype messages\nn\t\t\t\tgoto and type next message\nd <message list>\t\tdelete messages\nh\t\t\t\tprint out active message headers\nq\t\t\t\tquit\nx\t\t\t\tquit, do not remove system mailbox\n');
    else if (cmd === 'q' || cmd === 'quit') break;
    else yield* print(`Unknown command: "${cmd.split(' ')[0]}"\n`);
  }
  // quit: what was read goes to mbox in the home directory, what wasn't is held in the mailbox
  const saved = msgs.filter((g) => g.read && !g.deleted);
  const held = msgs.filter((g) => !g.read && !g.deleted);
  if (saved.length) {
    const mbox = `${home}/mbox`;
    let fd = yield* open(mbox, 1);
    if (fd < 0) fd = yield* creat(mbox, 0o600);
    else yield sys.seek(fd, 0, 2);
    if (fd >= 0) {
      yield* write(fd, saved.map((g) => g.text).join(''));
      yield* close(fd);
    }
    yield* print(`Saved ${saved.length} message${saved.length === 1 ? '' : 's'} in ${mbox}\n`);
  }
  const fd = yield* creat(boxPath, 0o600);
  if (fd >= 0) {
    yield* write(fd, held.map((g) => g.text).join(''));
    yield* close(fd);
  }
  if (held.length) yield* print(`Held ${held.length} message${held.length === 1 ? '' : 's'} in ${boxPath}\n`);
  return 0;
}

function* runWithExit(path: string, argv: string[], input: string, env: Record<string, string>): Gen<number> {
  const st = yield* runWith(path, argv, input, env);
  return st ? 1 : 0;
}

// ---- rmail (what uuxqt runs) -------------------------------------------------------------------------------------------------
export function* rmail(x: Exec): Program {
  yield* compute(5_000);
  const text = yield* readAll(0);
  const m = /^From (\S+) .*? remote from (\S+)\n/.exec(text);
  const sender = m ? `${m[2]}!${m[1]}` : 'uucp';
  const letter = m ? text.slice(m[0].length) : text;
  const st = yield* runWith('/usr/lib/sendmail', ['sendmail', '-i', '-f', sender, ...x.argv.slice(1)], letter, x.envp);
  return st ? 1 : 0;
}

// ---- uux ------------------------------------------------------------------------------------------------------------------------
/** uux - [-r] host!rmail (user) sender: the letter on standard input becomes a job in the spool for host. */
export function* uux(x: Exec): Program {
  yield* compute(8_000);
  const args = x.argv.slice(1).filter((a) => a !== '-' && a !== '-r');
  const cmd = args[0] ?? '';
  const user = (args[1] ?? '').replace(/^\(|\)$/g, '');
  const sender = args[2] ?? 'uucp';
  const [host, what] = cmd.split('!');
  if (what !== 'rmail' || !host || !user) {
    yield* eprint(`uux: bad command ${cmd}\n`);
    return 1;
  }
  const letter = yield* readAll(0);
  const r = (yield { sys: 'uux', from: sender, address: `${host}!${user}`, letter }) as string | number;
  if (typeof r === 'number') return 1;
  if (r) {
    yield* eprint(`uux: ${r}\n`);
    return 1;
  }
  return 0;
}

// ---- uucico ---------------------------------------------------------------------------------------------------------------------
/** uucico -r1: call each system in L.sys that may be called now. */
export function* uucico(x: Exec): Program {
  yield* compute(15_000);
  const text = yield* readFile('/usr/lib/uucp/L.sys');
  const lsys = parseLsys(typeof text === 'string' ? text : '');
  const t = yield* time();
  const l = localtime(t, x.edition.tz);
  const only = x.argv.find((a) => a.startsWith('-s'))?.slice(2);
  for (const e of lsys) {
    if (only && e.system !== only) continue;
    if (!callAllowed(e.when, l.weekday, l.hour, l.minute)) continue;
    if (!only) {
      const w = (yield { sys: 'uuwork', system: e.system }) as number;
      if (typeof w !== 'number' || w <= 0) continue;
    }
    const r = (yield { sys: 'uucall', system: e.system }) as { ok: boolean; summary: string } | number;
    const line = typeof r === 'number' ? `${e.system} (${ctime(t, x.edition.tz).slice(4, 16)}) CAN'T CALL\n` : `${e.system} (${ctime(t, x.edition.tz).slice(4, 16)}) ${r.ok ? 'OK' : 'FAILED'} (${r.summary})\n`;
    let fd = yield* open('/usr/spool/uucp/LOGFILE', 1);
    if (fd < 0) fd = yield* creat('/usr/spool/uucp/LOGFILE', 0o644);
    if (fd >= 0) {
      yield sys.seek(fd, 0, 2);
      yield* write(fd, line);
      yield* close(fd);
    }
  }
  return 0;
}

export const MAIL_PROGRAMS: NativeProgram[] = [
  { name: 'sendmail', main: sendmail, text: 98_000, data: 12_000, bss: 20_000 },
  { name: 'Mail', main: bsdMail, text: 46_000, data: 8_000, bss: 10_000 },
  { name: 'rmail', main: rmail, text: 4_000, data: 800 },
  { name: 'uux', main: uux, text: 18_000, data: 3_000, bss: 4_000 },
  { name: 'uucico', main: uucico, text: 52_000, data: 6_000, bss: 9_000 },
];

export interface MailSetup {
  hooks?: MailHooks;
  /** /usr/lib/aliases */
  aliases?: string;
  /** /etc/hosts: names kept by hand. */
  hosts?: string;
  /** /usr/lib/uucp/L.sys */
  lsys?: string;
  /**
   * sendmail speaks SMTP itself over a TCP socket, as 4.3BSD's did (its IPC
   * mailer), instead of through the `smtp` hook. The machine needs sockets:
   * systems/unix/net's UnixInet (without them sendmail dies of a bad system call).
   */
  sockets?: boolean;
}

/** The programs with 4.3BSD's sendmail, whose SMTP mailer uses a socket of its own. */
export const MAIL_PROGRAMS_IPC: NativeProgram[] = MAIL_PROGRAMS.map((p) => (p.name === 'sendmail' ? { ...p, main: sendmailIpc } : p));

/** Mail, sendmail, rmail and UUCP for a 4.3BSD machine, joined to the bench's network by `hooks` (and with `sockets`, by its own TCP/IP for SMTP). */
export function mailPackage(o: MailSetup = {}): UnixPackage {
  const hooks = o.hooks ?? {};
  return {
    programs: o.sockets ? MAIL_PROGRAMS_IPC : MAIL_PROGRAMS,
    placements: [
      { path: '/usr/lib/sendmail', program: 'sendmail', mode: 0o4755 },
      { path: '/usr/ucb/Mail', program: 'Mail' },
      { path: '/usr/ucb/mail', program: 'Mail' },
      { path: '/bin/rmail', program: 'rmail' },
      { path: '/usr/bin/uux', program: 'uux', mode: 0o4755 },
      { path: '/usr/lib/uucp/uucico', program: 'uucico', mode: 0o4755 },
    ],
    install(s) {
      const k = s.kernel;
      s.fs.writeFile('/usr/lib/aliases', o.aliases ?? '', { mode: 0o644 });
      s.fs.writeFile('/etc/hosts', o.hosts ?? `127.0.0.1\tlocalhost\n`, { mode: 0o644 });
      s.fs.mkdir('/usr/lib/uucp', { mode: 0o755, uid: 3, gid: 3 });
      s.fs.writeFile('/usr/lib/uucp/L.sys', o.lsys ?? '', { mode: 0o600 });
      s.fs.mkdir('/usr/spool/uucp', { mode: 0o777 });
      s.fs.mkdir('/usr/spool/mail', { mode: 0o777 });
      // eslint-disable-next-line require-yield
      k.defineSyscall('uux', function* (_k, _p, c) {
        if (!hooks.uux) return 'no UUCP on this machine';
        return hooks.uux(String(c.from), String(c.address), String(c.letter));
      });
      k.defineSyscall('smtp', function* (kk, _p, c) {
        const smtp = hooks.smtp;
        if (!smtp) return { ok: false, reply: '554 no network' };
        const r = yield kio((done) => smtp(String(c.addr), String(c.host), String(c.from), String(c.to), String(c.data), (ok, reply) => done({ ok, reply })), kk.pri.PZERO + 1, `SMTP to ${String(c.host)}`);
        return r;
      });
      // eslint-disable-next-line require-yield
      k.defineSyscall('uuwork', function* (_k, _p, c) {
        return hooks.work ? hooks.work(String(c.system)) : 0;
      });
      k.defineSyscall('uucall', function* (kk, _p, c) {
        const call = hooks.call;
        if (!call) return { ok: false, summary: 'no calling unit' };
        const r = yield kio((done) => call(String(c.system), (ok, summary) => done({ ok, summary })), kk.pri.PZERO + 1, `calling ${String(c.system)}`);
        return r;
      });
    },
  };
}
