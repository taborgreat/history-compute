/**
 * CTSS's command level, on the time-sharing supervisor (src/systems/timeshare):
 * the accounts and their file directories, and the commands a user types.
 *
 * v1, the 1961 system (Corbató, Daggett and Daley 1962; the 1963 Programmer's
 * Guide's sample session for the message forms):
 *   LOGIN probno progno · LOGOUT · LISTF · PRINTF name1 name2 · INPUT (numbered
 *   lines; an empty line ends them) · FILE name1 name2 · LOAD name · START
 *   "WAIT," when a command is taken, "READY." when it is done.
 *
 * v2, CTSS in service, 1965 (the 1966 Programmer's Guide, revised to 1969):
 *   LOGIN probno name (then PASSWORD) · LOGOUT · LISTF · PRINT name1 name2 ·
 *   EDL name1 name2 (Input mode, an empty line for Edit mode, FILE) ·
 *   LOADGO name · MAIL name1 name2 probno progno · DELETE name1 name2
 *   "W hhmm.m" when a command is taken, "R ttt.ttt+sss.sss" (execution time
 *   and swap time, seconds) when it is done; "'NAME' NOT FOUND." for no such
 *   command.
 *
 * Every command is a program the supervisor loads and schedules like any
 * other (it says so in both guides), with a size and a processor cost.
 */
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { compute, exit, print, read, type JobSpec, type MachineSpec, type Program, type Session, type Supervisor } from '../../systems/timeshare';
import { toBcd } from '../../codes/ibm-bcd';
import { programNamed, type UserProgram } from './programs';

export type CtssVersion = 'v1' | 'v2';

export interface CtssFile {
  name1: string;
  name2: string;
  /** Lines of BCD text, or for a program file the program's own name. */
  lines: string[];
  /** 'MM/DD/YY' it was last written. */
  date: string;
  time: string;
  /** For a BSS (program) file: the program it holds. */
  program?: string;
}

export interface CtssAccount {
  probn: string;
  progn: string;
  /** Surname, as typed at LOGIN (v2). */
  name: string;
  password: string;
  files: CtssFile[];
  /** Who it is on the bench ('you', 'your colleague', 'GREEN'). */
  who: string;
  /** Logged in on a session now. */
  on: Session | null;
  lastLogout: string | null;
  /** v1: lines collected by INPUT, waiting for FILE. */
  input: string[];
  /** v1: the program LOAD set up, waiting for START. */
  loaded: UserProgram | null;
}

export interface MailEvent {
  from: CtssAccount;
  to: CtssAccount;
  file: string;
  lines: string[];
  t: Time;
}

export interface CtssOptions {
  version: CtssVersion;
  machine: MachineSpec;
  accounts: CtssAccount[];
}

/** Command program sizes (words) and costs (ms of 7094 time), estimates. */
const SIZE: Record<string, number> = { LOGIN: 1_000, LOGOUT: 800, LISTF: 1_600, PRINT: 1_200, PRINTF: 1_200, EDL: 3_000, INPUT: 1_000, FILE: 800, MAIL: 1_800, DELETE: 600, LOAD: 2_000, NOTFOUND: 200 };

/** R line numbers: seconds with three decimals and no leading zero ('.016', '6.783'). */
export function rSeconds(t: Time): string {
  return (t / 1e6).toFixed(3).replace(/^0\./, '.');
}

export class Ctss {
  readonly version: CtssVersion;
  readonly machine: MachineSpec;
  readonly accounts: CtssAccount[];
  /** A message went into someone's MAIL BOX (v2). */
  readonly mailed = new Emitter<MailEvent>();
  /** A file was written (FILE in EDL or INPUT mode). */
  readonly filed = new Emitter<{ account: CtssAccount; file: CtssFile; t: Time }>();
  /** Someone logged in or out. */
  readonly logins = new Emitter<{ account: CtssAccount; s: Session; on: boolean; mail: boolean }>();
  /** A command started on a session (its name and arguments). */
  readonly commands = new Emitter<{ s: Session; name: string; args: string[] }>();
  /** Body lines printed by PRINT/PRINTF, for following a message to the far end. */
  readonly printing = new Emitter<{ s: Session; file: CtssFile; lines: string[] }>();
  sup!: Supervisor;
  private readonly units = new Map<Session, string>();

  constructor(
    readonly sim: Sim,
    opts: CtssOptions,
  ) {
    this.version = opts.version;
    this.machine = opts.machine;
    this.accounts = opts.accounts;
  }

  /** The supervisor's message hooks and command level, for its options. */
  hooks() {
    return {
      messages: {
        accepted: () => (this.version === 'v1' ? 'WAIT,\n' : `W ${this.clock()}\n`),
        ready: (s: Session) => {
          if (s.data.loggingOut) return null;
          return this.version === 'v1' ? 'READY.\n' : `R ${rSeconds(s.cpu)}+${rSeconds(s.swap)}\n`;
        },
      },
      command: (s: Session, line: string) => this.command(s, line),
    };
  }

  /** Give a session its console's unit id ('800201'), printed at LOGIN (v2). */
  setUnit(s: Session, unit: string): void {
    this.units.set(s, unit);
  }

  accountOf(s: Session): CtssAccount | null {
    return this.accounts.find((a) => a.on === s) ?? null;
  }

  account(probn: string, progn: string): CtssAccount | null {
    return this.accounts.find((a) => a.probn === probn && a.progn === progn) ?? null;
  }

  file(a: CtssAccount, n1: string, n2: string): CtssFile | null {
    return a.files.find((f) => f.name1 === n1 && f.name2 === n2) ?? null;
  }

  // ---- dates and times as CTSS printed them --------------------------------------------------------------

  /** 'hhmm.m': the time of day, to a tenth of a minute. */
  clock(t: Time = this.sim.now): string {
    const h = this.sim.timeOfDay(t) ?? 0;
    const hh = Math.floor(h);
    const mm = (h - hh) * 60;
    return `${String(hh).padStart(2, '0')}${mm.toFixed(1).padStart(4, '0')}`;
  }

  /** 'MM/DD/YY' (v1: 'M/DD', as the 1963 guide printed it). */
  date(t: Time = this.sim.now): string {
    const d = this.sim.dateAt(t);
    if (!d) return '';
    if (this.version === 'v1') return `${d.month}/${String(d.day).padStart(2, '0')}`;
    return `${String(d.month).padStart(2, '0')}/${String(d.day).padStart(2, '0')}/${String(d.year % 100).padStart(2, '0')}`;
  }

  /** The cost of a command on this machine, from its 7094 time. */
  cpu(ms7094: number): Time {
    return ms(ms7094) * (this.machine.cycle / 2);
  }

  // ---- the command level ------------------------------------------------------------------------------

  command(s: Session, line: string): JobSpec | null {
    const words = line.trim().toUpperCase().split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    // a command name or argument is its last six characters (both guides)
    const [name, ...args] = words.map((w) => (w.length > 6 ? w.slice(-6) : w));
    const acct = this.accountOf(s);
    this.commands.emit({ s, name, args });
    if (!acct && name !== 'LOGIN') return this.job('LOGIN', s, this.needLogin());
    switch (name) {
      case 'LOGIN':
        return this.job('LOGIN', s, this.login(s, args));
      case 'LOGOUT':
        return this.job('LOGOUT', s, this.logout(s));
      case 'LISTF':
        return this.job('LISTF', s, this.listf(acct!));
      case 'PRINTF':
        if (this.version === 'v1') return this.job('PRINTF', s, this.printFile(s, acct!, args));
        break;
      case 'PRINT':
        if (this.version === 'v2') return this.job('PRINT', s, this.printFile(s, acct!, args));
        break;
      case 'EDL':
        if (this.version === 'v2') return this.job('EDL', s, this.edl(s, acct!, args));
        break;
      case 'INPUT':
        if (this.version === 'v1') return this.job('INPUT', s, this.input(s, acct!));
        break;
      case 'FILE':
        if (this.version === 'v1') return this.job('FILE', s, this.fileInput(acct!, args));
        break;
      case 'LOADGO':
        if (this.version === 'v2') return this.loadgo(s, acct!, args);
        break;
      case 'LOAD':
        if (this.version === 'v1') return this.job('LOAD', s, this.load(acct!, args));
        break;
      case 'START':
        if (this.version === 'v1') return this.start(s, acct!);
        break;
      case 'MAIL':
        if (this.version === 'v2') return this.job('MAIL', s, this.mail(acct!, args));
        break;
      case 'DELETE':
        if (this.version === 'v2') return this.job('DELETE', s, this.del(acct!, args));
        break;
    }
    return this.job('NOTFOUND', s, this.notFound(name));
  }

  private job(name: string, _s: Session, program: Program): JobSpec {
    return { name, words: SIZE[name] ?? 1_000, program };
  }

  private *needLogin(): Program {
    yield compute(this.cpu(5));
    yield print(this.version === 'v1' ? 'LOGIN FIRST.\n' : 'LOGIN FIRST.\n');
    yield exit();
  }

  private *notFound(name: string): Program {
    yield compute(this.cpu(10));
    yield print(`${name} NOT FOUND.\n`);
    yield exit();
  }

  // ---- LOGIN and LOGOUT ---------------------------------------------------------------------------------

  private *login(s: Session, args: string[]): Program {
    const sup = this.sup;
    if (this.accountOf(s)) {
      yield print('ALREADY LOGGED IN\n');
      yield exit();
      return;
    }
    let acct: CtssAccount | null = null;
    if (this.version === 'v1') {
      // login probno progno: no password in 1961–63
      const [probn, progn] = args;
      acct = probn && progn ? this.account(probn, progn) : null;
      yield compute(this.cpu(40));
      if (!acct) {
        yield print(`${probn ?? ''} ${progn ?? ''} NOT FOUND.\n`);
        yield exit();
        return;
      }
    } else {
      const [probn, name] = args;
      yield compute(this.cpu(20));
      yield print('PASSWORD\n');
      const pw = ((yield read({ echo: false })) ?? '').trim().toUpperCase();
      yield compute(this.cpu(30));
      acct = this.accounts.find((a) => a.probn === probn && a.name === name) ?? null;
      if (!acct) {
        yield print(`${probn ?? ''} ${name ?? ''} NOT FOUND IN DIRECTORY\n`);
        yield exit();
        return;
      }
      if (acct.password !== pw) {
        yield print('PASSWORD NOT FOUND IN DIRECTORY\n');
        acct = null;
        yield exit();
        return;
      }
    }
    if (acct.on && acct.on !== s) {
      yield print('ALREADY LOGGED IN ELSEWHERE\n');
      yield exit();
      return;
    }
    acct.on = s;
    sup.login(s, `${acct.probn} ${acct.progn}`);
    const mail = !!this.file(acct, 'MAIL', 'BOX');
    if (this.version === 'v1') {
      yield print(`${acct.probn} ${acct.progn} LOGGED IN ${this.date()} ${this.clock()}\n`);
    } else {
      if (mail) yield print('YOU HAVE MAIL BOX\n');
      yield print(`${acct.probn} ${acct.progn} LOGGED IN ${this.date()} ${this.clock()} FROM ${this.units.get(s) ?? '800200'}\n`);
      if (acct.lastLogout) yield print(`LAST LOGOUT WAS ${acct.lastLogout}\n`);
    }
    this.logins.emit({ account: acct, s, on: true, mail });
    yield exit();
  }

  private *logout(s: Session): Program {
    const acct = this.accountOf(s)!;
    yield compute(this.cpu(30));
    const used = (s.cpuTotal + s.swapTotal) / 6e7;
    const when = `${this.date()} ${this.clock()}`;
    if (this.version === 'v1') {
      yield print(`${acct.probn} ${acct.progn} LOGGED OUT ${when}\n`);
      yield print(`TOTAL TIME USED= ${used.toFixed(1).padStart(4, '0')} MIN.\n`);
    } else {
      yield print(`${acct.probn} ${acct.progn} LOGGED OUT ${when} FROM ${this.units.get(s) ?? '800200'}\n`);
      yield print(`TOTAL TIME USED = ${used.toFixed(1).padStart(4, '0')} MIN.\n`);
      s.data.loggingOut = true; // no ready message after a logout (the 1969 sample has none)
    }
    acct.lastLogout = `${when} FROM ${this.units.get(s) ?? '800200'}`;
    this.logins.emit({ account: acct, s, on: false, mail: false });
    const sup = this.sup;
    // the session is logged out once this command ends
    const h = this.sim.after(1, () => {
      acct.on = null;
      acct.input = [];
      acct.loaded = null;
      sup.logout(s);
    });
    void h;
    yield exit();
  }

  // ---- files --------------------------------------------------------------------------------------------

  private *listf(acct: CtssAccount): Program {
    const files = [...acct.files];
    yield compute(this.cpu(60 + 10 * files.length));
    const records = (f: CtssFile) => Math.max(1, Math.ceil(f.lines.join('\n').length / 2592)) + (f.program ? Math.ceil((programNamed(f.program)?.words ?? 1000) / 432) : 0);
    const total = files.reduce((a, f) => a + records(f), 0);
    if (this.version === 'v1') {
      yield print(`      ${files.length} FILES ${total} TRACKS USED\n`);
      yield print('DATE      NAME   MODE NO. TRACKS\n');
      for (const f of files) yield print(`${f.date.padEnd(9)} ${f.name1.padEnd(6)} ${f.name2.padEnd(6)} P ${String(records(f)).padStart(5)}\n`);
    } else {
      yield print(`${String(files.length).padStart(5)} FILES${String(total).padStart(6)} RECORDS\n`);
      yield print(' NAME1  NAME2 MODE NREC   USED\n');
      for (const f of files) yield print(`${f.name1.padStart(6)} ${f.name2.padStart(6)}  000 ${String(records(f)).padStart(4)} ${f.date}\n`);
    }
    yield exit();
  }

  private *printFile(s: Session, acct: CtssAccount, args: string[]): Program {
    const [n1, n2] = args;
    yield compute(this.cpu(20));
    const f = n1 && n2 ? this.file(acct, n1, n2) : null;
    if (!f || f.program) {
      yield print(`${n1 ?? ''} ${n2 ?? ''} NOT FOUND.\n`);
      yield exit();
      return;
    }
    if (this.version === 'v2') yield print(`${f.name1}  ${f.name2}  ${f.date.slice(0, 5)} ${f.time}\n\n`);
    this.printing.emit({ s, file: f, lines: [...f.lines] });
    for (const l of f.lines) {
      yield compute(this.cpu(2));
      yield print(`${l}\n`);
    }
    yield exit();
  }

  private *del(acct: CtssAccount, args: string[]): Program {
    const [n1, n2] = args;
    yield compute(this.cpu(20));
    const f = n1 && n2 ? this.file(acct, n1, n2) : null;
    if (!f) yield print(`${n1 ?? ''} ${n2 ?? ''} NOT FOUND.\n`);
    else acct.files.splice(acct.files.indexOf(f), 1);
    yield exit();
  }

  private write(acct: CtssAccount, n1: string, n2: string, lines: string[]): CtssFile {
    let f = this.file(acct, n1, n2);
    if (!f) {
      f = { name1: n1, name2: n2, lines: [], date: this.date(), time: this.clock() };
      acct.files.unshift(f);
    }
    f.lines = lines;
    f.date = this.date();
    f.time = this.clock();
    this.filed.emit({ account: acct, file: f, t: this.sim.now });
    return f;
  }

  /** EDL (v2): Input mode collects lines; an empty line goes to Edit mode, where FILE writes the file. */
  private *edl(s: Session, acct: CtssAccount, args: string[]): Program {
    const [n1, n2] = args;
    yield compute(this.cpu(30));
    if (!n1 || !n2) {
      yield print('EDL NAME1 NAME2\n');
      yield exit();
      return;
    }
    const old = this.file(acct, n1, n2);
    const lines = old ? [...old.lines] : [];
    let mode: 'input' | 'edit' = 'edit';
    if (!old) {
      yield print(`FILE ${n1} ${n2} NOT FOUND.\n`);
      mode = 'input';
    }
    yield print(mode === 'input' ? 'INPUT\n' : 'EDIT\n');
    for (;;) {
      // the message desk follows what is typed in Input mode
      s.data.composing = mode === 'input';
      const raw = (yield read()) ?? '';
      yield compute(this.cpu(8));
      if (mode === 'input') {
        if (!raw.trim()) {
          mode = 'edit';
          s.data.composing = false;
          yield print('EDIT\n');
          continue;
        }
        lines.push(toBcd(raw));
        continue;
      }
      const [req, ...rest] = raw.trim().toUpperCase().split(/\s+/);
      if (req === 'FILE') {
        const a = rest[0] ?? n1;
        const b = rest[1] ?? n2;
        yield compute(this.cpu(40));
        this.write(acct, a, b, lines);
        break;
      }
      if (req === 'QUIT' || req === 'Q') break;
      if (req === 'INPUT' || req === 'I') {
        mode = 'input';
        yield print('INPUT\n');
        continue;
      }
      if (req === 'PRINT' || req === 'P') {
        for (const l of lines) yield print(`${l}\n`);
        continue;
      }
      yield print(`${req ?? ''} ?\n`);
    }
    s.data.composing = false;
    yield exit();
  }

  /** INPUT (v1): numbered lines, collected for FILE; an empty line ends them. */
  private *input(s: Session, acct: CtssAccount): Program {
    yield compute(this.cpu(10));
    let n = 10 * (acct.input.length + 1);
    for (;;) {
      yield print(String(n).padStart(5, '0') + ' ');
      s.data.composing = true;
      const raw = (yield read()) ?? '';
      yield compute(this.cpu(6));
      if (!raw.trim()) break;
      acct.input.push(toBcd(raw));
      n += 10;
    }
    s.data.composing = false;
    yield exit();
  }

  /** FILE name1 name2 (v1): the numbered input lines become a file on the user's private tape. */
  private *fileInput(acct: CtssAccount, args: string[]): Program {
    const [n1, n2] = args;
    yield compute(this.cpu(40));
    if (!n1 || !n2 || !acct.input.length) {
      yield print(!acct.input.length ? 'NO INPUT LINES.\n' : 'FILE NAME1 NAME2\n');
      yield exit();
      return;
    }
    this.write(acct, n1, n2, [...acct.input]);
    acct.input = [];
    yield exit();
  }

  // ---- running programs ---------------------------------------------------------------------------------

  /** The user's program in their files (NAME BSS). */
  private userProgram(acct: CtssAccount, name: string | undefined): UserProgram | null {
    if (!name) return null;
    const f = acct.files.find((x) => x.name1 === name && x.name2 === 'BSS' && x.program);
    return f ? (programNamed(f.program!) ?? null) : null;
  }

  /** LOADGO name (v2): load NAME BSS and the library, and start it. */
  private loadgo(s: Session, acct: CtssAccount, args: string[]): JobSpec {
    const p = this.userProgram(acct, args[0]);
    if (!p) return this.job('NOTFOUND', s, this.missing(args[0]));
    const m = this.machine;
    const self = this;
    const program = (function* (): Program {
      yield compute(self.cpu(150), 'loading');
      yield print('EXECUTION.\n');
      yield* p.run(m);
      yield print('EXIT CALLED. PM MAY BE TAKEN.\n');
      yield exit({ dormant: true });
    })();
    return { name: p.name, words: p.words, program };
  }

  private *missing(name: string | undefined): Program {
    yield compute(this.cpu(20));
    yield print(`${name ?? ''} BSS NOT FOUND.\n`);
    yield exit();
  }

  /** LOAD name (v1): load NAME BSS into the user's core image, for START. */
  private *load(acct: CtssAccount, args: string[]): Program {
    const p = this.userProgram(acct, args[0]);
    yield compute(this.cpu(150), 'loading');
    if (!p) {
      yield print(`${args[0] ?? ''} BSS NOT FOUND.\n`);
      yield exit();
      return;
    }
    acct.loaded = p;
    yield exit({ dormant: true });
  }

  /** START (v1): run the program LOAD set up. */
  private start(s: Session, acct: CtssAccount): JobSpec {
    const p = acct.loaded;
    if (!p) return this.job('NOTFOUND', s, this.nothingLoaded());
    const m = this.machine;
    const program = (function* (): Program {
      yield* p.run(m);
      yield exit({ dormant: true });
    })();
    return { name: p.name, words: p.words, program };
  }

  private *nothingLoaded(): Program {
    yield compute(this.cpu(5));
    yield print('NO PROGRAM LOADED.\n');
    yield exit();
  }

  // ---- MAIL (v2, from August 1965) ----------------------------------------------------------------------

  /** MAIL name1 name2 probn progn: append the file to the addressee's MAIL BOX, prefaced FROM probn progn date time. */
  private *mail(acct: CtssAccount, args: string[]): Program {
    const [n1, n2, probn, progn] = args;
    yield compute(this.cpu(40));
    if (!n1) {
      yield print('MAIL NAME1 NAME2 PROBN PROGN\n');
      yield exit();
      return;
    }
    const f = n2 ? this.file(acct, n1, n2) : null;
    if (!f || f.program) {
      yield print(`${n1} ${n2 ?? ''} NOT FOUND.\n`);
      yield exit();
      return;
    }
    const to = probn && progn ? this.account(probn, progn) : null;
    if (!to) {
      yield print(`${probn ?? ''} ${progn ?? ''} NOT FOUND.\n`);
      yield exit();
      return;
    }
    yield compute(this.cpu(80));
    const header = `FROM ${acct.probn} ${acct.progn} ${this.date()} ${this.clock()}`;
    const box = this.file(to, 'MAIL', 'BOX');
    const lines = [...(box?.lines ?? []), header, ...f.lines];
    const written = this.write(to, 'MAIL', 'BOX', lines);
    void written;
    this.mailed.emit({ from: acct, to, file: `${f.name1} ${f.name2}`, lines: [...f.lines], t: this.sim.now });
    yield exit();
  }
}
