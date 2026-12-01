/**
 * More of 4.3BSD's own programs (the BSD package, for Z's lab):
 *
 *   ls    4.3BSD's (bin/ls.c): to a terminal, names in columns sorted down
 *         them, as wide as the longest name and two more, 80 columns across;
 *         -l "-rw-r--r--  1 ann          722 Oct 14 09:15 table.c", the owner
 *         in nine places, a "total" in kilobytes; -a -1 -C -F -d -g -r -t.
 *   sccs  Eric Allman's front end to SCCS (ucb/sccs.c): sccs edit x.c is get
 *         -e SCCS/s.x.c; delget a delta then a get; deledit a delta then get
 *         -e; create admin -i then get; info "x.c        : being edited: 1.1
 *         1.2 ann 86/10/14 09:15:22" or "Nothing being edited"; unedit, clean,
 *         tell, check, and the commands themselves (get, delta, prs, prt,
 *         admin). The s-files are in SCCS under the directory -d names, or
 *         $PROJECTDIR when it starts with a slash, or here.
 */
import { parseDir } from '../fs';
import { close, compute, eprint, fork, getuid, open, passwd, print, readAll, readFile, stat, time, ttyname, wait } from '../libc';
import { ctime } from '../clock';
import { isDir, IFMT, IFCHR, IFBLK, type Stat } from '../stat';
import { sys, type Exec, type Gen, type Program } from '../program';

// ---- ls ------------------------------------------------------------------------------------------------------------------------
const modeChars = (m: number): string => {
  const t = m & IFMT;
  const type = t === 0o040000 ? 'd' : t === IFCHR ? 'c' : t === IFBLK ? 'b' : '-';
  const r = (bits: number, s: boolean, sChar: string) => `${bits & 4 ? 'r' : '-'}${bits & 2 ? 'w' : '-'}${s ? (bits & 1 ? sChar : sChar.toUpperCase()) : bits & 1 ? 'x' : '-'}`;
  return type + r((m >> 6) & 7, !!(m & 0o4000), 's') + r((m >> 3) & 7, !!(m & 0o2000), 's') + r(m & 7, !!(m & 0o1000), 't');
};

export function* ls(x: Exec): Program {
  yield* compute(5_000);
  const f = new Set<string>();
  const names: string[] = [];
  for (const a of x.argv.slice(1)) {
    if (a.startsWith('-') && a.length > 1) for (const c of a.slice(1)) f.add(c);
    else names.push(a);
  }
  const tty = typeof (yield* ttyname(1)) === 'string';
  const long = f.has('l');
  const columns = !long && !f.has('1') && (tty || f.has('C'));
  const users = long ? yield* passwd(x.edition) : [];
  const owner = (uid: number) => users.find((u) => u.uid === uid)?.name ?? String(uid);
  const now = yield* time();
  const mark = (name: string, st: Stat) => (f.has('F') ? name + (isDir(st.mode) ? '/' : st.mode & 0o111 ? '*' : '') : name);
  const longLine = (name: string, st: Stat) => {
    const c = ctime(st.mtime, x.edition.tz);
    const recent = now - st.mtime < 182 * 86400 && st.mtime <= now + 3600;
    const t = st.mode & IFMT;
    const size = (t === IFCHR || t === IFBLK) && st.rdev ? `${String(st.rdev.major).padStart(3)},${String(st.rdev.minor).padStart(4)}` : String(st.size).padStart(8);
    const group = f.has('g') ? String(st.gid).padEnd(9) : '';
    const when = recent ? ` ${c.slice(4, 16)} ` : ` ${c.slice(4, 11)} ${c.slice(20, 24)} `;
    return `${modeChars(st.mode)}${String(st.nlink).padStart(3)} ${owner(st.uid).padEnd(9).slice(0, 9)}${group}${size}${when}${mark(name, st)}`;
  };
  const sortEntries = (list: { name: string; st: Stat }[]) => {
    list.sort((a, b) => (f.has('t') ? b.st.mtime - a.st.mtime || (a.name < b.name ? -1 : 1) : a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    if (f.has('r')) list.reverse();
    return list;
  };
  const show = (list: { name: string; st: Stat }[]): string => {
    if (long) return list.map((e) => longLine(e.name, e.st) + '\n').join('');
    const items = list.map((e) => mark(e.name, e.st));
    if (!columns || !items.length) return items.map((s) => s + '\n').join('');
    const width = Math.max(...items.map((s) => s.length)) + 2;
    const cols = Math.max(1, Math.floor(80 / width));
    const rows = Math.ceil(items.length / cols);
    let out = '';
    for (let r = 0; r < rows; r++) {
      let line = '';
      for (let c = 0; c < cols; c++) {
        const i = c * rows + r;
        if (i >= items.length) break;
        const last = c === cols - 1 || (c + 1) * rows + r >= items.length;
        line += last ? items[i] : items[i].padEnd(width);
      }
      out += line + '\n';
    }
    return out;
  };
  const files: { name: string; st: Stat }[] = [];
  const dirs: string[] = [];
  for (const n of names.length ? names : ['.']) {
    const st = yield* stat(n);
    if (typeof st === 'number') {
      yield* eprint(`${n} not found\n`);
      continue;
    }
    if (isDir(st.mode) && !f.has('d')) dirs.push(n);
    else files.push({ name: n, st });
  }
  let out = show(sortEntries(files));
  for (const d of dirs.sort()) {
    if (names.length > 1 || files.length) out += `\n${d}:\n`;
    const fd = yield* open(d, 0);
    if (fd < 0) {
      out += `${d} unreadable\n`;
      continue;
    }
    const entries = parseDir(yield* readAll(fd)).filter((e) => f.has('a') || !e.name.startsWith('.'));
    yield* close(fd);
    const list: { name: string; st: Stat }[] = [];
    let kb = 0;
    for (const e of entries) {
      yield* compute(long ? 900 : 200);
      const st = yield* stat(`${d}/${e.name}`);
      if (typeof st === 'number') continue;
      kb += Math.ceil(st.size / 1024);
      list.push({ name: e.name, st });
    }
    if (long) out += `total ${kb}\n`;
    out += show(sortEntries(list));
  }
  yield* print(out);
  return 0;
}

// ---- sccs ------------------------------------------------------------------------------------------------------------------------
/** Run a program and wait: its exit status (0 when it went well). */
function* runProg(path: string, argv: string[], env: Record<string, string>): Gen<number> {
  const pid = yield* fork(function* (): Program {
    yield sys.exec(path, argv, env);
    yield* eprint(`sccs: cannot execute ${path}\n`);
    return 1;
  });
  if (pid < 0) return 1;
  for (;;) {
    const r = yield* wait();
    if (typeof r === 'number') return 1;
    if (r.pid === pid) return r.status;
  }
}

const SCCS_PROGS = new Set(['admin', 'get', 'delta', 'prs', 'prt', 'help', 'rmdel', 'what', 'val', 'comb']);

export function* sccs(x: Exec): Program {
  yield* compute(3_000);
  const argv = x.argv.slice(1);
  let root = '';
  let sub = 'SCCS';
  while (argv.length && argv[0].startsWith('-')) {
    const a = argv.shift()!;
    if (a.startsWith('-d')) root = a.slice(2);
    else if (a.startsWith('-p')) sub = a.slice(2);
  }
  if (!root && x.envp.PROJECTDIR?.startsWith('/')) root = x.envp.PROJECTDIR;
  const cmd = argv.shift();
  if (!cmd) {
    yield* eprint('Usage: sccs [-v] [-r] [-dpath] [-ppath] command [flags] [args]\n');
    return 1;
  }
  const dir = [root, sub].filter(Boolean).join('/') || '.';
  const flags = argv.filter((a) => a.startsWith('-'));
  const files = argv.filter((a) => !a.startsWith('-'));
  const sfile = (name: string) => `${dir}/s.${name.split('/').pop()}`;
  const run = (prog: string, extra: string[], fl: string[] = flags) => runProg(`/usr/bin/${prog}`, [prog, ...fl, ...extra], x.envp);
  const sfiles = files.map(sfile);
  const pfiles = function* (): Gen<{ name: string; lines: string[] }[]> {
    const fd = yield* open(dir, 0);
    if (fd < 0) return [];
    const names = parseDir(yield* readAll(fd)).map((e) => e.name).filter((n) => n.startsWith('p.'));
    yield* close(fd);
    const out: { name: string; lines: string[] }[] = [];
    for (const n of names.sort()) {
      const t = yield* readFile(`${dir}/${n}`);
      if (typeof t === 'string') out.push({ name: n.slice(2), lines: t.split('\n').filter(Boolean) });
    }
    return out;
  };
  switch (cmd) {
    case 'edit':
      return (yield* run('get', sfiles, ['-e', ...flags])) ? 1 : 0;
    case 'delget':
    case 'deledit': {
      if (yield* run('delta', sfiles)) return 1;
      return (yield* run('get', sfiles, cmd === 'deledit' ? ['-e'] : [])) ? 1 : 0;
    }
    case 'create': {
      let st = 0;
      for (const f of files) {
        yield* print(`\n${f}:\n`);
        st |= yield* run('admin', [`-i${f}`, sfile(f)], []);
      }
      if (st) return 1;
      return (yield* run('get', sfiles, [])) ? 1 : 0;
    }
    case 'info':
    case 'check':
    case 'tell': {
      const p = yield* pfiles();
      const uid = yield* getuid();
      const me = (yield* passwd(x.edition)).find((u) => u.uid === uid)?.name ?? '';
      const only = flags.includes('-u') ? me : null;
      let any = false;
      for (const pf of p)
        for (const l of pf.lines) {
          if (only && l.split(' ')[2] !== only) continue;
          any = true;
          if (cmd === 'info') yield* print(`${pf.name.padEnd(12)}: being edited: ${l}\n`);
          else if (cmd === 'tell') yield* print(`${pf.name}\n`);
          else yield* print(`${pf.name}: being edited: ${l}\n`);
        }
      if (!any && cmd === 'info') yield* print('Nothing being edited\n');
      return cmd === 'check' && any ? 1 : 0;
    }
    case 'unedit': {
      for (const f of files) {
        const base = f.split('/').pop()!;
        const p = yield* readFile(`${dir}/p.${base}`);
        if (typeof p !== 'string') {
          yield* print(`${base}: not being edited\n`);
          continue;
        }
        yield sys.unlink(`${dir}/p.${base}`);
        yield sys.unlink(f);
        yield* print(`${base}: removed\n`);
        yield* run('get', [sfile(f)], []);
      }
      return 0;
    }
    case 'clean': {
      const fd = yield* open(dir, 0);
      if (fd < 0) return 1;
      const names = parseDir(yield* readAll(fd)).map((e) => e.name).filter((n) => n.startsWith('s.'));
      yield* close(fd);
      const editing = new Set((yield* pfiles()).map((p) => p.name));
      for (const n of names) {
        const g = n.slice(2);
        if (editing.has(g)) continue;
        const st = yield* stat(g);
        if (typeof st !== 'number' && !(st.mode & 0o222)) yield sys.unlink(g);
      }
      return 0;
    }
    case 'help':
      return (yield* run('help', files, [])) ? 1 : 0;
    default:
      if (SCCS_PROGS.has(cmd)) return (yield* run(cmd, sfiles)) ? 1 : 0;
      yield* eprint(`Unknown command "${cmd}"\n`);
      return 1;
  }
}
