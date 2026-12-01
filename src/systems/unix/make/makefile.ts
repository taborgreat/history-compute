/**
 * Reading a description file as make (S. I. Feldman, Bell Labs, 1977; in the
 * Seventh Edition and every BSD after it) read it:
 *
 *   # a comment
 *   CFLAGS = -O                       a macro: $(CFLAGS), ${CFLAGS}, or $X for a one-letter name
 *   prog: main.c table.c              a target, a colon, what it depends on
 *   <TAB>cc $(CFLAGS) -o prog main.c   the commands, each on a line starting with a tab
 *
 * A line ending in a backslash goes on to the next. Macros in a dependency
 * line are expanded as it is read; in a command, when the command runs, with
 * $@ the target and $? the dependencies newer than it. $$ is a dollar sign.
 * A macro given on the command line (make CFLAGS=-g) wins over the file's.
 *
 * Left out (named in the Then panels): suffix rules and the built-in rules
 * (.c.o), double-colon rules, include, and SCCS's s. files.
 */

export interface MakeRule {
  target: string;
  deps: string[];
  /** The command lines, as written (macros not yet expanded). */
  cmds: string[];
  /** Line of the description file the rule starts on. */
  line: number;
}

export interface Makefile {
  macros: Map<string, string>;
  rules: Map<string, MakeRule>;
  /** The first target in the file: what `make` with no arguments makes. */
  first: string | null;
  /** 'Make: line 7: syntax error' and the like. */
  errors: string[];
}

/** Expand macros in a string: $(NAME), ${NAME}, $X, $$. Undefined macros expand to nothing. */
export function expand(s: string, lookup: (name: string) => string | undefined, depth = 0): string {
  if (depth > 100) throw new Error('infinitely recursive macro?');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== '$') {
      out += c;
      continue;
    }
    const n = s[i + 1];
    if (n === undefined) break;
    if (n === '$') {
      out += '$';
      i++;
      continue;
    }
    let name: string;
    if (n === '(' || n === '{') {
      const close = n === '(' ? ')' : '}';
      const j = s.indexOf(close, i + 2);
      if (j < 0) {
        name = s.slice(i + 2).trim();
        i = s.length;
      } else {
        name = s.slice(i + 2, j).trim();
        i = j;
      }
    } else {
      name = n;
      i++;
    }
    const v = lookup(name);
    if (v !== undefined) out += expand(v, lookup, depth + 1);
  }
  return out;
}

/** Read a description file. `overrides` are the command line's macros (they win). */
export function parseMakefile(text: string, overrides: Record<string, string> = {}): Makefile {
  const macros = new Map<string, string>();
  const rules = new Map<string, MakeRule>();
  const errors: string[] = [];
  let first: string | null = null;
  const lookup = (name: string) => overrides[name] ?? macros.get(name);
  // join continued lines, remembering where each starts
  const raw = text.split('\n');
  const lines: { text: string; n: number }[] = [];
  for (let i = 0; i < raw.length; i++) {
    let l = raw[i];
    const n = i + 1;
    while (l.endsWith('\\') && i + 1 < raw.length) {
      l = l.slice(0, -1) + ' ' + raw[++i].replace(/^\s+/, '');
    }
    lines.push({ text: l, n });
  }
  let current: MakeRule[] = [];
  for (const { text: l, n } of lines) {
    if (l.startsWith('\t')) {
      // a command: for the rule (or rules) just named
      if (!current.length) {
        errors.push(`line ${n}: commands before first target`);
        continue;
      }
      const cmd = l.slice(1);
      if (cmd.trim()) for (const r of current) r.cmds.push(cmd);
      continue;
    }
    const hash = l.indexOf('#');
    const line = (hash >= 0 ? l.slice(0, hash) : l).trimEnd();
    if (!line.trim()) continue;
    const eq = line.indexOf('=');
    const colon = line.indexOf(':');
    if (eq >= 0 && (colon < 0 || eq < colon)) {
      // a macro definition
      const name = line.slice(0, eq).trim();
      if (!/^[A-Za-z0-9_.]+$/.test(name)) {
        errors.push(`line ${n}: syntax error`);
        continue;
      }
      if (!(name in overrides)) macros.set(name, line.slice(eq + 1).trim());
      current = [];
      continue;
    }
    if (colon < 0) {
      errors.push(`line ${n}: syntax error`);
      current = [];
      continue;
    }
    // a dependency line: targets : dependencies [; command]
    const semi = line.indexOf(';', colon);
    const left = expand(line.slice(0, colon), lookup);
    const right = expand(semi >= 0 ? line.slice(colon + 1, semi) : line.slice(colon + 1), lookup);
    const targets = left.split(/\s+/).filter(Boolean);
    const deps = right.split(/\s+/).filter(Boolean);
    current = [];
    for (const t of targets) {
      let r = rules.get(t);
      if (!r) {
        r = { target: t, deps: [], cmds: [], line: n };
        rules.set(t, r);
      }
      for (const d of deps) if (!r.deps.includes(d)) r.deps.push(d);
      current.push(r);
      if (first === null && !t.startsWith('.')) first = t;
    }
    if (semi >= 0) {
      const cmd = line.slice(semi + 1).trim();
      if (cmd) for (const r of current) r.cmds.push(cmd);
    }
  }
  for (const [k, v] of Object.entries(overrides)) macros.set(k, v);
  return { macros, rules, first, errors };
}

/** Shell metacharacters: a command with any of them runs through sh -c; one without is executed directly (4.3BSD dosys.c). */
export const MAKE_META = /[=|^();&<>*?[\]:$`'"\\\n{}]/;
