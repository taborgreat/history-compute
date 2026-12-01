/**
 * The Thompson shell, /bin/sh from the First to the Sixth Edition (V6
 * sh.c; the V1 and V3 manuals): read a line, split it into commands, fork,
 * and exec each.
 *
 *   V1: commands separated by ';' or '&' (in the background) or new lines;
 *       < and > redirect; no pipes. The prompt is "@ " ("# " for root).
 *   V3: pipes, written ">filter>": "ls >pr>" sends ls's output through pr to
 *       the terminal, "ls >pr>xx" into xx; input through filters with "<f<".
 *       The prompt is "% ".
 *   V4–V6: pipes written '|' or '^' (the Model 33 has no '|' key), ( )
 *       for a sub-shell, >> to append.
 * Quoting with ' " and \; $0–$9 and $$ in command files; * ? [ ] expanded
 * (V1–V6 did it with /etc/glob, a separate program; here the shell does it).
 * A command file runs with "sh file": it becomes the shell's standard input,
 * read a character at a time, so /bin/goto and /bin/exit work by moving its
 * offset (V6). chdir, shift, wait, login and ':' are built in.
 */
import type { Edition } from '../editions';
import { getpid, getuid, open, print, read, ttyname } from '../libc';
import { sys, type Exec, type Gen, type Program } from '../program';
import { glob, hasGlob, QUOTE, runPipeline, unquote, waitFor, type Cmd, type Redir, type ShellHost } from './shell';

type Tok =
  | { t: 'word'; v: string }
  | { t: ';' | '&' | '|' | '(' | ')' | 'nl' }
  | { t: '<' | '>' | '>>' }
  | { t: 'filter'; dir: '>' | '<'; specs: string[]; file: string | null };

/** Split a line into tokens, substituting $n (not inside single quotes). Quoted characters carry the QUOTE mark. */
export function tokenize(line: string, e: Edition, dollar: string[], pid: number): Tok[] | string {
  const toks: Tok[] = [];
  const pipes = e.pipes === 'bar';
  let i = 0;
  const n = line.length;
  const isSep = (c: string) => c === ' ' || c === '\t' || c === ';' || c === '&' || c === '\n' || (pipes && (c === '|' || c === '^' || c === '(' || c === ')'));
  const readWord = (stopAt: (c: string) => boolean): string | null => {
    let w = '';
    while (i < n) {
      const c = line[i];
      if (c === "'") {
        const j = line.indexOf("'", i + 1);
        if (j < 0) return null;
        for (const ch of line.slice(i + 1, j)) w += QUOTE + ch;
        i = j + 1;
        continue;
      }
      if (c === '"') {
        const j = line.indexOf('"', i + 1);
        if (j < 0) return null;
        for (const ch of subst(line.slice(i + 1, j))) w += QUOTE + ch;
        i = j + 1;
        continue;
      }
      if (c === '\\' && i + 1 < n) {
        w += QUOTE + line[i + 1];
        i += 2;
        continue;
      }
      if (c === '$' && i + 1 < n && /[0-9$]/.test(line[i + 1])) {
        w += subst(line.slice(i, i + 2));
        i += 2;
        continue;
      }
      if (stopAt(c)) break;
      w += c;
      i++;
    }
    return w;
  };
  const subst = (s: string) => s.replace(/\$([0-9$])/g, (_m, d: string) => (d === '$' ? String(pid) : (dollar[Number(d)] ?? '')));
  while (i < n) {
    const c = line[i];
    if (c === ' ' || c === '\t') {
      i++;
      continue;
    }
    if (c === '\n') {
      toks.push({ t: 'nl' });
      i++;
      continue;
    }
    if (c === ';' || c === '&') {
      toks.push({ t: c });
      i++;
      continue;
    }
    if (pipes && (c === '|' || c === '^')) {
      toks.push({ t: '|' });
      i++;
      continue;
    }
    if (pipes && (c === '(' || c === ')')) {
      toks.push({ t: c });
      i++;
      continue;
    }
    if (c === '>' || c === '<') {
      // V3's filters: >f1>f2> or >f1>file (and <f1<f2<)
      if (e.pipes === 'filter') {
        const rest = line.slice(i + 1);
        const m = /^([^\s;&]*)/.exec(rest)?.[1] ?? '';
        if (unquotedHas(m, c)) {
          i++;
          const segs: string[] = [];
          let cur = '';
          while (i < n && !/[\s;&]/.test(line[i])) {
            const ch = line[i];
            if (ch === '"' || ch === "'") {
              const j = line.indexOf(ch, i + 1);
              if (j < 0) return 'syntax error';
              cur += line.slice(i + 1, j);
              i = j + 1;
              continue;
            }
            if (ch === c) {
              segs.push(cur);
              cur = '';
              i++;
              continue;
            }
            cur += ch;
            i++;
          }
          toks.push({ t: 'filter', dir: c, specs: segs.filter((s) => s.trim()), file: cur.trim() ? cur.trim() : null });
          continue;
        }
      }
      if (c === '>' && line[i + 1] === '>' && e.id !== 'v1') {
        toks.push({ t: '>>' });
        i += 2;
      } else {
        toks.push({ t: c });
        i++;
      }
      continue;
    }
    const w = readWord((ch) => isSep(ch) || ch === '<' || ch === '>');
    if (w === null) return `syntax error`;
    toks.push({ t: 'word', v: w });
  }
  return toks;
}

function unquotedHas(s: string, ch: string): boolean {
  let q = '';
  for (const c of s) {
    if (q) {
      if (c === q) q = '';
      continue;
    }
    if (c === '"' || c === "'") q = c;
    else if (c === ch) return true;
  }
  return false;
}

/** A parsed command line: pipelines with their separators. */
interface Node {
  kind: 'simple' | 'sub';
  words: string[];
  redirs: { op: '<' | '>' | '>>'; word: string }[];
  /** V3 filters on this command's output and input. */
  outFilters: string[];
  outFile: string | null;
  inFilters: string[];
  inFile: string | null;
  sub?: { pipes: Node[][]; seps: string[] };
}

interface Line {
  pipes: Node[][];
  seps: string[];
}

export function parse(toks: Tok[]): Line | string {
  let i = 0;
  const list = (inParen: boolean): Line | string => {
    const pipes: Node[][] = [];
    const seps: string[] = [];
    while (i < toks.length) {
      const t = toks[i];
      if (t.t === ')') {
        if (inParen) break;
        return 'syntax error';
      }
      if (t.t === ';' || t.t === '&' || t.t === 'nl') {
        if (!pipes.length || seps.length === pipes.length) return 'syntax error';
        seps.push(t.t === '&' ? '&' : ';');
        i++;
        continue;
      }
      if (pipes.length > seps.length) return 'syntax error';
      const p = pipeline();
      if (typeof p === 'string') return p;
      pipes.push(p);
    }
    while (seps.length < pipes.length) seps.push(';');
    return { pipes, seps };
  };
  const pipeline = (): Node[] | string => {
    const cmds: Node[] = [];
    for (;;) {
      const c = command();
      if (typeof c === 'string') return c;
      cmds.push(c);
      if (toks[i]?.t === '|') {
        i++;
        continue;
      }
      return cmds;
    }
  };
  const command = (): Node | string => {
    const node: Node = { kind: 'simple', words: [], redirs: [], outFilters: [], outFile: null, inFilters: [], inFile: null };
    if (toks[i]?.t === '(') {
      i++;
      const sub = list(true);
      if (typeof sub === 'string') return sub;
      if (toks[i]?.t !== ')') return 'syntax error';
      i++;
      node.kind = 'sub';
      node.sub = sub;
    }
    while (i < toks.length) {
      const t = toks[i];
      if (t.t === 'word') {
        if (node.kind === 'sub') return 'syntax error';
        node.words.push(t.v);
        i++;
      } else if (t.t === '<' || t.t === '>' || t.t === '>>') {
        const w = toks[i + 1];
        if (!w || w.t !== 'word') return 'syntax error';
        node.redirs.push({ op: t.t, word: w.v });
        i += 2;
      } else if (t.t === 'filter') {
        if (t.dir === '>') {
          node.outFilters = t.specs;
          node.outFile = t.file;
        } else {
          node.inFilters = t.specs;
          node.inFile = t.file;
        }
        i++;
      } else break;
    }
    if (node.kind === 'simple' && !node.words.length) return 'syntax error';
    return node;
  };
  const l = list(false);
  if (typeof l === 'string') return l;
  if (i < toks.length) return 'syntax error';
  return l;
}

export function* thompsonSh(x: Exec): Program {
  const e = x.edition;
  const argv = x.argv;
  let dollar: string[] = [argv[0]];
  let interactive = false;
  let once: string | null = null;
  let oneLine = false;
  if (argv[1] === '-c') {
    once = argv[2] ?? '';
    dollar = [argv[0], ...argv.slice(3)];
  } else if (argv[1] === '-t') oneLine = true;
  else if (argv.length > 1) {
    // a command file becomes the standard input (V6: close(0); open(file, 0))
    yield sys.close(0);
    const fd = yield* open(argv[1], 0);
    if (fd < 0) {
      yield sys.write(2, `${argv[1]}: cannot open\n`);
      return 1;
    }
    dollar = argv.slice(1);
  } else interactive = typeof (yield* ttyname(0)) === 'string';
  const uid = yield* getuid();
  const pid = yield* getpid();
  const prompt = uid === 0 ? e.rootPrompt : e.prompt;
  if (interactive) {
    yield sys.signal(2, 'ignore');
    yield sys.signal(3, 'ignore');
  }
  const host: ShellHost = {
    path: () => ['', '/bin', '/usr/bin'],
    env: () => ({}),
    notFound: (name) => (e.id === 'v1' ? 'No command\n' : `${name}: not found\n`),
    shellPath: '/bin/sh',
    builtin: (words) => builtin(words),
  };
  const err = function* (s: string): Gen<void> {
    yield sys.write(2, s + '\n');
  };
  const builtin = (words: string[]): Gen<number> | null => {
    const w = words[0];
    if (w === 'chdir' || (w === 'cd' && e.cd === 'cd')) {
      return (function* (): Gen<number> {
        if (words.length < 2) {
          yield* err(e.id === 'v1' ? '?' : 'chdir: arg count');
          return 1;
        }
        if ((yield sys.chdir(words[1])) !== 0) {
          yield* err(e.id === 'v1' ? 'Bad directory' : 'chdir: bad directory');
          return 1;
        }
        return 0;
      })();
    }
    if (w === ':') return (function* (): Gen<number> {
      return 0;
    })();
    if (w === 'shift' && e.id !== 'v1') {
      return (function* (): Gen<number> {
        if (dollar.length > 1) dollar = [dollar[0], ...dollar.slice(2)];
        return 0;
      })();
    }
    if (w === 'wait' && e.id !== 'v1') {
      return (function* (): Gen<number> {
        return yield* waitFor([-1], -1);
      })();
    }
    if (w === 'login') {
      return (function* (): Gen<number> {
        yield sys.exec('/bin/login', ['login', ...words.slice(1)]);
        yield* err('login: cannot execute');
        return 1;
      })();
    }
    return null;
  };

  /** Expand a node's words: * ? [ ] (a pattern that matches nothing is an error, as /etc/glob's "No match"). */
  const expand = function* (words: string[]): Gen<string[] | null> {
    const out: string[] = [];
    for (const w of words) {
      if (hasGlob(w)) {
        const m = yield* glob(w);
        if (!m.length) {
          yield* err('No match');
          return null;
        }
        out.push(...m);
      } else out.push(unquote(w));
    }
    return out;
  };

  /** A node's commands for the pipeline runner: with V3 filters, one command becomes several. */
  const toCmds = function* (node: Node): Gen<Cmd[] | null> {
    const redirs: Redir[] = [];
    for (const r of node.redirs) redirs.push({ op: r.op, fd: r.op === '<' ? 0 : 1, target: unquote(r.word) });
    let main: Cmd;
    if (node.kind === 'sub' && node.sub) {
      const sub = node.sub;
      main = {
        argv: [],
        redirs,
        body: function* (): Program {
          return yield* runLine(sub);
        },
      };
    } else {
      const argv2 = yield* expand(node.words);
      if (!argv2) return null;
      main = { argv: argv2, redirs };
    }
    const filterCmd = function* (spec: string): Gen<Cmd | null> {
      const t = tokenize(spec, e, dollar, pid);
      if (typeof t === 'string') return null;
      const words = t.filter((k): k is { t: 'word'; v: string } => k.t === 'word').map((k) => k.v);
      const a = yield* expand(words);
      return a ? { argv: a, redirs: [] } : null;
    };
    const before: Cmd[] = [];
    if (node.inFilters.length) {
      // <f1<f2<file: the file goes through f2, then f1, then to the command
      for (const spec of [...node.inFilters].reverse()) {
        const c = yield* filterCmd(spec);
        if (!c) return null;
        before.push(c);
      }
      if (node.inFile) before[0].redirs.push({ op: '<', fd: 0, target: node.inFile });
    }
    const after: Cmd[] = [];
    for (const spec of node.outFilters) {
      const c = yield* filterCmd(spec);
      if (!c) return null;
      after.push(c);
    }
    if (after.length && node.outFile) after[after.length - 1].redirs.push({ op: '>', fd: 1, target: node.outFile });
    return [...before, main, ...after];
  };

  const runLine = function* (l: Line): Gen<number> {
    let status = 0;
    for (let k = 0; k < l.pipes.length; k++) {
      const cmds: Cmd[] = [];
      for (const node of l.pipes[k]) {
        const c = yield* toCmds(node);
        if (!c) {
          cmds.length = 0;
          break;
        }
        cmds.push(...c);
      }
      if (!cmds.length) continue;
      status = yield* runPipeline(host, cmds, { background: l.seps[k] === '&', announce: e.id !== 'v1', interactive });
    }
    return status;
  };

  const run = function* (line: string): Gen<number> {
    const toks = tokenize(line, e, dollar, pid);
    if (typeof toks === 'string') {
      yield* err(e.id === 'v1' ? '?' : toks);
      return 1;
    }
    if (!toks.length) return 0;
    const l = parse(toks);
    if (typeof l === 'string') {
      yield* err(e.id === 'v1' ? '?' : l);
      return 1;
    }
    return yield* runLine(l);
  };

  if (once !== null) return yield* run(once);
  for (;;) {
    if (interactive) yield* print(prompt);
    // a character at a time, as the Thompson shell read (so goto and exit can move a command file's offset)
    let line = '';
    let eof = false;
    for (;;) {
      const s = yield* read(0, 1);
      if (typeof s !== 'string' || s === '') {
        eof = true;
        break;
      }
      if (s === '\n') break;
      line += s;
    }
    if (eof && !line) return 0;
    // a \ at the end of a line goes on to the next
    if (line.endsWith('\\') && !eof) {
      const more = yield* read(0, 512);
      if (typeof more === 'string') line = line.slice(0, -1) + ' ' + more.replace(/\n$/, '');
    }
    yield* run(line);
    if (oneLine || eof) return 0;
  }
}
