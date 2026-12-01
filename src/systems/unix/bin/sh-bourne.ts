/**
 * The Bourne shell, the Seventh Edition's /bin/sh (S. R. Bourne, "The UNIX
 * Shell", BSTJ 1978; V7 sh(1)), a subset:
 *
 *   pipelines with | (and ^), lists with ; & && ||, ( ) and { }, newlines;
 *   if … then … elif … else … fi, while/until … do … done, for … in … do …
 *   done, case … in pattern) … ;; esac;
 *   redirections < > >> << (here-documents), n> n< n>&m;
 *   variables (name=value, $name, ${name}), $1–$9 $# $* $@ $$ $? $!;
 *   'quotes', "quotes" with $ and ` inside, \, `command substitution`;
 *   * ? [ ] (a pattern matching nothing stays as typed); # comments;
 *   built in: cd, exit, set, shift, read, wait, export, exec, eval, '.',
 *   ':', break, continue;
 *   PS1 "$ " ("# " for root), PS2 "> ", PATH, HOME, IFS, MAIL ("you have
 *   mail" when the file changes); a login shell reads $HOME/.profile.
 * Left out: traps, functions (they came with System V), readonly, ${x-y}
 * forms, times, umask, the -e -x flags.
 */
import { getpid, getuid, open, print, read, stat, ttyname, close } from '../libc';
import { sys, type Exec, type Gen, type Program } from '../program';
import { glob, hasGlob, QUOTE, runPipeline, slurp, unquote, waitFor, type Cmd, type Redir, type ShellHost } from './shell';

// ---- lexing --------------------------------------------------------------------------------------------------------

type BTok = { t: 'word'; v: string; at: number } | { t: 'op'; v: string; fd?: number } | { t: 'nl' } | { t: 'eof' };

class Incomplete extends Error {}
class Syntax extends Error {}

const OPS = ['&&', '||', ';;', '>>', '<<', '<&', '>&', ';', '&', '|', '^', '(', ')', '<', '>'];

export function lex(src: string): BTok[] {
  const toks: BTok[] = [];
  const n = src.length;
  let i = 0;
  const heredocs: { tok: { t: 'op'; v: string }; word: string; strip: boolean }[] = [];
  const pendingHere: typeof heredocs = [];
  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\t') {
      i++;
      continue;
    }
    if (c === '\\' && src[i + 1] === '\n') {
      i += 2;
      continue;
    }
    if (c === '#') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '\n') {
      toks.push({ t: 'nl' });
      i++;
      // here-documents: the lines that follow, up to the delimiter
      while (pendingHere.length) {
        const h = pendingHere.shift()!;
        let body = '';
        for (;;) {
          if (i >= n) throw new Incomplete();
          const j = src.indexOf('\n', i);
          if (j < 0) throw new Incomplete();
          const line = src.slice(i, j);
          i = j + 1;
          if (line === h.word) break;
          body += line + '\n';
        }
        (h.tok as { here?: string }).here = body;
      }
      continue;
    }
    // an io number: 2>file
    if (/[0-9]/.test(c) && (src[i + 1] === '>' || src[i + 1] === '<') && (i === 0 || /[\s;&|()]/.test(src[i - 1]))) {
      const op = OPS.find((o) => src.startsWith(o, i + 1))!;
      toks.push({ t: 'op', v: op, fd: Number(c) });
      i += 1 + op.length;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (op) {
      const tok: { t: 'op'; v: string } = { t: 'op', v: op === '^' ? '|' : op };
      toks.push(tok);
      i += op.length;
      if (op === '<<') {
        // the delimiter word
        while (src[i] === ' ' || src[i] === '\t') i++;
        let w = '';
        while (i < n && !/[\s;&|()<>]/.test(src[i])) w += src[i++];
        pendingHere.push({ tok, word: w.replace(/['"\\]/g, ''), strip: false });
      }
      continue;
    }
    // a word: up to an unquoted blank or operator
    const start = i;
    let w = '';
    while (i < n) {
      const ch = src[i];
      if (ch === "'") {
        const j = src.indexOf("'", i + 1);
        if (j < 0) throw new Incomplete();
        w += src.slice(i, j + 1);
        i = j + 1;
        continue;
      }
      if (ch === '"' || ch === '`') {
        let j = i + 1;
        while (j < n && src[j] !== ch) j += src[j] === '\\' ? 2 : 1;
        if (j >= n) throw new Incomplete();
        w += src.slice(i, j + 1);
        i = j + 1;
        continue;
      }
      if (ch === '\\') {
        if (i + 1 >= n) throw new Incomplete();
        w += src.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (/[\s;&|^()<>]/.test(ch)) break;
      w += ch;
      i++;
    }
    toks.push({ t: 'word', v: w, at: start });
  }
  if (pendingHere.length) throw new Incomplete();
  toks.push({ t: 'eof' });
  return toks;
}

// ---- parsing -------------------------------------------------------------------------------------------------------

export type BNode =
  | { k: 'simple'; words: string[]; assigns: [string, string][]; redirs: BRedir[] }
  | { k: 'pipe'; cmds: BNode[] }
  | { k: 'andor'; first: BNode; rest: { op: '&&' | '||'; node: BNode }[] }
  | { k: 'list'; items: { node: BNode; bg: boolean }[] }
  | { k: 'sub'; body: BNode; redirs: BRedir[] }
  | { k: 'group'; body: BNode; redirs: BRedir[] }
  | { k: 'if'; clauses: { cond: BNode; then: BNode }[]; else: BNode | null; redirs: BRedir[] }
  | { k: 'while'; until: boolean; cond: BNode; body: BNode; redirs: BRedir[] }
  | { k: 'for'; name: string; words: string[] | null; body: BNode; redirs: BRedir[] }
  | { k: 'case'; word: string; items: { pats: string[]; body: BNode | null }[]; redirs: BRedir[] };

export interface BRedir {
  op: string;
  fd: number;
  word: string;
  here?: string;
}

const KEYWORDS = new Set(['if', 'then', 'elif', 'else', 'fi', 'do', 'done', 'case', 'esac', 'while', 'until', 'for', 'in', '{', '}']);

export class Parser {
  i = 0;
  constructor(readonly toks: BTok[]) {}

  private peek(): BTok {
    return this.toks[this.i];
  }
  private isWord(v?: string): boolean {
    const t = this.peek();
    return t.t === 'word' && (v === undefined || t.v === v);
  }
  private isOp(v: string): boolean {
    const t = this.peek();
    return t.t === 'op' && t.v === v;
  }
  private linebreak(): void {
    while (this.peek().t === 'nl') this.i++;
  }
  private expectWord(v: string): void {
    this.linebreak();
    if (this.peek().t === 'eof') throw new Incomplete();
    if (!this.isWord(v)) throw new Syntax(`syntax error: \`${tokText(this.peek())}' unexpected`);
    this.i++;
  }

  /** The next complete command (up to a newline at the top), or null at the end. */
  next(): BNode | null {
    this.linebreak();
    if (this.peek().t === 'eof') return null;
    const l = this.list(true);
    const t = this.peek();
    if (t.t === 'nl') this.i++;
    else if (t.t !== 'eof') throw new Syntax(`syntax error: \`${tokText(t)}' unexpected`);
    return l;
  }

  /** A list: and-or lists separated by ; & (and new lines unless at the top). */
  list(top = false, stop: string[] = []): BNode {
    const items: { node: BNode; bg: boolean }[] = [];
    for (;;) {
      if (!top) this.linebreak();
      const t = this.peek();
      if (t.t === 'eof') {
        if (top && items.length) break;
        throw new Incomplete();
      }
      if (t.t === 'word' && stop.includes(t.v)) break;
      if (t.t === 'op' && (t.v === ')' || t.v === ';;')) break;
      if (t.t === 'nl' && top) break;
      const node = this.andor();
      let bg = false;
      const s = this.peek();
      if (s.t === 'op' && (s.v === ';' || s.v === '&')) {
        bg = s.v === '&';
        this.i++;
      }
      items.push({ node, bg });
      const after = this.peek();
      if (after.t === 'nl' && top) break;
      if (s.t !== 'op' && after.t !== 'nl') break;
    }
    if (!items.length) throw new Syntax('syntax error');
    return items.length === 1 && !items[0].bg ? items[0].node : { k: 'list', items };
  }

  andor(): BNode {
    const first = this.pipeline();
    const rest: { op: '&&' | '||'; node: BNode }[] = [];
    while (this.isOp('&&') || this.isOp('||')) {
      const op = (this.peek() as { v: '&&' | '||' }).v;
      this.i++;
      this.linebreak();
      if (this.peek().t === 'eof') throw new Incomplete();
      rest.push({ op, node: this.pipeline() });
    }
    return rest.length ? { k: 'andor', first, rest } : first;
  }

  pipeline(): BNode {
    const cmds = [this.command()];
    while (this.isOp('|')) {
      this.i++;
      this.linebreak();
      if (this.peek().t === 'eof') throw new Incomplete();
      cmds.push(this.command());
    }
    return cmds.length === 1 ? cmds[0] : { k: 'pipe', cmds };
  }

  private redirs(): BRedir[] {
    const out: BRedir[] = [];
    for (;;) {
      const t = this.peek();
      if (t.t !== 'op' || !['<', '>', '>>', '<<', '<&', '>&'].includes(t.v)) return out;
      this.i++;
      const w = this.peek();
      if (w.t !== 'word') {
        if (w.t === 'eof') throw new Incomplete();
        throw new Syntax('syntax error');
      }
      this.i++;
      const fd = t.fd ?? (t.v.startsWith('<') ? 0 : 1);
      out.push({ op: t.v, fd, word: w.v, here: (t as { here?: string }).here });
    }
  }

  command(): BNode {
    const t = this.peek();
    if (t.t === 'eof') throw new Incomplete();
    if (t.t === 'op' && t.v === '(') {
      this.i++;
      const body = this.list(false);
      this.linebreak();
      if (!this.isOp(')')) {
        if (this.peek().t === 'eof') throw new Incomplete();
        throw new Syntax('syntax error');
      }
      this.i++;
      return { k: 'sub', body, redirs: this.redirs() };
    }
    if (t.t === 'word' && KEYWORDS.has(t.v)) {
      switch (t.v) {
        case '{': {
          this.i++;
          const body = this.list(false, ['}']);
          this.expectWord('}');
          return { k: 'group', body, redirs: this.redirs() };
        }
        case 'if': {
          this.i++;
          const clauses: { cond: BNode; then: BNode }[] = [];
          let cond = this.list(false, ['then']);
          this.expectWord('then');
          let then = this.list(false, ['elif', 'else', 'fi']);
          clauses.push({ cond, then });
          let els: BNode | null = null;
          for (;;) {
            this.linebreak();
            if (this.peek().t === 'eof') throw new Incomplete();
            if (this.isWord('elif')) {
              this.i++;
              cond = this.list(false, ['then']);
              this.expectWord('then');
              then = this.list(false, ['elif', 'else', 'fi']);
              clauses.push({ cond, then });
              continue;
            }
            if (this.isWord('else')) {
              this.i++;
              els = this.list(false, ['fi']);
            }
            this.expectWord('fi');
            break;
          }
          return { k: 'if', clauses, else: els, redirs: this.redirs() };
        }
        case 'while':
        case 'until': {
          this.i++;
          const cond = this.list(false, ['do']);
          this.expectWord('do');
          const body = this.list(false, ['done']);
          this.expectWord('done');
          return { k: 'while', until: t.v === 'until', cond, body, redirs: this.redirs() };
        }
        case 'for': {
          this.i++;
          const nm = this.peek();
          if (nm.t !== 'word') throw nm.t === 'eof' ? new Incomplete() : new Syntax('syntax error');
          this.i++;
          let words: string[] | null = null;
          this.linebreak();
          if (this.isWord('in')) {
            this.i++;
            words = [];
            for (let t = this.peek(); t.t === 'word'; t = this.peek()) {
              words.push(t.v);
              this.i++;
            }
          }
          const s = this.peek();
          if (s.t === 'op' && s.v === ';') this.i++;
          this.expectWord('do');
          const body = this.list(false, ['done']);
          this.expectWord('done');
          return { k: 'for', name: nm.v, words, body, redirs: this.redirs() };
        }
        case 'case': {
          this.i++;
          const w = this.peek();
          if (w.t !== 'word') throw w.t === 'eof' ? new Incomplete() : new Syntax('syntax error');
          this.i++;
          this.expectWord('in');
          const items: { pats: string[]; body: BNode | null }[] = [];
          for (;;) {
            this.linebreak();
            if (this.peek().t === 'eof') throw new Incomplete();
            if (this.isWord('esac')) {
              this.i++;
              break;
            }
            if (this.isOp('(')) this.i++;
            const pats: string[] = [];
            for (;;) {
              const p = this.peek();
              if (p.t !== 'word') throw p.t === 'eof' ? new Incomplete() : new Syntax('syntax error');
              pats.push(p.v);
              this.i++;
              if (this.isOp('|')) {
                this.i++;
                continue;
              }
              break;
            }
            if (!this.isOp(')')) throw new Syntax('syntax error');
            this.i++;
            this.linebreak();
            let body: BNode | null = null;
            if (!this.isOp(';;') && !this.isWord('esac')) body = this.list(false, ['esac']);
            this.linebreak();
            if (this.isOp(';;')) this.i++;
            items.push({ pats, body });
          }
          return { k: 'case', word: w.v, items, redirs: this.redirs() };
        }
        default:
          throw new Syntax(`syntax error: \`${t.v}' unexpected`);
      }
    }
    // a simple command
    const words: string[] = [];
    const assigns: [string, string][] = [];
    const redirs: BRedir[] = [];
    for (;;) {
      const r = this.redirs();
      redirs.push(...r);
      const w = this.peek();
      if (w.t !== 'word') break;
      const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(w.v);
      if (m && !words.length) assigns.push([m[1], m[2]]);
      else words.push(w.v);
      this.i++;
    }
    if (!words.length && !assigns.length && !redirs.length) {
      const bad = this.peek();
      if (bad.t === 'eof') throw new Incomplete();
      throw new Syntax(`syntax error: \`${tokText(bad)}' unexpected`);
    }
    return { k: 'simple', words, assigns, redirs };
  }
}

function tokText(t: BTok): string {
  return t.t === 'word' ? t.v : t.t === 'op' ? t.v : t.t === 'nl' ? 'newline' : 'end of file';
}

/** Is the text complete (or a syntax error)? 'more' when it needs another line. */
export function completeness(src: string): 'ok' | 'more' | string {
  try {
    const p = new Parser(lex(src));
    while (p.next());
    return 'ok';
  } catch (err) {
    if (err instanceof Incomplete) return 'more';
    if (err instanceof Syntax) return err.message;
    throw err;
  }
}

// ---- the shell ----------------------------------------------------------------------------------------------------

class Break {
  constructor(
    readonly n: number,
    readonly cont: boolean,
  ) {}
}
class Exit {
  constructor(readonly status: number) {}
}

export function* bourneSh(x: Exec): Program {
  const argv = x.argv;
  const vars = new Map<string, string>(Object.entries(x.envp));
  const exported = new Set<string>(Object.keys(x.envp));
  const uid = yield* getuid();
  const pid = yield* getpid();
  if (!vars.has('PATH')) vars.set('PATH', ':/bin:/usr/bin');
  if (!vars.has('PS1')) vars.set('PS1', uid === 0 ? '# ' : '$ ');
  if (!vars.has('PS2')) vars.set('PS2', '> ');
  if (!vars.has('IFS')) vars.set('IFS', ' \t\n');
  let pos: string[] = [];
  let status = 0;
  let lastBg = 0;
  let mailTime = -1;
  let interactive = false;
  let script: string | null = null;
  let cmdString: string | null = null;
  let name0 = argv[0];
  if (argv[1] === '-c') {
    cmdString = argv[2] ?? '';
    pos = argv.slice(3);
  } else if (argv.length > 1 && !argv[1].startsWith('-')) {
    const fd = yield* open(argv[1], 0);
    if (fd < 0) {
      yield sys.write(2, `${argv[1]}: cannot open\n`);
      return 1;
    }
    script = yield* slurp(fd);
    yield* close(fd);
    name0 = argv[1];
    pos = argv.slice(2);
  } else interactive = typeof (yield* ttyname(0)) === 'string';
  if (interactive) {
    yield sys.signal(2, 'ignore');
    yield sys.signal(3, 'ignore');
  }

  const env = (): Record<string, string> => {
    const o: Record<string, string> = {};
    for (const k of exported) if (vars.has(k)) o[k] = vars.get(k)!;
    return o;
  };

  const host: ShellHost = {
    path: () => (vars.get('PATH') ?? ':/bin:/usr/bin').split(':'),
    env,
    notFound: (n) => `${n}: not found\n`,
    shellPath: '/bin/sh',
    builtin: (w) => builtin(w),
  };

  // ---- expansion ----------------------------------------------------------------------------------------------
  const param = (name: string): string | string[] => {
    if (/^[0-9]$/.test(name)) return name === '0' ? name0 : (pos[Number(name) - 1] ?? '');
    switch (name) {
      case '#':
        return String(pos.length);
      case '*':
        return pos.join(' ');
      case '@':
        return pos;
      case '$':
        return String(pid);
      case '?':
        return String(status);
      case '!':
        return lastBg ? String(lastBg) : '';
      case '-':
        return interactive ? 'i' : '';
      default:
        return vars.get(name) ?? '';
    }
  };

  /** Command substitution: run the text in a copy of the shell, its output through a pipe. */
  const commandSubst = function* (text: string): Gen<string> {
    const pr = (yield sys.pipe()) as [number, number] | number;
    if (typeof pr === 'number') return '';
    const child = (yield sys.fork(function* (): Program {
      yield sys.close(pr[0]);
      yield sys.dup2(pr[1], 1);
      yield sys.close(pr[1]);
      return yield* runText(text);
    })) as number;
    yield sys.close(pr[1]);
    let out = '';
    for (;;) {
      const s = yield* read(pr[0], 512);
      if (typeof s !== 'string' || !s) break;
      out += s;
    }
    yield sys.close(pr[0]);
    if (child > 0) yield* waitFor([child], child);
    return out.replace(/\n+$/, '');
  };

  /** Expand one word: quotes, $ and `, then split the unquoted results at IFS, then * ? [ ]. */
  const expandWord = function* (w: string, opts: { split?: boolean; glob?: boolean } = {}): Gen<string[]> {
    const split = opts.split ?? true;
    const fields: string[] = [];
    let cur = '';
    let has = false;
    const ifs = vars.get('IFS') ?? ' \t\n';
    const pushSplit = (s: string) => {
      for (const ch of s) {
        if (ifs.includes(ch)) {
          if (has || cur) fields.push(cur);
          cur = '';
          has = false;
        } else cur += ch;
      }
    };
    const quoted = (s: string) => {
      for (const ch of s) cur += QUOTE + ch;
      has = true;
    };
    let i = 0;
    const n = w.length;
    const dollar = (inDq: boolean): string | string[] | null => {
      // at w[i] === '$'
      const c = w[i + 1];
      if (c === '{') {
        const j = w.indexOf('}', i + 2);
        if (j < 0) return null;
        const nm = w.slice(i + 2, j);
        i = j + 1;
        return param(nm);
      }
      if (c !== undefined && /[A-Za-z_]/.test(c)) {
        let j = i + 1;
        while (j < n && /[A-Za-z0-9_]/.test(w[j])) j++;
        const nm = w.slice(i + 1, j);
        i = j;
        return param(nm);
      }
      if (c !== undefined && /[0-9#*@$?!-]/.test(c)) {
        i += 2;
        const v = param(c);
        return inDq && Array.isArray(v) ? v : v;
      }
      return null;
    };
    while (i < n) {
      const c = w[i];
      if (c === "'") {
        const j = w.indexOf("'", i + 1);
        quoted(w.slice(i + 1, j < 0 ? n : j));
        i = j < 0 ? n : j + 1;
        continue;
      }
      if (c === '\\') {
        quoted(w[i + 1] ?? '');
        i += 2;
        continue;
      }
      if (c === '"') {
        i++;
        has = true;
        while (i < n && w[i] !== '"') {
          const d = w[i];
          if (d === '\\' && i + 1 < n && '$`"\\\n'.includes(w[i + 1])) {
            quoted(w[i + 1]);
            i += 2;
            continue;
          }
          if (d === '$') {
            const v = dollar(true);
            if (v === null) {
              quoted('$');
              i++;
              continue;
            }
            if (Array.isArray(v)) {
              // "$@": each argument a word of its own
              v.forEach((a, k) => {
                if (k > 0) {
                  fields.push(cur);
                  cur = '';
                }
                quoted(a);
              });
            } else quoted(v);
            continue;
          }
          if (d === '`') {
            let j = i + 1;
            while (j < n && w[j] !== '`') j += w[j] === '\\' ? 2 : 1;
            const out = yield* commandSubst(w.slice(i + 1, j).replace(/\\`/g, '`'));
            quoted(out);
            i = j + 1;
            continue;
          }
          quoted(d);
          i++;
        }
        i++;
        continue;
      }
      if (c === '$') {
        const v = dollar(false);
        if (v === null) {
          cur += '$';
          i++;
          continue;
        }
        const s = Array.isArray(v) ? v.join(' ') : v;
        if (split) pushSplit(s);
        else cur += s;
        continue;
      }
      if (c === '`') {
        let j = i + 1;
        while (j < n && w[j] !== '`') j += w[j] === '\\' ? 2 : 1;
        const out = yield* commandSubst(w.slice(i + 1, j).replace(/\\`/g, '`'));
        if (split) pushSplit(out);
        else cur += out;
        i = j + 1;
        continue;
      }
      cur += c;
      i++;
    }
    if (cur || has) fields.push(cur);
    if (opts.glob === false) return fields.map(unquote);
    const out: string[] = [];
    for (const f of fields) {
      if (hasGlob(f)) {
        const m = yield* glob(f);
        if (m.length) out.push(...m);
        else out.push(unquote(f));
      } else out.push(unquote(f));
    }
    return out;
  };

  const expandWords = function* (ws: string[]): Gen<string[]> {
    const out: string[] = [];
    for (const w of ws) out.push(...(yield* expandWord(w)));
    return out;
  };

  const redirsOf = function* (rs: BRedir[]): Gen<Redir[]> {
    const out: Redir[] = [];
    for (const r of rs) {
      if (r.op === '<<') {
        // the here-document's lines, with $ and ` expanded (the delimiter was unquoted)
        let text = r.here ?? '';
        if (!/['"\\]/.test(r.word)) {
          const parts = yield* expandWord(`"${text.replace(/"/g, '\\"')}"`, { split: false, glob: false });
          text = parts.join('');
        }
        out.push({ op: '<<', fd: r.fd, target: '', text });
        continue;
      }
      const t = (yield* expandWord(r.word, { split: false, glob: false })).join('');
      out.push({ op: r.op as Redir['op'], fd: r.fd, target: t });
    }
    return out;
  };

  // ---- built-in commands ----------------------------------------------------------------------------------------
  const builtin = (w: string[]): Gen<number> | null => {
    switch (w[0]) {
      case 'cd':
        return (function* (): Gen<number> {
          const dir = w[1] ?? vars.get('HOME') ?? '/';
          if ((yield sys.chdir(dir)) !== 0) {
            yield sys.write(2, `${dir}: bad directory\n`);
            return 1;
          }
          return 0;
        })();
      case ':':
        return (function* (): Gen<number> {
          return 0;
        })();
      case 'exit':
        return (function* (): Gen<number> {
          throw new Exit(w[1] !== undefined ? Number(w[1]) | 0 : status);
        })();
      case 'set':
        return (function* (): Gen<number> {
          if (w.length === 1) {
            for (const [k, v] of [...vars.entries()].sort()) yield* print(`${k}=${v}\n`);
            return 0;
          }
          pos = w.slice(1).filter((a, k) => !(k === 0 && a === '--'));
          return 0;
        })();
      case 'shift':
        return (function* (): Gen<number> {
          const k = w[1] ? Number(w[1]) : 1;
          pos = pos.slice(k);
          return 0;
        })();
      case 'export':
        return (function* (): Gen<number> {
          for (const k of w.slice(1)) exported.add(k);
          if (w.length === 1) for (const k of exported) yield* print(`export ${k}\n`);
          return 0;
        })();
      case 'read':
        return (function* (): Gen<number> {
          let line = '';
          for (;;) {
            const s = yield* read(0, 1);
            if (typeof s !== 'string' || !s) {
              if (!line) return 1;
              break;
            }
            if (s === '\n') break;
            line += s;
          }
          const names = w.slice(1);
          const parts = line.trim().split(/[ \t]+/);
          names.forEach((nm, k) => vars.set(nm, k === names.length - 1 ? parts.slice(k).join(' ') : (parts[k] ?? '')));
          return 0;
        })();
      case 'wait':
        return (function* (): Gen<number> {
          return yield* waitFor(w[1] ? [Number(w[1])] : [-1], w[1] ? Number(w[1]) : -1);
        })();
      case 'exec':
        if (w.length === 1) return null;
        return (function* (): Gen<number> {
          yield sys.exec(w[1].includes('/') ? w[1] : `/bin/${w[1]}`, w.slice(1), env());
          yield sys.exec(`/usr/bin/${w[1]}`, w.slice(1), env());
          yield sys.write(2, `${w[1]}: not found\n`);
          return 1;
        })();
      case 'eval':
        return (function* (): Gen<number> {
          return yield* runText(w.slice(1).join(' '));
        })();
      case '.':
        return (function* (): Gen<number> {
          const fd = yield* open(w[1] ?? '', 0);
          if (fd < 0) {
            yield sys.write(2, `${w[1]}: cannot open\n`);
            return 1;
          }
          const text = yield* slurp(fd);
          yield* close(fd);
          return yield* runText(text);
        })();
      case 'break':
      case 'continue':
        return (function* (): Gen<number> {
          throw new Break(Number(w[1] ?? 1) || 1, w[0] === 'continue');
        })();
      default:
        return null;
    }
  };

  // ---- execution ------------------------------------------------------------------------------------------------
  const exitCode = (st: number) => ((st & 0x7f ? 0x80 | (st & 0x7f) : (st >> 8) & 0xff));

  /** A simple command's argv, redirections and environment; or a status if it was only assignments. */
  const prepare = function* (node: Extract<BNode, { k: 'simple' }>): Gen<Cmd | number> {
    const words = yield* expandWords(node.words);
    const assigns: [string, string][] = [];
    for (const [k, v] of node.assigns) assigns.push([k, (yield* expandWord(v, { split: false, glob: false })).join('')]);
    const redirs = yield* redirsOf(node.redirs);
    if (!words.length) {
      for (const [k, v] of assigns) vars.set(k, v);
      if (redirs.length) return { argv: [], redirs };
      return 0;
    }
    return { argv: words, redirs, env: Object.fromEntries(assigns) };
  };

  /** A node as a command the pipeline runner can fork (a compound one runs in the copy of the shell). */
  const asCmd = function* (node: BNode): Gen<Cmd | number> {
    if (node.k === 'simple') return yield* prepare(node);
    const redirs = 'redirs' in node ? yield* redirsOf(node.redirs) : [];
    return {
      argv: [],
      redirs,
      body: function* (): Program {
        return yield* exec(node.k === 'sub' ? node.body : { ...node, redirs: [] } as BNode);
      },
    };
  };

  const exec = function* (node: BNode): Gen<number> {
    switch (node.k) {
      case 'simple': {
        const c = yield* prepare(node);
        if (typeof c === 'number') return (status = c);
        status = exitCode(yield* runPipeline(host, [c], { interactive }));
        return status;
      }
      case 'pipe': {
        const cmds: Cmd[] = [];
        for (const n of node.cmds) {
          const c = yield* asCmd(n);
          cmds.push(typeof c === 'number' ? { argv: [], redirs: [] } : c);
        }
        status = exitCode(yield* runPipeline(host, cmds, { interactive }));
        return status;
      }
      case 'andor': {
        let st = yield* exec(node.first);
        for (const r of node.rest) {
          if ((r.op === '&&' && st === 0) || (r.op === '||' && st !== 0)) st = yield* exec(r.node);
        }
        return (status = st);
      }
      case 'list': {
        let st = 0;
        for (const it of node.items) {
          if (it.bg) {
            const c = yield* asCmd(it.node);
            const cmd: Cmd = typeof c === 'number' ? { argv: [], redirs: [] } : c;
            if (it.node.k !== 'simple' && it.node.k !== 'pipe') {
              cmd.body = function* (): Program {
                return yield* exec(it.node);
              };
            }
            if (it.node.k === 'pipe') {
              const cmds: Cmd[] = [];
              for (const n of it.node.cmds) {
                const cc = yield* asCmd(n);
                cmds.push(typeof cc === 'number' ? { argv: [], redirs: [] } : cc);
              }
              yield* runPipeline(host, cmds, { background: true, announce: interactive, onBackground: (p) => (lastBg = p) });
            } else yield* runPipeline(host, [cmd], { background: true, announce: interactive, onBackground: (p) => (lastBg = p) });
            st = 0;
          } else st = yield* exec(it.node);
        }
        return (status = st);
      }
      case 'sub': {
        const c = yield* asCmd(node);
        status = exitCode(yield* runPipeline(host, [c as Cmd], { interactive }));
        return status;
      }
      case 'group': {
        if (node.redirs.length) {
          const c = yield* asCmd(node);
          status = exitCode(yield* runPipeline(host, [c as Cmd], { interactive }));
          return status;
        }
        return yield* exec(node.body);
      }
      case 'if': {
        for (const cl of node.clauses) {
          if ((yield* exec(cl.cond)) === 0) return yield* exec(cl.then);
        }
        if (node.else) return yield* exec(node.else);
        return (status = 0);
      }
      case 'while': {
        let st = 0;
        for (let guard = 0; guard < 1_000_000; guard++) {
          const c = yield* exec(node.cond);
          if (node.until ? c === 0 : c !== 0) break;
          try {
            st = yield* exec(node.body);
          } catch (b) {
            if (!(b instanceof Break)) throw b;
            if (b.n > 1) throw new Break(b.n - 1, b.cont);
            if (!b.cont) break;
          }
        }
        return (status = st);
      }
      case 'for': {
        const words = node.words === null ? [...pos] : yield* expandWords(node.words);
        let st = 0;
        for (const w of words) {
          vars.set(node.name, w);
          try {
            st = yield* exec(node.body);
          } catch (b) {
            if (!(b instanceof Break)) throw b;
            if (b.n > 1) throw new Break(b.n - 1, b.cont);
            if (!b.cont) break;
          }
        }
        return (status = st);
      }
      case 'case': {
        const w = (yield* expandWord(node.word, { split: false, glob: false })).join('');
        for (const it of node.items) {
          for (const p of it.pats) {
            const pat = (yield* expandWord(p, { split: false, glob: false })).join('');
            if (casePattern(pat, w)) return it.body ? yield* exec(it.body) : (status = 0);
          }
        }
        return (status = 0);
      }
    }
  };

  /** Run text: one complete command at a time. */
  const runText = function* (text: string): Gen<number> {
    let p: Parser;
    try {
      p = new Parser(lex(text.endsWith('\n') ? text : text + '\n'));
    } catch (err) {
      if (err instanceof Incomplete || err instanceof Syntax) {
        yield sys.write(2, `${err instanceof Incomplete ? 'syntax error: end of file unexpected' : err.message}\n`);
        return (status = 2);
      }
      throw err;
    }
    for (;;) {
      let node: BNode | null;
      try {
        node = p.next();
      } catch (err) {
        if (err instanceof Incomplete || err instanceof Syntax) {
          yield sys.write(2, `${err instanceof Incomplete ? 'syntax error: end of file unexpected' : err.message}\n`);
          return (status = 2);
        }
        throw err;
      }
      if (!node) return status;
      yield* exec(node);
    }
  };

  const top = function* (text: string): Gen<number | Exit> {
    try {
      return yield* runText(text);
    } catch (err) {
      if (err instanceof Exit) return err;
      if (err instanceof Break) return status;
      throw err;
    }
  };

  // the login shell reads .profile
  if (argv[0].startsWith('-')) {
    const home = vars.get('HOME');
    if (home) {
      const fd = yield* open(`${home}/.profile`, 0);
      if (fd >= 0) {
        const text = yield* slurp(fd);
        yield* close(fd);
        const r = yield* top(text);
        if (r instanceof Exit) return r.status;
      }
    }
  }
  if (cmdString !== null) {
    const r = yield* top(cmdString);
    return r instanceof Exit ? r.status : r;
  }
  if (script !== null) {
    const r = yield* top(script);
    return r instanceof Exit ? r.status : r;
  }

  // interactive (or reading commands from a pipe or file on its standard input)
  for (;;) {
    if (interactive) {
      // MAIL: say so when the mailbox has changed since we last looked
      const mail = vars.get('MAIL');
      if (mail) {
        const st = yield* stat(mail);
        if (typeof st !== 'number' && st.size > 0) {
          if (mailTime >= 0 && st.mtime !== mailTime) yield* print('you have mail\n');
          mailTime = st.mtime;
        } else mailTime = 0;
      }
      yield* print(vars.get('PS1') ?? '$ ');
    }
    let text = '';
    let eof = false;
    for (;;) {
      const s = yield* read(0, 512);
      if (typeof s !== 'string' || s === '') {
        eof = true;
        break;
      }
      text += s;
      if (!text.endsWith('\n')) continue;
      const c = completeness(text);
      if (c === 'more') {
        if (interactive) yield* print(vars.get('PS2') ?? '> ');
        continue;
      }
      break;
    }
    if (eof && !text.trim()) return status;
    const r = yield* top(text);
    if (r instanceof Exit) return r.status;
    if (eof) return status;
  }
}

/** case's patterns: * ? [ ] against the whole word. */
export function casePattern(pat: string, w: string): boolean {
  let re = '';
  for (let i = 0; i < pat.length; i++) {
    const c = pat[i];
    if (c === '\\') {
      re += (pat[i + 1] ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      i++;
    } else if (c === '*') re += '.*';
    else if (c === '?') re += '.';
    else if (c === '[') {
      const j = pat.indexOf(']', i + 1);
      if (j < 0) re += '\\[';
      else {
        re += `[${pat.slice(i + 1, j)}]`;
        i = j;
      }
    } else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 's').test(w);
}
