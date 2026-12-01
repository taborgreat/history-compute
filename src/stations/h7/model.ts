/**
 * H7 · Sockets: Unix meets TCP/IP (4.2BSD, 1983), headless.
 *
 *   alder (192.0.2.1) ──il0── the lab's Ethernet ──il0── birch (192.0.2.2)
 *   a VAX-11/780, 4.2BSD                                  a VAX-11/780, 4.2BSD
 *   your VT100 on tty00                                   your friend's VT100 on tty00
 *
 * Two Unix machines (the Unix system, src/systems/unix) on one Ethernet
 * (H3's cable), each with its own TCP/IP (H4's, src/systems/net) built into
 * the kernel and reached through sockets (src/systems/unix/net). On birch
 * your friend runs recv, a C program that listens on port 2000 and prints
 * what comes; on alder you compile send.c and run it: what you type goes
 * through a socket to recv, as if into a file. Both machines also run the
 * 4.2BSD servers: rlogind (remote login through a pseudo-terminal) and the
 * echo server.
 *
 * The message: you type it into send on alder; send writes it into its
 * socket; TCP numbers it and IP carries it in Ethernet frames to birch;
 * recv's read gets it, and recv writes it onto your friend's screen.
 */
import { asciiCode, decodeAscii, encodeAscii } from '../../codes/ascii';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { ETHERNET_1980, Network, type EthernetPort, type EthernetSegment } from '../../systems/net';
import { IpNode, traceInternet, type TcpConnection } from '../../systems/net/tcpip';
import { GlassTerminal, GlassTypist, glassFormat } from '../../systems/terminal/glass';
import { TerminalLine } from '../../systems/terminal/line';
import { cLibraryOf, compileC, makeAout, UnixSystem } from '../../systems/unix';
import { BSD42, Desk, UnixInet, type DeskStep, type SockEvent } from '../../systems/unix/net';
import { BOUNCE_C, PORT, RECV_C, SEND_C } from './programs';

export const ALDER = { name: 'alder', addr: '192.0.2.1', mac: '08-00-2B-03-21-01', tap: 12 } as const;
export const BIRCH = { name: 'birch', addr: '192.0.2.2', mac: '08-00-2B-03-21-02', tap: 38 } as const;
export const CABLE_M = 50;

/** /etc/hosts on both machines: the host table gethostbyname read in 4.2BSD. */
export const ETC_HOSTS = `#
# Host database: an address, the official name, then any aliases.
# gethostbyname reads this file a line at a time.
#
${ALDER.addr}	${ALDER.name}
${BIRCH.addr}	${BIRCH.name}
`;

const MOTD = (host: string) => `4.2 BSD UNIX (${host})\n\n`;
const PROFILE = (host: string) => `PATH=:/usr/ucb:/bin:/usr/bin:/usr/local/bin\nPS1='${host}$ '\nTERM=vt100\nexport TERM\n`;



export interface Host {
  name: 'alder' | 'birch';
  addr: string;
  unix: UnixSystem;
  node: IpNode;
  /** Its transceiver on the cable. */
  tap: EthernetPort;
  inet: UnixInet;
  vt: GlassTerminal;
  typist: GlassTypist;
  desk: Desk;
  /** Who sits at its terminal. */
  user: 'you' | 'friend';
}

export interface H7Stats {
  /** Connections to port 2000 opened (their handshakes done). */
  connections: number;
  /** Bytes your programs wrote into sockets toward birch's port 2000, and recv has read. */
  bytesSent: number;
  bytesRead: number;
  /** Remote logins made (rlogind sessions), and how many are on now. */
  rlogins: number;
  rloginsOn: number;
  /** Segments TCP sent between the two, and Ethernet frames on the cable. */
  segments: number;
  frames: number;
}

export interface H7Model extends StationModel {
  readonly net: Network;
  readonly cable: EthernetSegment;
  readonly alder: Host;
  readonly birch: Host;
  readonly hosts: Host[];
  /** Which terminal your keyboard types on. */
  focus: 'alder' | 'birch';
  setFocus(h: 'alder' | 'birch'): void;
  /** Every socket call on both machines, newest last (the Paper lens has them as rows). */
  readonly calls: SockEvent[];
  /** What recv on birch has read from its sockets, and printed on your friend's screen. */
  readonly delivered: string;
  readonly shown: string;
  /** A program on alder has connected to birch's port 2000 (its handshake done). */
  readonly connected: boolean;
  /** A remote login has given a shell on the other machine. */
  readonly remoteShell: boolean;
  readonly changed: Emitter<void>;
  stats(): H7Stats;
  /** Type the message (what is left of it, or `maxChars` of it) into send on alder: compiling it first if need be. */
  sendMessage(maxChars?: number): void;
}

const DOES: Record<Step, Doer> = {
  write: 'person', // you type it at alder's VT100
  encode: 'machine', // the VT100's keys make ASCII codes
  send: 'machine', // send's write() into its socket; TCP numbers the bytes
  carry: 'machine', // IP datagrams in Ethernet frames on the lab's cable
  route: 'machine', // alder's IP: birch is on il0's own network; ARP finds its Ethernet address
  hold: 'machine', // the sockets' buffers, on both machines
  deliver: 'machine', // TCP on birch, in order, to recv's read()
  decode: 'machine', // recv writes the bytes to birch's VT100, which draws the characters
  understand: 'person', // your friend reads them
  reply: 'none',
};

/** One byte per character: ASCII (1967); a character it lacks goes as '?'. */
export function byteOf(ch: string): number {
  const c = asciiCode(ch, 1967);
  if (c !== null) return c;
  const u = encodeAscii(ch, { version: 1967, substitute: '?' });
  return u.length ? parseInt(u[0].code, 16) : 0x3f;
}

/** The C program as cc and ld would leave it: an a.out for the C machine. */
export function cAout(unix: UnixSystem, src: string, name: string): string {
  const k = unix.kernel;
  const obj = compileC(src, 4, (n) => cLibraryOf(k).has(n));
  obj.source = name;
  return makeAout({ text: obj.code.length * 3, data: obj.data.length }, `cvm:${JSON.stringify(obj)}\0`);
}

export function createSockets(ctx: ModelContext): H7Model {
  const { sim, courier, wire, paper } = ctx;
  sim.calendar = BSD42.calendar;
  sim.clockStart = 10;
  const changed = new Emitter<void>();
  const offs: (() => void)[] = [];

  // ---- the lab: one Ethernet, two VAXes ---------------------------------------------------------------------------------------------
  const net = new Network(sim, 'the lab');
  const cable = net.segment(ETHERNET_1980, { name: 'the lab’s Ethernet', lengthM: CABLE_M });
  const machine = (m: typeof ALDER | typeof BIRCH, user: 'you' | 'friend'): Host => {
    const unix = new UnixSystem(sim, {
      hostname: m.name,
      edition: BSD42,
      users: [
        { name: 'you', uid: 100, files: { '.profile': PROFILE(m.name) } },
        { name: 'friend', uid: 101, files: { '.profile': PROFILE(m.name) } },
      ],
      lines: 1,
      motd: MOTD(m.name),
    });
    const node = new IpNode(net, m.name, m.name);
    const tap = cable.attach(node, m.tap, { mac: m.mac });
    // 4.2BSD's driver for the Interlan NI1010 Ethernet board was 'il'
    node.addEthernet(tap, { addr: m.addr, name: 'il0' });
    const inet = new UnixInet(unix, { node, hosts: ETC_HOSTS, hostsEquiv: `${ALDER.name}\n${BIRCH.name}\n`, sendspace: 2048, recvspace: 2048 });
    inet.start(['rlogind', 'echod']);
    const vt = new GlassTerminal(sim, { kind: 'vt100', name: `${m.name} tty00`, line: new TerminalLine(sim, glassFormat(9600), `${m.name} tty00`) });
    unix.attach(0, vt.port);
    const typist = new GlassTypist(sim, vt, { cps: 6 });
    const host: Host = { name: m.name, addr: m.addr, unix, node, tap, inet, vt, typist, desk: null as unknown as Desk, user };
    host.desk = new Desk(sim, host);
    return host;
  };
  const alder = machine(ALDER, 'you');
  const birch = machine(BIRCH, 'friend');
  const hosts = [alder, birch];
  alder.unix.fs.writeFile('/usr/you/send.c', SEND_C, { mode: 0o644, uid: 100 });
  alder.unix.fs.writeFile('/usr/you/bounce.c', BOUNCE_C, { mode: 0o644, uid: 100 });
  birch.unix.fs.writeFile('/usr/friend/recv.c', RECV_C, { mode: 0o644, uid: 101 });
  // compiled earlier: your friend's recv (cc recv.c -o recv), and your echo client (cc bounce.c -o bounce)
  birch.unix.fs.writeFile('/usr/friend/recv', cAout(birch.unix, RECV_C, 'recv.c'), { mode: 0o755, uid: 101 });
  alder.unix.fs.writeFile('/usr/you/bounce', cAout(alder.unix, BOUNCE_C, 'bounce.c'), { mode: 0o755, uid: 100 });

  // people sit down: you log in on alder; your friend on birch, and starts recv
  alder.desk.run([{ kind: 'line', text: 'you' }]);
  birch.desk.run([{ kind: 'line', text: 'friend' }, { kind: 'line', text: 'recv' }]);
  let focus: 'alder' | 'birch' = 'alder';

  // ---- what the programs do with sockets ----------------------------------------------------------------------------------------------
  const calls: SockEvent[] = [];
  let delivered = '';
  let shown = '';
  let connected = false;
  let rlogins = 0;
  let remoteShell = false;
  let bytesSent = 0;
  let segments = 0;
  let frames = 0;
  /** Characters of the message sent from alder and not yet read on birch. */
  const inFlight: string[] = [];
  let sentText = '';
  let gotText = '';
  const isMissionConn = (c: TcpConnection | null | undefined, side: 'alder' | 'birch') =>
    !!c && (side === 'alder' ? c.remote.port === PORT : c.local.port === PORT);

  for (const h of hosts) {
    offs.push(
      h.inet.events.on((e) => {
        calls.push(e);
        if (calls.length > 600) calls.splice(0, calls.length - 400);
        paperRow(h, e);
        if (e.data) (e.call === 'write' ? bytesTrack[h.name] : bytesTrack[h.name]).push(e.data, e.call === 'write' ? 'tx' : 'rx');
        if (h === birch && e.call === 'read' && e.data && e.sock && isMissionConn(e.sock.conn, 'birch')) took(e.data);
        changed.emit();
      }),
      h.inet.changed.on(() => changed.emit()),
    );
  }
  offs.push(cable.burstEnded.on((b) => b.outcome === 'sent' && frames++));
  // connections to port 2000 from alder: the handshake done
  offs.push(
    alder.inet.tcp.events.on((e) => {
      if (!isMissionConn(e.conn, 'alder')) return;
      if (e.what === 'state' && e.conn.state === 'ESTABLISHED') {
        connected = true;
        changed.emit();
      }
      if (e.what === 'send' && e.seg) {
        segments++;
        if (e.seg.data.length && !e.seg.resent) sent(e.seg.data, e.conn);
      }
    }),
    birch.inet.tcp.events.on((e) => {
      if (e.what === 'send' && isMissionConn(e.conn, 'birch')) segments++;
      // a remote login: rlogind's connection opens
      if (e.what === 'state' && e.conn.state === 'ESTABLISHED' && e.conn.local.port === 513) rlogins++;
    }),
  );
  // what recv writes on your friend's screen: drawn once the line has carried it to the VT100, then read
  let toShow = false;
  let readTimer: EventHandle | null = null;
  offs.push(
    birch.unix.tty(0).wrote.on(({ p, data }) => {
      if (p.name !== 'recv') return;
      shown += data;
      if (gotText) toShow = true;
      changed.emit();
    }),
    birch.vt.port.drained.on(() => {
      if (!toShow) return;
      toShow = false;
      const text = gotText;
      courier.record('decode', 'machine', 'your friend’s VT100 on birch: the ASCII codes drawn as letters', text);
      sim.cancel(readTimer);
      // a moment to read it
      readTimer = sim.after(ms(400 + 60 * Math.min(200, text.length)), () => courier.record('understand', 'person', 'your friend, reading birch’s screen', text), 'your friend reads the screen');
    }),
  );
  // a shell on the far machine: a login process on a pseudo-terminal, reached by rlogin
  const checkRemote = () => {
    for (const h of hosts) {
      for (const p of h.unix.kernel.procs) {
        if (p.alive && p.tty && p.tty.name.startsWith('ttyp') && (p.name === 'sh' || p.name === '-sh')) remoteShell = true;
      }
    }
  };
  for (const h of hosts) offs.push(h.unix.kernel.execed.on(() => checkRemote()));

  /** The message moves on as TCP first sends its bytes from alder toward recv. */
  function sent(data: Uint8Array, c: TcpConnection) {
    bytesSent += data.length;
    let advanced = 0;
    for (const b of data) {
      const ch = courier.peek();
      if (ch !== null && byteOf(ch) === b) {
        courier.advance();
        inFlight.push(ch);
        sentText += ch;
        advanced++;
      }
    }
    if (!advanced) return;
    courier.record('write', 'person', 'you, at alder’s VT100', sentText);
    courier.record('encode', 'machine', 'the VT100’s keys: ASCII', Array.from(sentText.slice(0, 24), (ch) => byteOf(ch).toString(16).padStart(2, '0')).join(' ') + (sentText.length > 24 ? ' …' : ''));
    courier.record('send', 'machine', 'send, on alder: write() into its socket', `write(3, "${sentText.slice(-40)}", ${sentText.length})`);
    courier.record('carry', 'machine', 'IP datagrams in Ethernet frames, on the lab’s cable', `TCP ${ALDER.addr}.${c.local.port} → ${BIRCH.addr}.${PORT}, bytes numbered from ${(c.iss + 1) >>> 0}`);
    courier.record('route', 'machine', 'alder’s IP and ARP', `${BIRCH.addr} is on il0’s own network: straight to birch’s Ethernet address ${BIRCH.mac}`);
    courier.record('hold', 'machine', 'the sockets’ buffers', `alder’s send buffer keeps each byte until birch acknowledges it (${alder.inet.sendspace} bytes at most)`);
  }
  /** recv's read on birch: the bytes, in order. */
  function took(data: string) {
    delivered += data;
    let got = '';
    for (const ch of data) {
      const want = inFlight[0];
      if (want !== undefined && byteOf(want) === ch.charCodeAt(0)) {
        inFlight.shift();
        got += want;
      }
    }
    if (!got) return;
    gotText += got;
    courier.receive(got);
    courier.record('deliver', 'machine', 'TCP on birch, to recv’s read()', `read(4, buf, 512) = ${data.length}: "${gotText.slice(-40)}"`);
  }

  // ---- Wire lens: the segments between the two, and the bytes the programs wrote and read ------------------------------------------
  // a handshake and its data take a millisecond or two on the Ethernet: watch them in slow motion
  wire.span = ms(20);
  const lanes = [`alder (${ALDER.addr})`, `birch (${BIRCH.addr})`];
  const seqTrack = wire.sequence({ id: 'segments', label: 'TCP segments on the Ethernet: the handshake, the data, the acknowledgments', lanes });
  offs.push(traceInternet(net, seqTrack, { lane: (a) => (a === 'alder' ? lanes[0] : a === 'birch' ? lanes[1] : null) }));
  const bytesTrack = {
    alder: wire.bytes({ id: 'alder-bytes', label: 'alder: what its programs wrote into sockets (tx) and read out of them (rx)' }),
    birch: wire.bytes({ id: 'birch-bytes', label: 'birch: what its programs wrote into sockets (tx) and read out of them (rx)' }),
  };

  // ---- Paper lens: every socket call, and what the socket and its TCP were then -------------------------------------------------
  paper.define('Socket calls, machine by machine', [
    { key: 'host', label: 'Machine', predict: false },
    { key: 'prog', label: 'Process', predict: false },
    { key: 'call', label: 'Call' },
    { key: 'ret', label: 'Returns', hint: 'the descriptor, the count of bytes, 0, or -1 and the error' },
    { key: 'fds', label: 'Descriptors after', hint: 'the process’s open files: which are terminals, which sockets' },
    { key: 'tcp', label: 'TCP state', hint: 'the socket’s connection: LISTEN, SYN-SENT, ESTABLISHED, FIN-WAIT-1…' },
    { key: 'snd', label: 'Send buffer', hint: 'bytes written into the socket and not yet acknowledged' },
    { key: 'rcv', label: 'Receive buffer', hint: 'bytes that have arrived in order and not yet been read' },
  ]);
  function paperRow(h: Host, e: SockEvent) {
    const k = h.unix.kernel;
    const p = k.proc(e.pid);
    paper.row({
      host: h.name,
      prog: e.pid ? `${e.pid} ${e.prog}` : e.prog,
      call: `${e.call}(${e.args})`,
      ret: e.result,
      fds: p ? k.fdsOf(p) : '',
      tcp: e.sock?.tcpState ?? '',
      snd: e.sock ? e.sock.sendQueued : '',
      rcv: e.sock ? e.sock.recvQueued : '',
    });
  }

  // ---- auto-carry: you type the message into send ---------------------------------------------------------------------------------
  const sendMessage = (maxChars?: number) => {
    if (courier.allSent) return;
    const rest = Array.from(courier.remaining());
    const n = Math.min(maxChars ?? Infinity, rest.length);
    const text = rest
      .slice(0, n)
      .map((ch) => String.fromCharCode(byteOf(ch)))
      .join('');
    const steps: DeskStep[] = [];
    // recv must be waiting on birch: your friend starts it again if it isn't
    if (!birch.unix.kernel.procs.some((p) => p.alive && p.name === 'recv')) birch.desk.run([{ kind: 'line', text: 'recv' }]);
    if (!alder.unix.fs.exists('/usr/you/send')) steps.push({ kind: 'line', text: 'cc send.c -o send' });
    steps.push({ kind: 'until', pred: () => birch.unix.kernel.procs.some((p) => p.alive && p.name === 'recv' && p.stat !== 'SRUN'), limit: sec(60) });
    steps.push({ kind: 'line', text: 'send birch' });
    // the program waits for a line: type the message, RETURN, and end of file (^D)
    steps.push({ kind: 'line', text: text.replace(/[\r\n]+/g, ' ') });
    steps.push({ kind: 'until', pred: () => alder.unix.tty(0).wantsLine, limit: sec(60) });
    steps.push({ kind: 'keys', text: '\u0004' });
    alder.desk.run(steps);
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'ASCII bytes through a socket: TCP segments in IP datagrams on an Ethernet',
    encode: (text) => encodeAscii(text, { version: 1967, substitute: '?' }),
    decode: (units) => decodeAscii(units, { version: 1967 }),
    carry: (opts) => sendMessage(opts?.maxChars),
  };

  const stats = (): H7Stats => ({
    connections: alder.inet.tcp.connections.filter((c) => isMissionConn(c, 'alder') && c.stats.segmentsReceived > 0).length,
    bytesSent,
    bytesRead: gotText.length,
    rlogins,
    rloginsOn: birch.inet.ptys.filter((p) => p.masterOpen).length + alder.inet.ptys.filter((p) => p.masterOpen).length,
    segments,
    frames,
  });

  const state = (): Record<string, unknown> => {
    const s = stats();
    const procs = (h: Host) =>
      h.unix.kernel.live
        .filter((p) => p.fds.some((f) => f?.kind === 'socket'))
        .map((p) => `${p.pid} ${p.name}`)
        .join(', ') || '—';
    return {
      'alder: programs with sockets': procs(alder),
      'birch: programs with sockets': procs(birch),
      'connected to birch port 2000': connected ? 'yes' : 'not yet',
      'bytes recv has read': s.bytesRead,
      'on your friend’s screen': shown.trim().slice(-60) || '—',
      'remote logins': s.rlogins,
      'a shell on the other machine': remoteShell ? 'yes' : 'not yet',
    };
  };

  return {
    adapter,
    net,
    cable,
    alder,
    birch,
    hosts,
    get focus() {
      return focus;
    },
    set focus(f: 'alder' | 'birch') {
      focus = f;
    },
    setFocus(f) {
      focus = f;
      changed.emit();
    },
    calls,
    get delivered() {
      return delivered;
    },
    get shown() {
      return shown;
    },
    get connected() {
      return connected;
    },
    get remoteShell() {
      checkRemote();
      return remoteShell;
    },
    changed,
    stats,
    sendMessage,
    state,
    dispose() {
      sim.cancel(readTimer);
      for (const off of offs) off();
      for (const h of hosts) {
        h.desk.stop();
        h.typist.stop();
        h.inet.dispose();
        h.unix.dispose();
      }
      net.dispose();
      changed.clear();
    },
  };
}
