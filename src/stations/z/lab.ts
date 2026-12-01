/**
 * The lab's fixed setup: its people, its machines and their names, and the
 * files 4.3BSD kept by hand (/etc/hosts, /usr/lib/aliases, L.sys, crontab,
 * motd). Everything named here is the bench's own: the people, the host
 * names (labvax, sun, hostvax, after H8's LAB.EXAMPLE and HOST.EXAMPLE) and
 * the addresses (192.0.2.x, set aside for examples) and telephone numbers.
 */
import type { CalendarDate } from '../../core/calendar';
import { EDITIONS, VAX_11_780, type Edition, type UnixMachineSpec } from '../../systems/unix';

/** Tuesday 14 October 1986; the bench starts at 9 in the morning. */
export const LAB_DATE: CalendarDate = { year: 1986, month: 10, day: 14 };
export const START_HOUR = 9;

export const VAX_NAME = 'labvax';
export const SUN_NAME = 'sun';
export const FAR_NAME = 'hostvax';
export const VAX_ADDR = '192.0.2.2';
export const SUN_ADDR = '192.0.2.5';
export const VAX_PHONE = '5551000';
export const FAR_PHONE = '5552010';

export interface LabPerson {
  id: string;
  /** Their login name (the same). */
  name: string;
  uid: number;
  /** Which terminal line (tty00…), or null for the Sun's user. */
  line: number | null;
  color: string;
  /** In a few words, for the HUD and the tour. */
  role: string;
}

export const PEOPLE: LabPerson[] = [
  { id: 'you', name: 'you', uid: 101, line: 0, color: '#d9a441', role: 'you: count.c, and the team’s letter' },
  { id: 'ann', name: 'ann', uid: 102, line: 1, color: '#5fb0e0', role: 'table.c; reads her listing with a pen' },
  { id: 'sam', name: 'sam', uid: 103, line: 2, color: '#79d08a', role: 'primes.c; watches the load with ps' },
  { id: 'liz', name: 'liz', uid: 104, line: 3, color: '#e07a9a', role: 'rev.c; coffee while compiles run' },
  { id: 'raj', name: 'raj', uid: 105, line: 4, color: '#b392f0', role: 'sort.c and the printer driver; stays late' },
  { id: 'pat', name: 'pat', uid: 106, line: null, color: '#e0915a', role: 'the Sun: windows, a mouse, and mail' },
];

export const TERMINAL_PEOPLE = PEOPLE.filter((p) => p.line !== null);

/**
 * The VAX-11/780 as the lab had it: DEC rated it at about one million
 * instructions a second, the "VAX MIPS" every machine of the decade was
 * measured against, so the bench runs a PDP-11-sized instruction in 1 µs
 * (the shared VAX_11_780's speed); 4 Mbytes; RP06 packs.
 */
export const LAB_VAX: UnixMachineSpec = {
  ...VAX_11_780,
  describe: 'DEC VAX-11/780: 32 bits, a 200 ns cycle, about one million instructions a second (the "VAX MIPS"), 4 Mbytes of memory, RP06 disk packs, a TU77 tape drive, a 100 Hz clock',
};

/**
 * 4.3BSD as the lab ran it: systems/unix's 4.3bsd edition (its terminal
 * characters, DELETE, ^U and ^C, and System III's SCCS words, checked here
 * against 4.3BSD's sources), with its getty's greeting: gettytab's default
 * im, "\r\n\r\n4.3 BSD UNIX (%h) (%t)\r\n\r\r\n\r", then "login: ".
 */
export const LAB_EDITION: Edition = {
  ...EDITIONS['4.3bsd'],
  login: { ...EDITIONS['4.3bsd'].login, prompt: '\n\n4.3 BSD UNIX (%h) (%t)\n\n\rlogin: ' },
};

export const MOTD = '4.3 BSD UNIX #12: Mon Oct  6 18:22:04 EDT 1986\n\nThe band printer has a new driver (raj). Tell him if a listing looks wrong.\n\n';

/** Everyone's .profile: Berkeley's programs first on the path, and the project's SCCS directory for sccs(1). */
export const PROFILE = 'PATH=:/usr/ucb:/bin:/usr/bin\nPROJECTDIR=/usr/proj\nexport PATH PROJECTDIR\nMAIL=/usr/spool/mail/$LOGNAME\n';

/**
 * /etc/hosts: every machine the lab can reach by TCP/IP, kept by hand, the
 * same lines on the VAX and on the Sun. "mailhost" is the name a Sun's mail
 * tool sends to (I5): here the VAX.
 */
export const HOSTS = `#
# Host database: kept by hand. New machines are added here
# (and in the NIC's HOSTS.TXT, for the ARPANET).
#
127.0.0.1	localhost
${VAX_ADDR}	${VAX_NAME} vax mailhost
${SUN_ADDR}	${SUN_NAME} pat-sun
`;

/** /usr/lib/aliases: the team, and pat's mail to the Sun. */
export const ALIASES = `# sendmail's aliases (run newaliases after a change)
team: you, ann, sam, liz, raj, pat
pat: pat@${SUN_NAME}
postmaster: root
`;

/** L.sys: hostvax may be called at night (11 pm to 8 am weekdays, and weekends), at 300 baud. */
export const LSYS = `${FAR_NAME} Night ACU 300 ${FAR_PHONE} ogin:--ogin: uucp ssword: mypasswd\n`;

/** cron: uucico every half hour (it calls only what L.sys allows and has work); a poll of hostvax at 2 am. */
export const CRONTAB = `0,30 * * * * /usr/lib/uucp/uucico -r1
0 2 * * * /usr/lib/uucp/uucico -r1 -s${FAR_NAME}
`;

/**
 * pat's Sun-3/50 (I5's workstation) has its own disk: pat's home directory
 * and mailbox are on it (the lab has no Sun file server, and 4.3BSD had no
 * NFS). Logging in at the console runs .profile, which starts the window
 * system; ~/.suntools opens a shell, an editor (ed, in a shell window) and
 * the mail tool, laid out as I5's desks have them.
 */
export const SUN_FILES: Record<string, string> = {
  '.profile': 'MAIL=/usr/spool/mail/pat\n# on the console: the window system\nsuntools\n',
  '.suntools': `shelltool -Wp 14 36 -Ww 80 -Wh 22 -Wl "shell: pat"
shelltool -Wp 70 452 -Ww 72 -Wh 24 -Wl "editor: ed notes" ed notes
mailtool -Wp 682 36 -Ws 456 640
`,
  notes: 'Things to do\n- ask raj about the new printer driver\n- order a second Sun for the lab\n',
};

/** What pat adds to the notes in the afternoon, typed into the editor's window: ed's a, the line, a full stop, w. */
export const SUN_EDIT = 'a\r- the tape goes out on Friday\r.\rw\r';

/** Where the Sun's mouse sits on pat's desk (x, z from the desk's middle, m), and the pointer at first (the middle of the screen). */
export const SUN_MOUSE_AT: [number, number] = [0.33, 0.24];

/** The letter waiting at hostvax for the lab, to come in on the night's call. */
export const INBOUND = { from: 'friend', to: `${VAX_NAME}!pat`, text: 'Subject: your tape\n\nThe tape came today and everything compiled. Can you send the new printer driver when it works?\n' };

/** AT&T's interstate direct-dial discounts (H6's sources): 40 % off 5–11 pm, 60 % off 11 pm–8 am. */
export function rateAt(hour: number): { name: string; factor: number } {
  if (hour >= 23 || hour < 8) return { name: 'night rate (60% off)', factor: 0.4 };
  if (hour >= 17) return { name: 'evening rate (40% off)', factor: 0.6 };
  return { name: 'day rate', factor: 1 };
}
