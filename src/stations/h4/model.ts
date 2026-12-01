/**
 * H4 · TCP/IP (the 1974 paper; the split of 1978; the switch on 1 January
 * 1983), headless.
 *
 *   your computer ── Ethernet ── the gateway ══ leased line (it loses packets) ══ your friend's computer
 *      network 1 (or 192.5.48)                     network 2 (or 192.5.49)
 *
 * Two networks of different kinds, joined by a gateway (today: a router).
 * Your computer's TCP opens a connection to your friend's (the handshake;
 * in 1974, a SYN on the first packet), numbers every byte, sends as much as
 * the window allows, and sends again whatever isn't acknowledged in time. IP
 * carries each segment hop by hop: in a frame on the Ethernet, then the
 * gateway takes it out, looks at its destination network and sends it on
 * down the line. The line loses packets to noise, as many as the knob says.
 * Your friend's computer puts the bytes back in order and its program writes
 * them to a file.
 *
 * Everything runs on the network system's TCP/IP (src/systems/net/tcpip.ts),
 * Ethernet and links; this file wires it up, runs the two small programs
 * (send a file; take a file), and records the Wire and Paper lenses.
 */
import { asciiCode, decodeAscii, encodeAscii } from '../../codes/ascii';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { formatDuration, ms, sec, type Time } from '../../core/time';
import type { WireTrack } from '../../core/wire';
import { BROADCAST, Network, type EthernetPort, type EthernetSegment, type HopRecord, type Link } from '../../systems/net';
import {
  IpGateway,
  IpNode,
  ipText,
  NET8_MASK,
  packetDetail,
  packetLabel,
  packetSegment,
  Tcp,
  tcpLabel,
  traceInternet,
  type IpInterface,
  type TcpConnection,
  type TcpEvent,
  type TcpSegment,
} from '../../systems/net/tcpip';
import { CABLE_M, eraOf, FILE_PORT, LINE_KM, LINE_MTU, LINE_VELOCITY, showAddr, TAP_A, TAP_GW, type Era, type H4Version } from './eras';

export type { H4Version } from './eras';

/** One file (or your message) sent across. */
export interface Transfer {
  n: number;
  kind: 'message' | 'file';
  name: string;
  bytes: Uint8Array;
  /** For a message: its characters (one byte each). */
  chars: string[];
  startedAt: Time;
  openedAt: Time | null;
  doneAt: Time | null;
  /** What your friend's program has read so far. */
  received: number[];
  /** Every byte there, the same as sent (null until the end). */
  identical: boolean | null;
  client: TcpConnection | null;
  server: TcpConnection | null;
  /** Segments of this transfer lost on the line (those carrying data among them), and sent again. */
  lost: number;
  lostData: number;
  resent: number;
  /** Characters of the message gone out so far. */
  charsSent: number;
}

export interface H4Stats {
  transfers: number;
  /** The last transfer's numbers. */
  bytes: number;
  segments: number;
  lost: number;
  resent: number;
  timeouts: number;
  took: Time | null;
  identical: boolean | null;
  rtt: Time | null;
  rto: Time | null;
  /** Packets the line has lost in all. */
  lineLost: number;
  lineSent: number;
}

export interface H4Model extends StationModel {
  readonly version: H4Version;
  readonly era: Era;
  readonly net: Network;
  readonly cable: EthernetSegment;
  readonly line: Link;
  readonly hostA: IpNode;
  readonly gateway: IpGateway;
  readonly hostB: IpNode;
  readonly tcpA: Tcp;
  readonly tcpB: Tcp;
  readonly portA: EthernetPort;
  readonly portGw: EthernetPort;
  /** How many packets in each hundred the line loses to noise (0–1). */
  readonly loss: number;
  setLoss(p: number): void;
  /** Your friend's receive buffer: the largest window offered. */
  readonly window: number;
  setWindow(bytes: number): void;
  /** How fast your friend's program reads (bytes a second; Infinity: at once). */
  readonly readRate: number;
  setReadRate(bps: number): void;
  /** Send your message (what is left of it), or the first `maxChars` of what is left. */
  sendMessage(maxChars?: number): Transfer | null;
  /** Send a 4 KB file of numbered lines. */
  sendFile(): Transfer;
  readonly transfers: Transfer[];
  readonly current: Transfer | null;
  readonly busy: boolean;
  /** The handshake has completed at least once (both ends synchronized). */
  readonly everOpened: boolean;
  /** Addresses as the version wrote them. */
  shown(a: 'A' | 'G1' | 'G2' | 'B'): string;
  readonly changed: Emitter<void>;
  stats(): H4Stats;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // the message is written before it is a file on your computer
  encode: 'machine', // the file is ASCII bytes
  send: 'machine', // TCP on your computer
  carry: 'machine', // IP datagrams in Ethernet frames, then on the leased line
  route: 'machine', // the gateway's routing table
  hold: 'machine', // TCP's send and receive buffers; the gateway's queue
  deliver: 'machine', // TCP on your friend's computer hands the bytes to its program, in order
  decode: 'machine', // the program writes the bytes into a file
  understand: 'person', // your friend reads it
  reply: 'none',
};

/** A file of numbered lines: easy to see that every byte came, in order. */
export function sampleFile(lines = 64): string {
  const out: string[] = [];
  for (let i = 1; i <= lines; i++) {
    const head = `Line ${String(i).padStart(2, '0')} of ${lines}: `;
    const body = 'every byte numbered, acknowledged, and sent again if lost.';
    out.push((head + body).padEnd(63, ' ').slice(0, 63) + '\n');
  }
  return out.join('');
}

/** One byte per character: ASCII (1967), anything it lacks sent as '?'. */
function byteOf(ch: string): number {
  const c = asciiCode(ch, 1967);
  if (c !== null) return c;
  const u = encodeAscii(ch, { version: 1967, substitute: '?' });
  return u.length ? parseInt(u[0].code, 16) : 0x3f;
}

export function createTcpIp(ctx: ModelContext): H4Model {
  const { sim, courier, wire, paper } = ctx;
  const version: H4Version = ctx.version === 'v1' || ctx.version === 'v2' ? ctx.version : 'v3';
  const era = eraOf(version);
  const changed = new Emitter<void>();
  const timers = new Set<EventHandle>();
  const offs: (() => void)[] = [];
  const later = (dt: Time, fn: () => void, label: string) => {
    const h = sim.after(
      dt,
      () => {
        timers.delete(h);
        fn();
      },
      label,
    );
    timers.add(h);
    return h;
  };
  if (era.calendar) {
    sim.calendar = era.calendar;
    sim.clockStart = 14;
  } else sim.dateStart = era.dateLabel;

  // ---- the internet: two networks and a gateway ---------------------------------------------------------------------------
  const net = new Network(sim, 'the internet');
  const fmt = era.style === '1974' ? '1974' : 'ip';
  const hostA = new IpNode(net, 'A', 'your computer', { format: fmt });
  const gateway = new IpGateway(net, 'GW', 'the gateway', { format: fmt });
  const hostB = new IpNode(net, 'B', 'your friend’s computer', { format: fmt });
  const cable = net.segment(era.ether, { name: 'the Ethernet', lengthM: CABLE_M });
  const portA = cable.attach(hostA, TAP_A, { mac: '08-00-2B-02-11-05' });
  const portGw = cable.attach(gateway, TAP_GW, { mac: '08-00-2B-02-11-01' });
  let loss = typeof ctx.params.loss === 'number' ? ctx.params.loss : 0.2;
  const line = net.link(gateway, hostB, { name: 'the leased line', bitsPerSecond: era.lineBps, km: LINE_KM, velocity: LINE_VELOCITY, loss });
  const mask = era.addressing === 'net8' ? NET8_MASK : undefined;
  const ifA = hostA.addEthernet(portA, { addr: era.addr.A, mask, name: 'ether0' });
  const ifGwE = gateway.addEthernet(portGw, { addr: era.addr.G1, mask, name: 'ether0' });
  const ifGwL = gateway.addLine(line.a, { addr: era.addr.G2, mask, mtu: LINE_MTU, name: 'line0' });
  const ifB = hostB.addLine(line.b, { addr: era.addr.B, mask, mtu: LINE_MTU, name: 'line0' });
  hostA.addRoute('0.0.0.0', '0.0.0.0', era.addr.G1);
  hostB.addRoute('0.0.0.0', '0.0.0.0', era.addr.G2);
  let windowBytes = typeof ctx.params.window === 'number' ? ctx.params.window : 2048;
  const tcpA = new Tcp(hostA, { style: era.style });
  const tcpB = new Tcp(hostB, { style: era.style, recvBuffer: windowBytes });
  let readRate = typeof ctx.params.readRate === 'number' ? ctx.params.readRate : Infinity;

  // ---- your friend's program: take a file ---------------------------------------------------------------------------------------
  const transfers: Transfer[] = [];
  let current: Transfer | null = null;
  const queue: Omit<Transfer, 'n' | 'startedAt' | 'openedAt' | 'doneAt' | 'received' | 'identical' | 'client' | 'server' | 'lost' | 'lostData' | 'resent' | 'charsSent'>[] = [];
  let everOpened = false;
  tcpB.listen(FILE_PORT, (conn) => {
    const t = current;
    if (t) t.server = conn;
    let reader: (() => void) | null = null;
    const drain = (max = Infinity) => {
      const got = conn.read(max);
      if (!got.length || !t) return;
      t.received.push(...got);
      bytesLog.push(Array.from(got, (b) => String.fromCharCode(b)).join(''), 'rx');
      if (t.kind === 'message') {
        const text = decodeAscii(Array.from(got), { version: 1967 });
        courier.receive(text);
        courier.record('deliver', 'machine', 'TCP on your friend’s computer', `${t.received.length} of ${t.bytes.length} bytes, in order, handed to the program`);
        courier.record('decode', 'machine', 'your friend’s program, writing the file', decodeAscii(t.received, { version: 1967 }));
      }
      changed.emit();
    };
    conn.data.on(() => {
      if (readRate === Infinity) drain();
    });
    if (readRate !== Infinity) {
      // a slow program: a little at a time, so the buffer fills and the window shuts
      const step = ms(100);
      const per = Math.max(1, Math.round((readRate * step) / 1e6));
      reader = sim.every(step, () => drain(per), 'your friend’s program reads');
    }
    conn.ended.on(() => {
      if (reader) {
        // read the rest, then close
        drain();
        reader();
        reader = null;
      }
      conn.close();
      if (t) finish(t);
    });
    conn.closed.on(() => {
      reader?.();
      reader = null;
    });
  });

  // ---- your program: send a file ------------------------------------------------------------------------------------------------
  const start = (spec: (typeof queue)[number]) => {
    const t: Transfer = { ...spec, n: transfers.length + 1, startedAt: sim.now, openedAt: null, doneAt: null, received: [], identical: null, client: null, server: null, lost: 0, lostData: 0, resent: 0, charsSent: 0 };
    transfers.push(t);
    current = t;
    resetTracks(t);
    if (t.kind === 'message') {
      courier.record('encode', 'machine', 'your computer: the message as a file of ASCII bytes', Array.from(t.bytes.slice(0, 24), (b) => b.toString(16).padStart(2, '0')).join(' ') + (t.bytes.length > 24 ? ' …' : ''));
    }
    const c = tcpA.connect(era.addr.B, FILE_PORT);
    t.client = c;
    c.opened.on(() => {
      t.openedAt = sim.now;
      everOpened = true;
      c.write(t.bytes);
      c.close();
      changed.emit();
    });
    c.closed.on(({ error }) => {
      if (error && t.doneAt === null) {
        t.doneAt = sim.now;
        t.identical = false;
      }
      next();
    });
    c.changed.on(({ to }) => {
      if (to === 'TIME-WAIT') next();
      changed.emit();
    });
    changed.emit();
    return t;
  };
  const next = () => {
    if (!current || (current.doneAt === null && current.client && current.client.state !== 'TIME-WAIT' && current.client.state !== 'CLOSED')) return;
    const spec = queue.shift();
    if (spec) later(ms(200), () => start(spec), 'the next file');
  };
  const enqueue = (spec: (typeof queue)[number]): Transfer | null => {
    const idle = !current || current.client?.state === 'TIME-WAIT' || current.client?.state === 'CLOSED';
    if (idle && !queue.length) return start(spec);
    queue.push(spec);
    return null;
  };
  const finish = (t: Transfer) => {
    if (t.doneAt !== null) return;
    t.doneAt = sim.now;
    t.identical = t.received.length === t.bytes.length && t.received.every((b, i) => b === t.bytes[i]);
    if (t.kind === 'message') {
      const text = decodeAscii(t.received, { version: 1967 });
      courier.record('understand', 'person', 'your friend', text);
    }
    changed.emit();
  };

  const sendMessage = (maxChars?: number): Transfer | null => {
    if (courier.allSent) return null;
    const rest = Array.from(courier.remaining());
    const n = Math.min(maxChars ?? Infinity, rest.length);
    const chars = rest.slice(0, n);
    return enqueue({ kind: 'message', name: 'message.txt', bytes: Uint8Array.from(chars, byteOf), chars });
  };
  const sendFile = (): Transfer => {
    const text = sampleFile();
    const t = enqueue({ kind: 'file', name: 'lines.txt', bytes: Uint8Array.from(text, (c) => c.charCodeAt(0)), chars: [] });
    return t ?? transfers[transfers.length - 1];
  };

  // ---- the message moves on as TCP sends it ---------------------------------------------------------------------------------------
  offs.push(
    tcpA.events.on((e) => {
      const t = current;
      if (!t || e.conn !== t.client || e.what !== 'send' || !e.seg) return;
      if (e.seg.resent) t.resent++;
      if (t.kind === 'message' && e.seg.data.length && !e.seg.resent) {
        // characters go out as their bytes first go on the wire
        const total = Math.min(t.chars.length, e.conn.stats.bytesSent);
        if (total > t.charsSent) {
          courier.advance(total - t.charsSent);
          t.charsSent = total;
        }
        courier.record('send', 'machine', `TCP on ${era.hostA}`, `segments of up to ${e.conn.mss} bytes, every byte numbered from ${seqStart(e.conn)}: last sent ${tcpLabel(e.seg)}`);
        courier.record('carry', 'machine', era.style === '1974' ? 'the internetwork packets, Ethernet then leased line' : 'IP datagrams: in Ethernet frames, then on the leased line', `to ${showAddr(era, era.addr.B)} from ${showAddr(era, era.addr.A)}${era.style === '1974' ? '' : `, time to live ${hostA.defaultTtl}`}`);
        courier.record('route', 'machine', era.gateway, `network ${era.style === '1974' ? '2' : networkText(era.addr.B)} is on the line: send it down line0`);
        courier.record('hold', 'machine', 'TCP’s buffers', `held until acknowledged; the window lets ${e.conn.sndWnd} bytes be in flight`);
      }
    }),
  );
  const seqStart = (c: TcpConnection) => (era.style === '1974' ? c.iss : c.iss + 1);
  const networkText = (a: string) => (era.addressing === 'net8' ? a.split('.')[0] : a.split('.').slice(0, 3).join('.'));

  // lost on the line: count it against the transfer
  offs.push(
    net.hopLost.on((r: HopRecord) => {
      const s = packetSegment(r.packet);
      if (s && current && (s.srcPort === current.client?.local.port || s.dstPort === current.client?.local.port)) {
        current.lost++;
        if (s.data.length) current.lostData++;
      }
      changed.emit();
    }),
  );

  // ---- Wire lens: every segment hop by hop; the numbers over time; the file as it arrives ------------------------------------------
  wire.span = sec(1.5);
  const lanes = [`Your computer (${showAddr(era, era.addr.A)})`, `Gateway (${showAddr(era, era.addr.G1)} / ${showAddr(era, era.addr.G2)})`, `Your friend (${showAddr(era, era.addr.B)})`];
  const laneOf: Record<string, string> = { A: lanes[0], GW: lanes[1], B: lanes[2] };
  const seqTrack = wire.sequence({ id: 'segments', label: 'Every segment, hop by hop: lost ones end in a cross; sent again in amber', lanes });
  // a broadcast (ARP's question) is heard by every station on the cable: an arrow to each one that heard it
  const toAll = (r: HopRecord) => r.packet.dst === BROADCAST;
  offs.push(
    traceInternet(net, seqTrack, {
      lane: (a) => laneOf[a] ?? null,
      broadcasts: true,
      label: (r) => (toAll(r) ? `${packetLabel(r.packet)} (to all)` : packetLabel(r.packet)),
      detail: (r) => (toAll(r) ? 'an Ethernet broadcast: every station on the cable hears it' : packetDetail(r.packet)),
    }),
  );
  // two traces of the classic time–sequence plot: what has been sent, and what has arrived in order
  // (flat while a lost segment's gap waits for its resend, then a jump as the held bytes follow it)
  const sentTrack: WireTrack | null = wire.track({ id: 'sent', label: 'Your computer: bytes sent (SND.NXT)', kind: 'analog', unit: 'bytes', min: 0, max: 4096, color: '#6fd3ff' });
  const rcvTrack: WireTrack | null = wire.track({ id: 'rcv', label: 'Your friend: bytes in order (RCV.NXT)', kind: 'analog', unit: 'bytes', min: 0, max: 4096, color: '#ffb347' });
  const bytesLog = wire.bytes({ id: 'file', label: 'The file, as your friend’s program reads it' });
  const resetTracks = (t: Transfer) => {
    for (const tr of [sentTrack, rcvTrack]) {
      if (!tr) continue;
      tr.def.max = Math.max(64, t.bytes.length);
      tr.push(0);
      tr.mark(sim.now, sim.now + ms(1), t.kind === 'message' ? 'message' : t.name, 0);
    }
  };
  const plot = () => {
    const t = current;
    if (!t?.client) return;
    const c = t.client;
    // bytes from the first data byte's number; 0 before it (the SYN's own number carries no data)
    const rel = (s: number, base: number) => {
      const d = (s - base) >>> 0;
      return d > t.bytes.length + 2 ? 0 : Math.min(d, t.bytes.length);
    };
    sentTrack?.push(rel(c.sndNxt, seqStart(c)));
    if (t.server && t.server.state !== 'LISTEN') rcvTrack?.push(rel(t.server.rcvNxt, era.style === '1974' ? t.server.irs : t.server.irs + 1));
  };

  // ---- Paper lens: each side's numbers, step by step ------------------------------------------------------------------------------
  paper.define('Each side’s numbers, segment by segment', [
    { key: 'step', label: 'Step', predict: false },
    { key: 'seg', label: 'Segment', predict: false },
    { key: 'aUna', label: 'A: SND.UNA', hint: 'the oldest byte your computer has sent that is not yet acknowledged' },
    { key: 'aNxt', label: 'A: SND.NXT', hint: 'the number of the next byte your computer will send' },
    { key: 'aWnd', label: 'A: SND.WND', hint: 'how many bytes from SND.UNA your friend’s computer says it will take' },
    { key: 'bNxt', label: 'B: RCV.NXT', hint: 'the next byte your friend’s computer expects: the number it acknowledges' },
    { key: 'bWnd', label: 'B: RCV.WND', hint: 'room left in your friend’s receive buffer: the window it offers' },
    { key: 'aState', label: 'A', hint: 'your computer’s connection state' },
    { key: 'bState', label: 'B', hint: 'your friend’s connection state' },
    { key: 'note', label: 'Why', predict: false },
  ]);
  interface Pending {
    step: string;
    seg: string;
    note: string;
    /** The connections to read (the one that acted may not be the transfer's yet: the SYN goes out inside connect()). */
    a?: TcpConnection | null;
    b?: TcpConnection | null;
  }
  const pending: Pending[] = [];
  const rowNow = (p: Pending) => {
    const t = current;
    const a = p.a ?? t?.client;
    const b = p.b ?? t?.server;
    paper.row({
      step: p.step,
      seg: p.seg,
      aUna: a ? a.sndUna : '',
      aNxt: a ? a.sndNxt : '',
      aWnd: a ? a.sndWnd : '',
      bNxt: b && b.state !== 'LISTEN' ? b.rcvNxt : '',
      bWnd: b ? b.rcvWnd : '',
      aState: a ? a.state : '',
      bState: b ? b.state : '',
      note: p.note,
    });
  };
  // a segment arriving is written down once the computer has dealt with it (at the end of the event)
  offs.push(
    sim.onEvent(() => {
      if (!pending.length) return;
      for (const p of pending.splice(0)) rowNow(p);
      plot();
    }),
  );
  const onTcp = (who: 'A' | 'B') => (e: TcpEvent) => {
    const t = current;
    if (!t) return;
    const mine = who === 'A' ? !t.client || e.conn === t.client : !t.server || e.conn === t.server;
    if (!mine) return;
    const sides = who === 'A' ? { a: e.conn } : { b: e.conn };
    const s = e.seg;
    if (e.what === 'send' && s) {
      flushPending();
      rowNow({ step: who === 'A' ? 'A sends' : 'B sends', seg: tcpLabel(s), note: sendNote(s, who, e.conn), ...sides });
      plot();
    } else if (e.what === 'receive' && s) {
      pending.push({ step: who === 'A' ? 'A gets' : 'B gets', seg: tcpLabel(s), note: receiveNote(s, who, e.conn), ...sides });
    } else if (e.what === 'timeout') {
      flushPending();
      rowNow({ step: `${who}: timer`, seg: '', note: e.note ?? 'no acknowledgment in time', ...sides });
    } else if (e.what === 'held') {
      const p = pending[pending.length - 1];
      if (p) p.note = 'came early: held until the gap before it is filled; acknowledge the gap again';
    } else if (e.what === 'duplicate') {
      const p = pending[pending.length - 1];
      if (p) p.note = e.note ?? 'came twice';
    }
  };
  const flushPending = () => {
    for (const p of pending.splice(0)) rowNow(p);
  };
  offs.push(tcpA.events.on(onTcp('A')), tcpB.events.on(onTcp('B')));
  offs.push(
    net.hopLost.on((r) => {
      const s = packetSegment(r.packet);
      if (!s) return;
      flushPending();
      rowNow({ step: `lost on ${r.medium === line.name ? 'the line' : 'the Ethernet'}`, seg: tcpLabel(s), note: r.lost === 'noise' ? 'noise on the line garbled it: its check failed and it was thrown away' : `lost: ${r.lost}` });
    }),
  );
  const sendNote = (s: TcpSegment, who: 'A' | 'B', c: TcpConnection): string => {
    if (s.resent) return 'nothing acknowledged it in time: the same bytes again';
    if (era.style === '1974') {
      if (s.flags.rel) return 'release the association';
      if (s.data.length) return `${s.flags.syn ? 'SYN: set your left window edge to ' + s.seq + '. ' : ''}bytes ${s.seq}–${s.seq + s.data.length - 1}`;
      return `acknowledge: next expected ${s.ack}; window ${s.window}`;
    }
    if (s.flags.syn && !s.flags.ack) return `open: my first sequence number is ${s.seq} (from the 4 µs clock)`;
    if (s.flags.syn) return `agree, and mine is ${s.seq}; I expect ${s.ack} next`;
    if (s.flags.fin) return 'no more data from this side';
    if (s.data.length) return `bytes ${s.seq}–${s.seq + s.data.length - 1}; ${c.inFlight} in flight of a ${c.sndWnd}-byte window`;
    return who === 'B' ? `everything before ${s.ack} has arrived; room for ${s.window}` : `got your ${s.ack - 1 === c.irs ? 'SYN' : 'FIN'}`;
  };
  const receiveNote = (s: TcpSegment, who: 'A' | 'B', c: TcpConnection): string => {
    if (who === 'A') return s.flags.syn ? 'the handshake: both sides know each other’s numbers now' : `acknowledged up to ${s.ack}`;
    if (s.data.length) return s.seq === c.rcvNxt || c.state === 'LISTEN' ? 'in order: into the buffer' : 'checked against the window';
    return '';
  };

  // ---- the knobs -------------------------------------------------------------------------------------------------------------------
  const setLoss = (p: number) => {
    loss = Math.max(0, Math.min(0.9, p));
    line.loss = loss;
    changed.emit();
  };
  const setWindow = (n: number) => {
    windowBytes = Math.max(64, Math.min(65535, Math.round(n)));
    tcpB.config.recvBuffer = windowBytes;
    changed.emit();
  };
  const setReadRate = (bps: number) => {
    readRate = bps > 0 ? bps : Infinity;
    changed.emit();
  };

  const stats = (): H4Stats => {
    const t = current;
    const c = t?.client ?? null;
    return {
      transfers: transfers.length,
      bytes: t?.bytes.length ?? 0,
      segments: c?.stats.segmentsSent ?? 0,
      lost: t?.lost ?? 0,
      resent: t?.resent ?? 0,
      timeouts: c?.stats.timeouts ?? 0,
      took: t && t.doneAt !== null ? t.doneAt - t.startedAt : null,
      identical: t?.identical ?? null,
      rtt: c && c.stats.rtts.length ? c.stats.rtts.reduce((x, y) => x + y, 0) / c.stats.rtts.length : null,
      rto: c ? c.rto : null,
      lineLost: line.counts.lost,
      lineSent: line.counts.sent,
    };
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: era.style === '1974' ? 'ASCII bytes, numbered by Cerf and Kahn’s 1974 protocol' : 'ASCII bytes in TCP segments in IP datagrams',
    encode: (text) => encodeAscii(text, { version: 1967, substitute: '?' }),
    decode: (units) => decodeAscii(units, { version: 1967 }),
    carry: (opts) => {
      sendMessage(opts?.maxChars);
    },
  };

  const shown = (a: 'A' | 'G1' | 'G2' | 'B') => showAddr(era, era.addr[a]);
  const ifaces: IpInterface[] = [ifA, ifGwE, ifGwL, ifB];

  const state = (): Record<string, unknown> => {
    const t = current;
    const s = stats();
    return {
      version: era.label,
      'the line loses': `${Math.round(loss * 100)}% of packets`,
      window: `${windowBytes} bytes`,
      'your computer': t?.client?.state ?? 'idle',
      'your friend’s computer': t?.server?.state ?? 'listening',
      'bytes arrived': t ? `${t.received.length} of ${t.bytes.length}` : '—',
      'lost on the line': s.lost,
      'sent again': s.resent,
      'byte-identical': t?.identical === null || !t ? '—' : t.identical ? 'yes' : 'no',
      addresses: ifaces.map((i) => `${i.node.name} ${i.name} ${showAddr(era, ipText(i.addr))}`).join('; '),
    };
  };

  return {
    adapter,
    version,
    era,
    net,
    cable,
    line,
    hostA,
    gateway,
    hostB,
    tcpA,
    tcpB,
    portA,
    portGw,
    get loss() {
      return loss;
    },
    setLoss,
    get window() {
      return windowBytes;
    },
    setWindow,
    get readRate() {
      return readRate;
    },
    setReadRate,
    sendMessage,
    sendFile,
    transfers,
    get current() {
      return current;
    },
    get busy() {
      return !!current && current.doneAt === null && !!current.client && current.client.state !== 'CLOSED' && current.client.state !== 'TIME-WAIT';
    },
    get everOpened() {
      return everOpened;
    },
    shown,
    changed,
    stats,
    state,
    dispose() {
      for (const h of timers) sim.cancel(h);
      for (const off of offs) off();
      tcpA.dispose();
      tcpB.dispose();
      net.dispose();
      changed.clear();
    },
  };
}

/** For the wall and the HUD: '2.31 s'. */
export function took(t: Time | null): string {
  return t === null ? '—' : formatDuration(t);
}
