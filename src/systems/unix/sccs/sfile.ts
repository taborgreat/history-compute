/**
 * SCCS's history file, the s-file, in release 4's ASCII form (PWB/UNIX 1.0,
 * 1977; sccsfile(V)). Every line that isn't text starts with SOH (^A, octal
 * 001):
 *
 *   ^Ah20104                                 checksum of everything after this line
 *   ^As 00000/00001/00006                    lines inserted/deleted/unchanged by the delta
 *   ^Ad D 2.1 77/06/03 09:05:12 smith 3 2    type, SID, date, time, who, serial, predecessor
 *   ^Ac deleted cobol from list of languages comments
 *   ^Ae                                       (the delta table, newest first)
 *   ^Au … ^AU                                 who may make deltas (none: anyone)
 *   ^Af x text                                flags
 *   ^At … ^AT                                 descriptive text
 *   ^AI 1  text…  ^AD 3  text…  ^AE 3  …  ^AE 1      the body: every version's lines woven together
 *
 * Any version is rebuilt in one pass over the body: the deltas to apply are
 * the one asked for and its predecessors; an insertion block's lines are
 * kept if its delta is applied, a deletion block's are dropped if its delta
 * is applied; where blocks overlap the newest delta decides (setup.c and
 * rdmod.c; Rochkind 1975, "applying deltas in parallel during a single
 * pass").
 */

export const SOH = '\u0001';

export interface Delta {
  type: 'D' | 'R';
  sid: string;
  /** 'YY/MM/DD HH:MM:SS' */
  date: string;
  user: string;
  serial: number;
  pred: number;
  stats: { ins: number; del: number; unc: number };
  mrs: string[];
  comments: string[];
}

export type BodyLine = { ctl: 'I' | 'D' | 'E'; serial: number } | { text: string };

export interface SFile {
  deltas: Delta[];
  users: string[];
  flags: [string, string][];
  descr: string[];
  body: BodyLine[];
}

const pad5 = (n: number) => String(n).padStart(5, '0');

/** The 16-bit sum of every byte after the first line. */
export function checksum(rest: string): number {
  let h = 0;
  for (let i = 0; i < rest.length; i++) h = (h + rest.charCodeAt(i)) & 0xffff;
  return h;
}

/** The s-file's text, checksum and all. */
export function writeSFile(s: SFile): string {
  let rest = '';
  const ctl = (c: string, text = '') => (rest += `${SOH}${c}${text}\n`);
  for (const d of s.deltas) {
    ctl('s', ` ${pad5(d.stats.ins)}/${pad5(d.stats.del)}/${pad5(d.stats.unc)}`);
    ctl('d', ` ${d.type} ${d.sid} ${d.date} ${d.user} ${d.serial} ${d.pred}`);
    for (const m of d.mrs) ctl('m', ` ${m}`);
    for (const c of d.comments) ctl('c', ` ${c}`);
    ctl('e');
  }
  ctl('u');
  for (const u of s.users) rest += `${u}\n`;
  ctl('U');
  for (const [f, v] of s.flags) ctl('f', v ? ` ${f} ${v}` : ` ${f}`);
  ctl('t');
  for (const l of s.descr) rest += `${l}\n`;
  ctl('T');
  for (const b of s.body) {
    if ('ctl' in b) ctl(b.ctl, ` ${b.serial}`);
    else rest += `${b.text}\n`;
  }
  return `${SOH}h${pad5(checksum(rest))}\n${rest}`;
}

export class SccsFormatError extends Error {}

/** Parse an s-file (checking its checksum: a stored 00000 is not checked, as PWB 1.0 did). */
export function parseSFile(text: string): SFile {
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const h = /^\u0001h(\d{5})$/.exec(lines[0] ?? '');
  // sinit(): a first line that isn't the checksum is a format error at line 1 (fmterr)
  if (!h) throw new SccsFormatError('format error at line 1 (co4)');
  const stored = Number(h[1]);
  const rest = text.slice(lines[0].length + 1);
  if (stored && checksum(rest) !== stored) throw new SccsFormatError('corrupted file (co6)');
  const s: SFile = { deltas: [], users: [], flags: [], descr: [], body: [] };
  let i = 1;
  const isCtl = (l: string, c: string) => l.startsWith(SOH + c);
  // the delta table
  while (i < lines.length && isCtl(lines[i], 's')) {
    const st = /^\u0001s (\d+)\/(\d+)\/(\d+)$/.exec(lines[i++]);
    if (!st) throw new SccsFormatError(`format error at line ${i} (co4)`);
    const dl = /^\u0001d ([DR]) (\S+) (\S+ \S+) (\S+) (\d+) (\d+)$/.exec(lines[i++] ?? '');
    if (!dl) throw new SccsFormatError(`format error at line ${i} (co4)`);
    const d: Delta = { type: dl[1] as 'D' | 'R', sid: dl[2], date: dl[3], user: dl[4], serial: Number(dl[5]), pred: Number(dl[6]), stats: { ins: Number(st[1]), del: Number(st[2]), unc: Number(st[3]) }, mrs: [], comments: [] };
    while (i < lines.length && !isCtl(lines[i], 'e')) {
      const l = lines[i++];
      if (isCtl(l, 'c')) d.comments.push(l.slice(3));
      else if (isCtl(l, 'm')) d.mrs.push(l.slice(3));
    }
    i++;
    s.deltas.push(d);
  }
  if (isCtl(lines[i] ?? '', 'u')) {
    i++;
    while (i < lines.length && !isCtl(lines[i], 'U')) s.users.push(lines[i++]);
    i++;
  }
  while (i < lines.length && isCtl(lines[i], 'f')) {
    const m = /^\u0001f (\S)(?: (.*))?$/.exec(lines[i++]);
    if (m) s.flags.push([m[1], m[2] ?? '']);
  }
  if (isCtl(lines[i] ?? '', 't')) {
    i++;
    while (i < lines.length && !isCtl(lines[i], 'T')) s.descr.push(lines[i++]);
    i++;
  }
  for (; i < lines.length; i++) {
    const l = lines[i];
    const m = /^\u0001([IDE]) (\d+)$/.exec(l);
    if (m) s.body.push({ ctl: m[1] as 'I' | 'D' | 'E', serial: Number(m[2]) });
    else s.body.push({ text: l });
  }
  return s;
}

/** The deltas that make up a version: it and every predecessor back to the first. */
export function applied(s: SFile, serial: number): Set<number> {
  const set = new Set<number>();
  for (let n = serial; n > 0; ) {
    set.add(n);
    n = s.deltas.find((d) => d.serial === n)?.pred ?? 0;
  }
  return set;
}

/**
 * Rebuild a version in one pass over the body. Returns its lines and, for
 * each, where it is in the body (delta needs that to weave the next change in).
 */
export function rebuild(s: SFile, serial: number): { lines: string[]; at: number[] } {
  const apply = applied(s, serial);
  // the queue of open blocks, newest delta first: each says keep (yes), drop (no), or has no say (null)
  const q: { serial: number; keep: boolean | null }[] = [];
  const lines: string[] = [];
  const at: number[] = [];
  s.body.forEach((b, idx) => {
    if ('ctl' in b) {
      if (b.ctl === 'E') {
        const k = q.findIndex((e) => e.serial === b.serial);
        if (k >= 0) q.splice(k, 1);
        return;
      }
      const on = apply.has(b.serial);
      const keep = b.ctl === 'I' ? on : on ? false : null;
      q.push({ serial: b.serial, keep });
      q.sort((x, y) => y.serial - x.serial);
      return;
    }
    const decider = q.find((e) => e.keep !== null);
    if (decider?.keep) {
      lines.push(b.text);
      at.push(idx);
    }
  });
  return { lines, at };
}

/**
 * The delta a SID names (getser()): '1.2' or '1.2.1.1' exactly; a release
 * alone ('1') its newest delta on the trunk; none, the newest trunk delta of
 * the highest release.
 */
export function serialOf(s: SFile, sid?: string): Delta | null {
  const trunk = s.deltas.filter((d) => d.type === 'D' && d.sid.split('.').length === 2);
  if (!sid) {
    const top = Math.max(...trunk.map((d) => Number(d.sid.split('.')[0])));
    return trunk.find((d) => Number(d.sid.split('.')[0]) === top) ?? null;
  }
  if (!sid.includes('.')) return trunk.find((d) => d.sid.split('.')[0] === sid) ?? null;
  return s.deltas.find((d) => d.sid === sid) ?? null;
}

/**
 * The SID the next delta after `from` will have, as get -e's newsid() chose
 * it: the next level on the trunk (a new release's first, if asked); but if
 * that SID is taken, or a higher release exists, a branch: 1.2 with 1.3 made
 * already becomes 1.2.1.1 (the next free branch number), and a branch delta's
 * successor is the next in its branch, or a new branch if that is taken.
 */
export function nextSid(s: SFile, from: Delta, release?: number): string {
  const has = (sid: string) => s.deltas.some((d) => d.sid === sid);
  const highest = Math.max(...s.deltas.map((d) => Number(d.sid.split('.')[0])));
  const p = from.sid.split('.').map(Number);
  let branch: number[];
  if (p.length === 2) {
    const next = release !== undefined && release > p[0] ? `${release}.1` : `${p[0]}.${p[1] + 1}`;
    const rel = Number(next.split('.')[0]);
    if (!has(next) && !(highest > rel)) return next;
    branch = [p[0], p[1], 1, 1];
  } else {
    const next = `${p[0]}.${p[1]}.${p[2]}.${p[3] + 1}`;
    if (!has(next)) return next;
    branch = [p[0], p[1], p[2] + 1, 1];
  }
  while (has(branch.join('.'))) branch[2]++;
  return branch.join('.');
}

/** The longest-common-subsequence line diff: for each old line, kept or deleted; new lines inserted after old line k. */
export function diffLines(a: string[], b: string[]): { keep: boolean[]; inserts: Map<number, string[]> } {
  const n = a.length;
  const m = b.length;
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const keep = new Array<boolean>(n).fill(false);
  const inserts = new Map<number, string[]>();
  let i = 0;
  let j = 0;
  let lastOld = 0;
  const ins = (after: number, line: string) => {
    const l = inserts.get(after) ?? [];
    l.push(line);
    inserts.set(after, l);
  };
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      keep[i] = true;
      lastOld = i + 1;
      i++;
      j++;
    } else if (L[i + 1][j] >= L[i][j + 1]) {
      i++;
      lastOld = i;
    } else {
      ins(lastOld, b[j]);
      j++;
    }
  }
  while (j < m) ins(n, b[j++]);
  return { keep, inserts };
}

/**
 * Weave a new version into the body as delta `serial`: deleted lines of
 * the old version wrapped in ^AD serial … ^AE serial, new ones in ^AI serial
 * … ^AE serial after the line they follow. Returns the counts.
 */
export function weave(s: SFile, base: number, serial: number, newLines: string[]): { ins: number; del: number; unc: number } {
  const old = rebuild(s, base);
  const { keep, inserts } = diffLines(old.lines, newLines);
  // work from the end of the body so earlier positions stay right
  type Edit = { pos: number; before: BodyLine[]; after: BodyLine[] };
  const edits: Edit[] = [];
  let del = 0;
  let k = 0;
  while (k < old.lines.length) {
    if (keep[k]) {
      k++;
      continue;
    }
    let e = k;
    while (e + 1 < old.lines.length && !keep[e + 1]) e++;
    del += e - k + 1;
    edits.push({ pos: old.at[k], before: [{ ctl: 'D', serial }], after: [] });
    edits.push({ pos: old.at[e], before: [], after: [{ ctl: 'E', serial }] });
    k = e + 1;
  }
  let ins = 0;
  for (const [after, ls] of inserts) {
    ins += ls.length;
    const block: BodyLine[] = [{ ctl: 'I', serial }, ...ls.map((text) => ({ text })), { ctl: 'E', serial }];
    if (after === 0) {
      // before the version's first line (or at the end of the first insertion if the version is empty)
      const pos = old.at.length ? old.at[0] : s.body.length - 1;
      edits.push({ pos, before: block, after: [] });
    } else edits.push({ pos: old.at[after - 1], before: [], after: block });
  }
  // apply: for each body position, what goes before it and after it
  const before = new Map<number, BodyLine[]>();
  const afterM = new Map<number, BodyLine[]>();
  for (const ed of edits) {
    if (ed.before.length) before.set(ed.pos, [...(before.get(ed.pos) ?? []), ...ed.before]);
    if (ed.after.length) afterM.set(ed.pos, [...(afterM.get(ed.pos) ?? []), ...ed.after]);
  }
  const body: BodyLine[] = [];
  s.body.forEach((b, idx) => {
    body.push(...(before.get(idx) ?? []));
    body.push(b);
    // a deletion's end goes before an insertion that follows the same line
    const after = afterM.get(idx) ?? [];
    body.push(...after.filter((x) => 'ctl' in x && x.ctl === 'E' && !after.some((y) => 'ctl' in y && y.ctl === 'I' && after.indexOf(y) < after.indexOf(x))), ...after.filter((x) => !('ctl' in x && x.ctl === 'E' && !after.some((y) => 'ctl' in y && y.ctl === 'I' && after.indexOf(y) < after.indexOf(x)))));
  });
  s.body = body;
  return { ins, del, unc: old.lines.length - del };
}

/** A new s-file with its first delta, 1.1, holding these lines (admin -i). */
export function newSFile(lines: string[], user: string, date: string): SFile {
  return {
    deltas: [{ type: 'D', sid: '1.1', date, user, serial: 1, pred: 0, stats: { ins: lines.length, del: 0, unc: 0 }, mrs: [], comments: [] }],
    users: [],
    flags: [],
    descr: [],
    body: [{ ctl: 'I', serial: 1 }, ...lines.map((text) => ({ text })), { ctl: 'E', serial: 1 }],
  };
}

/** Which delta each body line belongs to (for colouring the body): the serial of the innermost block it sits in. */
export function bodyOwners(s: SFile): (number | null)[] {
  const open: number[] = [];
  return s.body.map((b) => {
    if ('ctl' in b) {
      if (b.ctl === 'E') {
        const k = open.lastIndexOf(b.serial);
        if (k >= 0) open.splice(k, 1);
        return b.serial;
      }
      open.push(b.serial);
      return b.serial;
    }
    return open.length ? Math.max(...open) : null;
  });
}

/** One step of rebuilding a version (the Paper lens): a body line, the open blocks after it, and whether a text line is kept. */
export interface RebuildStep {
  /** Index in the body. */
  at: number;
  /** '^AI 2', '^AD 3', '^AE 3', or the text line. */
  line: string;
  ctl: 'I' | 'D' | 'E' | null;
  /** The open blocks, newest delta first: '3 D: no say · 1 I: keep'. */
  queue: string;
  /** For a text line: kept (true) or dropped (false). */
  kept: boolean | null;
}

/** Rebuild a version step by step, as get's single pass does (rdmod.c): what each body line does. */
export function rebuildTrace(s: SFile, serial: number): { steps: RebuildStep[]; applied: number[] } {
  const apply = applied(s, serial);
  const q: { serial: number; ctl: 'I' | 'D'; keep: boolean | null }[] = [];
  const steps: RebuildStep[] = [];
  const show = () => q.map((e) => `${e.serial} ${e.ctl}: ${e.keep === null ? 'no say' : e.keep ? 'keep' : 'drop'}`).join(' · ') || 'none';
  s.body.forEach((b, at) => {
    if ('ctl' in b) {
      if (b.ctl === 'E') {
        const k = q.findIndex((e) => e.serial === b.serial);
        if (k >= 0) q.splice(k, 1);
      } else {
        const on = apply.has(b.serial);
        q.push({ serial: b.serial, ctl: b.ctl, keep: b.ctl === 'I' ? on : on ? false : null });
        q.sort((x, y) => y.serial - x.serial);
      }
      steps.push({ at, line: `^A${b.ctl} ${b.serial}`, ctl: b.ctl, queue: show(), kept: null });
      return;
    }
    const decider = q.find((e) => e.keep !== null);
    steps.push({ at, line: b.text, ctl: null, queue: show(), kept: !!decider?.keep });
  });
  return { steps, applied: [...apply].sort((a, b) => b - a) };
}
