/**
 * The IMP (Interface Message Processor, a Honeywell DDP-516) and the hosts
 * that hand it messages, headless, on the network system.
 *
 *   host ─(1822 interface: a message with its 32-bit leader)─▶ IMP
 *   IMP: cut the message into packets of up to 1008 bits of text, each with a 64-bit header,
 *        send each on the line its routing table names, keep it until the next IMP acknowledges it
 *   … IMP to IMP over 50 kbit/s leased lines, every packet acknowledged …
 *   destination IMP: put the packets back together, hand the message to its host, and send
 *        a RFNM (Ready For Next Message) back to the source host; one message at a time on a link
 *
 * Figures (Heart, Kahn, Ornstein, Crowther and Walden, AFIPS SJCC 1970, unless
 * marked): messages up to 8095 bits with a 32-bit leader (8063 of text);
 * packets of about 1000 bits (1008 of text: Kleinrock and Opderbeck 1977);
 * "seventeen characters of overhead" per packet on the line; 50 kbit/s lines,
 * "20 µsec per bit", about 10 µs a mile; acknowledgments "near the front of
 * the appropriate modem output queue" and retransmission after "e.g., 100
 * msec"; routing estimates passed to neighbours "about twice a second"; a
 * line dead after about 2.5 s of silence and alive again after 30 hellos;
 * "about 0.35 msec for a store-and-forward packet"; the host interface "Ready
 * For Next Bit / There's Your Bit" handshake with its delay "set to 10 µsec".
 */
import { Emitter } from '../../core/emitter';
import { ms, type Time } from '../../core/time';
import type { Network } from './network';
import { NetNode, type Port } from './node';
import type { Packet } from './packet';
import { HopAck } from './reliable';
import { DistanceVector } from './routing';

/** Line rate of every IMP-to-IMP circuit. */
export const IMP_LINE_RATE = 50_000;
/** Propagation on the leased circuits, µs a mile (Heart et al. 1970). */
export const IMP_US_PER_MILE = 10;
/** The host interface: one bit every 10 µs or so of handshake. */
export const IMP_HOST_RATE = 100_000;
export const IMP_LEADER_BITS = 32;
export const IMP_MAX_TEXT_BITS = 8063;
export const IMP_PACKET_TEXT_BITS = 1008;
/** On the line: SYN SYN DLE STX, the 8-character header, DLE ETX, three check characters: 17 characters. */
export const IMP_LINE_OVERHEAD_BITS = 17 * 8;
/** An acknowledgment on the line: its size is not given; taken as a header-only packet (assumed). */
export const IMP_ACK_BITS = IMP_LINE_OVERHEAD_BITS;
/** The IMP's own time to handle a packet. */
export const IMP_PROCESS_US = 350;
/** No acknowledgment in this long, and the packet is sent again ("e.g., 100 msec", 1970; 125 ms by 1974). */
export const IMP_RETRANSMIT_US = ms(100);
/** Routing estimates go to the neighbours every half-second. */
export const IMP_ROUTING_PERIOD = ms(500);
/** A routing message's size on the line: not found for 1969 (assumed: the overhead and 16 bits a destination). */
export const impRoutingBits = (entries: number) => IMP_LINE_OVERHEAD_BITS + 16 * entries;

export type ImpMessageKind = 'message' | 'rfnm' | 'dead';

/** What a host hands its IMP, and an IMP its host: a message with its leader. */
export interface ImpMessage {
  kind: ImpMessageKind;
  /** IMP addresses of the two hosts' IMPs, and the hosts' names. */
  fromImp: string;
  toImp: string;
  fromHost: string;
  toHost: string;
  /** The link number (one message at a time on each). */
  link: number;
  /** The text, as 8-bit bytes. */
  bytes: number[];
  /** What it is for, on this bench. */
  purpose: 'char' | 'echo' | 'mail' | 'control';
  /** For lenses: a short form of the text. */
  label: string;
  /** Set by the source IMP. */
  msgNo?: number;
  sentAt: Time;
}

/** The part of a message one packet carries. */
export interface ImpPacket {
  msg: ImpMessage;
  /** `${source IMP}/${message number}` */
  key: string;
  pkt: number;
  total: number;
  bytes: number[];
}

/** Something an IMP did, for the Paper lens and the view. */
export interface ImpEvent {
  t: Time;
  imp: string;
  what: 'from host' | 'to line' | 'retransmit' | 'ack' | 'duplicate' | 'to host' | 'rfnm' | 'line dead' | 'line alive' | 'unreachable' | 'host dead';
  /** Message and packet, as 'msg 3 · pkt 1/1'. */
  ref: string;
  bits: number;
  /** The neighbour it went to or came from. */
  via?: string;
  note?: string;
}

const textOf = (bytes: number[]) => bytes.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : b === 13 ? '␍' : b === 10 ? '␊' : '·')).join('');

export class Imp extends NetNode {
  readonly number: number;
  readonly site: string;
  hostPort: Port | null = null;
  dv!: DistanceVector;
  hop!: HopAck;
  readonly events = new Emitter<ImpEvent>();
  /** Packets held for reassembly. */
  readonly reassembly = new Map<string, { msg: ImpMessage; total: number; parts: Map<number, number[]> }>();
  /** Is the host at this IMP up? (A dead host's messages come back as "host dead".) */
  hostDead = false;
  private msgNo = 1;
  private readonly done = new Set<string>();
  private timers = new Set<ReturnType<Network['sim']['after']>>();

  constructor(net: Network, site: string, number: number) {
    super(net, `IMP${number}`, `IMP ${number} (${site})`);
    this.number = number;
    this.site = site;
  }

  /** Start the IMP's programs: routing, acknowledgment. Call once its lines are made. */
  start(nodes: number): void {
    this.dv = new DistanceVector(this, {
      nodes,
      period: IMP_ROUTING_PERIOD,
      bits: impRoutingBits,
      // the 1974 estimate: four units a hop, one more for each packet waiting for that line (Kleinrock and Opderbeck)
      portCost: (p) => 4 + p.queue.length,
      color: '#6b655b',
      // the host's cable isn't a line to another IMP, and the tables are of IMPs
      isLine: (p) => p !== this.hostPort,
      wants: (a) => a.startsWith('IMP'),
    });
    this.dv.seed();
    this.dv.start();
    this.dv.lineDeclared.on(({ port, up, t }) => this.events.emit({ t, imp: this.address, what: up ? 'line alive' : 'line dead', ref: '', bits: 0, via: port.peer?.name, note: up ? '30 routing messages in a row: the line is back' : 'no routing message for 2.5 s: the line is dead' }));
    this.hop = new HopAck(this, {
      timeout: IMP_RETRANSMIT_US,
      ackBits: IMP_ACK_BITS,
      ackColor: '#8d877c',
      onTimeout: (c) => {
        const p = c.packet as Packet<ImpPacket>;
        this.events.emit({ t: this.net.sim.now, imp: this.address, what: 'retransmit', ref: ref(p.payload), bits: p.bits, via: c.port.peer?.name, note: 'no acknowledgment in 100 ms: sent again by the best line now' });
        this.forward(p, c.tries);
      },
    });
  }

  receive(packet: Packet, port: Port): void {
    if (port === this.hostPort) {
      this.fromHost(packet as Packet<ImpMessage>);
      return;
    }
    if (this.hop.handle(packet)) return;
    if (this.dv.handle(packet, port)) return;
    const fresh = this.hop.confirm(packet, port);
    const p = packet as Packet<ImpPacket>;
    if (!fresh) {
      this.events.emit({ t: this.net.sim.now, imp: this.address, what: 'duplicate', ref: ref(p.payload), bits: p.bits, via: port.peer?.name, note: 'already here (its acknowledgment was lost): acknowledged again and thrown away' });
      return;
    }
    this.later(IMP_PROCESS_US, () => (p.dst === this.address ? this.arrive(p) : this.forward(p, 0)));
  }

  /** A message from the host: cut it into packets and send each on its way. */
  private fromHost(packet: Packet<ImpMessage>): void {
    const msg = { ...packet.payload, msgNo: this.msgNo++ };
    this.events.emit({ t: this.net.sim.now, imp: this.address, what: 'from host', ref: `msg ${msg.msgNo}`, bits: packet.bits, note: `“${textOf(msg.bytes)}” for ${msg.toHost}, link ${msg.link}` });
    this.later(IMP_PROCESS_US, () => {
      const per = IMP_PACKET_TEXT_BITS / 8;
      const total = Math.max(1, Math.ceil(msg.bytes.length / per));
      const key = `${this.address}/${msg.msgNo}`;
      for (let k = 0; k < total; k++) {
        const bytes = msg.bytes.slice(k * per, (k + 1) * per);
        const p = this.net.packet<ImpPacket>({
          kind: msg.kind === 'message' ? 'packet' : msg.kind,
          src: this.address,
          dst: msg.toImp,
          bits: IMP_LINE_OVERHEAD_BITS + bytes.length * 8,
          header: { 'msg no': msg.msgNo!, 'pkt no': k + 1, destination: msg.toImp, source: this.address, link: msg.link, last: k === total - 1 },
          payload: { msg, key, pkt: k + 1, total, bytes },
          label: msg.kind === 'message' ? `${msg.label}${total > 1 ? ` ${k + 1}/${total}` : ''}` : msg.kind.toUpperCase(),
          color: msg.purpose === 'echo' ? '#7ee081' : msg.purpose === 'mail' ? '#ffb347' : msg.purpose === 'char' ? '#6fd3ff' : '#c9a2ff',
        });
        this.forward(p, 0);
      }
    });
  }

  /** Send a packet toward its IMP by the best line now, keeping it until the next IMP acknowledges it. */
  private forward(p: Packet<ImpPacket>, tries: number): void {
    const best = this.dv.best(p.dst);
    if (!best) {
      this.events.emit({ t: this.net.sim.now, imp: this.address, what: 'unreachable', ref: ref(p.payload), bits: p.bits, note: `no line leads to ${p.dst}` });
      this.net.drop(p, this.address, 'destination unreachable');
      return;
    }
    this.hop.send(p, best.port, tries);
    this.events.emit({
      t: this.net.sim.now,
      imp: this.address,
      what: tries ? 'retransmit' : 'to line',
      ref: ref(p.payload),
      bits: p.bits,
      via: best.port.peer?.name,
      note: `best estimate to ${p.dst}: ${best.cost} (${best.hops} hop${best.hops === 1 ? '' : 's'})`,
    });
  }

  /** A packet for this IMP: reassemble a message for the host, or pass on a RFNM. */
  private arrive(p: Packet<ImpPacket>): void {
    const { msg } = p.payload;
    if (p.kind === 'rfnm' || p.kind === 'dead') {
      this.toHost({ ...msg, kind: p.kind as ImpMessageKind });
      this.events.emit({ t: this.net.sim.now, imp: this.address, what: 'rfnm', ref: `msg ${msg.msgNo}`, bits: p.bits, note: p.kind === 'dead' ? 'the far host is dead' : 'Ready For Next Message: the host may send again on this link' });
      return;
    }
    if (this.done.has(p.payload.key)) return;
    let r = this.reassembly.get(p.payload.key);
    if (!r) this.reassembly.set(p.payload.key, (r = { msg, total: p.payload.total, parts: new Map() }));
    r.parts.set(p.payload.pkt, p.payload.bytes);
    if (r.parts.size < r.total) return;
    this.reassembly.delete(p.payload.key);
    this.done.add(p.payload.key);
    const bytes: number[] = [];
    for (let k = 1; k <= r.total; k++) bytes.push(...r.parts.get(k)!);
    // the reply to the source: ready for the next message, or the host is dead
    const reply = this.hostDead ? 'dead' : 'rfnm';
    if (!this.hostDead) this.toHost({ ...msg, bytes });
    else this.events.emit({ t: this.net.sim.now, imp: this.address, what: 'host dead', ref: `msg ${msg.msgNo}`, bits: 0, note: `${msg.toHost} is down: the message can’t be handed over` });
    const back = this.net.packet<ImpPacket>({
      kind: reply,
      src: this.address,
      dst: msg.fromImp,
      bits: IMP_LINE_OVERHEAD_BITS,
      header: { 'msg no': msg.msgNo!, destination: msg.fromImp, source: this.address, link: msg.link, rfnm: reply === 'rfnm' },
      payload: { msg, key: `${this.address}/rfnm/${p.payload.key}`, pkt: 1, total: 1, bytes: [] },
      label: reply === 'rfnm' ? 'RFNM' : 'host dead',
      color: '#c9a2ff',
    });
    this.later(IMP_PROCESS_US, () => (back.dst === this.address ? this.arrive(back) : this.forward(back, 0)));
  }

  private toHost(msg: ImpMessage): void {
    if (!this.hostPort) return;
    const p = this.net.packet<ImpMessage>({
      kind: 'host-msg',
      src: this.address,
      dst: msg.toImp === this.address ? msg.toHost : msg.fromHost,
      bits: IMP_LEADER_BITS + msg.bytes.length * 8,
      header: { leader: msg.kind, link: msg.link },
      payload: msg,
      label: msg.kind === 'message' ? msg.label : msg.kind.toUpperCase(),
      color: msg.kind === 'message' ? undefined : '#c9a2ff',
    });
    this.hostPort.send(p);
    if (msg.kind === 'message') this.events.emit({ t: this.net.sim.now, imp: this.address, what: 'to host', ref: `msg ${msg.msgNo}`, bits: p.bits, note: `“${textOf(msg.bytes)}” to ${msg.toHost}` });
  }

  private later(dt: Time, fn: () => void): void {
    const h = this.net.sim.after(
      dt,
      () => {
        this.timers.delete(h);
        fn();
      },
      `${this.name} works`,
    );
    this.timers.add(h);
  }

  dispose(): void {
    for (const h of this.timers) this.net.sim.cancel(h);
    this.dv?.dispose();
    this.hop?.dispose();
    this.events.clear();
    super.dispose();
  }
}

function ref(p: ImpPacket): string {
  return `msg ${p.msg.msgNo} · pkt ${p.pkt}/${p.total}`;
}

/**
 * A host's network interface: messages to its IMP over the 1822 cable, one
 * at a time on each link until the RFNM comes back.
 */
export class ImpHost extends NetNode {
  port: Port | null = null;
  /** A message from another host arrived. */
  readonly got = new Emitter<{ msg: ImpMessage; t: Time }>();
  /** A RFNM (or "host dead") came back for a message this host sent. */
  readonly answered = new Emitter<{ msg: ImpMessage; t: Time }>();
  /** Down: a crashed host takes nothing in. */
  dead = false;
  private readonly waiting = new Map<number, ImpMessage[]>();
  private readonly busyLinks = new Set<number>();

  constructor(
    net: Network,
    address: string,
    name: string,
    readonly imp: string,
  ) {
    super(net, address, name);
  }

  /** Hand a message to the IMP (or queue it until the link's last message is answered). */
  send(msg: Omit<ImpMessage, 'kind' | 'fromImp' | 'fromHost' | 'sentAt'> & { kind?: ImpMessageKind }): void {
    const m: ImpMessage = { kind: 'message', fromImp: this.imp, fromHost: this.address, sentAt: this.net.sim.now, ...msg };
    let q = this.waiting.get(m.link);
    if (!q) this.waiting.set(m.link, (q = []));
    q.push(m);
    this.pump(m.link);
  }

  /** Messages waiting on a link for its RFNM. */
  queued(link: number): number {
    return (this.waiting.get(link)?.length ?? 0) + (this.busyLinks.has(link) ? 1 : 0);
  }

  private pump(link: number): void {
    if (this.busyLinks.has(link) || !this.port) return;
    const m = this.waiting.get(link)?.shift();
    if (!m) return;
    this.busyLinks.add(link);
    m.sentAt = this.net.sim.now;
    this.port.send(
      this.net.packet<ImpMessage>({
        kind: 'host-msg',
        src: this.address,
        dst: m.toHost,
        bits: IMP_LEADER_BITS + m.bytes.length * 8,
        header: { leader: 'regular', host: m.toHost, link: m.link },
        payload: m,
        label: m.label,
        color: m.purpose === 'echo' ? '#7ee081' : m.purpose === 'mail' ? '#ffb347' : '#6fd3ff',
      }),
    );
  }

  receive(packet: Packet, _port: Port): void {
    const m = (packet as Packet<ImpMessage>).payload;
    const t = this.net.sim.now;
    if (m.kind === 'rfnm' || m.kind === 'dead') {
      this.busyLinks.delete(m.link);
      this.answered.emit({ msg: m, t });
      this.pump(m.link);
      return;
    }
    if (this.dead) return;
    this.got.emit({ msg: m, t });
  }

  dispose(): void {
    this.got.clear();
    this.answered.clear();
    super.dispose();
  }
}
