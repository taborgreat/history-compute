/**
 * The line printer spooler, as 4.3BSD's lpr, lpd, lpq and lprm left it in
 * /usr/spool/lpd (Ralph Campbell, "4.3BSD Line Printer Spooler Manual",
 * SMM:6; the sources of usr.lib/lpr):
 *
 *   lpr file…   copies each file into the spool (dfA013labvax), writes a
 *               control file (cfA013labvax: H host, P person, J job, L
 *               banner, f print this file, U unlink it after, N its name),
 *               and starts the daemon; it says nothing.
 *   lpd         takes the jobs in order: a short banner ("ann  Job: x.c
 *               Date: …"), each file written to /dev/lp a block at a time,
 *               a form feed; then removes the files. Its status file says
 *               "lp is ready and printing".
 *   lpq         Rank   Owner      Job  Files … Total Size
 *   lprm n      dfA013labvax dequeued / cfA013labvax dequeued
 *
 * Simplification (named in Z's Then panel): lpr starts lpd itself and lpd
 * finds whether another is already at work from the lock file, as 4.1BSD's
 * did; 4.3BSD's lpd was started at boot and lpr told it of new work through
 * the socket /dev/printer. Only the one printer, lp; no filters, no remote
 * printers, no copies or mail on completion.
 */
import { ctime } from '../clock';
import { parseDir } from '../fs';
import { close, compute, creat, eprint, fork, getpid, getuid, open, passwd, print, read, readAll, readFile, stat, time, write } from '../libc';
import { sys, type Exec, type Gen, type Program, type PsEntry } from '../program';

export const SPOOL = '/usr/spool/lpd';
export const PRINTER = 'lp';

const pad = (s: string, n: number) => (s.length >= n ? s : s + ' '.repeat(n - s.length));

function* hostname(): Gen<string> {
  const h = (yield sys.kmem('hostname')) as string | number;
  return typeof h === 'string' ? h : 'localhost';
}

function* userName(x: Exec): Gen<string> {
  const uid = yield* getuid();
  const users = yield* passwd(x.edition);
  return users.find((u) => u.uid === uid)?.name ?? String(uid);
}

function* listSpool(): Gen<string[]> {
  const fd = yield* open(SPOOL, 0);
  if (fd < 0) return [];
  const names = parseDir(yield* readAll(fd)).map((e) => e.name);
  yield* close(fd);
  return names.filter((n) => n.startsWith('cf')).sort();
}

export interface ControlFile {
  host: string;
  person: string;
  job: string;
  banner: string;
  /** The files to print (df… in the spool), their names, and what to remove after. */
  print: string[];
  names: string[];
  unlink: string[];
}

export function parseControl(text: string): ControlFile {
  const c: ControlFile = { host: '', person: '', job: '', banner: '', print: [], names: [], unlink: [] };
  for (const l of text.split('\n')) {
    const v = l.slice(1);
    switch (l[0]) {
      case 'H':
        c.host = v;
        break;
      case 'P':
        c.person = v;
        break;
      case 'J':
        c.job = v;
        break;
      case 'L':
        c.banner = v;
        break;
      case 'f':
        c.print.push(v);
        break;
      case 'N':
        c.names.push(v);
        break;
      case 'U':
        c.unlink.push(v);
        break;
    }
  }
  return c;
}

/** Is the lpd named in the lock file still at work? */
function* daemonAlive(): Gen<{ pid: number; job: string } | null> {
  const lock = yield* readFile(`${SPOOL}/lock`);
  if (typeof lock !== 'string') return null;
  const [pidText, job] = lock.split('\n');
  const pid = Number(pidText);
  if (!pid) return null;
  const table = (yield sys.kmem('proc')) as PsEntry[] | number;
  if (typeof table === 'number') return null;
  const p = table.find((e) => e.pid === pid && e.stat !== 'Z');
  return p && /lpd/.test(p.args) ? { pid, job: job ?? '' } : null;
}

// ---- lpr ----------------------------------------------------------------------------------------------------------------
export function* lpr(x: Exec): Program {
  yield* compute(3_000);
  const args = x.argv.slice(1);
  let jobName = '';
  const files: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-J') jobName = args[++i] ?? '';
    else if (a.startsWith('-J')) jobName = a.slice(2);
    else if (a.startsWith('-P')) {
      const p = a.slice(2) || args[++i];
      if (p !== PRINTER) {
        yield* eprint(`lpr: ${p}: unknown printer\n`);
        return 1;
      }
    } else if (a.startsWith('-')) continue;
    else files.push(a);
  }
  const host = yield* hostname();
  const person = yield* userName(x);
  // the next job number, kept in .seq
  const seqText = yield* readFile(`${SPOOL}/.seq`);
  const seq = typeof seqText === 'string' ? (Number(seqText.trim()) || 0) % 1000 : 0;
  yield* writeAll(`${SPOOL}/.seq`, `${(seq + 1) % 1000}\n`, 0o664);
  const id = `${String(seq).padStart(3, '0')}${host}`;
  let cf = `H${host}\nP${person}\n`;
  const sources = files.length ? files : [null];
  let body = '';
  let n = 0;
  for (const f of sources) {
    let data: string | number;
    if (f === null) data = yield* readAll(0);
    else {
      data = yield* readFile(f);
      if (typeof data !== 'string') {
        yield* print(`lpr: cannot access ${f}\n`);
        continue;
      }
    }
    yield* compute(data.length * 2);
    const df = `df${String.fromCharCode(65 + n)}${id}`;
    n++;
    yield* writeAll(`${SPOOL}/${df}`, data, 0o660);
    body += `f${df}\nU${df}\nN${f ?? '(standard input)'}\n`;
  }
  if (!n) return 1;
  cf += `J${jobName || files[0] || 'stdin'}\nC${host}\nL${person}\n` + body;
  yield* writeAll(`${SPOOL}/cfA${id}`, cf, 0o660);
  // start the daemon; it finds out for itself whether another is already printing
  yield* fork(function* (): Program {
    yield sys.exec('/usr/lib/lpd', ['lpd'], {});
    return 1;
  });
  return 0;
}

function* writeAll(path: string, data: string, mode: number): Gen<number> {
  const fd = yield* creat(path, mode);
  if (fd < 0) return fd;
  yield* write(fd, data);
  yield* close(fd);
  return 0;
}

// ---- lpd ------------------------------------------------------------------------------------------------------------------
export function* lpd(x: Exec): Program {
  yield* compute(5_000);
  // a daemon: no terminal, and the interrupt and quit keys can't reach it
  yield sys.signal(2, 'ignore');
  yield sys.signal(3, 'ignore');
  for (let fd = 0; fd < 3; fd++) yield sys.close(fd);
  if (yield* daemonAlive()) return 0;
  const pid = yield* getpid();
  yield* writeAll(`${SPOOL}/lock`, `${pid}\n`, 0o644);
  for (;;) {
    const jobs = yield* listSpool();
    if (!jobs.length) {
      yield sys.unlink(`${SPOOL}/lock`);
      yield* writeAll(`${SPOOL}/status`, '', 0o664);
      return 0;
    }
    const cfName = jobs[0];
    yield* writeAll(`${SPOOL}/lock`, `${pid}\n${cfName}\n`, 0o644);
    yield* writeAll(`${SPOOL}/status`, `${PRINTER} is ready and printing\n`, 0o664);
    const text = yield* readFile(`${SPOOL}/${cfName}`);
    if (typeof text !== 'string') {
      yield sys.unlink(`${SPOOL}/${cfName}`);
      continue;
    }
    const c = parseControl(text);
    let lp = yield* open('/dev/lp', 1);
    for (let tries = 0; lp < 0 && tries < 30; tries++) {
      yield* writeAll(`${SPOOL}/status`, `waiting for ${PRINTER} to become ready (offline ?)\n`, 0o664);
      yield sys.sleep(10);
      lp = yield* open('/dev/lp', 1);
    }
    if (lp >= 0) {
      const now = yield* time();
      // the short banner (printcap's sb), then each file a block at a time, then a form feed
      yield* write(lp, `${c.banner || c.person}  Job: ${c.job}  Date: ${ctime(now, x.edition.tz).replace(/\n$/, '')}\n\n`);
      for (const f of c.print) {
        const fd = yield* open(`${SPOOL}/${f}`, 0);
        if (fd < 0) continue;
        for (;;) {
          const s = yield* read(fd, 1024);
          if (typeof s !== 'string' || !s) break;
          yield* write(lp, s);
        }
        yield* close(fd);
      }
      yield* write(lp, '\f');
      yield* close(lp);
    }
    for (const u of c.unlink) yield sys.unlink(`${SPOOL}/${u}`);
    yield sys.unlink(`${SPOOL}/${cfName}`);
  }
}

// ---- lpq --------------------------------------------------------------------------------------------------------------------
const rankOf = (r: number) => {
  if (r === 0) return 'active';
  const sfx = ['th', 'st', 'nd', 'rd', 'th', 'th', 'th', 'th', 'th', 'th'];
  return Math.floor(r / 10) % 10 === 1 ? `${r}th` : `${r}${sfx[r % 10]}`;
};

export function* lpq(x: Exec): Program {
  void x;
  yield* compute(4_000);
  const jobs = yield* listSpool();
  const alive = yield* daemonAlive();
  const status = yield* readFile(`${SPOOL}/status`);
  let out = '';
  if (alive && typeof status === 'string' && status.trim()) out += status;
  else if (jobs.length) out += 'Warning: no daemon present\n';
  if (!jobs.length) {
    yield* print(out + 'no entries\n');
    return 0;
  }
  out += pad('Rank   Owner      Job  Files', 62) + 'Total Size\n';
  let next = 1;
  for (const cfName of jobs) {
    yield* compute(1_500);
    const text = yield* readFile(`${SPOOL}/${cfName}`);
    if (typeof text !== 'string') continue;
    const c = parseControl(text);
    let size = 0;
    for (const f of c.print) {
      const st = yield* stat(`${SPOOL}/${f}`);
      if (typeof st !== 'number') size += st.size;
    }
    const r = alive && cfName === alive.job ? 0 : next++;
    const num = Number(cfName.slice(3, 6));
    let line = pad(rankOf(r), 7) + pad(c.person, 10) + ' ' + pad(String(num), 3) + '  ' + c.names.join(', ');
    line = line.length > 61 ? line.slice(0, 58) + '...' : line;
    out += pad(line, 62) + `${size} bytes\n`;
  }
  yield* print(out);
  return 0;
}

// ---- lprm -------------------------------------------------------------------------------------------------------------------
export function* lprm(x: Exec): Program {
  yield* compute(3_000);
  const me = yield* userName(x);
  const uid = yield* getuid();
  const wanted = x.argv.slice(1).filter((a) => /^\d+$/.test(a)).map(Number);
  const all = x.argv.includes('-');
  const alive = yield* daemonAlive();
  for (const cfName of yield* listSpool()) {
    const num = Number(cfName.slice(3, 6));
    if (!all && wanted.length && !wanted.includes(num)) continue;
    const text = yield* readFile(`${SPOOL}/${cfName}`);
    if (typeof text !== 'string') continue;
    const c = parseControl(text);
    if (c.person !== me && uid !== 0) continue;
    if (alive && alive.job === cfName) {
      yield* print(`${cfName}: being printed: can't remove it now\n`);
      continue;
    }
    for (const f of c.unlink) {
      yield sys.unlink(`${SPOOL}/${f}`);
      yield* print(`${f} dequeued\n`);
    }
    yield sys.unlink(`${SPOOL}/${cfName}`);
    yield* print(`${cfName} dequeued\n`);
  }
  return 0;
}
