/**
 * The editions of Research Unix (and the later systems that grew from it),
 * as the kernel, the shells and the commands here need to know them: what
 * each one printed, where it kept things, which programs it had, and how its
 * scheduler and swapper worked. Everything is from the editions' own manuals
 * and sources (TUHS; the Research-Vn trees of the unix-history-repo); where
 * the exact text of an edition was not found, the nearest edition's is used
 * and named here and in the Then panels.
 */
import type { CalendarDate } from '../../core/calendar';
import { PDP11_20, PDP11_45, PDP11_45_1975, PDP11_70, VAX_11_780, type UnixMachineSpec } from './machines';

export type EditionId = 'v1' | 'v3' | 'v4' | 'v6' | 'v7' | 'pwb' | '4.3bsd';

/** Kernel sleep priorities (lower is more urgent; at or above PZERO a signal can break the sleep). */
export interface Priorities {
  PSWP: number;
  PINOD: number;
  PRIBIO: number;
  PZERO: number;
  PPIPE: number;
  PWAIT: number;
  PSLEP: number;
  PUSER: number;
  TTIPRI: number;
  TTOPRI: number;
  /** The nice value everyone starts at (0 in V6, 20 in V7). */
  NZERO: number;
}

/** V6 param.h and tty.h: PSWP -100, PINOD -90, PRIBIO -50, PPIPE 1, PWAIT 40, PSLEP 90, PUSER 100; TTIPRI 10, TTOPRI 20. */
export const PRI_V6: Priorities = { PSWP: -100, PINOD: -90, PRIBIO: -50, PZERO: 0, PPIPE: 1, PWAIT: 40, PSLEP: 90, PUSER: 100, TTIPRI: 10, TTOPRI: 20, NZERO: 0 };
/** V7 param.h: PSWP 0, PINOD 10, PRIBIO 20, PZERO 25, PPIPE 26, PWAIT 30, PSLEP 40, PUSER 50, NZERO 20; TTIPRI 28, TTOPRI 29. */
export const PRI_V7: Priorities = { PSWP: 0, PINOD: 10, PRIBIO: 20, PZERO: 25, PPIPE: 26, PWAIT: 30, PSLEP: 40, PUSER: 50, TTIPRI: 28, TTOPRI: 29, NZERO: 20 };
/** 4.3BSD h/param.h: PUSER 50, NZERO 0. */
export const PRI_BSD: Priorities = { PSWP: 0, PINOD: 10, PRIBIO: 20, PZERO: 25, PPIPE: 26, PWAIT: 30, PSLEP: 40, PUSER: 50, TTIPRI: 28, TTOPRI: 29, NZERO: 0 };

export interface Edition {
  id: EditionId;
  /** 'First Edition' */
  name: string;
  year: number;
  /** A working day for the bench's calendar. */
  calendar: CalendarDate;
  machine: UnixMachineSpec;
  /** Which shell /bin/sh is. */
  shell: 'thompson' | 'bourne';
  /** Pipes: none (V1), the Third Edition's '>filter>' notation, or '|' (and '^') from the Fourth. */
  pipes: 'none' | 'filter' | 'bar';
  prompt: string;
  rootPrompt: string;
  /** The interrupt (DEL), quit (ALT MODE to V4, then FS) and end-of-file (EOT) characters; erase and kill. */
  chars: { intr: number; quit: number; eof: number; erase: string; kill: string };
  /** The console's special file: /dev/tty in V1, tty8 from V3, /dev/console in V7. */
  console: string;
  /** A terminal line's name: tty0… to V6, tty00… in V7. */
  line(i: number): string;
  utmp: string;
  passwdFormat: 'v1' | 'v6' | 'v7';
  /** Login's words. */
  login: { prompt: string; again: string; password: string; incorrect: string; mail: string; noDir: string; noShell: string };
  /** Where a user's unread mail is kept. */
  mailbox(user: string, home: string): string;
  mail: 'v4' | 'v6' | 'v7';
  write: { banner(me: string, tty: string): string; end: string; notOn: (u: string) => string; denied: string };
  mesg: 'toggle' | 'was' | 'is';
  ed: { quitCheck: boolean; namedErrors: boolean };
  ps: 'none' | 'v3' | 'v4' | 'v6' | 'v7';
  who: 'v1' | 'v4' | 'v7';
  date: 'v1' | 'v4' | 'v7';
  cron: 'none' | 'v6' | 'v7';
  /** Where ps lives (V3 kept it in /usr/adm). */
  psPath: string;
  hasCc: boolean;
  hasTest: boolean;
  /** V3–V6's /bin/if. */
  hasIf: boolean;
  /** PWB/UNIX's SCCS commands. */
  hasSccs: boolean;
  /**
   * Whose SCCS words (default 'pwb', PWB/UNIX 1.0's). 'sysv': System III's,
   * the line 4.3BSD's SCCS came from: get -e also says "new delta 1.3".
   */
  sccs?: 'pwb' | 'sysv';
  /** The shell's change-directory command. */
  cd: 'chdir' | 'cd';
  /** Bytes a pipe holds before its writer waits (V3 504, V4 on 4096). */
  pipeSize: number;
  nproc: number;
  nofile: number;
  /** Buffers in the cache (NBUF). */
  nbuf: number;
  /** Which scheduler (sched.ts). */
  sched: 'v1' | 'v6' | 'v7' | 'bsd';
  pri: Priorities;
  /** The tty driver folds output to capitals in upper-case mode (V4 on; earlier editions only mapped input). */
  lcaseOutput: boolean;
  /** Time zone, for date and ctime. */
  tz: { std: string; dst: string; west: number };
}

const lineV6 = (i: number) => `tty${i}`;
const lineV7 = (i: number) => `tty0${i}`;
const homeBox = (_u: string, home: string) => `${home}/mailbox`;

const LOGIN_V4 = { prompt: '\n\rlogin: ', again: 'Name: ', password: 'Password: ', incorrect: 'Login incorrect.\n', mail: 'You have mail.\n', noDir: 'No directory\n', noShell: 'No shell\n' };
const WRITE_V4 = {
  banner: (me: string) => `\nMessage from ${me}...\n`,
  end: 'EOT\n',
  notOn: (u: string) => `${u} not logged in.\n`,
  denied: 'Permission denied.\n',
};

const BASE = {
  rootPrompt: '# ',
  chars: { intr: 0x7f, quit: 0x7d, eof: 0x04, erase: '#', kill: '@' },
  tz: { std: 'EST', dst: 'EDT', west: 5 },
};

export const EDITIONS: Record<EditionId, Edition> = {
  v1: {
    ...BASE,
    id: 'v1',
    name: 'First Edition',
    year: 1971,
    calendar: { year: 1971, month: 11, day: 3 },
    machine: PDP11_20,
    shell: 'thompson',
    pipes: 'none',
    prompt: '@ ',
    console: 'tty',
    line: lineV6,
    utmp: '/tmp/utmp',
    passwdFormat: 'v1',
    // the 1971 wording of the password prompt and failure was not found: the June 1972 login's is used
    login: { prompt: 'login: ', again: 'Name: ', password: 'Password: ', incorrect: 'Login incorrect\n', mail: 'You have mail\n', noDir: 'No directory\n', noShell: 'No Shell\n' },
    mailbox: homeBox,
    mail: 'v4',
    write: { ...WRITE_V4, banner: (me: string) => `\nmessage from ${me}...\n` },
    mesg: 'toggle',
    ed: { quitCheck: false, namedErrors: false },
    ps: 'none',
    who: 'v1',
    date: 'v1',
    cron: 'none',
    psPath: '/bin/ps',
    hasCc: false,
    hasTest: false,
    hasIf: false,
    hasSccs: false,
    cd: 'chdir',
    pipeSize: 0,
    nproc: 16,
    nofile: 10,
    nbuf: 4,
    sched: 'v1',
    pri: PRI_V6,
    lcaseOutput: false,
  },
  v3: {
    ...BASE,
    id: 'v3',
    name: 'Third Edition',
    year: 1973,
    calendar: { year: 1973, month: 2, day: 15 },
    machine: PDP11_20,
    shell: 'thompson',
    pipes: 'filter',
    prompt: '% ',
    console: 'tty8',
    line: lineV6,
    utmp: '/tmp/utmp',
    passwdFormat: 'v6',
    login: { ...LOGIN_V4, prompt: '\n\rlogin: ' },
    mailbox: homeBox,
    mail: 'v4',
    write: { ...WRITE_V4, banner: (me: string) => `\nmessage from ${me}...\n` },
    mesg: 'toggle',
    ed: { quitCheck: false, namedErrors: false },
    ps: 'v3',
    who: 'v4',
    date: 'v4',
    cron: 'none',
    psPath: '/usr/adm/ps',
    hasCc: true,
    hasTest: false,
    hasIf: true,
    hasSccs: false,
    cd: 'chdir',
    pipeSize: 504,
    nproc: 30,
    nofile: 15,
    nbuf: 8,
    sched: 'v1',
    pri: PRI_V6,
    lcaseOutput: false,
  },
  v4: {
    ...BASE,
    id: 'v4',
    name: 'Fourth Edition',
    year: 1973,
    calendar: { year: 1973, month: 11, day: 13 },
    machine: PDP11_45,
    shell: 'thompson',
    pipes: 'bar',
    prompt: '% ',
    console: 'tty8',
    line: lineV6,
    utmp: '/tmp/utmp',
    passwdFormat: 'v6',
    login: LOGIN_V4,
    mailbox: homeBox,
    mail: 'v4',
    write: WRITE_V4,
    mesg: 'was',
    ed: { quitCheck: false, namedErrors: false },
    ps: 'v4',
    who: 'v4',
    date: 'v4',
    cron: 'none',
    psPath: '/bin/ps',
    hasCc: true,
    hasTest: false,
    hasIf: true,
    hasSccs: false,
    cd: 'chdir',
    pipeSize: 4096,
    nproc: 50,
    nofile: 15,
    nbuf: 15,
    sched: 'v6',
    pri: PRI_V6,
    lcaseOutput: true,
  },
  v6: {
    ...BASE,
    id: 'v6',
    name: 'Sixth Edition',
    year: 1975,
    calendar: { year: 1975, month: 5, day: 13 },
    machine: PDP11_45_1975,
    shell: 'thompson',
    pipes: 'bar',
    prompt: '% ',
    chars: { intr: 0x7f, quit: 0x1c, eof: 0x04, erase: '#', kill: '@' },
    console: 'tty8',
    line: lineV6,
    utmp: '/etc/utmp',
    passwdFormat: 'v6',
    login: LOGIN_V4,
    mailbox: (_u: string, home: string) => `${home}/.mail`,
    mail: 'v6',
    write: WRITE_V4,
    mesg: 'was',
    ed: { quitCheck: false, namedErrors: false },
    ps: 'v6',
    who: 'v4',
    date: 'v4',
    cron: 'v6',
    psPath: '/bin/ps',
    hasCc: true,
    hasTest: false,
    hasIf: true,
    hasSccs: false,
    cd: 'chdir',
    pipeSize: 4096,
    nproc: 50,
    nofile: 15,
    nbuf: 15,
    sched: 'v6',
    pri: PRI_V6,
    lcaseOutput: true,
  },
  v7: {
    ...BASE,
    id: 'v7',
    name: 'Seventh Edition',
    year: 1979,
    calendar: { year: 1979, month: 1, day: 16 },
    machine: PDP11_70,
    shell: 'bourne',
    pipes: 'bar',
    prompt: '$ ',
    chars: { intr: 0x7f, quit: 0x1c, eof: 0x04, erase: '#', kill: '@' },
    console: 'console',
    line: lineV7,
    utmp: '/etc/utmp',
    passwdFormat: 'v7',
    login: { prompt: '\n\rlogin: ', again: 'login: ', password: 'Password:', incorrect: 'Login incorrect\n', mail: 'You have mail.\n', noDir: 'No directory\n', noShell: 'No shell\n' },
    mailbox: (u: string) => `/usr/spool/mail/${u}`,
    mail: 'v7',
    write: {
      banner: (me: string, tty: string) => `Message from ${me} ${tty}...\n`,
      end: 'EOF\n',
      notOn: (u: string) => `${u} not logged in.\n`,
      denied: 'Permission denied.\n',
    },
    mesg: 'is',
    ed: { quitCheck: true, namedErrors: true },
    ps: 'v7',
    who: 'v7',
    date: 'v7',
    cron: 'v7',
    psPath: '/bin/ps',
    hasCc: true,
    hasTest: true,
    hasIf: false,
    hasSccs: false,
    cd: 'cd',
    pipeSize: 4096,
    nproc: 150,
    nofile: 20,
    nbuf: 29,
    sched: 'v7',
    pri: PRI_V7,
    lcaseOutput: true,
  },
  pwb: {
    ...BASE,
    id: 'pwb',
    name: 'PWB/UNIX 1.0',
    year: 1977,
    calendar: { year: 1977, month: 6, day: 1 },
    machine: PDP11_45_1975,
    shell: 'thompson',
    pipes: 'bar',
    prompt: '% ',
    chars: { intr: 0x7f, quit: 0x1c, eof: 0x04, erase: '#', kill: '@' },
    console: 'tty8',
    line: lineV6,
    utmp: '/etc/utmp',
    passwdFormat: 'v6',
    login: LOGIN_V4,
    mailbox: (_u: string, home: string) => `${home}/.mail`,
    mail: 'v6',
    write: WRITE_V4,
    mesg: 'was',
    ed: { quitCheck: false, namedErrors: false },
    ps: 'v6',
    who: 'v4',
    date: 'v4',
    cron: 'v6',
    psPath: '/bin/ps',
    hasCc: true,
    hasTest: false,
    hasIf: true,
    hasSccs: true,
    cd: 'chdir',
    pipeSize: 4096,
    nproc: 50,
    nofile: 15,
    nbuf: 15,
    sched: 'v6',
    pri: PRI_V6,
    lcaseOutput: true,
  },
  // A starting point for Z (the 1986 lab): the Seventh Edition's user programs and their words on
  // the VAX, with the 4.3BSD scheduler (sched.ts) and its 100 Hz clock. 4.3BSD's own messages
  // (login, write, mail) and its characters were not checked here: Z should verify and refine them.
  '4.3bsd': {
    ...BASE,
    id: '4.3bsd',
    name: '4.3BSD',
    year: 1986,
    calendar: { year: 1986, month: 10, day: 14 },
    machine: VAX_11_780,
    shell: 'bourne',
    pipes: 'bar',
    prompt: '$ ',
    // 4.3BSD's sys/h/ttychars.h (checked by Z): DELETE erases, ^U kills the line, ^C interrupts, ^\ quits, ^D ends a file
    chars: { intr: 0x03, quit: 0x1c, eof: 0x04, erase: '\x7f', kill: '\x15' },
    console: 'console',
    line: lineV7,
    utmp: '/etc/utmp',
    passwdFormat: 'v7',
    login: { prompt: '\n\rlogin: ', again: 'login: ', password: 'Password:', incorrect: 'Login incorrect\n', mail: 'You have mail.\n', noDir: 'No directory\n', noShell: 'No shell\n' },
    mailbox: (u: string) => `/usr/spool/mail/${u}`,
    mail: 'v7',
    write: {
      banner: (me: string, tty: string) => `Message from ${me} ${tty}...\n`,
      end: 'EOF\n',
      notOn: (u: string) => `${u} not logged in.\n`,
      denied: 'Permission denied.\n',
    },
    mesg: 'is',
    ed: { quitCheck: true, namedErrors: true },
    ps: 'v7',
    who: 'v7',
    date: 'v7',
    cron: 'v7',
    psPath: '/bin/ps',
    hasCc: true,
    hasTest: true,
    hasIf: false,
    hasSccs: true,
    sccs: 'sysv',
    cd: 'cd',
    pipeSize: 4096,
    nproc: 200,
    nofile: 30,
    nbuf: 100,
    sched: 'bsd',
    pri: PRI_BSD,
    lcaseOutput: true,
  },
};

export const edition = (id: EditionId): Edition => EDITIONS[id];
