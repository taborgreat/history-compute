/**
 * I5's lab, a Tuesday in October 1986: two Sun-3/50 workstations (yours,
 * sun1, and your friend's, sun2) and a Sun-3/160S file server (fs) on one
 * Ethernet. Your home directory and your friend's are on the server's
 * Eagle disk, and so is everyone's mail; each Sun mounts them by NFS when
 * it boots (/etc/fstab), so whichever Sun you log in at, your files, your
 * windows (~/.suntools) and your mail are the same.
 *
 * Every machine finds the others by /etc/hosts, a file someone keeps by
 * hand, the same lines on every machine. The addresses are from the blocks
 * set aside for examples (192.0.2: RFC 5737): no real site's numbers.
 */
import type { CalendarDate } from '../../core/calendar';
import type { Sim } from '../../core/sim';
import { ETHERNET_1980, Network, type EthernetSegment } from '../../systems/net';
import { SunFileServer, SunWorkstation } from '../../systems/sun';
import type { UnixUser } from '../../systems/unix';

export const LAB_DATE: CalendarDate = { year: 1986, month: 10, day: 14 };
/** The bench opens at a quarter to ten in the morning. */
export const LAB_CLOCK = 9.75;

/** The cable: 10 Mbit/s Ethernet along the back of the room. */
export const CABLE_M = 40;

export interface LabHost {
  name: string;
  addr: string;
  /** Metres along the cable. */
  tap: number;
}

export const FS: LabHost = { name: 'fs', addr: '192.0.2.10', tap: 4 };
export const SUN1: LabHost = { name: 'sun1', addr: '192.0.2.21', tap: 14 };
export const SUN2: LabHost = { name: 'sun2', addr: '192.0.2.22', tap: 30 };

/** /etc/hosts, the same on each machine: kept by hand. "mailhost" is the server's other name. */
export const ETC_HOSTS = `#
# Host Database: the lab's machines (keep the same on every one)
#
127.0.0.1	localhost
192.0.2.10	fs mailhost	# Sun-3/160S: home directories, mail
192.0.2.21	sun1		# Sun-3/50, room 21
192.0.2.22	sun2		# Sun-3/50, room 22
`;

/** What each Sun mounts from the server at boot. */
export const FSTAB = `fs:/home		/home		nfs	rw,hard	0 0
fs:/usr/spool/mail	/usr/spool/mail	nfs	rw,hard	0 0
`;

/** The server's /etc/exports: which directories, to which machines. */
export const EXPORTS = `/home		sun1 sun2
/usr/spool/mail	sun1 sun2
`;

export const USERS: UnixUser[] = [
  { name: 'you', uid: 101, gid: 10, home: '/home/you' },
  { name: 'friend', uid: 102, gid: 10, home: '/home/friend' },
];

/** Each person's windows, as toolplaces wrote them into ~/.suntools: a shell, an editor (ed, in a shell window) and the mail tool. */
export function suntoolsFor(user: string): string {
  return `shelltool -Wp 14 36 -Ww 80 -Wh 22 -Wl "shell: ${user}"
shelltool -Wp 70 452 -Ww 72 -Wh 24 -Wl "editor: ed plan" ed plan
mailtool -Wp 682 36 -Ws 456 640
`;
}

/** Files in each home directory (on the server): notes nobody has opened yet today, and the plan the editor opens. */
export const HOME_FILES: Record<string, Record<string, string>> = {
  you: { notes: 'Notes\n- ask about the Eagle disk\n- lunch Thursday?\n', plan: 'Plan for the week\n1. finish the report\n2. back up the disk\n' },
  friend: { notes: 'To do\n- mount the new manuals\n', plan: 'Plan\n1. lunch\n' },
};

export interface Lab {
  net: Network;
  segment: EthernetSegment;
  fs: SunFileServer;
  sun1: SunWorkstation;
  sun2: SunWorkstation;
}

export function buildLab(sim: Sim): Lab {
  const net = new Network(sim);
  const segment = net.segment(ETHERNET_1980, { lengthM: CABLE_M, name: 'the lab’s Ethernet' });
  const fs = new SunFileServer(sim, { hostname: FS.name, net, segment, tapAt: FS.tap, addr: FS.addr, hosts: ETC_HOSTS, users: USERS, exports: EXPORTS });
  for (const u of USERS) {
    const own = { uid: u.uid, gid: u.gid ?? 10 };
    fs.unix.fs.writeFile(`${u.home}/.profile`, `MAIL=/usr/spool/mail/${u.name}\n# on the console: the window system\nsuntools\n`, own);
    fs.unix.fs.writeFile(`${u.home}/.suntools`, suntoolsFor(u.name), own);
    for (const [name, text] of Object.entries(HOME_FILES[u.name] ?? {})) fs.unix.fs.writeFile(`${u.home}/${name}`, text, own);
  }
  const sun = (h: LabHost, pointer: { x: number; y: number }, mouseAt: [number, number]) =>
    new SunWorkstation(sim, { hostname: h.name, net, segment, tapAt: h.tap, addr: h.addr, hosts: ETC_HOSTS, users: USERS, fstab: FSTAB, pointer, mouseAt });
  // each mouse on its pad, right of its keyboard (the view stands the Suns at x = −0.45 and 0.6)
  // the pointer starts over where each person's shell window will be
  const sun1 = sun(SUN1, { x: 330, y: 190 }, [-0.1, 0.22]);
  const sun2 = sun(SUN2, { x: 330, y: 190 }, [0.95, 0.22]);
  return { net, segment, fs, sun1, sun2 };
}
