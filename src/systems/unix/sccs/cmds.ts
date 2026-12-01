/**
 * The SCCS commands, as PWB/UNIX 1.0 had them (1977; the "SCCS/PWB User's
 * Manual", Bonanni and Glasser; get.c, delta.c, admin.c and prt.c of
 * release 4), and System III's prs (1980).
 *
 *   admin -ifile s.name   make the s-file, its delta 1.1 the file's lines
 *   get s.name            rebuild the newest version (or -rSID's) into a read-only file
 *   get -e s.name         the same, writable, and lock it: a line in p.name
 *                         ("1.2 1.3 smith 77/06/02 14:28:00"); a second get -e
 *                         of the same version is refused:
 *                         ERROR [s.name]: being edited: `1.2 1.3 smith …' (ge17)
 *   delta s.name          asks "comments? ", weaves the change in as the next
 *                         delta, unlocks, removes the edited file, says
 *                         "1.3 / 2 inserted / 0 deleted / 5 unchanged"
 *   prt s.name            the delta table (PWB 1.0)
 *   prs s.name            the same in System III's form
 *   help ge17             what an error means
 * Errors go to the diagnostic output as "ERROR [file]: message (code)".
 */
import { sccsDate } from '../clock';
import { EACCES, ENFILE, ENOENT, ENOSPC } from '../errno';
import { basename, close, compute, creat, eprint, getuid, open, passwd, print, readFile, seek, stat, time, ttyname, write, LineReader } from '../libc';
import { sys, type Exec, type Gen, type NativeProgram, type Program } from '../program';
import type { UnixPackage } from '../system';
import { HELP_DIR, HELP_FILES, helpEntry, helpPlace } from './help';
import { newSFile, nextSid, parseSFile, rebuild, SccsFormatError, serialOf, weave, writeSFile, type SFile } from './sfile';

class SccsError extends Error {}

/** SCCS's fatal(): "ERROR [file]: message (code)", or "ERROR: message" when no file is being worked on. */
const fail = (file: string | null, msg: string): never => {
  throw new SccsError(`ERROR${file === null ? '' : ` [${file}]`}: ${msg}\n`);
};

/** Directory and name of an s-file argument; the g-file is its name without "s.", in the current directory. */
function names(arg: string): { dir: string; sname: string; gname: string; pfile: string; xfile: string } {
  const i = arg.lastIndexOf('/');
  const dir = i >= 0 ? arg.slice(0, i + 1) : '';
  const sname = arg.slice(i + 1);
  return { dir, sname, gname: sname.replace(/^s\./, ''), pfile: `${dir}p.${sname.replace(/^s\./, '')}`, xfile: `${dir}x.${sname.replace(/^s\./, '')}` };
}

function* realUser(x: Exec): Gen<string> {
  const uid = yield* getuid();
  const users = yield* passwd(x.edition);
  return users.find((u) => u.uid === uid)?.name ?? String(uid);
}

function* readS(arg: string): Gen<SFile> {
  if (!basename(arg).startsWith('s.')) return fail(arg, 'not an SCCS file (co1)');
  const text = yield* readFile(arg);
  if (typeof text !== 'string') return fail(arg, `\`${arg}' nonexistent (ut4)`);
  try {
    return parseSFile(text);
  } catch (err) {
    if (err instanceof SccsFormatError) return fail(arg, err.message);
    throw err;
  }
}

/** The directory part of a path, as dname() gave it ('.' for none). */
const dname = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) || '/' : '.');

/** xcreat(): make a file afresh (the old one unlinked first), or fail with SCCS's words for why not (xmsg). */
function* xcreat(f: string, path: string, mode: number): Gen<number> {
  const dir = yield* stat(dname(path));
  if (typeof dir === 'number') return fail(f, `directory \`${dname(path)}' nonexistent (ut1)`);
  yield sys.unlink(path);
  const fd = yield* creat(path, mode);
  if (fd >= 0) return fd;
  if (fd === -EACCES) return fail(f, `directory \`${dname(path)}' unwritable (ut2)`);
  if (fd === -ENFILE) return fail(f, 'no file (ut3)');
  if (fd === -ENOENT) return fail(f, `\`${path}' nonexistent (ut4)`);
  if (fd === -ENOSPC) return fail(f, 'no space! (ut10)');
  return fail(f, `errno = ${-fd}, function = \`xcreat' (ut11)`);
}

/** Write an s-file as SCCS did: into x.name, then put in place of s.name (the s-file itself is read-only). */
function* writeS(arg: string, s: SFile): Gen<void> {
  const n = names(arg);
  const text = writeSFile(s);
  const fd = yield* xcreat(arg, n.xfile, 0o444);
  yield* write(fd, text);
  yield* close(fd);
  yield sys.unlink(arg);
  yield sys.link(n.xfile, arg);
  yield sys.unlink(n.xfile);
}

const hasKeywords = (lines: string[]) => lines.some((l) => /%[A-Z]%/.test(l));

/** The ID keywords get fills in for a read-only copy. */
function expand(lines: string[], sid: string, module: string, date: string): string[] {
  return lines.map((l) => l.replace(/%I%/g, sid).replace(/%M%/g, module).replace(/%G%/g, date.slice(0, 8)).replace(/%U%/g, date.slice(9)).replace(/%Z%/g, '@(#)'));
}

function* run(x: Exec, body: () => Gen<number>): Gen<number> {
  try {
    return yield* body();
  } catch (err) {
    if (err instanceof SccsError) {
      yield* eprint(err.message);
      return 1;
    }
    throw err;
  }
}

/**
 * A command's work on each of its files, as do_file() ran it: an error ends
 * that file (fatal() jumped back to the loop) and the next one goes on; the
 * exit status is 1 if any failed.
 */
function* eachFile(files: string[], one: (f: string) => Gen<void>): Gen<number> {
  let errors = 0;
  for (const f of files) {
    try {
      yield* one(f);
    } catch (err) {
      if (!(err instanceof SccsError)) throw err;
      yield* eprint(err.message);
      errors++;
    }
  }
  return errors ? 1 : 0;
}

export function* admin(x: Exec): Program {
  return yield* run(x, function* () {
    yield* compute(30_000);
    const args = x.argv.slice(1);
    const init = args.find((a) => a.startsWith('-i'));
    const empty = args.includes('-n');
    const files = args.filter((a) => !a.startsWith('-'));
    if (!files.length) return fail(null, 'missing file arg (cm3)');
    return yield* eachFile(files, function* (f) {
      if (init && f !== files[0]) fail(f, 'more than one file (ad15)');
      const st = yield* stat(f);
      const exists = typeof st !== 'number';
      const makes = !!init || empty; // -i implies -n
      if (makes && exists) fail(f, `file ${f} exists (ad19)`);
      if (!makes && !exists) fail(f, `file ${f} does not exist (ad20)`);
      if (!basename(f).startsWith('s.')) fail(f, 'not an SCCS file (co1)');
      // changing an old s-file's flags, users or text (-f -d -a -e -t) is not in this admin
      if (!makes) return;
      let lines: string[] = [];
      if (init) {
        const from = init.slice(2);
        const text = yield* readFile(from);
        if (typeof text !== 'string') fail(f, `\`${from}' nonexistent (ut4)`);
        lines = (text as string).split('\n');
        if (lines[lines.length - 1] === '') lines.pop();
      }
      yield* compute(lines.length * 600);
      const user = yield* realUser(x);
      const t = yield* time();
      const s = newSFile(lines, user, sccsDate(t, x.edition.tz));
      yield* writeS(f, s);
      if (!hasKeywords(lines)) yield* eprint('No id keywords (cm7)\n');
    });
  });
}

export function* get(x: Exec): Program {
  return yield* run(x, function* () {
    yield* compute(25_000);
    const args = x.argv.slice(1);
    const edit = args.includes('-e');
    const toStdout = args.includes('-p');
    const silent = args.includes('-s');
    const noKeys = args.includes('-k') || edit;
    const rArg = args.find((a) => a.startsWith('-r'))?.slice(2);
    const files = args.filter((a) => !a.startsWith('-'));
    if (!files.length) return fail(null, 'missing file arg (cm3)');
    // what get says goes to the standard output, or with -p (the text itself goes there) to the diagnostic one
    const say = toStdout ? eprint : print;
    return yield* eachFile(files, function* (f) {
      const n = names(f);
      if (!silent && files.length > 1) yield* say(`\n${f}:\n`);
      const s = yield* readS(f);
      // -r with only a release higher than any: a new release when editing
      let release: number | undefined;
      let d = serialOf(s, rArg);
      if (!d && rArg && !rArg.includes('.') && edit) {
        d = serialOf(s);
        release = Number(rArg);
      }
      if (!d) fail(f, 'nonexistent sid (ge5)');
      const delta = d!;
      if (!silent) yield* say(`${delta.sid}\n`);
      // a writable copy here already: someone is editing it in this directory
      if (!toStdout) {
        const gst = yield* stat(n.gname);
        if (typeof gst !== 'number' && gst.mode & 0o222) fail(f, `writable \`${n.gname}' exists (ge4)`);
      }
      const user = yield* realUser(x);
      const t = yield* time();
      const now = sccsDate(t, x.edition.tz);
      if (edit) {
        // newsid() and wrtpfile(): the lock is a line added to the p-file
        const newSid = nextSid(s, delta, release);
        const unreadable = `\`${n.pfile}' unreadable or unwritable (ut7)`;
        const pst = yield* stat(n.pfile);
        let plines: string[] = [];
        if (typeof pst !== 'number') {
          const p = yield* readFile(n.pfile);
          if (typeof p !== 'string') fail(f, unreadable);
          plines = (p as string).split('\n').filter(Boolean);
        }
        for (const l of plines) {
          const [gotSid, nSid] = l.split(' ');
          if (gotSid === delta.sid || nSid === newSid) fail(f, `being edited: \`${l}' (ge17)`);
          if (l.split(' ')[2] !== user) yield* eprint(`WARNING: being edited: \`${l}' (ge18)\n`);
        }
        let fd: number;
        if (typeof pst !== 'number') {
          fd = yield* open(n.pfile, 2);
          if (fd < 0) fail(f, unreadable);
          yield* seek(fd, 0, 2);
        } else fd = yield* xcreat(f, n.pfile, 0o644);
        yield* write(fd, `${delta.sid} ${newSid} ${user} ${now}\n`);
        yield* close(fd);
        // System III's get (4.3BSD's SCCS) also says which delta the edit will make
        if (!silent && x.edition.sccs === 'sysv') yield* say(`new delta ${newSid}\n`);
      }
      const { lines } = rebuild(s, delta.serial);
      yield* compute(lines.length * 400 + s.body.length * 150);
      const text = (noKeys ? lines : expand(lines, delta.sid, n.gname, now)).map((l) => l + '\n').join('');
      if (toStdout) yield* print(text);
      else {
        const fd = yield* xcreat(f, n.gname, edit ? 0o644 : 0o444);
        yield* write(fd, text);
        yield* close(fd);
      }
      if (!silent) yield* say(`${lines.length} lines\n`);
      if (!noKeys && !hasKeywords(lines) && !silent) yield* eprint('No id keywords (cm7)\n');
    });
  });
}

export function* delta(x: Exec): Program {
  return yield* run(x, function* () {
    yield* compute(30_000);
    const args = x.argv.slice(1);
    const yArg = args.find((a) => a.startsWith('-y'));
    const rArg = args.find((a) => a.startsWith('-r'))?.slice(2);
    const silent = args.includes('-s');
    const keepCopy = args.includes('-n');
    const files = args.filter((a) => !a.startsWith('-'));
    if (!files.length) return fail(null, 'missing file arg (cm3)');
    let comments: string[] | null = yArg !== undefined ? [yArg.slice(2)] : null;
    let first = true;
    return yield* eachFile(files, function* (f) {
      if (first) {
        // dohist(): the first s-file is opened, then the question asked (only of a terminal)
        first = false;
        const st = yield* stat(f);
        if (typeof st === 'number') fail(f, `\`${f}' nonexistent (ut4)`);
        if (comments === null) {
          if (typeof (yield* ttyname(0)) === 'string') yield* print('comments? ');
          comments = yield* response();
        }
      }
      const n = names(f);
      const s = yield* readS(f);
      const user = yield* realUser(x);
      // the edited copy, then the p-file: the line that is this user's
      const g = yield* readFile(n.gname);
      if (typeof g !== 'string') fail(f, `\`${n.gname}' nonexistent (ut4)`);
      const p = yield* readFile(n.pfile);
      if (typeof p !== 'string') fail(f, `\`${n.pfile}' nonexistent (ut4)`);
      const plines = (p as string).split('\n').filter(Boolean);
      const mine = plines.filter((l) => l.split(' ')[2] === user && (rArg === undefined || l.split(' ')[0] === rArg));
      if (rArg === undefined && mine.length > 1) fail(f, 'missing -r argument (de1)');
      if (!mine.length) fail(f, 'not in p-file (de2)');
      const [gotSid, newSid] = mine[0].split(' ');
      const base = s.deltas.find((d) => d.sid === gotSid);
      if (!base || s.deltas.some((d) => d.sid === newSid)) fail(f, 'invalid sid in p-file (de3)');
      const newLines = (g as string).split('\n');
      if (newLines[newLines.length - 1] === '') newLines.pop();
      if (!silent && files.length > 1) yield* print(`\n${f}:\n`);
      if (!hasKeywords(newLines) && !silent) yield* eprint('No id keywords (cm7)\n');
      if (!silent) yield* print(`${newSid}\n`);
      // diff finds what changed (delta ran bdiff, which ran diff)
      yield* compute(60_000 + (newLines.length + base!.stats.unc + base!.stats.ins) * 2_500);
      const serial = Math.max(...s.deltas.map((d) => d.serial)) + 1;
      const t = yield* time();
      const stats = weave(s, base!.serial, serial, newLines);
      // one ^Ac line at least, as delta wrote it (an empty answer is "^Ac " alone)
      const said = comments ?? [];
      s.deltas.unshift({ type: 'D', sid: newSid, date: sccsDate(t, x.edition.tz), user, serial, pred: base!.serial, stats, mrs: [], comments: said.length ? said : [''] });
      if (!silent) yield* print(`${stats.ins} inserted\n${stats.del} deleted\n${stats.unc} unchanged\n`);
      yield* writeS(f, s);
      // unlock: the p-file keeps the other lines (and goes when there are none); the edited copy is removed
      const rest = plines.filter((l) => l !== mine[0]);
      if (rest.length) {
        const fd = yield* xcreat(f, n.pfile, 0o644);
        yield* write(fd, rest.join('\n') + '\n');
        yield* close(fd);
      } else yield sys.unlink(n.pfile);
      if (!keepCopy) yield sys.unlink(n.gname);
    });
  });
}

/** getresp(): an answer typed to a question; a line ending in \ goes on to the next (each its own line of the answer). */
function* response(): Gen<string[]> {
  // stdin unbuffered (setbuf(stdin, NULL)): a character a read, so nothing after the answer is taken
  const r = new LineReader(0, 1);
  const out: string[] = [];
  for (let l = yield* r.line(); l !== null; l = yield* r.line()) {
    if (!l.endsWith('\\')) {
      out.push(l);
      break;
    }
    out.push(l.slice(0, -1));
  }
  return out;
}

const pad5 = (n: number) => String(n).padStart(5, '0');

/** prt (PWB 1.0): the delta table (removed deltas left out, as without -a), MRs and comments. */
export function* prt(x: Exec): Program {
  return yield* run(x, function* () {
    yield* compute(20_000);
    const files = x.argv.slice(1).filter((a) => !a.startsWith('-'));
    if (!files.length) return fail(null, 'missing file arg (cm3)');
    return yield* eachFile(files, function* (f) {
      const s = yield* readS(f);
      let out = `\n${f}:\n`;
      for (const d of s.deltas) {
        if (d.type !== 'D') continue;
        out += `\n${d.type} ${d.sid}\t${d.date}\t${d.user}\t${d.serial}\t${d.pred}\t${pad5(d.stats.ins)}/${pad5(d.stats.del)}/${pad5(d.stats.unc)}\n`;
        for (const m of d.mrs) out += `MRs:\t${m}\n`;
        for (const c of d.comments) out += `${c.replace(/^[ \t]+/, '')}\n`;
      }
      yield* print(out);
    });
  });
}

/** prs (System III, 1980): ":Dt:\t:DL:\nMRs:\n:MR:COMMENTS:\n:C:" for each delta. */
export function* prs(x: Exec): Program {
  return yield* run(x, function* () {
    yield* compute(20_000);
    const files = x.argv.slice(1).filter((a) => !a.startsWith('-'));
    if (!files.length) return fail(null, 'missing file arg (cm3)');
    return yield* eachFile(files, function* (f) {
      const s = yield* readS(f);
      let out = `${f}:\n\n`;
      for (const d of s.deltas) {
        if (d.type !== 'D') continue;
        out += `${d.type} ${d.sid} ${d.date} ${d.user} ${d.serial} ${d.pred}\t${pad5(d.stats.ins)}/${pad5(d.stats.del)}/${pad5(d.stats.unc)}\nMRs:\n${d.mrs.map((m) => m + '\n').join('')}COMMENTS:\n${d.comments.map((c) => c + '\n').join('')}\n`;
      }
      yield* print(out);
    });
  });
}

/** help (help.c): what a message code means, or how a command is used, from the files in /usr/lib/help (help.ts). */
export function* help(x: Exec): Program {
  yield* compute(5_000);
  let args = x.argv.slice(1);
  if (!args.length) {
    yield* print('msg number or comd name? ');
    args = [(yield* new LineReader(0).line()) ?? ''];
  }
  let errors = 0;
  for (const arg of args) {
    yield* compute(3_000);
    if (arg.length >= 50) {
      yield* eprint('ERROR: argument too long (he2)\n');
      errors++;
      continue;
    }
    const known = new Set<string>();
    for (const name of Object.keys(HELP_FILES)) if (typeof (yield* stat(HELP_DIR + name)) !== 'number') known.add(HELP_DIR + name);
    const { path, key } = helpPlace(arg, (p) => known.has(p));
    const text = yield* readFile(path);
    if (typeof text !== 'string') {
      yield* eprint(`ERROR: \`${path}' nonexistent (ut4)\n`);
      errors++;
      continue;
    }
    const entry = helpEntry(text, key);
    if (entry === null) {
      yield* print('\n');
      yield* eprint(`ERROR: ${arg} not found (he1)\n`);
      errors++;
      continue;
    }
    yield* print(`\n${arg}:\n${entry}`);
  }
  return errors ? 1 : 0;
}

export const SCCS_PROGRAMS: NativeProgram[] = [
  { name: 'admin', main: admin, text: 15000, data: 2000, bss: 4000 },
  { name: 'get', main: get, text: 17000, data: 2400, bss: 6000 },
  { name: 'delta', main: delta, text: 18000, data: 2400, bss: 8000 },
  { name: 'prt', main: prt, text: 9000, data: 1200, bss: 3000 },
  { name: 'prs', main: prs, text: 11000, data: 1500, bss: 3000 },
  { name: 'help', main: help, text: 3000, data: 400 },
];

/** SCCS for a machine: the commands in /usr/bin, the help files in /usr/lib/help. */
export function sccsPackage(): UnixPackage {
  return {
    programs: SCCS_PROGRAMS,
    placements: SCCS_PROGRAMS.map((p) => ({ path: `/usr/bin/${p.name}`, program: p.name })),
    install(sys) {
      sys.fs.mkdir(HELP_DIR);
      for (const [name, text] of Object.entries(HELP_FILES)) sys.fs.writeFile(HELP_DIR + name, text, { mode: 0o644, uid: 3 });
    },
  };
}

