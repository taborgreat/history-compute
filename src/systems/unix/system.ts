/**
 * A whole Unix machine, ready to boot: the kernel on its machine, its disks
 * and buffer cache, a file tree laid out as the edition laid it out (/bin,
 * /etc with passwd, ttys, motd and utmp, /dev with the terminals, the users'
 * home directories, /usr/spool/mail in V7, /usr/lib/crontab), the
 * programs, and init.
 *
 *   const unix = new UnixSystem(sim, {
 *     hostname: 'research', edition: 'v6',
 *     users: [{ name: 'ken', uid: 6, password: 'bt' }, { name: 'dmr', uid: 7 }],
 *     lines: 4,
 *   });
 *   unix.attach(0, model33.port, { upperOnly: true });   // tty0 is the Model 33
 *   unix.boot();                                         // init starts a getty on every line
 */
import type { Sim } from '../../core/sim';
import type { TerminalPort } from '../terminal/line';
import { nativeAout } from './aout';
import { placements, PROGRAMS } from './bin';
import { ttysText, type TtysLine } from './bin/init';
import { unixTimeOf } from './clock';
import { ccPackage } from './c/cc';
import { sccsPackage } from './sccs/cmds';
import { BufferCache, Disk } from './disk';
import { edition as editionOf, type Edition, type EditionId } from './editions';
import { DiskFs } from './fs';
import { Kernel } from './kernel';
import { crypt, passwdLine } from './libc';
import type { UnixMachineSpec } from './machines';
import type { Proc } from './proc';
import type { NativeProgram } from './program';
import { IFCHR } from './stat';
import { installDevices, installSyscalls, MAJOR_CONSOLE, MAJOR_LINES, MAJOR_MEM, MAJOR_TTY } from './syscalls';
import type { Tty } from './tty';

export interface UnixUser {
  name: string;
  uid: number;
  gid?: number;
  /** The password as typed ('' or missing: none). */
  password?: string;
  /** Home directory (default /usr/NAME). */
  home?: string;
  shell?: string;
  /** Files to put in the home directory: name → contents. */
  files?: Record<string, string>;
}

/** A package of programs another station brings (cc, SCCS, Z's make and lpr): defined in the kernel and placed in the tree. */
export interface UnixPackage {
  programs: NativeProgram[];
  placements: { path: string; program: string; mode?: number }[];
  /** Anything else to set up (a loader, directories, files). */
  install?(sys: UnixSystem): void;
}

export interface UnixSystemOptions {
  hostname: string;
  edition: EditionId | Edition;
  /** The machine (default: the edition's). */
  machine?: UnixMachineSpec;
  users?: UnixUser[];
  /** Terminal lines /dev/tty0… (default 4), and which of them /etc/ttys leaves off. */
  lines?: number;
  disabled?: number[];
  /** root's password ('' or missing: none). */
  rootPassword?: string;
  /** Enable a getty on the console too (default false: the console is the operator's). */
  consoleLogin?: boolean;
  motd?: string;
  crontab?: string;
  /** Extra files: path → contents (or with a mode and owner). */
  files?: Record<string, string | { data: string; mode?: number; uid?: number; gid?: number }>;
  packages?: UnixPackage[];
  /** Boot at once (default true). */
  boot?: boolean;
}

/** The users every system has. */
const SYSTEM_USERS: UnixUser[] = [
  { name: 'root', uid: 0, gid: 0, home: '/' },
  { name: 'daemon', uid: 1, gid: 1, home: '/' },
  { name: 'bin', uid: 3, gid: 3, home: '/bin' },
];

export class UnixSystem {
  readonly edition: Edition;
  readonly machine: UnixMachineSpec;
  readonly kernel: Kernel;
  readonly fs: DiskFs;
  readonly rootDisk: Disk;
  readonly swapDisk: Disk;
  readonly cache: BufferCache;
  readonly users: UnixUser[];
  readonly lineCount: number;
  private booted: Proc | null = null;

  constructor(
    readonly sim: Sim,
    readonly opts: UnixSystemOptions,
  ) {
    const e = typeof opts.edition === 'string' ? editionOf(opts.edition) : opts.edition;
    this.edition = e;
    this.machine = opts.machine ?? e.machine;
    const m = this.machine;
    this.cache = new BufferCache(e.nbuf);
    this.rootDisk = new Disk(sim, m.rootDisk);
    this.swapDisk = m.swapDisk === m.rootDisk ? this.rootDisk : new Disk(sim, m.swapDisk);
    // swap space: the top of the swap drive (V1: the top of the fixed-head disk; V6 here: an RK05 of its own)
    const swapBlocks = this.swapDisk === this.rootDisk ? Math.min(600, Math.floor(m.rootDisk.blocks / 3)) : m.swapDisk.blocks;
    const swapBlock = this.swapDisk.spec.blocks - swapBlocks;
    const clock = () => unixTimeOf(sim, e.tz);
    this.fs = new DiskFs({ id: m.rootDisk.id, disk: this.rootDisk, cache: this.cache, clock, reserveEnd: this.swapDisk === this.rootDisk ? swapBlocks : 0, pribio: e.pri.PRIBIO });
    this.kernel = new Kernel(sim, { hostname: opts.hostname, edition: e, machine: m, root: this.fs, swapDisk: this.swapDisk, swapBlock, cache: this.cache });
    installSyscalls(this.kernel);
    installDevices(this.kernel);
    for (const p of PROGRAMS) this.kernel.defineProgram(p);
    this.users = [...SYSTEM_USERS, ...(opts.users ?? [])];
    this.lineCount = opts.lines ?? 4;
    this.populate();
    // cc from the Third Edition on (the First had B and the assembler)
    if (e.hasCc) this.install(ccPackage());
    // SCCS came to Unix with PWB/UNIX (1977)
    if (e.hasSccs) this.install(sccsPackage());
    for (const pkg of opts.packages ?? []) this.install(pkg);
    if (opts.boot !== false) this.boot();
  }

  /** The name of terminal line i ('tty0'; 'tty00' in V7). */
  lineName(i: number): string {
    return this.edition.line(i);
  }

  /** Plug a terminal into line i (or a named line, 'console'). A Model 33 is `upperOnly`. */
  attach(line: number | string, port: TerminalPort, opts: { upperOnly?: boolean } = {}): Tty {
    const name = typeof line === 'number' ? this.lineName(line) : line;
    return this.kernel.attachTerminal(name, port, opts);
  }

  tty(line: number | string): Tty {
    return this.kernel.ttyFor(typeof line === 'number' ? this.lineName(line) : line);
  }

  user(name: string): UnixUser | undefined {
    return this.users.find((u) => u.name === name);
  }

  home(u: UnixUser): string {
    return u.home ?? `/usr/${u.name}`;
  }

  /** Start init (process 1): cron, and a getty on every enabled line. */
  boot(): Proc {
    if (this.booted) return this.booted;
    this.booted = this.kernel.spawn('/etc/init', ['/etc/init'], { uid: 0 });
    return this.booted;
  }

  /** Add a package's programs, and run its set-up. */
  install(pkg: UnixPackage): void {
    for (const p of pkg.programs) this.kernel.defineProgram(p);
    for (const pl of pkg.placements) {
      const prog = pkg.programs.find((p) => p.name === pl.program) ?? this.kernel.programs.get(pl.program);
      if (!prog) continue;
      this.putProgram(pl.path, prog, pl.mode ?? 0o755);
    }
    pkg.install?.(this);
  }

  private putProgram(path: string, p: NativeProgram, mode: number): void {
    const half = this.edition.id === 'v1';
    const sz = (n: number | undefined) => Math.round((n ?? 0) * (half ? 0.5 : 1));
    this.fs.mkdir(path.split('/').slice(0, -1).join('/') || '/', { mode: 0o755, uid: 3, gid: 3 });
    this.fs.writeFile(path, nativeAout(p.name, { text: sz(p.text), data: sz(p.data), bss: sz(p.bss) }), { mode, uid: mode & 0o4000 ? 0 : 3, gid: 3, mtime: this.fs.clock() - 60 * 86400 });
  }

  private populate(): void {
    const e = this.edition;
    const fs = this.fs;
    const old = fs.clock() - 60 * 86400;
    for (const d of ['/bin', '/etc', '/dev', '/lib', '/usr', '/usr/bin', '/usr/lib', '/usr/adm', '/usr/spool']) fs.mkdir(d, { mode: 0o755, uid: 3, gid: 3 });
    fs.mkdir('/tmp', { mode: 0o777 });
    if (e.mail === 'v7') fs.mkdir('/usr/spool/mail', { mode: 0o777 });
    // the password file
    const pw = this.users.map((u) =>
      passwdLine(
        { name: u.name, password: (u.uid === 0 ? this.opts.rootPassword : u.password) ? crypt((u.uid === 0 ? this.opts.rootPassword : u.password) ?? '', u.name.slice(0, 2).padEnd(2, 'x')) : '', uid: u.uid, gid: u.gid ?? 1, gecos: '', dir: this.home(u), shell: u.shell ?? '' },
        e.passwdFormat,
      ),
    );
    fs.writeFile('/etc/passwd', pw.join('\n') + '\n', { mode: 0o644, mtime: old });
    // the terminal lines
    const lines: TtysLine[] = [];
    if (this.opts.consoleLogin) lines.push({ enabled: true, line: e.console, arg: e.passwdFormat === 'v7' ? '4' : '-' });
    for (let i = 0; i < this.lineCount; i++) lines.push({ enabled: !(this.opts.disabled ?? []).includes(i), line: this.lineName(i), arg: e.passwdFormat === 'v7' ? '0' : '0' });
    fs.writeFile('/etc/ttys', ttysText(lines, e), { mode: 0o644, mtime: old });
    fs.writeFile(e.utmp, '\0'.repeat((e.who === 'v7' ? 20 : 16) * (this.lineCount + 2)), { mode: 0o644 });
    if (this.opts.motd !== undefined) fs.writeFile('/etc/motd', this.opts.motd, { mode: 0o644, mtime: old });
    if (e.cron !== 'none') fs.writeFile('/usr/lib/crontab', this.opts.crontab ?? '', { mode: 0o644, mtime: old });
    // the devices
    fs.mknod(`/dev/${e.console}`, IFCHR | 0o622, { major: MAJOR_CONSOLE, minor: 0 });
    for (let i = 0; i < this.lineCount; i++) fs.mknod(`/dev/${this.lineName(i)}`, IFCHR | 0o622, { major: MAJOR_LINES, minor: i });
    if (e.console !== 'tty') fs.mknod('/dev/tty', IFCHR | 0o666, { major: MAJOR_TTY, minor: 0 });
    fs.mknod('/dev/null', IFCHR | 0o666, { major: MAJOR_MEM, minor: 2 });
    fs.mknod('/dev/mem', IFCHR | 0o640, { major: MAJOR_MEM, minor: 0 });
    fs.mknod('/dev/kmem', IFCHR | 0o640, { major: MAJOR_MEM, minor: 1 });
    // the programs
    for (const pl of placements(e)) {
      const prog = this.kernel.programs.get(pl.program);
      if (prog) this.putProgram(pl.path, prog, pl.mode);
    }
    // the users' directories
    for (const u of this.users) {
      if (u.uid < 4) continue;
      const home = this.home(u);
      fs.mkdir(home, { mode: 0o755, uid: u.uid, gid: u.gid ?? 1 });
      if (e.shell === 'bourne' && !u.files?.['.profile']) fs.writeFile(`${home}/.profile`, `MAIL=${e.mailbox(u.name, home)}\n`, { mode: 0o644, uid: u.uid, gid: u.gid ?? 1, mtime: old });
      for (const [name, data] of Object.entries(u.files ?? {})) fs.writeFile(`${home}/${name}`, data, { mode: 0o644, uid: u.uid, gid: u.gid ?? 1 });
    }
    for (const [path, f] of Object.entries(this.opts.files ?? {})) {
      const spec = typeof f === 'string' ? { data: f } : f;
      fs.mkdir(path.split('/').slice(0, -1).join('/') || '/', {});
      fs.writeFile(path, spec.data, { mode: spec.mode ?? 0o644, uid: spec.uid ?? 0, gid: spec.gid ?? 1 });
    }
  }

  dispose(): void {
    this.kernel.dispose();
    this.rootDisk.dispose();
    if (this.swapDisk !== this.rootDisk) this.swapDisk.dispose();
  }
}
