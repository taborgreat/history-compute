/**
 * Everyday commands: ls, cat, echo, wc, date, sleep, cp, mv, rm, ln, mkdir,
 * rmdir, chmod, pwd, tty, kill, true, false, and the command-file helpers
 * of V3–V6 (if, goto, exit) and V7 (test). Each prints what its edition's
 * printed (V6 and V7 sources: ls.c, wc.c, echo.c, date.c) and computes for
 * about as long as it would have (instruction counts are estimates).
 */
import { parseDir } from '../fs';
import { basename, close, compute, creat, dateLine, eprint, errText, flags, LineReader, open, passwd, print, read, readAll, readFile, stat, time } from '../libc';
import { sys, type Exec, type Program } from '../program';
import { IFMT, IFCHR, IFBLK, isDir, modeString, modeStringV1, type Stat } from '../stat';
import { ctime } from '../clock';

/** What every program spends starting up (the run-time start-off, arguments). */
export const STARTUP = 400;

export function* ls(x: Exec): Program {
  const e = x.edition;
  yield* compute(STARTUP);
  const { flags: f, args } = flags(x.argv);
  const long = f.has('l');
  const all = f.has('a');
  const dirAsFile = f.has('d');
  const inum = f.has('i');
  const names = args.length ? args : ['.'];
  const users = long ? yield* passwd(e) : [];
  const now = yield* time();
  const owner = (uid: number) => users.find((u) => u.uid === uid)?.name ?? String(uid);
  const line = (name: string, st: Stat): string => {
    let s = inum ? `${String(st.ino).padStart(5)} ` : '';
    if (!long) return s + name;
    if (e.id === 'v1') {
      s += `${modeStringV1(st.mode)} ${String(st.nlink).padStart(2)} ${owner(st.uid).padEnd(6).slice(0, 6)}${String(st.size).padStart(6)} `;
    } else {
      s += modeString(st.mode) + `${String(st.nlink).padStart(2)} ` + owner(st.uid).padEnd(6).slice(0, 6);
      const t = st.mode & IFMT;
      if ((t === IFCHR || t === IFBLK) && st.rdev) s += `${String(st.rdev.major).padStart(3)},${String(st.rdev.minor).padStart(3)}`;
      else s += String(st.size).padStart(7);
    }
    const c = ctime(st.mtime, e.tz);
    // older than six months: the year instead of the time
    s += now - st.mtime > 183 * 86400 ? ` ${c.slice(4, 11)} ${c.slice(20, 24)} ` : ` ${c.slice(4, 16)} `;
    return s + name;
  };
  const files: { name: string; st: Stat }[] = [];
  const dirs: string[] = [];
  for (const n of names) {
    const st = yield* stat(n);
    yield* compute(300);
    if (typeof st === 'number') {
      yield* print(`${n} not found\n`);
      continue;
    }
    if (isDir(st.mode) && !dirAsFile) dirs.push(n);
    else files.push({ name: n, st });
  }
  files.sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const fl of files) yield* print(line(fl.name, fl.st) + '\n');
  for (const d of dirs.sort()) {
    if (names.length > 1) yield* print(`\n${d}:\n`);
    const fd = yield* open(d, 0);
    if (fd < 0) {
      yield* print(`${d} unreadable\n`);
      continue;
    }
    const entries = parseDir(yield* readAll(fd)).filter((en) => all || !en.name.startsWith('.'));
    yield* close(fd);
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    yield* compute(entries.length * 250 + entries.length * Math.log2(entries.length + 1) * 60);
    let out = '';
    let blocks = 0;
    for (const en of entries) {
      if (long || inum) {
        const st = yield* stat(`${d}/${en.name}`);
        yield* compute(long ? 1200 : 200);
        if (typeof st === 'number') continue;
        blocks += Math.ceil(st.size / 512);
        out += line(en.name, st) + '\n';
      } else out += en.name + '\n';
    }
    if (long) yield* print(`total ${blocks}\n`);
    yield* print(out);
  }
  return 0;
}

export function* cat(x: Exec): Program {
  yield* compute(STARTUP);
  const names = x.argv.slice(1);
  const copy = function* (fd: number): Generator<ReturnType<typeof sys.read>, void, unknown> {
    for (;;) {
      const s = yield* read(fd, 512);
      if (typeof s !== 'string' || !s) return;
      yield* compute(s.length * 6);
      yield sys.write(1, s);
    }
  };
  if (!names.length) yield* copy(0);
  for (const n of names) {
    if (n === '-') {
      yield* copy(0);
      continue;
    }
    const fd = yield* open(n, 0);
    if (fd < 0) {
      yield* eprint(`cat: can't open ${n}\n`);
      continue;
    }
    yield* copy(fd);
    yield* close(fd);
  }
  return 0;
}

export function* echo(x: Exec): Program {
  yield* compute(STARTUP);
  let args = x.argv.slice(1);
  let nl = true;
  if (x.edition.id === 'v7' && args[0] === '-n') {
    nl = false;
    args = args.slice(1);
  }
  // V6's echo printed nothing at all for no arguments; V7's a new line
  if (!args.length && x.edition.id !== 'v7') return 0;
  yield* compute(args.join(' ').length * 2);
  yield* print(args.join(' ') + (nl ? '\n' : ''));
  return 0;
}

/** Count lines, words and characters (V6 printed lines and words; V7 lines, words and characters, or what -lwc asks). */
export function* wc(x: Exec): Program {
  const e = x.edition;
  yield* compute(STARTUP);
  let args = x.argv.slice(1);
  let which = 'lwc';
  if (e.id === 'v7' && args[0]?.startsWith('-')) {
    which = args[0].slice(1);
    args = args.slice(1);
  }
  const count = (s: string) => {
    let l = 0;
    let w = 0;
    let inWord = false;
    for (const ch of s) {
      const c = ch.charCodeAt(0);
      if (c > 0x20 && c < 0x7f) {
        if (!inWord) w++;
        inWord = true;
        continue;
      }
      if (ch === '\n') l++;
      else if (ch !== ' ' && ch !== '\t') continue;
      inWord = false;
    }
    return { l, w, c: s.length };
  };
  const show = (k: { l: number; w: number; c: number }, name: string) => {
    if (e.id !== 'v7') return `${String(k.l).padStart(7)} ${String(k.w).padStart(7)} ${name}\n`;
    let s = '';
    for (const ch of which) s += ch === 'l' ? String(k.l).padStart(7) : ch === 'w' ? `${String(k.w).padStart(7)} ` : ch === 'c' ? String(k.c).padStart(7) : '';
    return s + (name ? ` ${name}` : '') + '\n';
  };
  const tot = { l: 0, w: 0, c: 0 };
  const files = args.length ? args : [''];
  for (const n of files) {
    let fd = 0;
    if (n) {
      fd = yield* open(n, 0);
      if (fd < 0) {
        yield* eprint(e.id === 'v7' ? `wc: can't open ${n}\n` : `${n}: cannot open\n`);
        continue;
      }
    }
    const s = yield* readAll(fd);
    if (n) yield* close(fd);
    yield* compute(s.length * 8);
    const k = count(s);
    tot.l += k.l;
    tot.w += k.w;
    tot.c += k.c;
    yield* print(show(k, n));
  }
  if (files.length > 1) yield* print(e.id === 'v7' ? show(tot, 'total') : `${String(tot.l).padStart(7)} ${String(tot.w).padStart(7)} total\n`);
  return 0;
}

export function* date(x: Exec): Program {
  yield* compute(STARTUP + 1500);
  const t = yield* time();
  yield* print(dateLine(t, x.edition));
  return 0;
}

export function* sleep(x: Exec): Program {
  yield* compute(STARTUP);
  const n = Number(x.argv[1]);
  if (!Number.isFinite(n) || n < 0) {
    yield* eprint('sleep: bad argument\n');
    return 1;
  }
  yield sys.sleep(n);
  return 0;
}

export function* cp(x: Exec): Program {
  yield* compute(STARTUP);
  const [from, to] = x.argv.slice(1);
  if (!from || !to) {
    yield* eprint('Usage: cp: f1 f2; or cp f1 ... fn d2\n');
    return 1;
  }
  let dest = to;
  const st = yield* stat(to);
  if (typeof st !== 'number' && isDir(st.mode)) dest = `${to}/${basename(from)}`;
  const data = yield* readFile(from);
  if (typeof data === 'number') {
    yield* eprint(`cp: cannot open ${from}\n`);
    return 1;
  }
  const fd = yield* creat(dest, 0o666);
  if (fd < 0) {
    yield* eprint(`cp: cannot create ${dest}\n`);
    return 1;
  }
  yield* compute(data.length * 3);
  yield sys.write(fd, data);
  yield* close(fd);
  return 0;
}

export function* mv(x: Exec): Program {
  yield* compute(STARTUP);
  const [from, to] = x.argv.slice(1);
  if (!from || !to) {
    yield* eprint('Usage: mv f1 f2\n');
    return 1;
  }
  let dest = to;
  const st = yield* stat(to);
  if (typeof st !== 'number' && isDir(st.mode)) dest = `${to}/${basename(from)}`;
  else if (typeof st !== 'number') yield sys.unlink(to);
  if ((yield sys.link(from, dest)) !== 0) {
    yield* eprint(`mv: cannot link ${dest}\n`);
    return 1;
  }
  yield sys.unlink(from);
  return 0;
}

export function* rm(x: Exec): Program {
  yield* compute(STARTUP);
  const { flags: f, args } = flags(x.argv);
  let st = 0;
  for (const n of args) {
    const r = (yield sys.unlink(n)) as number;
    if (r < 0 && !f.has('f')) {
      yield* eprint(`rm: ${n}: ${r === -2 ? 'non-existent' : errText(r).toLowerCase()}\n`);
      st = 1;
    }
  }
  return st;
}

export function* ln(x: Exec): Program {
  yield* compute(STARTUP);
  const [from, to0] = x.argv.slice(1);
  if (!from) return 1;
  const to = to0 ?? basename(from);
  if ((yield sys.link(from, to)) !== 0) {
    yield* eprint(`ln: cannot link ${to}\n`);
    return 1;
  }
  return 0;
}

export function* mkdir(x: Exec): Program {
  yield* compute(STARTUP);
  let st = 0;
  for (const n of x.argv.slice(1)) {
    if ((yield sys.mkdir(n, 0o777)) !== 0) {
      yield* eprint(`mkdir: cannot make directory ${n}\n`);
      st = 1;
    }
  }
  return st;
}

export function* rmdir(x: Exec): Program {
  yield* compute(STARTUP);
  let st = 0;
  for (const n of x.argv.slice(1)) {
    const r = (yield sys.rmdir(n)) as number;
    if (r !== 0) {
      yield* eprint(r === -17 ? `rmdir: ${n} not empty\n` : `rmdir: ${n} non-existent\n`);
      st = 1;
    }
  }
  return st;
}

export function* chmod(x: Exec): Program {
  yield* compute(STARTUP);
  const [m, ...files] = x.argv.slice(1);
  const mode = parseInt(m ?? '', 8);
  if (!m || Number.isNaN(mode)) {
    yield* eprint('Usage: chmod [ugoa][+-=][rwxstugo] file ...\n');
    return 1;
  }
  for (const f of files) if ((yield sys.chmod(f, mode)) !== 0) yield* eprint(`chmod: can't change ${f}\n`);
  return 0;
}

/** pwd: walk up through .. to the root, finding each directory's name in its parent (as pwd.c did). */
export function* pwd(_x: Exec): Program {
  yield* compute(STARTUP);
  let path = '';
  let here = '.';
  for (let guard = 0; guard < 30; guard++) {
    const st = yield* stat(here);
    const up = yield* stat(`${here}/..`);
    if (typeof st === 'number' || typeof up === 'number') break;
    if (st.ino === up.ino && st.dev === up.dev) break;
    const fd = yield* open(`${here}/..`, 0);
    if (fd < 0) break;
    const entries = parseDir(yield* readAll(fd));
    yield* close(fd);
    yield* compute(entries.length * 40);
    const me = entries.find((en) => en.ino === st.ino && en.name !== '.' && en.name !== '..');
    if (!me) break;
    path = `/${me.name}${path}`;
    here = `${here}/..`;
  }
  yield* print(`${path || '/'}\n`);
  return 0;
}

export function* tty(_x: Exec): Program {
  yield* compute(STARTUP);
  const t = (yield sys.ttyname(0)) as string | number;
  if (typeof t !== 'string') {
    yield* print('not a tty\n');
    return 1;
  }
  yield* print(`/dev/${t}\n`);
  return 0;
}

export function* kill(x: Exec): Program {
  yield* compute(STARTUP);
  let args = x.argv.slice(1);
  let sig = 15;
  if (args[0]?.startsWith('-')) {
    sig = Number(args[0].slice(1)) || 15;
    args = args.slice(1);
  }
  if (x.edition.id !== 'v7' && !x.argv[1]?.startsWith('-')) sig = 9; // V6's kill sent "kill" (9) by default
  let st = 0;
  for (const a of args) {
    if ((yield sys.kill(Number(a), sig)) !== 0) {
      yield* eprint(`${a}: not found\n`);
      st = 1;
    }
  }
  return st;
}

// eslint-disable-next-line require-yield
export function* trueCmd(): Program {
  return 0;
}
// eslint-disable-next-line require-yield
export function* falseCmd(): Program {
  return 1;
}

/** test (V7): -r -w -f -d -s file, -z -n string, s1 = s2, s1 != s2, n1 -eq -ne -gt -ge -lt -le n2, ! -a -o. */
export function* test(x: Exec): Program {
  yield* compute(STARTUP);
  const a = x.argv.slice(1);
  if (x.argv[0] === '[' && a[a.length - 1] === ']') a.pop();
  let i = 0;
  const primary = function* (): Generator<ReturnType<typeof sys.stat>, boolean, unknown> {
    const t = a[i++];
    if (t === '!') return !(yield* primary());
    if (t === '(') {
      const v = yield* expr();
      i++;
      return v;
    }
    if (t && /^-[rwfdsx]$/.test(t)) {
      const name = a[i++] ?? '';
      const st = (yield sys.stat(name)) as Stat | number;
      if (typeof st === 'number') return false;
      if (t === '-f') return !isDir(st.mode);
      if (t === '-d') return isDir(st.mode);
      if (t === '-s') return st.size > 0;
      const bit = t === '-r' ? 4 : t === '-w' ? 2 : 1;
      return (yield sys.access(name, bit)) === 0;
    }
    if (t === '-z') return (a[i++] ?? '') === '';
    if (t === '-n') return (a[i++] ?? '') !== '';
    const op = a[i];
    if (op === '=' || op === '!=') {
      const r = a[i + 1] ?? '';
      i += 2;
      return op === '=' ? t === r : t !== r;
    }
    if (op && /^-(eq|ne|gt|ge|lt|le)$/.test(op)) {
      const l = Number(t);
      const r = Number(a[i + 1]);
      i += 2;
      return { '-eq': l === r, '-ne': l !== r, '-gt': l > r, '-ge': l >= r, '-lt': l < r, '-le': l <= r }[op] ?? false;
    }
    return t !== undefined && t !== '';
  };
  const and = function* (): Generator<ReturnType<typeof sys.stat>, boolean, unknown> {
    let v = yield* primary();
    while (a[i] === '-a') {
      i++;
      const r = yield* primary();
      v = v && r;
    }
    return v;
  };
  const expr = function* (): Generator<ReturnType<typeof sys.stat>, boolean, unknown> {
    let v = yield* and();
    while (a[i] === '-o') {
      i++;
      const r = yield* and();
      v = v || r;
    }
    return v;
  };
  if (!a.length) return 1;
  return (yield* expr()) ? 0 : 1;
}

/** if (V3–V6): `if expr command [args]`: run the command when the expression (test's) is true. */
export function* ifCmd(x: Exec): Program {
  yield* compute(STARTUP);
  const a = x.argv.slice(1);
  // find where the expression ends: after one primary, with ! -a -o joining more
  let i = 0;
  const skipPrimary = () => {
    if (a[i] === '!') i++;
    if (a[i] && /^-[rwfdsxzn]$/.test(a[i])) i += 2;
    else if (a[i + 1] === '=' || a[i + 1] === '!=') i += 3;
    else i += 1;
  };
  skipPrimary();
  while (a[i] === '-a' || a[i] === '-o') {
    i++;
    skipPrimary();
  }
  const exprArgs = a.slice(0, i);
  const cmd = a.slice(i);
  const r = yield* test({ ...x, argv: ['test', ...exprArgs] });
  if (r !== 0 || !cmd.length) return r ?? 1;
  for (const dir of ['', '/bin/', '/usr/bin/']) yield sys.exec(cmd[0].includes('/') ? cmd[0] : dir + cmd[0], cmd);
  yield* eprint(`${cmd[0]}: not found\n`);
  return 1;
}

/** goto (V3–V6): move the command file's offset to the line ': label' (the shell reads it from its standard input). */
export function* gotoCmd(x: Exec): Program {
  yield* compute(STARTUP);
  const label = x.argv[1];
  if (!label) return 1;
  if ((yield sys.seek(0, 0, 0)) !== 0) return 1;
  const r = new LineReader(0, 1);
  for (;;) {
    const l = yield* r.line();
    if (l === null) {
      yield* eprint(`label not found\n`);
      return 1;
    }
    const m = /^\s*:\s*(\S+)/.exec(l);
    if (m && m[1] === label) return 0;
  }
}

/** exit (V3–V6): move the command file's offset to its end, so the shell reads no more. */
export function* exitCmd(_x: Exec): Program {
  yield* compute(STARTUP);
  yield sys.seek(0, 0, 2);
  return 0;
}
