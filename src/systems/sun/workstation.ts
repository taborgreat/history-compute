/**
 * A Sun workstation, headless: Unix (SunOS, here the Unix system's BSD
 * edition) on a Sun-3, its bitmapped screen with the window system, its
 * keyboard and optical mouse on their serial lines, and its Ethernet with
 * TCP/IP and NFS. "It's G5 (Unix) plus I4 (bitmaps and windows) plus H3 and
 * H4 (Ethernet and TCP/IP), on one machine." See README.md.
 *
 *   const sun = new SunWorkstation(sim, {
 *     hostname: 'sun1', net, segment, tapAt: 20, addr: '192.0.2.21',
 *     hosts: LAB_HOSTS,                                    // /etc/hosts
 *     users: [{ name: 'you', uid: 101, gid: 10, home: '/home/you' }],
 *     fstab: 'fs:/home /home nfs rw,hard 0 0\nfs:/usr/spool/mail /usr/spool/mail nfs rw,hard 0 0\n',
 *   });
 *   sun.login('you');            // a person types the name at the console's "login:"; .profile runs suntools
 *   sun.pointTo(700, 300); sun.click();  sun.type('ls\r');
 *   sun.screen (1152 × 900 bits)   sun.ws.desk.windows   sun.ws.console.text()
 */
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import type { Bitmap } from '../../parts/glyphs/bitmap';
import type { EthernetSegment, Network } from '../net';
import { IpNode } from '../net/tcpip';
import type { Edition } from '../unix/editions';
import type { UnixMachineSpec } from '../unix/machines';
import { UnixInet } from '../unix/net/inet';
import { mountAll, nfsPackage, rpcOf } from '../unix/nfs';
import type { Proc } from '../unix/proc';
import { UnixSystem, type UnixPackage, type UnixUser } from '../unix/system';
import { RasterQueue } from '../windows/raster';
import { installWindowSystem, WindowSystem } from '../windows/session';
import { windowsPackage } from '../windows/programs';
import { SunKeyboard } from './keyboard';
import { acceptMail, type MailHost } from './mailhost';
import { SUN_SCREEN, SUN3_50_RASTER, SUNOS_3_2 } from './machines';
import { SunMouse } from './mouse';

/** One inch, m (the mouse counts so many an inch). */
const INCH = 0.0254;

export interface SunWorkstationOptions {
  hostname: string;
  /** The network and the Ethernet it is on, where its tap is (metres along the cable), and its address. */
  net: Network;
  segment: EthernetSegment;
  tapAt: number;
  addr: string;
  /** Its Ethernet address (default: Sun's 08-00-20 prefix and the address's last byte). */
  mac?: string;
  /** /etc/hosts. */
  hosts: string;
  /** Its users (root, daemon and bin are always there). Give them the server's user ids: NFS goes by number. */
  users: UnixUser[];
  /** /etc/fstab: the NFS mounts made at boot ("fs:/home /home nfs rw,hard 0 0"). */
  fstab?: string;
  machine?: UnixMachineSpec;
  edition?: Edition;
  /** Where its mouse sits on the table (x, z), m. */
  mouseAt?: [number, number];
  files?: Record<string, string | { data: string; mode?: number; uid?: number; gid?: number }>;
  packages?: UnixPackage[];
  /** Take mail by SMTP and put it in this machine's own /usr/spool/mail (a mail host). */
  mailhost?: boolean;
  /** Where the pointer starts. */
  pointer?: { x: number; y: number };
}

export class SunWorkstation {
  readonly unix: UnixSystem;
  readonly node: IpNode;
  readonly inet: UnixInet;
  readonly queue: RasterQueue;
  readonly ws: WindowSystem;
  readonly kbd: SunKeyboard;
  readonly mouse: SunMouse;
  readonly changed = new Emitter<void>();
  /** The cursor: where the window driver has it. */
  readonly cursor: { x: number; y: number };
  /** The boot's `mount -vat nfs` (done when it has exited). */
  readonly mounter: Proc | null;
  /** Its own mail host, with `mailhost: true` (`mail.delivered`: each letter put in a mailbox here; `mail.lines`: SMTP's lines). */
  readonly mail: MailHost | null;
  /** Counts the workstation has had from the mouse (summed from its samples). */
  private rx = { x: 0, y: 0 };
  private buttons = [false, false, false];
  private readonly offs: (() => void)[] = [];
  private readonly timers = new Set<ReturnType<Sim['after']>>();

  constructor(
    readonly sim: Sim,
    readonly o: SunWorkstationOptions,
  ) {
    const edition = o.edition ?? (o.machine ? { ...SUNOS_3_2, machine: o.machine } : SUNOS_3_2);
    this.unix = new UnixSystem(sim, {
      hostname: o.hostname,
      edition,
      users: o.users,
      lines: 0,
      consoleLogin: true,
      files: o.files,
      packages: o.packages,
    });
    // the Ethernet
    this.node = new IpNode(o.net, o.hostname, o.hostname);
    const last = Number(o.addr.split('.').pop()) & 0xff;
    this.node.addEthernet(o.segment.attach(this.node, o.tapAt, { mac: o.mac ?? `08-00-20-00-00-${last.toString(16).padStart(2, '0')}` }), { addr: o.addr, name: 'ie0' });
    this.inet = new UnixInet(this.unix, { node: this.node, hosts: o.hosts });
    // the screen and the window system, the console on /dev/console
    this.queue = new RasterQueue(sim, SUN_SCREEN.width, SUN_SCREEN.height, SUN3_50_RASTER);
    this.ws = new WindowSystem(sim, this.queue);
    this.unix.attach('console', this.ws.consolePort);
    installWindowSystem(this.unix, this.ws);
    this.unix.install(windowsPackage());
    this.unix.install(nfsPackage({ fstab: o.fstab ?? '' }));
    this.mail = o.mailhost ? acceptMail(this.unix, this.inet) : null;
    // the keyboard and the mouse, on their lines
    this.kbd = new SunKeyboard(sim);
    this.mouse = new SunMouse(sim, o.mouseAt ?? [0, 0]);
    this.cursor = { ...(o.pointer ?? { x: 576, y: 450 }) };
    this.ws.pointerTo(this.cursor.x, this.cursor.y);
    const r0 = this.mouse.mouse.read();
    this.rx = { x: r0.x, y: r0.y };
    this.offs.push(
      this.kbd.char.on(({ code }) => this.ws.key(code)),
      this.mouse.received.on((s) => {
        this.rx.x += s.dx;
        this.rx.y += s.dy;
        this.cursor.x = Math.max(0, Math.min(SUN_SCREEN.width - 1, this.cursor.x + s.dx));
        this.cursor.y = Math.max(0, Math.min(SUN_SCREEN.height - 1, this.cursor.y - s.dy));
        this.ws.pointerTo(this.cursor.x, this.cursor.y);
        s.buttons.forEach((b, i) => {
          if (b !== this.buttons[i]) {
            this.buttons[i] = b;
            this.ws.button(i, b);
          }
        });
        this.changed.emit();
      }),
      this.queue.idle.on(() => this.ws.desk.followDrag()),
      this.ws.changed.on(() => this.changed.emit()),
    );
    // NFS mounts as /etc/rc.local made them
    this.mounter = (o.fstab ?? '').trim() ? mountAll(this.unix) : null;
  }

  get hostname(): string {
    return this.o.hostname;
  }

  get screen(): Bitmap {
    return this.queue.screen;
  }

  /** The mounts at boot are done. */
  get mounted(): boolean {
    return !this.mounter || !this.mounter.alive;
  }

  /** Who is using the window system now. */
  get sessionUser(): string | null {
    return this.ws.session?.user ?? null;
  }

  /** The machine's RPC (its NFS calls, for the lenses). */
  get rpc() {
    return rpcOf(this.unix).rpc;
  }

  private later(dt: Time, fn: () => void, label: string): void {
    const h = this.sim.after(dt, () => {
      this.timers.delete(h);
      fn();
    }, label);
    this.timers.add(h);
  }

  // ---- the mouse ------------------------------------------------------------------------------------------------------------------
  /** Where the cursor will be once every count the mouse has made has reached the workstation. */
  get aim(): { x: number; y: number } {
    const r = this.mouse.mouse.read();
    return { x: this.cursor.x + (r.x - this.rx.x), y: this.cursor.y - (r.y - this.rx.y) };
  }

  /** Push the mouse across its pad so the cursor comes to (x, y) on the screen (its counts do the moving). */
  pointTo(x: number, y: number): void {
    const m = this.mouse.mouse;
    const aim = this.aim;
    const dx = Math.round(x) - aim.x;
    const dy = Math.round(y) - aim.y;
    if (!dx && !dy) return;
    const t = m.variant.transducer;
    const perTurn = t.kind === 'encoder' ? t.countsPerTurn : 1;
    const exact = (i: 0 | 1) => (m.wheels[i].angle / (2 * Math.PI)) * perTurn;
    const ex = exact(0);
    const ey = exact(1);
    // land each channel in the middle of the count wanted; y counts up away from you, down the screen is toward you
    const moveX = Math.floor(ex) + dx + 0.5 - ex;
    const moveY = Math.floor(ey) - dy + 0.5 - ey;
    m.move((moveX * INCH) / perTurn, (-moveY * INCH) / perTurn);
  }

  button(i: number, down: boolean): void {
    this.mouse.mouse.press(i, down);
  }

  /** Press and let go a button, as a hand does (about a tenth of a second). Returns when it is up. */
  click(i = 0, at: Time = this.sim.now): Time {
    this.later(Math.max(0, at - this.sim.now), () => this.button(i, true), 'a mouse button pressed');
    this.later(Math.max(0, at - this.sim.now) + ms(110), () => this.button(i, false), 'a mouse button let go');
    return at + ms(140);
  }

  // ---- the keyboard ---------------------------------------------------------------------------------------------------------------
  /**
   * A person types on the keyboard: each character a key (with Shift or
   * Control held as needed), `cps` a second. Returns when the last key is up.
   * A character no key types is passed over.
   */
  type(text: string, o: { cps?: number; at?: Time } = {}): Time {
    const gap = 1e6 / (o.cps ?? 6);
    let t = Math.max(this.sim.now, o.at ?? this.sim.now);
    const k = this.kbd.keyboard;
    for (const ch of text) {
      const s = this.kbd.strokeFor(ch);
      if (!s) continue;
      const mod = s.ctrl ? 'ctrl' : s.shift ? 'shift' : null;
      const t0 = t;
      if (mod) this.later(t0 - this.sim.now, () => k.press(mod, true, 'auto'), `${mod} held`);
      this.later(t0 - this.sim.now + ms(mod ? 30 : 0), () => k.tap(s.id, ms(70), 'auto'), `the key for ${JSON.stringify(ch)}`);
      if (mod) this.later(t0 - this.sim.now + ms(130), () => k.press(mod, false, 'auto'), `${mod} let go`);
      t += gap + (mod ? ms(60) : 0);
    }
    return t;
  }

  /** A person at the console's "login:" types a name (and a password if there is one), then Return. */
  login(user: string, password = ''): Time {
    const t = this.type(user + '\r');
    return password ? this.type(password + '\r', { at: t + ms(800) }) : t;
  }

  /** The console's text (the login prompt, the shell before suntools). */
  consoleText(): string {
    return this.ws.console.text();
  }

  dispose(): void {
    for (const off of this.offs) off();
    for (const h of this.timers) this.sim.cancel(h);
    this.timers.clear();
    this.kbd.dispose();
    this.mouse.dispose();
    this.queue.dispose();
    this.mail?.dispose();
    this.inet.dispose();
    this.unix.dispose();
    this.changed.clear();
  }
}
