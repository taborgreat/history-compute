/**
 * Ethernet: every station on one shared coaxial cable (CSMA/CD).
 *
 *   1. Listen: is the cable quiet? (carrier sense) Wait while it isn't, then
 *      the inter-frame gap.
 *   2. Send the frame: destination, source, type, data, check.
 *   3. While sending, listen: another station's signal arriving at your tap
 *      while you send is a collision.
 *   4. On a collision, jam (keep sending a moment so everyone hears it),
 *      stop, and wait a random number of slots: 0 or 1 after the first
 *      collision, 0–3 after the second, 0–7 after the third… (truncated
 *      binary exponential backoff). Give up after the attempt limit.
 *   5. Every station sees every frame; each keeps only those addressed to it.
 *
 * The cable is modelled as a line with stations at real distances along it.
 * A burst sent from the tap at x reaches the tap at y |x − y| / v later (v
 * about 0.77 c on thick coax), so two stations can each start before the
 * other's signal arrives: that is the collision the slot time is sized for.
 * Each tap knows exactly which bursts are passing it; a frame is received
 * whole at a tap only if no other signal overlapped it there.
 *
 * Views draw `segment.bursts`: `extent(b, t)` gives where a burst's signal is
 * on the cable at time t (it spreads both ways from its tap at v, and its
 * tail follows when the sender stops).
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import type { Time } from '../../core/time';
import type { HopRecord, Network } from './network';
import { NetNode, Port } from './node';
import { BROADCAST, copyPacket, propagationTime, txTime, type Address, type Packet } from './packet';

/** The figures that make one kind of Ethernet. */
export interface EthernetSpec {
  name: string;
  year: number;
  bitsPerSecond: number;
  /** Signal speed along the coax, as a fraction of c. */
  velocity: number;
  /** The longest a cable may be, m. */
  maxLengthM: number;
  /** Bits sent before every frame: the 1980 preamble (64), the 1973 SYNC bit (1). */
  preambleBits: number;
  addressBits: number;
  typeBits: number;
  crcBits: number;
  /** Shortest and longest frame, header and check included, preamble not. */
  minFrameBits: number;
  maxFrameBits: number;
  /** The data field's limits, bytes (short data is padded up to the minimum). */
  minDataBytes: number;
  maxDataBytes: number;
  /** The backoff unit, µs. */
  slotUs: Time;
  /** Quiet the cable must keep after carrier drops before a station sends, µs. */
  gapUs: Time;
  /** How long a station goes on sending after it hears a collision, µs. */
  jamUs: Time;
  /** The backoff range stops doubling after this many collisions. */
  backoffLimit: number;
  /** A frame is given up after this many attempts. */
  attemptLimit: number;
  /** How addresses are written: octal host numbers (the Alto) or six hex bytes. */
  addressStyle: 'octal' | 'hex48';
}

/**
 * The DEC–Intel–Xerox Ethernet, Version 1.0 (30 September 1980), §6–7:
 * 10 Mbit/s, Manchester encoded (100 ns bit cells); slotTime 512 bit times;
 * interFrameSpacing 9.6 µs; attemptLimit 16; backOffLimit 10; jamSize 32
 * bits ("jam may be 32 to 48 bits long"); a 64-bit preamble; 48-bit
 * addresses; a 16-bit type; 46–1500 data octets; CRC-32; 64–1518 octets a
 * frame; segments of at most 500 m of coax with velocity "0.77 c worst-case".
 */
export const ETHERNET_1980: EthernetSpec = {
  name: 'Ethernet, 10 Mbit/s (DEC, Intel, Xerox, 1980)',
  year: 1980,
  bitsPerSecond: 10e6,
  velocity: 0.77,
  maxLengthM: 500,
  preambleBits: 64,
  addressBits: 48,
  typeBits: 16,
  crcBits: 32,
  minFrameBits: 64 * 8,
  maxFrameBits: 1518 * 8,
  minDataBytes: 46,
  maxDataBytes: 1500,
  slotUs: 51.2,
  gapUs: 9.6,
  jamUs: 3.2,
  backoffLimit: 10,
  attemptLimit: 16,
  addressStyle: 'hex48',
};

/**
 * The experimental Ethernet at Xerox PARC (1973; Metcalfe and Boggs 1976;
 * the Alto Hardware Manual §7; Crane and Taft 1980; Shoch and Hupp 1980):
 * "a 2.94 megabits/sec channel" ("one Ethernet bit time is two clock
 * periods"), up to 1 km of coax and 256 stations; a SYNC bit, then the
 * address word (destination byte, source byte: octal host numbers, 0 the
 * broadcast), a 16-bit type by software convention, data in 16-bit words and
 * a 16-bit CRC; "four bytes represents the smallest packet we can send".
 * The longest packet was a software convention, never the hardware's, and it
 * grew: "We limit in software the maximum length of our packets to be near
 * 4000 bits" (Metcalfe and Boggs 1976, §6); "By convention, packets should
 * not be substantially longer than 256 words" (the Alto Hardware Manual, §7);
 * then every network had to carry a maximum Pup, 22 to 554 bytes, and "a Pup
 * fits in an Ethernet packet with only a few additional words of
 * encapsulation" (Boggs, Shoch, Taft and Metcalfe, "Pup: An Internetwork
 * Architecture", 1980, §3.2.1): two words of header, 554 bytes of data and the
 * CRC, 4,480 bits, the limit here. (By 1984 IP datagrams of up to 1536 octets
 * went over it: Postel, RFC 895.) The Alto's backoff: uniform in 0…2ⁿ−1 units
 * of "38 microseconds", n = min(retries, 8), the first try waiting 0; "16
 * consecutive collisions" and it gives up; it jams by holding its transmitter
 * on for 3 µs. The gap: "minimum interpacket separation is only a few bit
 * times", timed from the loss of carrier (here four bit times, assumed). Not
 * found, so assumed: the velocity on the 1973 cable (the 1980 figure, 0.77 c).
 */
export const ETHERNET_1973: EthernetSpec = {
  name: 'Experimental Ethernet, 2.94 Mbit/s (Xerox PARC, 1973)',
  year: 1973,
  bitsPerSecond: 1e9 / 340, // one bit = two 170 ns clock periods ≈ 2.94 Mbit/s
  velocity: 0.77,
  maxLengthM: 1000,
  preambleBits: 1,
  addressBits: 8,
  typeBits: 16,
  crcBits: 16,
  minFrameBits: 8 + 8 + 16 + 16,
  maxFrameBits: 8 + 8 + 16 + 554 * 8 + 16, // a maximum Pup: 4,480 bits
  minDataBytes: 0,
  maxDataBytes: 554, // a maximum Pup (20-byte header, 532 bytes of contents, 2-byte checksum)
  slotUs: 38,
  gapUs: 4 * 0.34,
  jamUs: 3,
  backoffLimit: 8,
  attemptLimit: 16,
  addressStyle: 'octal',
};

/** What an Ethernet frame carries besides its addresses: its type and data. */
export interface EtherPayload<D = unknown> {
  type: number;
  /** Data field length, bytes, before padding. */
  dataBytes: number;
  data: D;
}

/** Bits in a frame with `dataBytes` of data (padded up to the minimum), header and CRC included, preamble not. */
export function frameBits(spec: EthernetSpec, dataBytes: number): number {
  const data = Math.min(spec.maxDataBytes, Math.max(spec.minDataBytes, dataBytes));
  const bits = 2 * spec.addressBits + spec.typeBits + data * 8 + spec.crcBits;
  return Math.max(spec.minFrameBits, Math.min(spec.maxFrameBits, bits));
}

/** µs a frame of `bits` (plus its preamble) holds the cable. */
export function frameTime(spec: EthernetSpec, bits: number): Time {
  return txTime(spec.preambleBits + bits, spec.bitsPerSecond);
}

/** An address as people wrote it: '#12' (octal, the Alto) or '00-00-00-00-00-05'. */
export function formatEtherAddress(spec: EthernetSpec, n: number): string {
  if (spec.addressStyle === 'octal') return '#' + n.toString(8);
  const h = n.toString(16).padStart(12, '0').toUpperCase();
  return h.match(/../g)!.join('-');
}

/**
 * Metcalfe and Boggs (1976) §6: the share of the cable carrying packets when
 * Q stations always have a packet ready, packets are P bits, the rate is C
 * bit/s and the slot (the round trip) is T µs. A = (1 − 1/Q)^(Q−1) is the
 * chance one station takes a slot; W = (1 − A)/A slots are lost to contention
 * per packet. E = (P/C) / (P/C + W·T).
 */
export function metcalfeBoggsEfficiency(Q: number, P: number, C: number, T: Time): number {
  const A = Q <= 1 ? 1 : Math.pow(1 - 1 / Q, Q - 1);
  const W = (1 - A) / A;
  const tp = txTime(P, C);
  return tp / (tp + W * T);
}

/** One station's signal on the cable: a frame (cut short by a collision, perhaps, and then the jam). */
export interface Burst {
  readonly id: number;
  readonly port: EthernetPort;
  /** Where its tap is, metres from the cable's start. */
  readonly x: number;
  /** First bit onto the cable. */
  readonly t0: Time;
  /** Last bit onto the cable (Infinity while it is still going out). */
  t1: Time;
  readonly frame: Packet<EtherPayload>;
  /** When the station heard the collision and switched to jamming (null if it never did). */
  jamAt: Time | null;
  /** 'sent': the whole frame went out unhurt as far as its sender could tell; 'collided': cut short. */
  outcome: 'going' | 'sent' | 'collided';
  /** The hop record for lenses. */
  readonly record: HopRecord;
}

/** A finished burst, for throughput measurements. */
export interface BurstLog {
  t0: Time;
  t1: Time;
  /** Frame bits (not the preamble) of a frame that went out whole. */
  goodBits: number;
  ok: boolean;
  from: Address;
}

/** What a station's controller is doing. */
export type MacState = 'idle' | 'waiting' | 'transmit' | 'jam' | 'backoff';

let burstIds = 1;

export class EthernetSegment {
  readonly name: string;
  readonly lengthM: number;
  readonly ports: EthernetPort[] = [];
  /** Bursts whose signal is still somewhere on the cable (for views), newest last. */
  readonly bursts: Burst[] = [];
  /** Finished bursts, newest last (the last few thousand), for throughput. */
  readonly log: BurstLog[] = [];
  /** A burst started, or ended. */
  readonly burstStarted = new Emitter<Burst>();
  readonly burstEnded = new Emitter<Burst>();
  /** Totals since the cable was laid. */
  readonly totals = { frames: 0, delivered: 0, collisions: 0, gaveUp: 0 };
  /** µs a signal takes along one metre. */
  readonly usPerMetre: Time;

  constructor(
    readonly net: Network,
    readonly spec: EthernetSpec,
    opts: { name?: string; lengthM: number },
  ) {
    this.name = opts.name ?? 'the Ether';
    this.lengthM = opts.lengthM;
    this.usPerMetre = propagationTime(1, spec.velocity);
  }

  /** Put a station's transceiver on the cable `positionM` metres from its start. */
  attach(node: NetNode, positionM: number, opts: { mac?: Address; name?: string; promiscuous?: boolean } = {}): EthernetPort {
    const p = new EthernetPort(node, this, Math.min(this.lengthM, Math.max(0, positionM)), opts.mac ?? node.address, opts.name ?? `${node.name} on ${this.name}`);
    p.promiscuous = !!opts.promiscuous;
    this.ports.push(p);
    return p;
  }

  /** µs for a signal to travel between two points on the cable. */
  delay(x1: number, x2: number): Time {
    return Math.abs(x1 - x2) * this.usPerMetre;
  }

  /** The longest one-way delay end to end, µs. */
  get endToEnd(): Time {
    return this.lengthM * this.usPerMetre;
  }

  /** Where a burst's signal is on the cable at time t: zero, one or two [from, to] spans in metres. */
  extent(b: Burst, t: Time): [number, number][] {
    if (t < b.t0) return [];
    const v = 1 / this.usPerMetre; // metres per µs
    const outer = (t - b.t0) * v;
    const inner = Number.isFinite(b.t1) ? Math.max(0, (t - b.t1) * v) : 0;
    if (inner >= this.lengthM + 1e-9 && inner >= outer) return [];
    const spans: [number, number][] = [];
    const L = this.lengthM;
    const lo1 = Math.max(0, b.x - outer);
    const hi1 = Math.min(L, b.x - inner);
    const lo2 = Math.max(0, b.x + inner);
    const hi2 = Math.min(L, b.x + outer);
    if (inner <= 0) {
      if (hi2 > lo1) spans.push([lo1, hi2]);
    } else {
      if (hi1 > lo1) spans.push([lo1, hi1]);
      if (hi2 > lo2) spans.push([lo2, hi2]);
    }
    return spans;
  }

  /** Bursts present at point x at time t. */
  signalsAt(x: number, t: Time): Burst[] {
    return this.bursts.filter((b) => {
      const d = this.delay(x, b.x);
      return t >= b.t0 + d && t < b.t1 + d;
    });
  }

  /**
   * The share of the cable's time spent carrying frames that went out whole,
   * between two times (the frame's preamble counts as carrying it), and the
   * good data rate, bit/s.
   */
  utilization(from: Time, to: Time): { busy: number; good: number; collided: number; bitsPerSecond: number } {
    const span = Math.max(1e-9, to - from);
    let good = 0;
    let bad = 0;
    let bits = 0;
    // the log is in order of ending; bursts still going out are counted when they end
    for (let i = this.log.length - 1; i >= 0; i--) {
      const r = this.log[i];
      if (r.t1 < from) break;
      const ov = Math.max(0, Math.min(r.t1, to) - Math.max(r.t0, from));
      if (r.ok) {
        good += ov;
        bits += r.goodBits * (ov / Math.max(1e-9, r.t1 - r.t0));
      } else bad += ov;
    }
    return { busy: (good + bad) / span, good: good / span, collided: bad / span, bitsPerSecond: (bits * 1e6) / span };
  }

  /** Stations with a frame to send (going out, waiting or backing off). */
  get contending(): number {
    return this.ports.filter((p) => p.state !== 'idle').length;
  }

  dispose(): void {
    for (const p of this.ports) p.stop();
    this.burstStarted.clear();
    this.burstEnded.clear();
  }

  // ---- internals: the physics of the cable -----------------------------------------------------------------

  /** @internal A station starts sending a frame. */
  startBurst(port: EthernetPort, frame: Packet<EtherPayload>): Burst {
    const sim = this.net.sim;
    const t0 = sim.now;
    const ft = frameTime(this.spec, frame.bits);
    const dst = this.ports.find((p) => p.mac === frame.dst);
    const record: HopRecord = {
      packet: frame,
      from: port.node.address,
      to: frame.dst === BROADCAST ? BROADCAST : (dst?.node.address ?? frame.dst),
      medium: this.name,
      t0,
      tSent: t0 + ft,
      t1: t0 + ft + (dst ? this.delay(port.x, dst.x) : this.endToEnd),
    };
    const b: Burst = { id: burstIds++, port, x: port.x, t0, t1: Infinity, frame, jamAt: null, outcome: 'going', record };
    this.bursts.push(b);
    this.totals.frames++;
    this.net.hopStarted.emit(record);
    this.burstStarted.emit(b);
    for (const p of this.ports) {
      if (p === port) continue;
      sim.at(t0 + this.delay(port.x, p.x), () => p.arrive(b), 'the signal reaches a tap');
    }
    return b;
  }

  /** @internal The station stops sending: the tail of its signal runs off down the cable. */
  endBurst(b: Burst, outcome: 'sent' | 'collided'): void {
    const sim = this.net.sim;
    b.t1 = sim.now;
    b.outcome = outcome;
    this.log.push({ t0: b.t0, t1: b.t1, goodBits: outcome === 'sent' ? b.frame.bits : 0, ok: outcome === 'sent', from: b.port.node.address });
    if (this.log.length > 40000) this.log.splice(0, this.log.length - 30000);
    if (outcome === 'collided') {
      this.totals.collisions++;
      b.record.lost = 'collision';
      b.record.tLost = sim.now;
      this.net.hopLost.emit(b.record);
    }
    this.burstEnded.emit(b);
    let last = b.t1;
    for (const p of this.ports) {
      if (p === b.port) continue;
      const t = b.t1 + this.delay(b.x, p.x);
      last = Math.max(last, t);
      sim.at(t, () => p.leave(b), 'the signal passes a tap');
    }
    // forget it once its tail has run off both ends of the cable
    const gone = b.t1 + Math.max(this.delay(b.x, 0), this.delay(b.x, this.lengthM)) + 1e-6;
    sim.at(Math.max(gone, last), () => {
      const i = this.bursts.indexOf(b);
      if (i >= 0) this.bursts.splice(i, 1);
    }, 'the signal runs off the end of the cable');
  }
}

/**
 * A station's transceiver and controller on the cable. `send` queues a frame
 * (made with `makeFrame`); the controller does carrier sense, deference,
 * collision detection, the jam and the backoff, and hands frames addressed to
 * this station to its node.
 */
export class EthernetPort extends Port {
  /** The station's address on the cable. */
  mac: Address;
  /** Keep every frame, not only those addressed here. */
  promiscuous = false;
  /**
   * Time the station takes to have its next frame ready in the interface after
   * one has gone out (or been given up): the host copying the next packet in.
   * Default 0: the next frame is ready at once.
   */
  turnaroundUs: Time = 0;
  state: MacState = 'idle';
  /** Collisions the frame going out has suffered. */
  attempts = 0;
  /** The last backoff: slots drawn, out of how many. */
  lastBackoff: { slots: number; range: number; until: Time } | null = null;
  /** Holding off: the cable is busy, or quiet for less than the gap. */
  deferring = false;
  /** Bursts passing this tap now (other stations' signals). */
  readonly present = new Set<Burst>();
  /** This station's own burst on the cable now. */
  burst: Burst | null = null;
  /** When the cable last fell quiet at this tap. */
  quietSince: Time = -Infinity;
  readonly stats = { sent: 0, collisions: 0, gaveUp: 0, received: 0, damaged: 0, ignored: 0 };
  readonly stateChanged = new Emitter<{ state: MacState; t: Time }>();
  /** A collision heard while sending: which attempt, the slots drawn, the wait. */
  readonly collided = new Emitter<{ t: Time; attempt: number; slots: number; range: number; waitUs: Time; packet: Packet }>();
  readonly gaveUp = new Emitter<{ packet: Packet; t: Time }>();
  /** A frame went out whole. */
  readonly frameSent = new Emitter<{ packet: Packet; t: Time; attempts: number }>();
  /** A frame addressed here arrived whole (also handed to the node). */
  readonly frameReceived = new Emitter<{ packet: Packet; t: Time }>();
  private readonly garbled = new Set<Burst>();
  private gapTimer: EventHandle | null = null;
  private restingUntil: Time = -Infinity;
  private restTimer: EventHandle | null = null;
  private timer: EventHandle | null = null;
  private stopped = false;

  constructor(
    node: NetNode,
    readonly segment: EthernetSegment,
    /** Metres along the cable. */
    readonly x: number,
    mac: Address,
    name: string,
  ) {
    super(node, name);
    this.mac = mac;
  }

  get up(): boolean {
    return true;
  }

  get peer(): null {
    return null;
  }

  get medium(): string {
    return this.segment.name;
  }

  /** Is another station's signal passing this tap? */
  get carrier(): boolean {
    return this.present.size > 0;
  }

  /** Signal on the cable at this tap, including this station's own. */
  get busyHere(): boolean {
    return this.present.size > 0 || this.burst !== null;
  }

  /** Make a frame from this station. */
  frame<D>(dst: Address, data: D, opts: { type?: number; dataBytes: number; label?: string; color?: string }): Packet<EtherPayload<D>> {
    const spec = this.segment.spec;
    return this.node.net.packet<EtherPayload<D>>({
      kind: 'frame',
      src: this.mac,
      dst,
      bits: frameBits(spec, opts.dataBytes),
      header: { destination: dst, source: this.mac, type: opts.type ?? 0, data: `${opts.dataBytes} bytes` },
      payload: { type: opts.type ?? 0, dataBytes: opts.dataBytes, data },
      label: opts.label ?? `${this.mac}→${dst}`,
      color: opts.color,
    });
  }

  stop(): void {
    this.stopped = true;
    const sim = this.node.net.sim;
    sim.cancel(this.timer);
    sim.cancel(this.gapTimer);
    sim.cancel(this.restTimer);
    this.queue.length = 0;
  }

  protected pump(): void {
    if (this.stopped || this.state !== 'idle' || this.current || !this.queue.length) return;
    if (this.node.net.sim.now < this.restingUntil) return; // still putting the next frame in
    this.current = this.queue.shift()!;
    this.attempts = 0;
    this.setState('waiting');
    this.tryStart();
  }

  /** A frame has gone (sent or given up): the next one can be taken after the turnaround. Call before telling anyone. */
  private rest(): void {
    if (this.turnaroundUs <= 0) return;
    const sim = this.node.net.sim;
    this.restingUntil = sim.now + this.turnaroundUs;
    sim.cancel(this.restTimer);
    this.restTimer = sim.at(this.restingUntil, () => {
      this.restTimer = null;
      this.pump();
    }, 'the next frame is put in the interface');
  }

  private setState(s: MacState): void {
    if (s === this.state) return;
    this.state = s;
    this.stateChanged.emit({ state: s, t: this.node.net.sim.now });
  }

  /** Send now if a frame is waiting and the station isn't deferring. */
  private tryStart(): void {
    if (this.state !== 'waiting' || this.deferring) return;
    this.transmit();
  }

  private transmit(): void {
    const sim = this.node.net.sim;
    const seg = this.segment;
    const frame = this.current as Packet<EtherPayload>;
    this.setState('transmit');
    this.deferring = true;
    sim.cancel(this.gapTimer);
    this.gapTimer = null;
    // our own signal lands on whatever is passing this tap now: those frames are spoiled here
    for (const b of this.present) this.garbled.add(b);
    this.burst = seg.startBurst(this, frame);
    if (this.present.size > 0) {
      // committed to send at the end of the gap while a signal had just arrived: a collision at once
      this.collide();
      return;
    }
    this.timer = sim.after(frameTime(seg.spec, frame.bits), () => this.finish(), 'the last bit of the frame goes out');
  }

  /** The whole frame went out with no collision heard. */
  private finish(): void {
    const sim = this.node.net.sim;
    const b = this.burst!;
    this.timer = null;
    this.burst = null;
    this.segment.endBurst(b, 'sent');
    const packet = this.current!;
    const attempts = this.attempts;
    this.current = null;
    this.attempts = 0;
    this.stats.sent++;
    this.setState('idle');
    this.rest();
    this.ownSignalEnded();
    this.sent.emit({ packet, t: sim.now });
    this.frameSent.emit({ packet, t: sim.now, attempts });
    if (!this.current && !this.queue.length) this.drained.emit({ t: sim.now });
    this.pump();
  }

  /** A collision heard while sending: jam, stop, back off. */
  private collide(): void {
    if (this.state !== 'transmit') return;
    const sim = this.node.net.sim;
    const spec = this.segment.spec;
    sim.cancel(this.timer);
    this.timer = null;
    this.attempts++;
    this.stats.collisions++;
    this.setState('jam');
    const b = this.burst!;
    // a collision in the preamble: the preamble is finished first, then the jam
    const jamFrom = Math.max(sim.now, b.t0 + txTime(spec.preambleBits, spec.bitsPerSecond));
    b.jamAt = jamFrom;
    this.timer = sim.at(jamFrom + spec.jamUs, () => this.endJam(), 'the jam ends');
  }

  private endJam(): void {
    const sim = this.node.net.sim;
    const spec = this.segment.spec;
    const b = this.burst!;
    this.timer = null;
    this.burst = null;
    this.segment.endBurst(b, 'collided');
    this.ownSignalEnded();
    const packet = this.current!;
    if (this.attempts >= spec.attemptLimit) {
      this.stats.gaveUp++;
      this.segment.totals.gaveUp++;
      this.current = null;
      this.attempts = 0;
      this.lastBackoff = null;
      this.setState('idle');
      this.rest();
      this.node.net.drop(packet, this.node.address, `${spec.attemptLimit} collisions: given up`);
      this.gaveUp.emit({ packet, t: sim.now });
      if (!this.current && !this.queue.length) this.drained.emit({ t: sim.now });
      this.pump();
      return;
    }
    const k = Math.min(this.attempts, spec.backoffLimit);
    const range = 2 ** k;
    const slots = sim.rng.int(range);
    const waitUs = slots * spec.slotUs;
    this.lastBackoff = { slots, range, until: sim.now + waitUs };
    this.setState('backoff');
    this.collided.emit({ t: sim.now, attempt: this.attempts, slots, range, waitUs, packet });
    this.timer = sim.after(waitUs, () => {
      this.timer = null;
      this.setState('waiting');
      this.tryStart();
    }, 'the backoff is over');
  }

  /** Our own signal has stopped at our tap. */
  private ownSignalEnded(): void {
    if (this.present.size === 0) this.quiet();
  }

  /** The cable fell quiet at this tap: wait the gap, then stop deferring. */
  private quiet(): void {
    const sim = this.node.net.sim;
    this.quietSince = sim.now;
    sim.cancel(this.gapTimer);
    const gap = this.segment.spec.gapUs;
    const end = () => {
      this.gapTimer = null;
      this.deferring = false;
      this.tryStart();
      // still something on the cable (it arrived during the gap) and we didn't send: defer again
      if (this.state !== 'transmit' && this.busyHere) this.deferring = true;
    };
    if (gap <= 0) end();
    else this.gapTimer = sim.after(gap, end, 'the inter-frame gap is over');
  }

  /** @internal Another station's signal reaches this tap. */
  arrive(b: Burst): void {
    // two signals at one tap spoil each other here
    if (this.present.size > 0) {
      this.garbled.add(b);
      for (const o of this.present) this.garbled.add(o);
    }
    if (this.burst) this.garbled.add(b);
    this.present.add(b);
    if (this.state === 'transmit') {
      this.collide();
      return;
    }
    // carrier: hold off (unless the gap is already running; it ends as it started)
    if (!this.gapTimer) this.deferring = true;
  }

  /** @internal Another station's signal has passed this tap. */
  leave(b: Burst): void {
    this.present.delete(b);
    const spoiled = this.garbled.delete(b);
    const sim = this.node.net.sim;
    if (b.outcome === 'sent' && !spoiled) {
      const f = b.frame;
      if (f.dst === this.mac || f.dst === BROADCAST || this.promiscuous) {
        this.stats.received++;
        if (f.dst === this.mac || f.dst === BROADCAST) {
          this.segment.totals.delivered++;
          if (f.dst === this.mac) this.node.net.hopArrived.emit(b.record);
          else this.node.net.broadcastHeard.emit(this.heard(b));
        }
        const got = copyPacket(f, { hops: f.hops + 1 });
        this.frameReceived.emit({ packet: got, t: sim.now });
        this.node.receive(got, this);
      } else this.stats.ignored++;
    } else {
      this.stats.damaged++;
      // the station it was for got a damaged frame: lost there, though its sender heard no collision
      if (b.outcome === 'sent' && b.frame.dst === this.mac) {
        b.record.lost = 'collision';
        b.record.tLost = sim.now;
        this.node.net.hopLost.emit(b.record);
      } else if (b.outcome === 'sent' && b.frame.dst === BROADCAST) this.node.net.broadcastHeard.emit({ ...this.heard(b), lost: 'collision', tLost: sim.now });
    }
    if (this.present.size === 0 && !this.burst) this.quiet();
  }

  /** A broadcast's hop to this station: its sender to here, ending as its last bit passes this tap. */
  private heard(b: Burst): HopRecord {
    return { ...b.record, to: this.node.address, t1: this.node.net.sim.now };
  }
}
