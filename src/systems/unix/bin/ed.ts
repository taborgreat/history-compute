/**
 * ed, the line editor (V1–V7; Thompson's). It prints almost nothing: the
 * number of characters when it reads or writes a file, the lines you ask
 * for, and "?" for anything wrong (V7 adds "?name" for a file it can't read
 * and refuses the first q or e after an unwritten change). On a ten
 * character a second Model 33, terseness was speed.
 *
 *   addresses: n  .  $  'x  /re/  ?re?  +n  -n  (and sums), a,b  a;b  ,
 *   (.)a (.)i (.,.)c (.,.)d   text until a line holding only '.'
 *   (.,.)p (.,.)l (.,.)n   ($)=   (.)kx   (.,.)m a  (.,.)t a  (.,.+1)j
 *   (.,.)s/re/new/[g][p]   (& the match, \1–\9 the \( \) groups)
 *   (1,$)g/re/cmds   (1,$)v/re/cmds
 *   e file  f file  r file  (1,$)w file  q  Q (V7)  !cmd
 * Regular expressions: . * [ ] ^ $ \( \) and \ to quote, as ed had them.
 */
import { compute, LineReader, print, readFile, writeFile } from '../libc';
import { sys, type Exec, type Gen, type Program } from '../program';
import { STARTUP } from './cmds';

class EdError extends Error {
  constructor(readonly text = '') {
    super(text);
  }
}

/** An ed regular expression as a JavaScript one. */
export function edRegex(re: string, global = false): RegExp {
  let out = '';
  for (let i = 0; i < re.length; i++) {
    const c = re[i];
    if (c === '\\') {
      const d = re[i + 1];
      i++;
      if (d === '(') out += '(';
      else if (d === ')') out += ')';
      else if (d !== undefined && /[1-9]/.test(d)) out += `\\${d}`;
      else out += (d ?? '').replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
      continue;
    }
    if (c === '*' && (i === 0 || (re[i - 1] === '(' && re[i - 2] === '\\') || (i === 1 && re[0] === '^'))) {
      out += '\\*';
      continue;
    }
    if (c === '[') {
      const j = re.indexOf(']', i + (re[i + 1] === '^' ? 2 : 1) + 1);
      if (j < 0) throw new EdError();
      out += '[' + re.slice(i + 1, j).replace(/\\/g, '\\\\') + ']';
      i = j;
      continue;
    }
    if ('+?{}|()'.includes(c)) {
      out += `\\${c}`;
      continue;
    }
    if (c === '$' && i !== re.length - 1) {
      out += '\\$';
      continue;
    }
    if (c === '^' && i !== 0) {
      out += '\\^';
      continue;
    }
    out += c;
  }
  try {
    return new RegExp(out, global ? 'g' : '');
  } catch {
    throw new EdError();
  }
}

export function* ed(x: Exec): Program {
  const e = x.edition;
  yield* compute(STARTUP + 1500);
  let lines: string[] = [];
  let dot = 0;
  let file = '';
  let changed = false;
  let lastRe: RegExp | null = null;
  let lastSub: { re: RegExp; rep: string; g: boolean } | null = null;
  let warned = false;
  const marks = new Map<string, string>();
  const input = new LineReader(0);
  const $ = () => lines.length;

  const err = (name = '') => new EdError(e.ed.namedErrors ? name : '');

  const readIn = function* (name: string, after: number): Gen<number> {
    const s = yield* readFile(name);
    if (typeof s !== 'string') throw err(name);
    yield* compute(s.length * 4);
    const ls = s.split('\n');
    if (ls[ls.length - 1] === '') ls.pop();
    lines.splice(after, 0, ...ls);
    dot = after + ls.length;
    yield* print(`${s.length}\n`);
    return s.length;
  };

  // ---- addresses --------------------------------------------------------------------------------------------
  let cmd = '';
  let p = 0;
  const skipBlanks = () => {
    while (cmd[p] === ' ') p++;
  };
  const delimited = (delim: string): string => {
    let s = '';
    p++;
    while (p < cmd.length && cmd[p] !== delim) {
      if (cmd[p] === '\\' && cmd[p + 1] === delim) {
        s += delim;
        p += 2;
        continue;
      }
      if (cmd[p] === '\\') {
        s += cmd.slice(p, p + 2);
        p += 2;
        continue;
      }
      s += cmd[p++];
    }
    if (cmd[p] === delim) p++;
    return s;
  };
  const search = (re: RegExp, forward: boolean): number => {
    const n = $();
    for (let k = 1; k <= n; k++) {
      const ln = forward ? ((dot + k - 1) % n) + 1 : ((dot - k - 1 + n * 2) % n) + 1;
      if (re.test(lines[ln - 1])) return ln;
    }
    throw err();
  };
  /** One address with its + and - parts, or null if there is none here. */
  const address = (): number | null => {
    skipBlanks();
    let a: number | null = null;
    const c = cmd[p];
    if (c === '.') {
      a = dot;
      p++;
    } else if (c === '$') {
      a = $();
      p++;
    } else if (c !== undefined && /[0-9]/.test(c)) {
      let n = '';
      while (/[0-9]/.test(cmd[p] ?? '')) n += cmd[p++];
      a = Number(n);
    } else if (c === "'") {
      const m = marks.get(cmd[p + 1]);
      p += 2;
      if (m === undefined) throw err();
      const k = lines.indexOf(m);
      if (k < 0) throw err();
      a = k + 1;
    } else if (c === '/' || c === '?') {
      const re = delimited(c);
      if (re) lastRe = edRegex(re);
      if (!lastRe) throw err();
      a = search(lastRe, c === '/');
    }
    for (;;) {
      skipBlanks();
      const d = cmd[p];
      if (d !== '+' && d !== '-' && d !== '^') break;
      p++;
      let n = '';
      while (/[0-9]/.test(cmd[p] ?? '')) n += cmd[p++];
      const k = n ? Number(n) : 1;
      a = (a ?? dot) + (d === '+' ? k : -k);
    }
    return a;
  };
  /** The command's addresses: none, one or two. */
  const range = (): { a1: number | null; a2: number | null; count: number } => {
    let a1: number | null = null;
    let a2 = address();
    let count = a2 === null ? 0 : 1;
    skipBlanks();
    if (cmd[p] === ',' || cmd[p] === ';') {
      const sep = cmd[p++];
      if (a2 === null) a2 = sep === ',' ? 1 : dot;
      if (sep === ';') dot = a2;
      a1 = a2;
      const b = address();
      a2 = b === null ? $() : b;
      if (b === null && sep === ',') {
        // ',' alone means 1,$
      }
      count = 2;
    }
    if (count === 1) a1 = a2;
    return { a1, a2, count };
  };
  const check = (a: number | null, lo = 1): number => {
    if (a === null || a < lo || a > $()) throw err();
    return a;
  };

  const text = function* (): Gen<string[]> {
    const out: string[] = [];
    for (;;) {
      const l = yield* input.line();
      if (l === null || l === '.') return out;
      out.push(l);
    }
  };

  const substitute = (a1: number, a2: number): void => {
    let re: RegExp | null;
    let rep: string;
    let g = false;
    let printIt = false;
    const delim = cmd[p];
    if (delim === undefined || delim === '\n' || delim === ' ') {
      if (!lastSub) throw err();
      re = lastSub.re;
      rep = lastSub.rep;
      g = lastSub.g;
    } else {
      const r = delimited(delim);
      p--;
      rep = delimited(delim);
      re = r ? edRegex(r) : lastRe;
      if (!re) throw err();
      lastRe = re;
      while (p < cmd.length) {
        const f = cmd[p++];
        if (f === 'g') g = true;
        else if (f === 'p') printIt = true;
        else if (f !== ' ') throw err();
      }
      lastSub = { re, rep, g };
    }
    let any = false;
    const gre = new RegExp(re.source, g ? 'g' : '');
    for (let ln = a1; ln <= a2; ln++) {
      const old = lines[ln - 1];
      if (!re.test(old)) continue;
      const nu = old.replace(gre, (m: string, ...groups: unknown[]) => {
        let r = '';
        for (let i = 0; i < rep.length; i++) {
          const c = rep[i];
          if (c === '\\' && i + 1 < rep.length) {
            const d = rep[++i];
            if (/[1-9]/.test(d)) r += String(groups[Number(d) - 1] ?? '');
            else r += d;
          } else if (c === '&') r += m;
          else r += c;
        }
        return r;
      });
      lines[ln - 1] = nu;
      dot = ln;
      any = true;
      changed = true;
    }
    if (!any) throw err();
    if (printIt) pending.push(lines[dot - 1]);
  };

  const pending: string[] = [];

  const run = function* (c: string, inGlobal = false): Gen<'quit' | void> {
    cmd = c;
    p = 0;
    const { a1, a2, count } = range();
    skipBlanks();
    const op = cmd[p++] ?? '';
    yield* compute(600);
    switch (op) {
      case '': {
        // just an address (or nothing): print that line (the next one by default)
        const a = count ? check(a2) : check(dot + 1);
        dot = a;
        pending.push(lines[a - 1]);
        return;
      }
      case 'a':
      case 'i': {
        let at = count ? a2! : dot;
        if (at < 0 || at > $() || (op === 'i' && count && at < 1)) throw err();
        if (op === 'i' && at > 0) at--;
        const t = yield* text();
        lines.splice(at, 0, ...t);
        dot = at + t.length;
        if (t.length) changed = true;
        return;
      }
      case 'c': {
        const from = check(count ? a1 : dot);
        const to = check(count ? a2 : dot);
        const t = yield* text();
        lines.splice(from - 1, to - from + 1, ...t);
        dot = from - 1 + t.length;
        changed = true;
        return;
      }
      case 'd': {
        const from = check(count ? a1 : dot);
        const to = check(count ? a2 : dot);
        if (from > to) throw err();
        lines.splice(from - 1, to - from + 1);
        dot = Math.min(from, $());
        changed = true;
        return;
      }
      case 'p':
      case 'l':
      case 'n': {
        const from = check(count ? a1 : dot);
        const to = check(count ? a2 : dot);
        if (from > to) throw err();
        yield* compute((to - from + 1) * 60);
        for (let k = from; k <= to; k++) {
          const l = lines[k - 1];
          pending.push(op === 'n' ? `${k}\t${l}` : op === 'l' ? l.replace(/\t/g, '\\t').replace(/[\b]/g, '\\b') : l);
        }
        dot = to;
        return;
      }
      case '=':
        pending.push(String(count ? a2 : $()));
        return;
      case 'k': {
        const ch = cmd[p];
        if (!ch || !/[a-z]/.test(ch)) throw err();
        marks.set(ch, lines[check(count ? a2 : dot) - 1]);
        return;
      }
      case 'm':
      case 't': {
        const from = check(count ? a1 : dot);
        const to = check(count ? a2 : dot);
        const dest = address();
        if (dest === null || dest < 0 || dest > $()) throw err();
        const block = lines.slice(from - 1, to);
        if (op === 'm') {
          if (dest >= from - 1 && dest <= to) throw err();
          lines.splice(from - 1, block.length);
          const at = dest > to ? dest - block.length : dest;
          lines.splice(at, 0, ...block);
          dot = at + block.length;
        } else {
          lines.splice(dest, 0, ...block);
          dot = dest + block.length;
        }
        changed = true;
        return;
      }
      case 'j': {
        const from = check(count ? a1 : dot);
        const to = count === 2 ? check(a2) : Math.min($(), from + 1);
        if (to > from) {
          lines.splice(from - 1, to - from + 1, lines.slice(from - 1, to).join(''));
          changed = true;
        }
        dot = from;
        return;
      }
      case 's': {
        const from = check(count ? a1 : dot);
        const to = check(count ? a2 : dot);
        yield* compute((to - from + 1) * 120);
        substitute(from, to);
        return;
      }
      case 'g':
      case 'v': {
        if (inGlobal) throw err();
        const from = count ? check(a1) : 1;
        const to = count ? check(a2) : $();
        const delim = cmd[p];
        if (!delim) throw err();
        const r = delimited(delim);
        const re = r ? edRegex(r) : lastRe;
        if (!re) throw err();
        lastRe = re;
        const rest = cmd.slice(p) || 'p';
        const marked = lines.slice(from - 1, to).filter((l) => re.test(l) === (op === 'g'));
        yield* compute((to - from + 1) * 80);
        for (const m of marked) {
          const k = lines.indexOf(m);
          if (k < 0) continue;
          dot = k + 1;
          for (const sub of rest.split('\\\n')) yield* run(sub, true);
        }
        return;
      }
      case 'e':
      case 'E': {
        if (op === 'e' && e.ed.quitCheck && changed && !warned) {
          warned = true;
          throw err();
        }
        const name = cmd.slice(p).trim() || file;
        if (!name) throw err();
        file = name;
        lines = [];
        dot = 0;
        changed = false;
        yield* readIn(name, 0);
        return;
      }
      case 'f': {
        const name = cmd.slice(p).trim();
        if (name) file = name;
        pending.push(file);
        return;
      }
      case 'r': {
        const name = cmd.slice(p).trim() || file;
        if (!name) throw err();
        if (!file) file = name;
        yield* readIn(name, count ? a2! : $());
        changed = true;
        return;
      }
      case 'w': {
        const name = cmd.slice(p).trim() || file;
        if (!name) throw err();
        if (!file) file = name;
        const from = count ? check(a1, 0) : 1;
        const to = count ? check(a2, 0) : $();
        const data = $() ? lines.slice(from - 1, to).join('\n') + '\n' : '';
        yield* compute(data.length * 4);
        if ((yield* writeFile(name, data, 0o666)) < 0) throw err(name);
        pending.push(String(data.length));
        changed = false;
        return;
      }
      case 'q':
      case 'Q':
        if (op === 'q' && e.ed.quitCheck && changed && !warned) {
          warned = true;
          throw err();
        }
        return 'quit';
      case '!': {
        // a shell command, then '!' when it's done
        const line = cmd.slice(p);
        const pid = (yield sys.fork(function* (): Program {
          yield sys.exec('/bin/sh', ['sh', '-c', line]);
          return 1;
        })) as number;
        if (pid > 0) {
          for (;;) {
            const r = (yield sys.wait()) as { pid: number } | number;
            if (typeof r === 'number' || r.pid === pid) break;
          }
        }
        pending.push('!');
        return;
      }
      default:
        throw err();
    }
  };

  const name = x.argv.slice(1).find((a) => a !== '-');
  if (name) {
    file = name;
    try {
      yield* readIn(name, 0);
      changed = false;
    } catch (ex) {
      if (!(ex instanceof EdError)) throw ex;
      yield* print(`?${ex.text}\n`);
    }
  }
  for (;;) {
    const c = yield* input.line();
    if (c === null) return 0;
    try {
      const r = yield* run(c);
      if (pending.length) yield* print(pending.join('\n') + '\n');
      pending.length = 0;
      if (r === 'quit') return 0;
      // a change since the warning makes the next q a question again
      if (!/^\s*[qQ]/.test(c)) warned = false;
    } catch (ex) {
      if (!(ex instanceof EdError)) throw ex;
      if (pending.length) yield* print(pending.join('\n') + '\n');
      pending.length = 0;
      yield* print(`?${ex.text}\n`);
    }
  }
}
