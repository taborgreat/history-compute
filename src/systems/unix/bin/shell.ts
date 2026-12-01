/**
 * What the Thompson shell (V1–V6) and the Bourne shell (V7) share: running
 * a pipeline (a fork for every command, a pipe between each pair, the
 * redirections, then exec), searching for a command, expanding * ? [ ],
 * and waiting for children (with the messages for one that died of a
 * signal).
 *
 * Every process here is made by fork and exec through the kernel, so the
 * Inside lens sees the shell copy itself, each copy become its command, and
 * the pipe between them.
 */
import { parseDir } from '../fs';
import { SIGMSG } from '../errno';
import { close, open, print, read, readAll } from '../libc';
import { sys, type Gen, type Program } from '../program';

/** A marker before a character that was quoted (so * ? [ in quotes don't glob). */
export const QUOTE = '\u0001';
export const unquote = (s: string) => s.replace(/\u0001(.)/gs, '$1').replace(/\u0001/g, '');

export interface Redir {
  /** '<' '>' '>>' '<<' (here-document: `text` holds it), '>&' '<&' (to another descriptor). */
  op: '<' | '>' | '>>' | '<<' | '>&' | '<&';
  fd: number;
  /** The file (expanded), or the descriptor. */
  target: string;
  text?: string;
}

/** One command, ready to run: its words (expanded), its redirections, its environment additions. */
export interface Cmd {
  argv: string[];
  redirs: Redir[];
  env?: Record<string, string>;
  /** A subshell's body, run by a copy of the shell instead of exec. */
  body?: () => Program;
}

export interface ShellHost {
  /** Directories to search ('' is the current one). */
  path(): string[];
  /** Run a built-in command in this process (cd, shift…): its status, or null if it isn't one. */
  builtin?(argv: string[]): Gen<number> | null;
  /** The environment handed to exec. */
  env(): Record<string, string>;
  /** The 'not found' message. */
  notFound(name: string): string;
  /** The shell program to run a command file with. */
  shellPath: string;
}

/** Make `to` a copy of `fd` (close-then-dup, as the V6 shell did). */
export function* moveFd(fd: number, to: number): Gen<void> {
  if (fd === to) return;
  yield sys.dup2(fd, to);
  yield sys.close(fd);
}

/** Apply redirections in a child about to exec. False (and a message) if one failed. */
export function* applyRedirs(redirs: Redir[], msg: (what: string) => string): Gen<boolean> {
  for (const r of redirs) {
    if (r.op === '>&' || r.op === '<&') {
      if (r.target === '-') yield sys.close(r.fd);
      else yield sys.dup2(Number(r.target), r.fd);
      continue;
    }
    if (r.op === '<<') {
      const pr = (yield sys.pipe()) as [number, number] | number;
      if (typeof pr === 'number') return false;
      yield sys.write(pr[1], r.text ?? '');
      yield sys.close(pr[1]);
      yield* moveFd(pr[0], r.fd);
      continue;
    }
    let fd: number;
    if (r.op === '<') fd = yield* open(r.target, 0);
    else if (r.op === '>>') {
      fd = yield* open(r.target, 1);
      if (fd >= 0) yield sys.seek(fd, 0, 2);
      else fd = (yield sys.creat(r.target, 0o666)) as number;
    } else fd = (yield sys.creat(r.target, 0o666)) as number;
    if (fd < 0) {
      yield sys.write(2, msg(r.target));
      return false;
    }
    yield* moveFd(fd, r.fd);
  }
  return true;
}

/** exec a command: by path, or searching the directories; a file that isn't a program runs as a shell command file. Returns only on failure. */
export function* execCommand(host: ShellHost, argv: string[], env: Record<string, string>): Gen<number> {
  const name = argv[0];
  const dirs = name.includes('/') ? [''] : host.path();
  let err = -2;
  for (const d of dirs) {
    const path = d === '' ? name : `${d.replace(/\/$/, '')}/${name}`;
    const r = (yield sys.exec(path, argv, env)) as number;
    if (r === -8) {
      // not an a.out: a shell command file
      yield sys.exec(host.shellPath, ['sh', path, ...argv.slice(1)], env);
      return r;
    }
    if (r !== -2) err = r;
  }
  return err;
}

/** The message a shell prints for a child that died of a signal ('' for none). */
export function signalMessage(status: number): string {
  const sig = status & 0x7f;
  if (!sig) return '';
  const m = SIGMSG[sig];
  if (!m) return sig === 2 ? '' : `Signal ${sig}`;
  return m + (status & 0x80 ? ' -- Core dumped' : '');
}

/**
 * Run a pipeline: fork a copy for each command, joined by pipes; the last
 * one's status is the pipeline's. In the background, print the last pid
 * (the shells did) and don't wait.
 */
export function* runPipeline(
  host: ShellHost,
  cmds: Cmd[],
  opts: { background?: boolean; announce?: boolean; interactive?: boolean; onBackground?: (pid: number) => void } = {},
): Gen<number> {
  // a single built-in runs in the shell itself
  if (cmds.length === 1 && !cmds[0].body && !cmds[0].redirs.length && host.builtin) {
    const b = host.builtin(cmds[0].argv);
    // its exit code, as wait would have reported it
    if (b) return ((yield* b) & 0xff) << 8;
  }
  const pids: number[] = [];
  let prevRead = -1;
  for (let i = 0; i < cmds.length; i++) {
    const cmd = cmds[i];
    const last = i === cmds.length - 1;
    let pr: [number, number] | null = null;
    if (!last) {
      const r = (yield sys.pipe()) as [number, number] | number;
      if (typeof r === 'number') {
        yield sys.write(2, 'Cannot make pipe\n');
        break;
      }
      pr = r;
    }
    const inFd = prevRead;
    const outFd = pr ? pr[1] : -1;
    const otherEnd = pr ? pr[0] : -1;
    const bg = !!opts.background;
    const pid = (yield sys.fork(function* (): Program {
      if (bg) {
        yield sys.signal(2, 'ignore');
        yield sys.signal(3, 'ignore');
      } else if (opts.interactive) {
        yield sys.signal(2, 'default');
        yield sys.signal(3, 'default');
      }
      if (inFd >= 0) yield* moveFd(inFd, 0);
      if (outFd >= 0) yield* moveFd(outFd, 1);
      if (otherEnd >= 0) yield sys.close(otherEnd);
      const ok = yield* applyRedirs(cmd.redirs, (f) => `${f}: cannot ${cmd.redirs.find((r) => r.target === f)?.op === '<' ? 'open' : 'create'}\n`);
      if (!ok) return 1;
      if (cmd.body) return yield* cmd.body();
      if (!cmd.argv.length) return 0;
      if (host.builtin) {
        const b = host.builtin(cmd.argv);
        if (b) return yield* b;
      }
      yield* execCommand(host, cmd.argv, { ...host.env(), ...(cmd.env ?? {}) });
      yield sys.write(2, host.notFound(cmd.argv[0]));
      return 1;
    })) as number;
    if (pid > 0) pids.push(pid);
    if (inFd >= 0) yield* close(inFd);
    if (outFd >= 0) yield* close(outFd);
    prevRead = otherEnd;
  }
  if (prevRead >= 0) yield* close(prevRead);
  if (!pids.length) return 1;
  const lastPid = pids[pids.length - 1];
  if (opts.background) {
    opts.onBackground?.(lastPid);
    if (opts.announce) yield* print(`${lastPid}\n`);
    return 0;
  }
  return yield* waitFor(pids, lastPid);
}

/** Wait until every one of these pids has died; the status of `main`. Messages for signals. */
export function* waitFor(pids: number[], main: number): Gen<number> {
  const left = new Set(pids);
  let status = 0;
  while (left.size) {
    const r = (yield sys.wait()) as { pid: number; status: number } | number;
    if (typeof r === 'number') break;
    const msg = signalMessage(r.status);
    if (msg) yield sys.write(2, (r.pid !== main ? `${r.pid}: ` : '') + msg + '\n');
    if (left.delete(r.pid) && r.pid === main) status = r.status;
  }
  return status;
}

// ---- globbing ----------------------------------------------------------------------------------------------------

/** Has the word an unquoted * ? or [ ? */
export function hasGlob(w: string): boolean {
  for (let i = 0; i < w.length; i++) {
    if (w[i] === QUOTE) {
      i++;
      continue;
    }
    if (w[i] === '*' || w[i] === '?' || w[i] === '[') return true;
  }
  return false;
}

/** Match a name against one pattern component (quoted characters literal). */
export function globMatch(pat: string, name: string): boolean {
  const re: string[] = [];
  for (let i = 0; i < pat.length; i++) {
    const c = pat[i];
    if (c === QUOTE) {
      re.push(escapeRe(pat[++i] ?? ''));
      continue;
    }
    if (c === '*') re.push('.*');
    else if (c === '?') re.push('.');
    else if (c === '[') {
      const j = pat.indexOf(']', i + 1);
      if (j < 0) re.push('\\[');
      else {
        re.push('[' + pat.slice(i + 1, j).replace(/\\/g, '\\\\') + ']');
        i = j;
      }
    } else re.push(escapeRe(c));
  }
  if (name.startsWith('.') && !pat.startsWith('.')) return false;
  return new RegExp(`^${re.join('')}$`, 's').test(name);
}

function escapeRe(c: string): string {
  return c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The names in a directory, read the way the programs read them (16-byte entries). */
export function* listDir(dir: string): Gen<string[] | null> {
  const fd = yield* open(dir || '.', 0);
  if (fd < 0) return null;
  const bytes = yield* readAll(fd);
  yield* close(fd);
  return parseDir(bytes).map((e) => e.name);
}

/** Expand a word with * ? [ ] into the matching paths, sorted (none: an empty list). */
export function* glob(word: string): Gen<string[]> {
  const abs = word.startsWith('/');
  const parts = word.split('/').filter((p, i) => p !== '' || i === 0);
  let paths = [abs ? '/' : ''];
  for (const part of parts) {
    if (part === '') continue;
    const next: string[] = [];
    for (const base of paths) {
      if (!hasGlob(part)) {
        next.push(join(base, unquote(part)));
        continue;
      }
      const names = yield* listDir(base || '.');
      if (!names) continue;
      for (const n of names.filter((n) => n !== '.' && n !== '..').sort()) if (globMatch(part, n)) next.push(join(base, n));
    }
    paths = next;
  }
  // a path made of plain parts must exist to count (they were taken as written above)
  return paths.sort();
}

function join(base: string, name: string): string {
  if (!base) return name;
  return base.endsWith('/') ? base + name : `${base}/${name}`;
}

/** Read a command file whole (for the Bourne shell's scripts and `.`). */
export function* slurp(fd: number): Gen<string> {
  let out = '';
  for (;;) {
    const s = yield* read(fd, 512);
    if (typeof s !== 'string' || !s) return out;
    out += s;
  }
}
