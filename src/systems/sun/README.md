# `systems/sun`: Sun workstations and their file server

Built at I5 (1986), for Z. A Sun-3/50 workstation is Unix (`systems/unix`, its
BSD edition standing in for SunOS 3.2) with a bitmapped screen and windows
(`systems/windows`), a keyboard and an optical mouse on serial lines, and
Ethernet with TCP/IP (`systems/net`, `systems/unix/net`) and NFS
(`systems/unix/nfs`). A Sun-3/160S file server keeps the home directories and
the mail. Headless and deterministic; the 3D machine is in `view.ts`.

| File | What |
| --- | --- |
| `machines.ts` | `SUN3_52` (the 3/50 with its 71 MB shoebox disk), `SUN3_160S` (with a Fujitsu Eagle), their disks, `SUNOS_3_2` and `SUNOS_3_2_SERVER` (editions), `SUN_SCREEN` (1152 × 900), `SUN3_50_RASTER` (rop speed, an estimate), `SUN_ARROW` |
| `keyboard.ts` | The Sun keyboard (keyboard part layout `'sun-3'`, look `'sun'`): a key number down and up at 1200 baud, translated by the kernel; `SunKeyboard` |
| `mouse.ts` | The optical mouse (`MOUSE_SUN_OPTICAL` in `parts/mouse`) sending mouse(4S)'s three-byte samples at 1200 baud; `SunMouse`, `syncByte` |
| `workstation.ts` | `SunWorkstation` |
| `fileserver.ts` | `SunFileServer`: exports by NFS, runs the portmapper, `rpc.mountd` and four `nfsd`, and is the mail host |
| `mailhost.ts` | `acceptMail(unix, inet)`: letters by SMTP (port 25) into `/usr/spool/mail/name` on any Unix with a `UnixInet` |
| `view.ts` | `buildSunView`: the monitor painted from the frame buffer's bits, the keyboard, the mouse on its pad; Inside shows the board, the rop in progress and the mouse's lights |

## A lab

```ts
import { ETHERNET_1980, Network } from '../net';
import { SunFileServer, SunWorkstation } from '../sun';

const HOSTS = '127.0.0.1 localhost\n192.0.2.10 fs mailhost\n192.0.2.21 sun1\n';   // /etc/hosts, the same everywhere
const users = [{ name: 'you', uid: 101, gid: 10, home: '/home/you' }];            // the same numbers on every machine
const net = new Network(sim);
const segment = net.segment(ETHERNET_1980, { lengthM: 40 });

const fs = new SunFileServer(sim, { hostname: 'fs', net, segment, tapAt: 4, addr: '192.0.2.10',
  hosts: HOSTS, users, exports: '/home\tsun1\n/usr/spool/mail\tsun1\n' });
fs.unix.fs.writeFile('/home/you/.profile', 'MAIL=/usr/spool/mail/you\nsuntools\n', { uid: 101, gid: 10 });
fs.unix.fs.writeFile('/home/you/.suntools', 'shelltool -Wp 16 40 -Ww 80 -Wh 24\nmailtool -Wp 690 40 -Ws 446 600\n', { uid: 101, gid: 10 });

const sun = new SunWorkstation(sim, { hostname: 'sun1', net, segment, tapAt: 14, addr: '192.0.2.21',
  hosts: HOSTS, users, fstab: 'fs:/home /home nfs rw,hard 0 0\nfs:/usr/spool/mail /usr/spool/mail nfs rw,hard 0 0\n',
  pointer: { x: 330, y: 190 }, mouseAt: [-0.1, 0.22] });

sim.runUntilTrue(() => sun.mounted && sun.consoleText().includes('login:'), { within: sec(20) });
const done = sun.login('you');              // typed on the keyboard; .profile (over NFS) runs suntools
sim.runUntilTrue(() => sim.now > done && sun.ws.tools.size >= 2 && !sun.queue.busy, { within: sec(60) });
```

Options worth knowing: `machine` or `edition` (another Sun), `files` and
`packages` (more on the workstation's own disk), `mailhost: true` (take mail
itself: `sun.mail.delivered` and `sun.mail.lines`, as the server's `fs.mail`),
`mac`. A workstation sends mail to the host named `mailhost` in its
`/etc/hosts`.

## Driving it

```ts
sun.pointTo(x, y)          // slide the mouse on its pad until the cursor will be at (x, y): its counts do the moving
sun.button(0, true) / sun.click(0)   // 0 left, 1 middle, 2 right
sun.type('cat notes\r', { cps: 6 })  // each character a key (Shift and Control held as needed); returns when the last is up
sun.login('you')           // the name, then Return, at the console's login:
sun.ws.desk.windows        // back to front: title, rect, handler (TtyWindow: .term.text(); MailWindow: .view)
sun.ws.tools               // each tool's window and process
sun.screen                 // 1152 × 900 bits;  sun.queue.log: the rops that made them
sun.cursor / sun.aim       // where the cursor is, and where it will be when the mouse's counts are in
sun.sessionUser            // who is in the window system
sun.rpc.events             // every NFS call and reply this machine makes (traceRpc draws them)
sun.unix / sun.inet / sun.node   // the Unix system, its TCP/IP, its IpNode
sun.mail                   // with mailhost: true, its own mail host (delivered, lines); else null
```

`fs.nfs.served` lists every request the server did; `fs.mail.delivered` and
`fs.mail.lines` each letter and each SMTP line.

## The view

```ts
const v = buildSunView(stage, sun, { name: 'sun1', at: [-0.45, -0.02], maxHz: 20, onUse: () => … });
stage.root.add(v.group);
// every frame:  v.frame();      Inside:  v.setInside(on);      v.screenCentre for cameras;  v.dispose()
```

The person points at the screen and the Sun's mouse slides to bring the
cursor there; pressing is its left button (the right button, or Shift and
press, is its right button). The keyboard part's `'sun'` look draws the
keyboard. Repaints of the frame buffer are capped at `maxHz` (a second Sun can
be slower).

## For Z

- Z's machines can be Suns made this way, on the same Ethernet as its other
  machines (a `Network` segment shared with any `IpNode`).
- 4.3BSD (June 1986) had no NFS; Berkeley's own came with 4.3BSD-Reno (1990).
  A VAX of 1986–89 that served NFS ran a maker's port of Sun's code (Sun
  licensed its NFS source; Mt Xinu sold one for the VAX): not built. If a VAX
  must take part, the simple truthful choices are mail (`acceptMail` on the
  VAX's Unix, or the Sun sending to it as `mailhost`) and `rlogin` from a
  Sun's shell window (the VAX's `inet.start(['rlogind'])`); the files can
  stay on a Sun file server.
- Each Sun is a whole Unix with its own processes: three or four on a bench
  run comfortably headless; the screens repaint only when their bits change.

## Accuracy

The dates, processors and screens are I5's, cited in its Then panel (the
Sun-1, 1982, 68000 at 10 MHz, 1024 × 800; the Sun-2, 1983, 68010, the 1152 ×
900 screen; the Sun-3 family, September 1985, 68020; the 3/50, early 1986).
The machine is drawn unbranded. The simplifications are named there too:
SunOS as the bench's BSD edition, the workstations with their own root disks
(most 3/50s were diskless), rop times estimated, the window system and the
mail tool the bench's own designs, the fonts the bench's own.

Tests: `sun.test.ts` (boot, mount, log in, SunView from `~/.suntools`; `cat`
of a server file drawn by rops; the mouse's samples and a window dragged;
mail written on sun1, sent by SMTP, read on sun2 over NFS).
