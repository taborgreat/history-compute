/**
 * Multics's command level, small, on the time-sharing supervisor
 * (src/systems/timeshare) and the file system (fs.ts).
 *
 *   login Person Project · logout · print_wdir (pwd) · change_wdir (cwd) path
 *   list (ls) [path] · print (pr) path · create (cr) path · create_dir (cd) path
 *   delete (dl) path · edm path · set_acl (sa) path mode Person.Project
 *   list_acl (la) path · delete_acl (da) path Person.Project
 *
 * Every command walks its path through the tree, checking each directory's
 * access list on the way (fs.ts), and answers in Multics's words: "print:
 * Incorrect access on entry. >udd>Alpha>Holt>diary". The ready message
 * "r hh:mm cpu" follows each command.
 */
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { compute, exit, print, read, type JobSpec, type MachineSpec, type Program, type Session, type Supervisor } from '../../systems/timeshare';
import { fold } from './escapes';
import { ERR, type FileSystem, type FsNode, normMode, pathOf } from './fs';

/** Print, folded to the Model 33's 72 columns. */
const out = (text: string) => print(fold(text));

export interface MulticsUser {
  person: string;
  project: string;
  password: string;
  /** Who this is on the bench ('you', 'your friend'). */
  who: string;
  /** Home directory path. */
  home: string;
  on: Session | null;
}

export const userId = (u: MulticsUser) => `${u.person}.${u.project}`;

const NAMES: Record<string, string> = {
  l: 'login',
  pwd: 'print_wdir',
  cwd: 'change_wdir',
  ls: 'list',
  pr: 'print',
  cr: 'create',
  cd: 'create_dir',
  dl: 'delete',
  sa: 'set_acl',
  la: 'list_acl',
  da: 'delete_acl',
};

/** Processor time each command needs on the GE-645 (estimates), ms. */
const COST: Record<string, number> = { login: 60, logout: 30, print_wdir: 5, change_wdir: 12, list: 40, print: 20, create: 25, create_dir: 30, delete: 25, edm: 30, set_acl: 25, list_acl: 15, delete_acl: 20 };

export class Multics {
  readonly users: MulticsUser[];
  readonly logins = new Emitter<{ user: MulticsUser; s: Session; on: boolean }>();
  /** A line typed into edm's Input mode. */
  readonly inputLine = new Emitter<{ s: Session; line: string }>();
  /** A segment was written by edm. */
  readonly wrote = new Emitter<{ s: Session; node: FsNode }>();
  /** print typed a segment on a terminal. */
  readonly printing = new Emitter<{ s: Session; node: FsNode; lines: string[] }>();
  readonly aclChanged = new Emitter<{ node: FsNode; who: string; mode: string }>();
  sup!: Supervisor;

  constructor(
    readonly sim: Sim,
    readonly fs: FileSystem,
    readonly machine: MachineSpec,
    users: MulticsUser[],
  ) {
    this.users = users;
  }

  hooks() {
    return {
      messages: {
        accepted: () => null,
        ready: (s: Session) => (s.data.user && !s.data.loggingOut ? `r ${this.hhmm()} ${(s.cpu / 1e6).toFixed(3)}\n` : null),
      },
      command: (s: Session, line: string) => this.command(s, line),
    };
  }

  userOf(s: Session): MulticsUser | null {
    return (s.data.user as MulticsUser | undefined) ?? null;
  }

  wdirOf(s: Session): FsNode {
    return (s.data.wdir as FsNode | undefined) ?? this.fs.root;
  }

  // ---- the date and time ---------------------------------------------------------------------------------------
  hhmm(t: Time = this.sim.now): string {
    const h = this.sim.timeOfDay(t) ?? 0;
    const hh = Math.floor(h);
    return `${String(hh).padStart(2, '0')}:${String(Math.floor((h - hh) * 60)).padStart(2, '0')}`;
  }

  /** '10/14/69 1405.3 edt Tue' */
  stamp(t: Time = this.sim.now): string {
    const d = this.sim.dateAt(t);
    const h = this.sim.timeOfDay(t) ?? 0;
    const hh = Math.floor(h);
    const mm = ((h - hh) * 60).toFixed(1).padStart(4, '0');
    if (!d) return `${String(hh).padStart(2, '0')}${mm}`;
    const wd = new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
    const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][wd];
    return `${String(d.month).padStart(2, '0')}/${String(d.day).padStart(2, '0')}/${String(d.year % 100).padStart(2, '0')} ${String(hh).padStart(2, '0')}${mm} edt ${day}`;
  }

  private cpu(msOnTheMachine: number): Time {
    return ms(msOnTheMachine);
  }

  // ---- the command level ------------------------------------------------------------------------------------
  command(s: Session, line: string): JobSpec | null {
    const words = line.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    const name = NAMES[words[0]] ?? words[0];
    const args = words.slice(1);
    const user = this.userOf(s);
    const job = (program: Program, words = 1_500): JobSpec => ({ name, words, program });
    if (!user && name !== 'login') return job(this.say(name, ['Please login.']));
    switch (name) {
      case 'login':
        return job(this.login(s, args), 2_000);
      case 'logout':
        return job(this.logout(s));
      case 'print_wdir':
        return job(this.say(name, [pathOf(this.wdirOf(s))]));
      case 'change_wdir':
        return job(this.cwd(s, args));
      case 'list':
        return job(this.list(s, args), 2_500);
      case 'print':
        return job(this.printSeg(s, args));
      case 'create':
      case 'create_dir':
        return job(this.create(s, name, args));
      case 'delete':
        return job(this.del(s, args));
      case 'edm':
        return job(this.edm(s, args), 4_000);
      case 'set_acl':
        return job(this.setAcl(s, args));
      case 'list_acl':
        return job(this.listAcl(s, args));
      case 'delete_acl':
        return job(this.deleteAcl(s, args));
    }
    return job(this.say('', [`command_processor_: Entry not found. ${words[0]}`]));
  }

  private *say(name: string, lines: string[]): Program {
    yield compute(this.cpu(COST[name] ?? 8));
    for (const l of lines) yield out(`${l}\n`);
    yield exit();
  }

  private userId(s: Session): string {
    const u = this.userOf(s);
    return u ? userId(u) : '*.*';
  }

  private abs(s: Session, path: string): string {
    if (path.startsWith('>')) return path;
    let at = this.wdirOf(s);
    let p = path;
    while (p.startsWith('<') && at.parent) {
      at = at.parent;
      p = p.slice(1);
    }
    const base = pathOf(at);
    return p ? (base === '>' ? `>${p}` : `${base}>${p}`) : base;
  }

  private *login(s: Session, args: string[]): Program {
    const [person, project] = args;
    yield compute(this.cpu(20));
    if (this.userOf(s)) {
      yield out('login: You are already logged in.\n');
      yield exit();
      return;
    }
    yield out('Password:\n');
    const pw = ((yield read({ echo: false })) ?? '').trim();
    yield compute(this.cpu(40));
    const u = this.users.find((x) => x.person === person && (!project || x.project === project));
    if (!u || u.password !== pw) {
      yield out('password incorrect\n');
      yield exit();
      return;
    }
    if (u.on && u.on !== s) {
      yield out(`${userId(u)} is already logged in.\n`);
      yield exit();
      return;
    }
    u.on = s;
    this.sup.login(s, userId(u));
    s.data.user = u;
    s.data.wdir = this.fs.walk(userId(u), this.fs.root, u.home, '', '', 'login').node ?? this.fs.root;
    yield out(`${userId(u)} logged in ${this.stamp()}\n`);
    this.logins.emit({ user: u, s, on: true });
    yield exit();
  }

  private *logout(s: Session): Program {
    const u = this.userOf(s)!;
    yield compute(this.cpu(COST.logout));
    yield out(`${userId(u)} logged out ${this.stamp()}\n`);
    yield out(`CPU usage ${Math.max(1, Math.round((s.cpuTotal + s.cpu) / 1e6))} sec\n`);
    s.data.loggingOut = true;
    this.logins.emit({ user: u, s, on: false });
    this.sim.after(1, () => {
      u.on = null;
      this.sup.logout(s);
    });
    yield exit();
  }

  private *cwd(s: Session, args: string[]): Program {
    yield compute(this.cpu(COST.change_wdir));
    const p = args[0];
    if (!p) {
      const u = this.userOf(s)!;
      s.data.wdir = this.fs.walk(userId(u), this.fs.root, u.home, '', '', 'change_wdir').node ?? this.fs.root;
      yield exit();
      return;
    }
    const w = this.fs.walk(this.userId(s), this.wdirOf(s), p, 'e', '', 'change_wdir');
    if (!w.ok || !w.node) yield out(`change_wdir: ${w.error ?? ERR.noentry} ${this.abs(s, p)}\n`);
    else if (w.node.kind !== 'dir') yield out(`change_wdir: ${ERR.notDir} ${this.abs(s, p)}\n`);
    else s.data.wdir = w.node;
    yield exit();
  }

  private *list(s: Session, args: string[]): Program {
    yield compute(this.cpu(COST.list));
    const p = args[0] ?? '';
    const w = this.fs.walk(this.userId(s), this.wdirOf(s), p || pathOf(this.wdirOf(s)), 'r', '', 'list');
    if (!w.ok || !w.node) {
      yield out(`list: ${w.error ?? ERR.noentry} ${this.abs(s, p || pathOf(this.wdirOf(s)))}\n`);
      yield exit();
      return;
    }
    if (w.node.kind !== 'dir') {
      yield out(`list: ${ERR.notDir} ${pathOf(w.node)}\n`);
      yield exit();
      return;
    }
    const me = this.userId(s);
    const segs = w.node.children.filter((c) => c.kind === 'seg');
    const dirs = w.node.children.filter((c) => c.kind === 'dir');
    yield compute(this.cpu(3 * w.node.children.length));
    yield out(`\nSegments = ${segs.length}.\n`);
    for (const c of segs) yield out(` ${(this.fs.modeOf(c, me).mode || 'null').padEnd(5)} ${c.name}\n`);
    yield out(`\nDirectories = ${dirs.length}.\n`);
    for (const c of dirs) yield out(` ${(this.fs.modeOf(c, me).mode || 'null').padEnd(5)} ${c.name}${c.added.length ? ` (${c.added.join(', ')})` : ''}\n`);
    yield out('\n');
    yield exit();
  }

  private *printSeg(s: Session, args: string[]): Program {
    yield compute(this.cpu(COST.print));
    const p = args[0];
    if (!p) {
      yield out('print: Usage: print path\n');
      yield exit();
      return;
    }
    const w = this.fs.walk(this.userId(s), this.wdirOf(s), p, 'r', '', 'print');
    if (!w.ok || !w.node) {
      yield out(`print: ${w.error ?? ERR.noentry} ${this.abs(s, p)}\n`);
      yield exit();
      return;
    }
    if (w.node.kind === 'dir') {
      yield out(`print: ${ERR.dirSeg} ${pathOf(w.node)}\n`);
      yield exit();
      return;
    }
    const n = w.node;
    yield out(`\n${n.name}  ${this.stamp(n.modified)}\n\n`);
    this.printing.emit({ s, node: n, lines: [...n.lines] });
    for (const l of n.lines) {
      yield compute(this.cpu(1));
      yield out(`${l}\n`);
    }
    yield out('\n');
    yield exit();
  }

  private *create(s: Session, name: string, args: string[]): Program {
    yield compute(this.cpu(COST[name]));
    const p = args[0];
    if (!p) {
      yield out(`${name}: Usage: ${name} path\n`);
      yield exit();
      return;
    }
    const me = this.userId(s);
    const w = this.fs.walk(me, this.wdirOf(s), p, '', 'a', name);
    if (w.node) yield out(`${name}: ${ERR.exists} ${this.abs(s, p)}\n`);
    else if (w.error !== ERR.noentry || !w.dir) yield out(`${name}: ${w.error} ${this.abs(s, p)}\n`);
    else this.fs.make(w.dir, w.name, name === 'create' ? 'seg' : 'dir', [{ who: me, mode: name === 'create' ? 'rw' : 'rewa' }], me);
    yield exit();
  }

  private *del(s: Session, args: string[]): Program {
    yield compute(this.cpu(COST.delete));
    const p = args[0] ?? '';
    const w = this.fs.walk(this.userId(s), this.wdirOf(s), p, '', 'w', 'delete');
    if (!w.ok || !w.node || !w.dir) yield out(`delete: ${w.error ?? ERR.noentry} ${this.abs(s, p)}\n`);
    else if (w.node.kind === 'dir' && w.node.children.length) yield out(`delete: Directory is not empty. ${pathOf(w.node)}\n`);
    else w.dir.children.splice(w.dir.children.indexOf(w.node), 1);
    yield exit();
  }

  /** edm: Input mode collects lines until a line of one period; Edit mode: w writes, q quits, p prints, i inputs. */
  private *edm(s: Session, args: string[]): Program {
    yield compute(this.cpu(COST.edm));
    const p = args[0];
    if (!p) {
      yield out('edm: Usage: edm path\n');
      yield exit();
      return;
    }
    const me = this.userId(s);
    const found = this.fs.walk(me, this.wdirOf(s), p, 'r', '', 'edm');
    if (found.error === ERR.dirAccess || (found.node && !found.ok)) {
      yield out(`edm: ${found.error} ${this.abs(s, p)}\n`);
      yield exit();
      return;
    }
    const lines = found.node ? [...found.node.lines] : [];
    let mode: 'input' | 'edit' = 'edit';
    if (!found.node) {
      yield out('Segment not found.\n');
      mode = 'input';
    }
    yield out(mode === 'input' ? 'Input.\n' : 'Edit.\n');
    for (;;) {
      s.data.composing = mode === 'input';
      const raw = (yield read()) ?? '';
      yield compute(this.cpu(4));
      if (mode === 'input') {
        if (raw === '.') {
          mode = 'edit';
          s.data.composing = false;
          yield out('Edit.\n');
          continue;
        }
        lines.push(raw);
        this.inputLine.emit({ s, line: raw });
        continue;
      }
      const req = raw.trim();
      if (req === 'w') {
        yield compute(this.cpu(20));
        const w = this.fs.walk(me, this.wdirOf(s), p, 'w', found.node ? '' : 'a', 'edm (write)');
        if (w.node && w.ok) {
          w.node.lines = [...lines];
          w.node.modified = this.sim.now;
          this.wrote.emit({ s, node: w.node });
        } else if (!w.node && w.dir && w.error === ERR.noentry) {
          const n = this.fs.make(w.dir, w.name, 'seg', [{ who: me, mode: 'rw' }], me, [...lines]);
          this.wrote.emit({ s, node: n });
        } else yield out(`edm: ${w.error} ${this.abs(s, p)}\n`);
        continue;
      }
      if (req === 'q') break;
      if (req === 'i') {
        mode = 'input';
        yield out('Input.\n');
        continue;
      }
      if (req === 'p') {
        for (const l of lines) yield out(`${l}\n`);
        continue;
      }
      yield out(`edm: ${req}?\n`);
    }
    s.data.composing = false;
    yield exit();
  }

  private parseWho(who: string | undefined): string | null {
    if (!who) return null;
    const parts = who.split('.');
    if (parts.length === 1) return `${parts[0]}.*`;
    if (parts.length === 2 && parts[0] && parts[1]) return who;
    if (parts.length === 3 && parts[0] && parts[1]) return `${parts[0]}.${parts[1]}`; // the instance tag is not modelled
    return null;
  }

  private *setAcl(s: Session, args: string[]): Program {
    yield compute(this.cpu(COST.set_acl));
    const [p, m, who0] = args;
    const mode = m !== undefined ? normMode(m) : null;
    const who = this.parseWho(who0);
    if (!p || mode === null || !who) {
      yield out(!p || !m ? 'set_acl: Usage: set_acl path mode Person.Project\n' : mode === null ? `set_acl: Invalid mode specified. ${m}\n` : `set_acl: Invalid access name. ${who0 ?? ''}\n`);
      yield exit();
      return;
    }
    const w = this.fs.walk(this.userId(s), this.wdirOf(s), p, '', 'w', 'set_acl');
    if (!w.ok || !w.node) {
      yield out(`set_acl: ${w.error ?? ERR.noentry} ${this.abs(s, p)}\n`);
      yield exit();
      return;
    }
    this.fs.setAcl(w.node, who, mode);
    this.aclChanged.emit({ node: w.node, who, mode });
    yield exit();
  }

  private *listAcl(s: Session, args: string[]): Program {
    yield compute(this.cpu(COST.list_acl));
    const p = args[0] ?? '';
    const w = p ? this.fs.walk(this.userId(s), this.wdirOf(s), p, '', 'r', 'list_acl') : { ok: true, node: this.wdirOf(s), error: null as string | null };
    if (!w.ok || !w.node) {
      yield out(`list_acl: ${w.error ?? ERR.noentry} ${this.abs(s, p)}\n`);
      yield exit();
      return;
    }
    for (const e of w.node.acl) yield out(`${(e.mode || 'null').padEnd(6)} ${e.who}\n`);
    yield exit();
  }

  private *deleteAcl(s: Session, args: string[]): Program {
    yield compute(this.cpu(COST.delete_acl));
    const [p, who0] = args;
    const who = this.parseWho(who0);
    if (!p || !who) {
      yield out('delete_acl: Usage: delete_acl path Person.Project\n');
      yield exit();
      return;
    }
    const w = this.fs.walk(this.userId(s), this.wdirOf(s), p, '', 'w', 'delete_acl');
    if (!w.ok || !w.node) yield out(`delete_acl: ${w.error ?? ERR.noentry} ${this.abs(s, p)}\n`);
    else if (!this.fs.deleteAcl(w.node, who)) yield out(`delete_acl: User name not on access control list. ${who}\n`);
    else this.aclChanged.emit({ node: w.node, who, mode: '' });
    yield exit();
  }
}
