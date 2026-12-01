/**
 * Z · the 1986 lab, headless. One room, every branch:
 *
 *   five VT100s (I1) ═ 9600 baud ═╗
 *                                  ╠═ the VAX-11/780, 4.3BSD (G5's Unix, G3's time-sharing, G6's SCCS,
 *   the band printer ═ LP11 ══════╣     make and lpr, sendmail) ── the modem (H5) ── a night call
 *                                  ║     (H6's UUCP) to hostvax, another university
 *   pat's Sun (I5) ═ Ethernet (H3), TCP/IP (H4), sockets (H7), SMTP ═╝
 *
 * The VAX is systems/unix on the lab's machine (LAB_VAX, LAB_EDITION) with
 * the packages this station brought to the shared system: make, lpr and
 * the printer's driver, 4.3BSD's ps, uptime and touch, and mail with
 * sendmail and UUCP; and H7's sockets (UnixInet) on the lab's Ethernet. The
 * people are scripted (people.ts): they arrive, log in, check their files
 * out of SCCS, edit with ed, make, compile all at once at five to eleven,
 * print, mail each other, and go home; raj stays, and compiles alone at
 * night. At 11 pm cron's uucico calls hostvax through the modem; the team's
 * letter goes out, and a letter for pat comes in. sendmail sends pat's mail
 * on to the Sun itself, over a TCP socket by SMTP, as 4.3BSD's did.
 *
 * pat's Sun is I5's Sun-3/50 (systems/sun), a whole Unix of its own with its
 * screen, windows, keyboard and optical mouse, and its own mail host: pat
 * logs in at its console with its keyboard, works in its windows with its
 * mouse, and reads the mail in its mail tool.
 *
 * The Paper lens is the printer driver, step by step (systems/unix/lpr/lp.ts):
 * its race, an interrupt between lpwrite's read and write of lp_count, can
 * be found from its rows alone.
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { FORMATS } from '../../core/serial';
import { boolSignal, type Signal } from '../../core/signal';
import type { EventHandle } from '../../core/sim';
import { formatTimeOfDay, hours, minutes, ms, sec, type Time } from '../../core/time';
import { DEC_LP26_96, LinePrinter } from '../../parts/line-printer';
import { LINE_NOISE } from '../../parts/modem';
import { ETHERNET_1980, Network, type EthernetSegment } from '../../systems/net';
import type { Received } from '../../systems/net/smtp';
import { IpNode } from '../../systems/net/tcpip';
import { dateText, UucpCall, UucpSystem, type Letter, type UucpMachine } from '../../systems/net/uucp';
import { acceptMail, SunWorkstation } from '../../systems/sun';
import { TerminalLine } from '../../systems/terminal';
import { GlassTerminal, GlassTypist, glassFormat, traceGlass } from '../../systems/terminal/glass';
import { newSFile, UnixSystem, writeSFile, type Kernel, type Proc, type Tty } from '../../systems/unix';
import { bsdPackage, bsdStatsOf } from '../../systems/unix/bsd';
import { lprPackage, type LpDriver, type LpStep } from '../../systems/unix/lpr';
import { mailPackage, splitHeaders } from '../../systems/unix/mail';
import { makePackage } from '../../systems/unix/make';
import { UnixInet } from '../../systems/unix/net/inet';
import { MailWindow, TtyWindow } from '../../systems/windows';
import {
  ALIASES,
  CRONTAB,
  FAR_NAME,
  FAR_PHONE,
  HOSTS,
  INBOUND,
  LAB_DATE,
  LAB_EDITION,
  LAB_VAX,
  LSYS,
  MOTD,
  PEOPLE,
  PROFILE,
  rateAt,
  START_HOUR,
  SUN_ADDR,
  SUN_EDIT,
  SUN_FILES,
  SUN_MOUSE_AT,
  SUN_NAME,
  TERMINAL_PEOPLE,
  VAX_ADDR,
  VAX_NAME,
  VAX_PHONE,
  type LabPerson,
} from './lab';
import { Actor, arrive, at, coffee, deltaIn, editAndMake, leave, line, think, walk, type Doing, type Step as ActStep } from './people';
import { EDITS, makefileFor, PROJECT } from './project';

/** The Bench's people on the thread: you, and your friend at the other university. */
const FRIEND = 'friend';
export const TEAM_ADDRESS = `team ${FAR_NAME}!${FRIEND}`;

export interface LabTerminal {
  person: LabPerson;
  term: GlassTerminal;
  typist: GlassTypist;
  tty(): Tty;
}

/** One compile: a cc from its start to its end. */
export interface CompileRecord {
  who: string;
  file: string;
  pid: number;
  t0: Time;
  t1: Time | null;
  /** Processor time it used (cc and its passes), µs. */
  cpu: number;
  /** The most compiles running at once while it ran. */
  together: number;
  /** Users logged in when it started. */
  users: number;
}

export interface CallRecord {
  startedAt: Time;
  endedAt: Time | null;
  ok: boolean | null;
  why: string;
  out: number;
  in: number;
  minutes: number;
  cost: number;
  rate: string;
  call: UucpCall;
}

export interface LoadSample {
  t: Time;
  hour: number;
  load: [number, number, number];
  users: number;
  compiling: number;
}

export interface ZStats {
  compiles: number;
  /** Seconds a compile took alone, and the slowest when five ran at once. */
  aloneS: number | null;
  togetherS: number | null;
  nightS: number | null;
  peakLoad: number;
  nightLoad: number | null;
  calls: number;
  callMinutes: number;
  cost: number;
  /** The team's letter: when it was handed to UUCP, and when it reached your friend. */
  queuedAt: Time | null;
  arrivedAt: Time | null;
  /** Lines in the files kept by hand: /etc/hosts, the aliases, L.sys. */
  handKept: number;
  lostUpdates: number;
}

export interface ZModel extends StationModel {
  readonly unix: UnixSystem;
  readonly kernel: Kernel;
  readonly terms: LabTerminal[];
  terminal(id: string): LabTerminal | null;
  readonly actors: Actor[];
  actor(id: string): Actor;
  readonly printer: LinePrinter;
  readonly driver: LpDriver;
  /** Every step of the printer driver (the Paper rows come from these). */
  readonly lpSteps: LpStep[];
  setSpl(on: boolean): void;
  readonly net: Network;
  readonly ether: EthernetSegment;
  readonly vaxNode: IpNode;
  /** The VAX's sockets and TCP/IP (H7's 4.3BSD sockets): its sendmail speaks SMTP through them. */
  readonly vaxInet: UnixInet;
  /** pat's Sun-3/50 (I5's workstation): its own Unix, screen, windows, keyboard, optical mouse and mail host. */
  readonly sun: SunWorkstation;
  readonly sunNode: IpNode;
  /** What the Sun's mail host took, over SMTP (each letter as it went into pat's mailbox on the Sun). */
  readonly sunMail: Received[];
  /** The Sun's mail tool, once pat has the windows up. */
  sunMailTool(): MailWindow | null;
  /** Every letter the Sun's mail tool put on pat's screen, and when. */
  readonly sunShown: { t: Time; index: number; text: string }[];
  readonly uucp: { vax: UucpSystem; far: UucpSystem; onPhone: Signal<boolean>; calls: CallRecord[]; current: CallRecord | null };
  /** Letters in your friend's mailbox at hostvax. */
  readonly friendMail: Letter[];
  readonly compiles: CompileRecord[];
  readonly loadSamples: LoadSample[];
  /** The load averages now (1, 5 and 15 minutes). */
  load(): [number, number, number];
  /** Who is logged in now. */
  users(): string[];
  clock(): { hour: number; day: number; label: string; night: boolean };
  /** Type a command on someone's terminal when it wants one (the HUD's buttons). */
  type(id: string, text: string): void;
  /** Everyone at a terminal touches their file and runs make, at once. */
  everyoneCompiles(): void;
  /** ann prints the project's code (and reads it with a pen). */
  printProject(): void;
  readonly changed: Emitter<void>;
  stats(): ZStats;
}

const DOES: Record<Step, Doer> = {
  write: 'person', // you type the letter at your VT100
  encode: 'machine', // the VT100's keyboard: ASCII
  send: 'machine', // Mail, sendmail and uux: a job in the UUCP spool
  carry: 'machine', // Bell 103 modems on a night call (and the Ethernet to the Sun)
  route: 'person', // you spell out hostvax!friend; the aliases and hosts are kept by hand
  hold: 'machine', // the spool in /usr/spool/uucp, until the call
  deliver: 'machine', // rmail at hostvax, into your friend's mailbox
  decode: 'machine', // the mail program on your friend's terminal
  understand: 'person', // your friend, in the morning
  reply: 'none',
};

/** The time of day with milliseconds, for the Paper rows: 13:31:02.137. */
function clockMs(hour: number): string {
  const ms = Math.round(hour * 3600 * 1000);
  const h = Math.floor(ms / 3_600_000) % 24;
  const m = Math.floor(ms / 60_000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}

export function createLab(ctx: ModelContext): ZModel {
  const { sim, courier, wire, paper } = ctx;
  sim.calendar = LAB_DATE;
  sim.clockStart = START_HOUR;
  const script = ctx.params.script !== false;
  const changed = new Emitter<void>();
  const timers = new Set<EventHandle>();
  const offs: (() => void)[] = [];
  const later = (dt: Time, fn: () => void, label: string) => {
    const h = sim.after(
      Math.max(0, dt),
      () => {
        timers.delete(h);
        fn();
      },
      label,
    );
    timers.add(h);
    return h;
  };
  const clock = () => {
    const hour = sim.timeOfDay() ?? START_HOUR;
    const day = Math.floor((START_HOUR + sim.now / 3.6e9) / 24);
    const d = sim.dateLabel() ?? '';
    return { hour, day, label: `${d} ${formatTimeOfDay(hour)}`, night: hour >= 19 || hour < 7 };
  };

  // ---- the band printer and its driver ---------------------------------------------------------------------------------------
  const printer = new LinePrinter(sim, DEC_LP26_96);
  const lp = lprPackage(printer, { spl: ctx.params.spl === true });
  const driver = lp.driver;

  // ---- UUCP: the VAX's spool, its modem line, and the far university's machine --------------------------------------------------
  const vaxLine = new TerminalLine(sim, FORMATS.bell103, `${VAX_NAME}: its modem`);
  const farLine = new TerminalLine(sim, FORMATS.bell103, `${FAR_NAME}: its modem`);
  const vaxUucp = new UucpSystem(sim, VAX_NAME, PEOPLE.map((p) => p.name));
  const farUucp = new UucpSystem(sim, FAR_NAME, [FRIEND]);
  vaxUucp.addNeighbor({ name: FAR_NAME, phone: FAR_PHONE, callAt: null });
  farUucp.addNeighbor({ name: VAX_NAME, phone: VAX_PHONE, callAt: null });
  const vaxMachine: UucpMachine = { sys: vaxUucp, port: vaxLine.port, td: vaxLine.toTerminal, rd: vaxLine.toHost, phone: VAX_PHONE };
  const farMachine: UucpMachine = { sys: farUucp, port: farLine.port, td: farLine.toTerminal, rd: farLine.toHost, phone: FAR_PHONE };
  farUucp.mail(INBOUND.from, INBOUND.to, INBOUND.text);
  const onPhone = boolSignal(sim, `${VAX_NAME}: on the telephone`, false);
  const calls: CallRecord[] = [];
  let current: CallRecord | null = null;

  // ---- the lab's Ethernet: the VAX's tap (the Sun takes its own, at 38 m) --------------------------------------------------------
  const net = new Network(sim, 'the lab’s Ethernet');
  const ether = net.segment(ETHERNET_1980, { lengthM: 50, name: 'the lab’s thick Ethernet' });
  const vaxNode = new IpNode(net, VAX_NAME, `${VAX_NAME} (the VAX)`);
  vaxNode.addEthernet(ether.attach(vaxNode, 6, { mac: '08-00-2b-00-00-02' }), { addr: VAX_ADDR });

  // ---- the VAX ---------------------------------------------------------------------------------------------------------------
  const unix = new UnixSystem(sim, {
    hostname: VAX_NAME,
    edition: LAB_EDITION,
    machine: LAB_VAX,
    users: PEOPLE.map((p) => ({ name: p.name, uid: p.uid, gid: 10, files: { '.profile': PROFILE } })),
    lines: TERMINAL_PEOPLE.length,
    motd: MOTD,
    crontab: CRONTAB,
    packages: [
      makePackage(),
      bsdPackage(),
      lp.pkg,
      // sendmail speaks SMTP itself over a TCP socket (4.3BSD's IPC mailer); UUCP's spool and calls are the bench's
      mailPackage({
        aliases: ALIASES,
        hosts: HOSTS,
        lsys: LSYS,
        sockets: true,
        hooks: {
          uux: (from, address, letter) => {
            const r = vaxUucp.mail(from, address, letter);
            changed.emit();
            return r === 'queued' ? '' : `no line to ${address.split('!')[0]}`;
          },
          work: (system) => vaxUucp.jobsFor(system).length,
          call: (system, done) => placeCall(system, done),
        },
      }),
    ],
  });
  const kernel = unix.kernel;
  const fs = unix.fs;
  // the project: its s-files in /usr/proj/SCCS (version 1.1 by each owner, a month ago), a working directory for each person
  const date11 = '86/09/15 10:00:00';
  fs.mkdir('/usr/proj', { mode: 0o775, uid: 101, gid: 10 });
  fs.mkdir('/usr/proj/SCCS', { mode: 0o777, uid: 101, gid: 10 });
  for (const f of PROJECT) {
    const lines = f.text.split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    const owner = PEOPLE.find((p) => p.name === f.owner)!;
    fs.writeFile(`/usr/proj/SCCS/s.${f.file}`, writeSFile(newSFile(lines, f.owner, date11)), { mode: 0o444, uid: owner.uid, gid: 10 });
  }
  const old = fs.clock() - 3 * 86400;
  for (const p of TERMINAL_PEOPLE) {
    const dir = `/usr/${p.name}/proj`;
    fs.mkdir(dir, { mode: 0o755, uid: p.uid, gid: 10 });
    fs.writeFile(`${dir}/Makefile`, makefileFor(), { mode: 0o644, uid: p.uid, gid: 10, mtime: old });
    // every file as get leaves it, read-only; the person's own one is checked out for editing in the day
    for (const f of PROJECT) fs.writeFile(`${dir}/${f.file}`, f.text, { mode: 0o444, uid: p.uid, gid: 10, mtime: old });
  }

  // ---- the five VT100s ------------------------------------------------------------------------------------------------------------
  const terms: LabTerminal[] = TERMINAL_PEOPLE.map((p) => {
    const term = new GlassTerminal(sim, { kind: 'vt100', name: `${p.name}’s VT100`, line: new TerminalLine(sim, glassFormat(9600), unix.lineName(p.line!)) });
    unix.attach(p.line!, term.port);
    const typist = new GlassTypist(sim, term, { cps: 4 });
    return { person: p, term, typist, tty: () => unix.tty(p.line!) };
  });
  const terminal = (id: string) => terms.find((t) => t.person.id === id) ?? null;

  // ---- the VAX on the Ethernet: 4.3BSD's sockets and TCP/IP (its socket buffers 4096 bytes, 4.3BSD's tcp_sendspace) ------------------
  // (made after the terminal lines, so the pseudo-terminals it adds come after tty00–tty04)
  const vaxInet = new UnixInet(unix, { node: vaxNode, hosts: HOSTS, sendspace: 4096, recvspace: 4096 });
  // the VAX is the Sun's "mailhost": letters from pat's mail tool come in by SMTP on port 25 (I5's mail host)
  const vaxMailHost = acceptMail(unix, vaxInet);

  // ---- pat's Sun: I5's Sun-3/50 with its own disk, on the same Ethernet; its own mail host for pat's mail --------------------------
  const sun = new SunWorkstation(sim, {
    hostname: SUN_NAME,
    net,
    segment: ether,
    tapAt: 38,
    addr: SUN_ADDR,
    hosts: HOSTS,
    users: [{ name: 'pat', uid: PEOPLE.find((p) => p.id === 'pat')!.uid, gid: 10, files: SUN_FILES }],
    mailhost: true,
    mouseAt: SUN_MOUSE_AT,
  });
  const sunMail: Received[] = [];
  offs.push(
    sun.mail!.delivered.on((d) => {
      sunMail.push(d.received);
      changed.emit();
    }),
  );
  const sunTools = () => [...sun.ws.tools.values()].map((t) => t.content);
  const sunMailTool = (): MailWindow | null => (sunTools().find((c) => c instanceof MailWindow) as MailWindow | undefined) ?? null;
  /** A terminal window on the Sun by its title ('shell: pat', 'editor: ed notes'). */
  const sunWindow = (title: string): TtyWindow | null => (sunTools().find((c) => c instanceof TtyWindow && c.win.title.startsWith(title)) as TtyWindow | undefined) ?? null;
  // what the mail tool puts on the screen, letter by letter (a new mail tool each time pat starts the windows)
  const sunShown: { t: Time; index: number; text: string }[] = [];
  const watched = new WeakSet<MailWindow>();
  offs.push(
    sun.ws.windowsChanged.on(() => {
      const mw = sunMailTool();
      if (!mw || watched.has(mw)) return;
      watched.add(mw);
      offs.push(
        mw.shown.on(({ index, text }) => {
          sunShown.push({ t: sim.now, index, text });
          if (sunShown.length > 200) sunShown.splice(0, 100);
          changed.emit();
        }),
      );
    }),
  );

  // ---- the people -------------------------------------------------------------------------------------------------------------------
  const actors = PEOPLE.map((p) => {
    const t = terminal(p.id);
    return new Actor(p, { sim, clock, term: t?.term ?? null, typist: t?.typist ?? null, tty: t ? t.tty : null, changed: () => changed.emit() });
  });
  const actor = (id: string) => actors.find((a) => a.id === id)!;

  // ---- compiles: every cc from start to end ---------------------------------------------------------------------------------------
  const compiles: CompileRecord[] = [];
  const running = new Map<Proc, CompileRecord>();
  const nameOf = (uid: number) => PEOPLE.find((p) => p.uid === uid)?.name ?? String(uid);
  const loggedIn = () => terms.filter((t) => kernel.procs.some((p) => p.alive && p.tty === t.tty() && p.uid === t.person.uid)).map((t) => t.person.name);
  offs.push(
    kernel.execed.on(({ p, path, argv }) => {
      if (path !== '/bin/cc') return;
      const rec: CompileRecord = { who: nameOf(p.uid), file: argv.slice(1).join(' '), pid: p.pid, t0: sim.now, t1: null, cpu: 0, together: running.size + 1, users: loggedIn().length };
      running.set(p, rec);
      compiles.push(rec);
      for (const r of running.values()) r.together = Math.max(r.together, running.size);
      changed.emit();
    }),
    kernel.exited.on((p) => {
      const rec = running.get(p);
      if (!rec) return;
      running.delete(p);
      rec.t1 = sim.now;
      rec.cpu = p.utime + p.stime + p.cutime + p.cstime;
      changed.emit();
    }),
  );

  // ---- the load, every five minutes, for the board -------------------------------------------------------------------------------
  const bsd = bsdStatsOf(kernel);
  const loadSamples: LoadSample[] = [];
  const sample = () => {
    loadSamples.push({ t: sim.now, hour: clock().hour + clock().day * 24, load: bsd.loadav(), users: loggedIn().length, compiling: running.size });
    if (loadSamples.length > 6000) loadSamples.splice(0, 1000);
  };
  offs.push(sim.every(sec(30), sample, 'the load is sampled', 0));

  // ---- the night's call: uucico asks, the calling unit dials, the modems talk ------------------------------------------------------
  const uucpBytes = wire.bytes({ id: 'uucp', label: 'The night’s UUCP call: what each uucico said (tx: labvax; rx: hostvax)' });
  const phoneTrack = wire.track({ id: 'phone', label: 'labvax’s modem: on a call', kind: 'digital', high: 'on a call', low: 'idle' });
  offs.push(phoneTrack.bind(onPhone));
  const placeCall = (system: string, done: (ok: boolean, summary: string) => void) => {
    if (system !== FAR_NAME) return done(false, `${system} is not in L.sys`);
    if (onPhone.value) return done(false, 'the line is in use');
    onPhone.set(true);
    const call = new UucpCall(sim, vaxMachine, farMachine, { noise: LINE_NOISE.ordinary, numberFor: (n) => (n === FAR_PHONE ? farMachine : n === VAX_PHONE ? vaxMachine : null) });
    const rate = rateAt(sim.timeOfDay() ?? 0);
    const rec: CallRecord = { startedAt: sim.now, endedAt: null, ok: null, why: '', out: 0, in: 0, minutes: 0, cost: 0, rate: rate.name, call };
    calls.push(rec);
    current = rec;
    call.said.on((x) => uucpBytes.push(`${x.who}: ${x.text}\n`, x.who === VAX_NAME ? 'tx' : 'rx', x.t));
    call.changed.on(() => changed.emit());
    call.done.on(({ ok, why, result }) => {
      rec.endedAt = sim.now;
      rec.ok = ok;
      rec.why = why;
      rec.out = result?.sent.length ?? 0;
      rec.in = call.called?.jobsSent ?? 0;
      rec.minutes = Math.ceil((sim.now - rec.startedAt) / minutes(1));
      rec.cost = rec.minutes * rate.factor;
      onPhone.set(false);
      if (current === rec) current = null;
      changed.emit();
      done(ok, `${rec.out} out, ${rec.in} in, ${rec.minutes} min at the ${rate.name}`);
      later(sec(1), () => call.dispose(), 'the call is put away');
    });
    changed.emit();
  };

  // the spool as files, beside UUCP's own record of it; uuxqt's rmail for what comes in
  let inbound = 0;
  const seenIn = new Map<string, number>();
  offs.push(
    vaxUucp.events.on((e) => {
      if ((e.what === 'queued' || e.what === 'forwarded') && e.job) {
        fs.writeFile(`/usr/spool/uucp/${e.job.data.name}`, e.job.data.body, { mode: 0o640, uid: 1, gid: 1 });
        fs.writeFile(`/usr/spool/uucp/${e.job.exec.name}`, e.job.exec.body, { mode: 0o640, uid: 1, gid: 1 });
      }
      if (e.what === 'sent' && e.job) {
        fs.remove(`/usr/spool/uucp/${e.job.data.name}`);
        fs.remove(`/usr/spool/uucp/${e.job.exec.name}`);
      }
      if (e.what === 'delivered') {
        // a letter came in on the call for someone here: uuxqt runs rmail with it
        for (const [user, box] of vaxUucp.mailboxes) {
          const n = seenIn.get(user) ?? 0;
          for (const l of box.slice(n)) {
            const file = `/usr/spool/uucp/X.in${++inbound}`;
            const [who, ...path] = l.from.split('!').reverse();
            const fromLine = `From ${who} ${dateText(sim)} remote from ${path.reverse().join('!') || FAR_NAME}\n`;
            fs.writeFile(file, fromLine + l.body + '\n', { mode: 0o600 });
            kernel.spawn('/bin/sh', ['sh', '-c', `rmail ${user} <${file}; rm ${file}`], { uid: 0 });
          }
          seenIn.set(user, box.length);
        }
      }
      changed.emit();
    }),
  );

  // ---- the message ------------------------------------------------------------------------------------------------------------------
  const typedTexts: string[] = [];
  let queuedAt: Time | null = null;
  let arrivedAt: Time | null = null;
  let carrying = false;
  offs.push(
    vaxUucp.events.on((e) => {
      if (e.what === 'queued' && e.job?.what === 'mail' && typedTexts.some((t) => e.job!.data.body.includes(t))) {
        queuedAt ??= sim.now;
        courier.record('send', 'machine', 'Mail, sendmail and uux on labvax', `a UUCP job for ${FAR_NAME}: ${e.job.data.name} and ${e.job.exec.name} (rmail ${FRIEND})`);
        courier.record('route', 'person', 'you, spelling out the path (and the team’s alias, kept by hand)', `${FAR_NAME}!${FRIEND}; team: ${ALIASES.split('\n')[1].replace('team: ', '')}`);
        courier.record('hold', 'machine', '/usr/spool/uucp on labvax', `waiting for the night’s call (L.sys: ${FAR_NAME} Night)`);
      }
      if (e.what === 'sent' && e.job?.what === 'mail' && typedTexts.some((t) => e.job!.data.body.includes(t))) {
        courier.record('carry', 'machine', 'two Bell 103 modems on a night call, 300 bits a second', `the g protocol: ${e.job.data.name} in 64-byte packets`);
      }
    }),
    farUucp.events.on((e) => {
      if (e.what !== 'delivered') return;
      const box = farUucp.mailboxes.get(FRIEND) ?? [];
      const l = box[box.length - 1];
      if (!l) return;
      const body = splitHeaders(l.body).body;
      const text = typedTexts.find((t) => body.includes(t));
      if (text === undefined) return;
      arrivedAt ??= sim.now;
      courier.receive(text);
      courier.record('deliver', 'machine', `rmail at ${FAR_NAME}`, `into ${FRIEND}’s mailbox, from ${l.from}`);
      courier.record('decode', 'machine', `the mail program at ${FAR_NAME}`, text);
      const tod = sim.timeOfDay() ?? 9;
      const wait = tod >= 8 && tod < 22 ? hours(0.3) : hours(((8.5 - tod + 24) % 24) || 0.3);
      later(wait, () => courier.record('understand', 'person', 'your friend, in the morning', text), 'your friend reads the letter');
      changed.emit();
    }),
  );

  /** You write the team's letter: log in if need be, Mail team hostvax!friend, the text, a full stop. */
  const carry = (opts?: { maxChars?: number }) => {
    if (courier.allSent || carrying) return;
    const rest = Array.from(courier.remaining());
    const n = Math.min(opts?.maxChars ?? Infinity, rest.length);
    if (n <= 0) return;
    const text = rest.slice(0, n).join('');
    carrying = true;
    const you = actor('you');
    const steps: ActStep[] = [];
    const logged = isLoggedIn('you');
    if (you.where !== 'desk') steps.push(walk('desk'));
    if (!logged) steps.push(line('you'), think(2, 'reading'));
    let typed = '';
    steps.push(
      line(`Mail ${TEAM_ADDRESS}`),
      line('from the lab'),
      {
        k: 'type',
        text: text.replace(/\n/g, '\r'),
        each: (ch) => {
          typed += ch;
          courier.advance(1);
          courier.record('write', 'person', 'you, at your VT100', typed.slice(-120));
          courier.record('encode', 'machine', 'the VT100’s keyboard: ASCII, 9600 baud to the VAX', encodeAscii(typed.slice(-12), { version: 1967 }).map((u) => u.code).join(' '));
        },
      },
      { k: 'do', fn: () => typedTexts.push(text) },
      // the last line of the letter ends with RETURN; a full stop alone ends the letter
      { k: 'type', text: '\r' },
      line('.'),
      think(20, 'reading'),
      // and a copy on paper: the team's copy in your own mailbox, to the printer
      line(`lpr /usr/spool/mail/you`),
      { k: 'do', fn: () => (carrying = false) },
    );
    you.interject(steps);
  };

  // ---- pat at the Sun: its own keyboard and mouse (nothing is done to the Sun that a hand didn't do) -----------------------------
  /** pat's hand pushes the mouse across its pad until the cursor is at (x, y), in a few strokes over a third of a second: when it is there. */
  const glide = (x: number, y: number, dur: Time = ms(320)): Time => {
    const from = sun.aim;
    const n = 6;
    for (let k = 1; k <= n; k++) later((dur * k) / n, () => sun.pointTo(from.x + ((x - from.x) * k) / n, from.y + ((y - from.y) * k) / n), 'pat moves the mouse');
    // the last sample needs a moment on the mouse's line (three bytes at 1200 baud)
    return sim.now + dur + ms(60);
  };
  let patBusy: Time = 0;
  /** pat does something with the Sun's keyboard or mouse, and is busy until it is done (`act` says when). */
  const atSun = (doing: Doing, act: () => Time | void): ActStep[] => [
    {
      k: 'do',
      fn: () => {
        patBusy = act() ?? sim.now;
      },
    },
    { k: 'until', pred: () => sim.now >= patBusy, max: 120, doing },
  ];
  /** Point at a place (found when the step comes) and press the left button there. */
  const patClicks = (where: () => { x: number; y: number; w: number; h: number } | null): ActStep[] => [
    ...atSun('waiting', () => {
      const r = where();
      return r ? glide(r.x + r.w / 2, r.y + r.h / 2) : undefined;
    }),
    ...atSun('waiting', () => (where() ? sun.click(0) + ms(150) : undefined)),
  ];
  const consoleSaysLogin = () => /login: *$/.test(sun.consoleText().trimEnd() + ' ');
  /** At the Sun's console: pat types the name on its keyboard; .profile starts the window system, ~/.suntools the windows. */
  const patLogsIn: ActStep[] = [
    { k: 'until', pred: () => sun.sessionUser === 'pat' || (!sun.ws.active && consoleSaysLogin()), max: 120, doing: 'waiting' },
    ...atSun('typing', () => (sun.sessionUser === 'pat' ? undefined : sun.login('pat'))),
    { k: 'until', pred: () => sun.sessionUser === 'pat' && !!sunMailTool() && !!sunWindow('editor') && !sun.queue.busy, max: 120, doing: 'waiting' },
  ];
  /** pat points into the editor's window (the keyboard follows the pointer) and adds a line to the notes with ed. */
  const patEdits: ActStep[] = [
    ...atSun('waiting', () => {
      const w = sunWindow('editor')?.win;
      return w ? glide(w.rect.x + 220, w.rect.y + 140) : undefined;
    }),
    ...atSun('typing', () => (sunWindow('editor') ? sun.type(SUN_EDIT, { cps: 4 }) + ms(300) : undefined)),
  ];
  /** In the morning: Check in the mail tool, read the newest letter; Back, read the one before. */
  const patReadsMail: ActStep[] = [
    ...patClicks(() => sunMailTool()?.buttonAt('check') ?? null),
    think(12 * 60, 'reading'),
    ...patClicks(() => sunMailTool()?.buttonAt('back') ?? null),
    think(12 * 60, 'reading'),
  ];

  // ---- the day ----------------------------------------------------------------------------------------------------------------------
  const BIG = 10 + 55 / 60;
  if (script) {
    const e = EDITS;
    // you: at your desk from nine (your keyboard is the terminal's: log in yourself, or you are logged in at two
    // past); at five to eleven you compile with everyone
    actor('you').run([
      ...arrive('you').slice(0, 2),
      at(9 + 2 / 60),
      { k: 'until', pred: () => actor('you').atPrompt, max: 60 },
      {
        k: 'do',
        fn: () => {
          if (!isLoggedIn('you')) actor('you').run([line('you'), line('cd proj')]);
        },
      },
    ]);
    later(hours(BIG - START_HOUR), () => actor('you').run([line('cd; cd proj; sccs get count.c; make')]), 'you compile with everyone');
    later(hours(18.1 - START_HOUR), () => {
      if (!carrying) actor('you').run(leave());
    }, 'you go home');
    actor('ann').run([
      at(9.25),
      ...arrive('ann'),
      line('cd proj'),
      ...editAndMake('table', 'table.c', `/${e.ann[0].find}/${e.ann[0].ed}p`),
      ...deltaIn('table.c', e.ann[0].comment),
      at(10.3),
      line('Mail sam'),
      line('lunch'),
      line('Noon at the union?'),
      line('.'),
      at(BIG),
      line('sccs get table.c; make'),
      at(13.5),
      // the whole project's code, to read on paper with a pen
      line('lpr *.c'),
      walk('printer'),
      { k: 'until', pred: () => !driver.open && printer.busy === false, max: 900, doing: 'waiting' },
      { k: 'hold', what: 'paper' },
      walk('desk'),
      think(20 * 60, 'pen'),
      { k: 'hold', what: null },
      at(15),
      line('sccs edit table.c'),
      line('ed table.c'),
      line(`/${e.ann[1].find}/${e.ann[1].ed}p`),
      line('w'),
      line('q'),
      line('make table'),
      ...deltaIn('table.c', e.ann[1].comment),
      at(17.5),
      ...leave(),
    ]);
    actor('sam').run([
      at(9.4),
      ...arrive('sam'),
      line('cd proj'),
      ...editAndMake('primes', 'primes.c', `/${e.sam[0].find}/${e.sam[0].ed}p`),
      ...deltaIn('primes.c', e.sam[0].comment),
      at(10.5),
      line('who'),
      at(BIG),
      line('sccs get primes.c; make &'),
      think(6, 'waiting'),
      line('ps aux'),
      think(90, 'reading'),
      at(11.6),
      // Berkeley Mail: the headers, RETURN for the first letter, q (what was read goes to mbox)
      line('mail'),
      line(''),
      think(20, 'reading'),
      line('q'),
      at(12),
      walk('door'),
      walk('away'),
      at(13),
      walk('desk'),
      line('uptime'),
      at(17.25),
      ...leave(),
    ]);
    actor('liz').run([
      at(9.55),
      ...arrive('liz'),
      line('cd proj'),
      ...editAndMake('rev', 'rev.c', `/${e.liz[0].find}/${e.liz[0].ed}p`),
      at(BIG),
      // her rev.c is still checked out (and made): make builds the others' programs
      think(9, 'thinking'),
      line('make'),
      ...coffee(6),
      { k: 'hold', what: null },
      ...deltaIn('rev.c', e.liz[0].comment),
      at(16),
      line('uptime'),
      at(17.75),
      ...leave(),
    ]);
    actor('raj').run([
      at(10.3),
      ...arrive('raj'),
      line('cd proj'),
      ...editAndMake('sort', 'sort.c', `/${e.raj[0].find}/${e.raj[0].ed}p`),
      ...deltaIn('sort.c', e.raj[0].comment),
      at(BIG),
      line('sccs get sort.c; make'),
      at(14),
      line('lpq'),
      at(18.2),
      ...coffee(10),
      { k: 'hold', what: null },
      at(21.5),
      line('uptime'),
      line('sccs edit sort.c'),
      line('ed sort.c'),
      line(`/${e.raj[1].find}/${e.raj[1].ed}p`),
      line('w'),
      line('q'),
      line('make sort'),
      line('sort'),
      ...deltaIn('sort.c', e.raj[1].comment),
      line('ps aux'),
      at(23.4),
      ...leave(),
    ]);
    // pat: logs in at the Sun's console, works in its windows, goes home leaving the window system up (the mail tool keeps
    // looking for mail through the night), and reads the night's mail in the mail tool in the morning
    actor('pat').run([
      at(9.3),
      walk('desk'),
      ...patLogsIn,
      think(3 * 3600, 'reading'),
      at(12),
      walk('door'),
      walk('away'),
      at(13.2),
      walk('desk'),
      ...patEdits,
      think(3600, 'reading'),
      at(17),
      walk('door'),
      walk('away'),
      at(8.7, 1),
      walk('desk'),
      ...patReadsMail,
    ]);
  }

  /** Is this person's shell running on their terminal? */
  function isLoggedIn(id: string): boolean {
    const t = terminal(id);
    return !!t && kernel.procs.some((p) => p.alive && p.tty === t.tty() && p.uid === t.person.uid);
  }

  const everyoneCompiles = () => {
    for (const t of terms) {
      const f = PROJECT.find((p) => p.owner === t.person.id)!;
      const a = actor(t.person.id);
      const steps: ActStep[] = [];
      if (a.where !== 'desk') steps.push(walk('desk'));
      if (!isLoggedIn(t.person.id)) steps.push(line(t.person.name));
      steps.push(line(`cd; cd proj; sccs get ${f.file}; make`));
      a.interject(steps);
    }
  };

  /** ann prints the whole project on the band printer (logging in first if she must), and goes to fetch it. */
  const printProject = () => {
    const a = actor('ann');
    const steps: ActStep[] = [];
    if (a.where !== 'desk') steps.push(walk('desk'));
    if (!isLoggedIn('ann')) steps.push(line('ann'));
    steps.push(line('cd; cd proj; lpr *.c'), walk('printer'), { k: 'until', pred: () => !driver.open && !printer.busy, max: 900, doing: 'waiting' }, { k: 'hold', what: 'paper' }, walk('desk'), think(15 * 60, 'pen'), { k: 'hold', what: null });
    a.interject(steps);
  };

  // ---- Wire lens -------------------------------------------------------------------------------------------------------------------
  wire.span = sec(4);
  traceGlass(wire, terminal('you')!.term, { prefix: 'tty00 (yours): ', host: VAX_NAME });
  // SMTP: what labvax's sendmail wrote to its socket (tx) and read from it, the Sun's answers (rx), line by line
  const smtpBytes = wire.bytes({ id: 'smtp', label: 'SMTP over TCP/IP on the lab’s Ethernet: labvax’s sendmail on its socket (tx), the Sun’s answers (rx)' });
  offs.push(
    vaxInet.events.on((e) => {
      if (e.prog !== 'sendmail' || !e.data || (e.call !== 'write' && e.call !== 'read')) return;
      const out = e.call === 'write';
      for (const l of e.data.split('\r\n')) if (l) smtpBytes.push(`${out ? VAX_NAME : SUN_NAME}: ${l}\n`, out ? 'tx' : 'rx', e.t);
    }),
  );
  const lpTrack = wire.track({ id: 'lp-intr', label: 'The LP11’s interrupt request (printer ready, IENABLE set)', kind: 'digital', high: 'asking', low: '—' });
  const lpSignal = boolSignal(sim, 'lp: interrupt asked', false);
  offs.push(lpTrack.bind(lpSignal));

  // ---- Paper lens: the printer driver, step by step ------------------------------------------------------------------------------
  paper.define('The printer driver, step by step (lp.c on the VAX)', [
    { key: 'when', label: 'Time', predict: false, hint: 'the time of day, to the millisecond' },
    { key: 'who', label: 'Who runs', predict: false, hint: 'the process in lpwrite, or the printer’s interrupt (lpintr)' },
    { key: 'line', label: 'Line of lp.c', predict: false },
    { key: 'ipl', label: 'IPL', hint: 'the processor’s priority: 0 for a process, 20 (0x14) inside spl4() and for the printer’s interrupt' },
    { key: 'cnt', label: 'cnt', hint: 'lpwrite’s register: the count it read, plus what it has added since' },
    { key: 'count', label: 'lp_count', hint: 'the count in memory: what the driver believes is waiting' },
    { key: 'ring', label: 'in the ring', hint: 'characters really waiting: put in by lpwrite and not yet given to the printer' },
    { key: 'printer', label: 'Printer', predict: false },
    { key: 'note', label: 'Note', predict: false },
  ]);
  const lpSteps: LpStep[] = [];
  offs.push(
    driver.trace.on((s) => {
      lpSteps.push(s);
      if (lpSteps.length > 4000) lpSteps.splice(0, 1000);
      lpSignal.set(!!s.held);
      paper.row(
        {
          when: clockMs(sim.timeOfDay(s.t) ?? 0),
          who: s.who === 'interrupt' ? 'interrupt: lpintr' : `${s.by}, ${s.routine}`,
          line: s.line,
          ipl: s.ipl,
          cnt: s.cnt === null ? '' : s.cnt,
          count: s.count,
          ring: s.ring,
          printer: s.printer,
          note: s.note,
        },
        s.note,
      );
    }),
    driver.changed.on(() => changed.emit()),
  );

  // ---- the adapter -------------------------------------------------------------------------------------------------------------------
  const adapter: StationAdapter = {
    does: DOES,
    code: 'ASCII: typed at a VT100, kept in files, sent by UUCP over a Bell 103 at night (and by SMTP to the Sun)',
    encode: (t) => encodeAscii(t, { version: 1967 }),
    decode: (u) => decodeAscii(u, { version: 1967 }),
    carry,
  };

  const friendMail = () => farUucp.mailboxes.get(FRIEND) ?? [];
  const compileS = (r: CompileRecord) => (r.t1 === null ? null : (r.t1 - r.t0) / 1e6);
  const stats = (): ZStats => {
    const done = compiles.filter((c) => c.t1 !== null);
    const alone = done.filter((c) => c.together === 1);
    const together = done.filter((c) => c.together >= 5);
    const night = done.filter((c) => {
      const h = ((sim.timeOfDay(c.t0) ?? 12) + 24) % 24;
      return (h >= 19 || h < 7) && c.together === 1;
    });
    const max = (l: CompileRecord[]) => (l.length ? Math.max(...l.map((c) => compileS(c)!)) : null);
    const min = (l: CompileRecord[]) => (l.length ? Math.min(...l.map((c) => compileS(c)!)) : null);
    const nightLoads = loadSamples.filter((s) => s.hour % 24 >= 22 || s.hour % 24 < 6);
    return {
      compiles: done.length,
      aloneS: min(alone),
      togetherS: max(together),
      nightS: min(night),
      peakLoad: Math.max(0, ...loadSamples.map((s) => s.load[0])),
      nightLoad: nightLoads.length ? Math.max(...nightLoads.map((s) => s.load[0])) : null,
      calls: calls.filter((c) => c.endedAt !== null).length,
      callMinutes: calls.reduce((a, c) => a + c.minutes, 0),
      cost: calls.reduce((a, c) => a + c.cost, 0),
      queuedAt,
      arrivedAt,
      handKept: [HOSTS, ALIASES, LSYS].reduce((a, t) => a + t.split('\n').filter((l) => l.trim() && !l.startsWith('#')).length, 0),
      lostUpdates: driver.stats.lostUpdates,
    };
  };

  const state = (): Record<string, unknown> => {
    const c = clock();
    const l = bsd.loadav();
    return {
      now: c.label,
      'logged in': loggedIn().join(', ') || 'nobody',
      'load average': l.map((v) => v.toFixed(2)).join(', '),
      'compiles running': running.size,
      'compiles done': compiles.filter((x) => x.t1 !== null).length,
      printer: driver.open ? 'printing' : printer.busy ? 'finishing a line' : 'idle',
      'printer driver': driver.spl ? 'with spl4 round the count' : 'as the lab wrote it (no spl)',
      'lost updates': driver.stats.lostUpdates,
      'UUCP spool': vaxUucp.spool.length,
      'calling now': current ? `${VAX_NAME} → ${FAR_NAME}` : 'nobody',
      'letters at hostvax for friend': friendMail().length,
      'letters on the Sun': sunMail.length,
      'pat’s Sun': sun.sessionUser ? `${sun.sessionUser} in the window system, ${sun.ws.desk.windows.length} windows` : sun.ws.active ? 'starting the windows' : 'at its console’s login:',
    };
  };

  return {
    adapter,
    unix,
    kernel,
    terms,
    terminal,
    actors,
    actor,
    printer,
    driver,
    lpSteps,
    setSpl(on: boolean) {
      driver.spl = on;
      changed.emit();
    },
    net,
    ether,
    vaxNode,
    vaxInet,
    sun,
    sunNode: sun.node,
    sunMail,
    sunMailTool,
    sunShown,
    uucp: {
      vax: vaxUucp,
      far: farUucp,
      onPhone,
      calls,
      get current() {
        return current;
      },
    },
    get friendMail() {
      return friendMail();
    },
    compiles,
    loadSamples,
    load: () => bsd.loadav(),
    users: loggedIn,
    clock,
    type: (id, text) => actor(id).interject([line(text)]),
    everyoneCompiles,
    printProject,
    changed,
    stats,
    state,
    dispose() {
      for (const h of timers) sim.cancel(h);
      for (const off of offs) off();
      for (const a of actors) a.dispose();
      for (const c of calls) c.call.dispose();
      for (const t of terms) {
        t.typist.dispose();
        t.term.dispose();
      }
      sun.dispose();
      vaxMailHost.dispose();
      vaxInet.dispose();
      driver.dispose();
      printer.dispose();
      vaxUucp.dispose();
      farUucp.dispose();
      vaxLine.dispose();
      farLine.dispose();
      net.dispose();
      unix.dispose();
      changed.clear();
    },
  };
}
