/**
 * The Multics file system, small: one tree of directories, every entry with
 * an access control list, and path names that walk the tree.
 *
 * As the 1965 design had it (R. C. Daley and P. G. Neumann, "A General-Purpose
 * File System for Secondary Storage", FJCC 1965; MSPM BG.0, 1966):
 *  - Directories hold entries; a directory is itself an entry in the one
 *    above it, up to the root. "A Multics file is a segment, and all segments
 *    are files": a segment is both what a program addresses in memory and
 *    what is kept in the tree.
 *  - Every entry has an access control list: who (by person and project, a
 *    part left out meaning anyone) may do what. The mode has four usage
 *    attributes, READ, EXECUTE, WRITE and APPEND. On a directory, EXECUTE is
 *    "the desire to search the directory" (look a name up in it), READ lists
 *    it, WRITE alters its existing entries (including their access lists),
 *    APPEND adds new ones.
 *  - A path name is the chain of entry names from the root. The 1965 paper
 *    wrote A:B:C; Multics in service wrote >A>B>C, and a name not starting
 *    with > is taken from your working directory; each < goes up one level.
 *
 * To reach an entry you must be able to search every directory on the way;
 * then the entry's own list decides what you may do with it.
 */

export type Kind = 'dir' | 'seg';

export interface AclEntry {
  /** 'Person.Project', either part '*' for anyone. */
  who: string;
  /** Some of 'rewa' in that order, or '' for no access (null). */
  mode: string;
}

export interface FsNode {
  /** Primary name ('user_dir_dir'). */
  name: string;
  /** Added names ('udd'). */
  added: string[];
  kind: Kind;
  parent: FsNode | null;
  acl: AclEntry[];
  /** Directory entries. */
  children: FsNode[];
  /** Segment contents, as lines of ASCII text. */
  lines: string[];
  /** Who made it, 'Person.Project'. */
  author: string;
  /** Sim time it was last written. */
  modified: number;
}

export interface Step {
  /** The directory searched, or the entry reached at the end. */
  node: FsNode;
  /** Its path. */
  path: string;
  /** What was asked of it: 'e' to search a directory, or the final operation's mode. */
  need: string;
  /** The user's mode there, and the entry that decided it. */
  have: string;
  matched: AclEntry | null;
  ok: boolean;
}

export interface Walk {
  ok: boolean;
  node: FsNode | null;
  /** The directory the last name was looked up in. */
  dir: FsNode | null;
  /** The last name in the path. */
  name: string;
  steps: Step[];
  /** Multics's words for what went wrong. */
  error: string | null;
}

export const ERR = {
  moderr: 'Incorrect access on entry.',
  dirAccess: 'Incorrect access to directory containing entry.',
  noentry: 'Entry not found.',
  notDir: 'Entry is not a directory.',
  dirSeg: 'Entry is a directory.',
  badPath: 'Bad syntax in pathname.',
  exists: 'Name duplication.',
} as const;

const ORDER = 'rewa';

/** Normalize a mode string: the letters of 'rewa' it contains, in that order; 'null' or 'n' is no access. */
export function normMode(m: string): string | null {
  const t = m.trim();
  if (t === 'null' || t === 'n') return '';
  if (!/^[rewa]+$/.test(t)) return null;
  return ORDER.split('')
    .filter((c) => t.includes(c))
    .join('');
}

function specificity(who: string): number {
  const [p, j] = who.split('.');
  return (p === '*' ? 0 : 2) + (j === '*' ? 0 : 1);
}

/** Does an ACL name match a user 'Person.Project'? */
export function aclMatches(who: string, user: string): boolean {
  const [p, j] = who.split('.');
  const [up, uj] = user.split('.');
  return (p === '*' || p === up) && (j === '*' || j === uj);
}

export function pathOf(n: FsNode): string {
  if (!n.parent) return '>';
  const parts: string[] = [];
  for (let x: FsNode | null = n; x && x.parent; x = x.parent) parts.unshift(x.name === 'user_dir_dir' ? 'udd' : x.name);
  return '>' + parts.join('>');
}

export class FileSystem {
  readonly root: FsNode;
  /** Every walk, newest last (for the Paper lens and the tree board). */
  readonly walks: { user: string; path: string; op: string; walk: Walk; t: number }[] = [];
  now: () => number = () => 0;

  constructor() {
    this.root = { name: '>', added: [], kind: 'dir', parent: null, acl: [{ who: '*.*', mode: 're' }], children: [], lines: [], author: 'Initializer.SysDaemon', modified: 0 };
  }

  /** The user's mode on an entry, and the ACL entry that decided it (the most specific match). */
  modeOf(n: FsNode, user: string): { mode: string; matched: AclEntry | null } {
    let best: AclEntry | null = null;
    for (const e of n.acl) if (aclMatches(e.who, user) && (!best || specificity(e.who) > specificity(best.who))) best = e;
    return { mode: best?.mode ?? '', matched: best };
  }

  child(dir: FsNode, name: string): FsNode | null {
    return dir.children.find((c) => c.name === name || c.added.includes(name)) ?? null;
  }

  /** Make an entry (no access checks: for setting up the tree). */
  make(dir: FsNode, name: string, kind: Kind, acl: AclEntry[], author: string, lines: string[] = [], added: string[] = []): FsNode {
    const n: FsNode = { name, added, kind, parent: dir, acl, children: [], lines, author, modified: this.now() };
    dir.children.push(n);
    return n;
  }

  /**
   * Walk a path for a user, from a working directory. `need` is the mode the
   * operation wants on the final entry ('r' to print, 'w' to write…), or '' to
   * just find it; `onDir` asks for a mode on the directory holding it instead
   * ('a' to make an entry there, 'w' to change one).
   */
  walk(user: string, wdir: FsNode, path: string, need: string, onDir = '', op = ''): Walk {
    const steps: Step[] = [];
    const fail = (error: string, dir: FsNode | null, name: string): Walk => {
      const w = { ok: false, node: null, dir, name, steps, error };
      this.record(user, path, op, w);
      return w;
    };
    let p = path.trim();
    if (!p) return fail(ERR.badPath, null, '');
    let at: FsNode;
    if (p.startsWith('>')) {
      at = this.root;
      p = p.slice(1);
    } else {
      at = wdir;
      while (p.startsWith('<')) {
        if (!at.parent) return fail(ERR.badPath, null, '');
        at = at.parent;
        p = p.slice(1);
      }
    }
    const names = p.split('>').filter((x) => x.length > 0);
    if (p && names.length !== p.split('>').length) return fail(ERR.badPath, null, '');
    if (!names.length) {
      // the path is a directory itself ('>' or '<')
      const { mode, matched } = this.modeOf(at, user);
      const ok = need.split('').every((c) => mode.includes(c));
      steps.push({ node: at, path: pathOf(at), need, have: mode, matched, ok });
      const w = { ok, node: ok ? at : null, dir: at.parent, name: at.name, steps, error: ok ? null : ERR.moderr };
      this.record(user, path, op, w);
      return w;
    }
    for (let i = 0; i < names.length; i++) {
      // search the directory: EXECUTE on it
      const { mode, matched } = this.modeOf(at, user);
      const canSearch = mode.includes('e');
      steps.push({ node: at, path: pathOf(at), need: 'e', have: mode, matched, ok: canSearch });
      if (!canSearch) return fail(ERR.dirAccess, at, names[i]);
      const next = this.child(at, names[i]);
      const last = i === names.length - 1;
      if (!next) {
        if (last && onDir) {
          // making a new entry: the directory must allow it
          const ok = onDir.split('').every((c) => mode.includes(c));
          steps.push({ node: at, path: pathOf(at), need: onDir, have: mode, matched, ok });
          const w: Walk = { ok: false, node: null, dir: at, name: names[i], steps, error: ok ? ERR.noentry : ERR.dirAccess };
          this.record(user, path, op, w);
          return w;
        }
        return fail(ERR.noentry, at, names[i]);
      }
      if (!last) {
        if (next.kind !== 'dir') return fail(ERR.notDir, at, names[i]);
        at = next;
        continue;
      }
      if (onDir) {
        const ok = onDir.split('').every((c) => mode.includes(c));
        steps.push({ node: at, path: pathOf(at), need: onDir, have: mode, matched, ok });
        if (!ok) return fail(ERR.dirAccess, at, names[i]);
      }
      const em = this.modeOf(next, user);
      const ok = need.split('').every((c) => em.mode.includes(c));
      steps.push({ node: next, path: pathOf(next), need: need || '—', have: em.mode, matched: em.matched, ok });
      const w: Walk = { ok, node: next, dir: at, name: names[i], steps, error: ok ? null : ERR.moderr };
      this.record(user, path, op, w);
      return w;
    }
    return fail(ERR.badPath, null, '');
  }

  private record(user: string, path: string, op: string, walk: Walk): void {
    this.walks.push({ user, path, op, walk, t: this.now() });
    if (this.walks.length > 400) this.walks.splice(0, this.walks.length - 300);
  }

  /** Can this user read this entry by its path, from the root? (The mission's test: the whole walk.) */
  canRead(user: string, n: FsNode): boolean {
    for (let d = n.parent; d; d = d.parent) if (!this.modeOf(d, user).mode.includes('e')) return false;
    return this.modeOf(n, user).mode.includes('r');
  }

  /** Set (or with mode '' remove access for) one ACL entry. */
  setAcl(n: FsNode, who: string, mode: string): void {
    const e = n.acl.find((x) => x.who === who);
    if (e) e.mode = mode;
    else n.acl.push({ who, mode });
  }

  deleteAcl(n: FsNode, who: string): boolean {
    const i = n.acl.findIndex((x) => x.who === who);
    if (i < 0) return false;
    n.acl.splice(i, 1);
    return true;
  }

  /** Every node, depth first. */
  all(n: FsNode = this.root, out: FsNode[] = []): FsNode[] {
    out.push(n);
    for (const c of n.children) this.all(c, out);
    return out;
  }
}
