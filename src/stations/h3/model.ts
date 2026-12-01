/**
 * H3 · Ethernet (Xerox PARC 1973; the 10 Mbit/s standard of 1980), headless.
 *
 *   terminator ═══════ one coax cable, stations tapped onto it at their real distances ═══════ terminator
 *                 you        …        …        …        …        …        …        your friend
 *
 * Everything runs on the network system's EthernetSegment: every station's
 * interface listens before it sends, sends, listens while it sends, jams and
 * backs off on a collision, and keeps only the frames addressed to it. Your
 * station sends your message to your friend's in a frame; the others can be
 * set to send frames of their own (each "busy" station offers a share of the
 * cable), and the model measures what share of the cable carries frames that
 * get through, for each load, live.
 *
 *  v1  the experimental Ethernet (1973): 2.94 Mbit/s, up to 1 km, Altos with octal addresses
 *  v2  the DEC–Intel–Xerox Ethernet (1980): 10 Mbit/s, 500 m segments, 48-bit addresses
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter, type Unsub } from '../../core/emitter';
import { ms, type Time } from '../../core/time';
import {
  ETHERNET_1973,
  ETHERNET_1980,
  formatEtherAddress,
  frameBits,
  frameTime,
  NetNode,
  Network,
  type EtherPayload,
  type EthernetPort,
  type EthernetSegment,
  type EthernetSpec,
  type MacState,
  type Packet,
} from '../../systems/net';

export type H3Version = 'v1' | 'v2';

export const STATIONS = 10;
/** Your station is the first on the cable; your friend's the last. */
export const YOU = 0;
export const FRIEND = STATIONS - 1;

export interface H3Config {
  /** Data bytes in each frame the busy stations send. */
  trafficBytes: number;
  /** The share of the cable each busy station offers (it puts its next frame in after a pause to match). */
  offered: number;
}

export const DEFAULTS: Record<H3Version, H3Config> = {
  // short frames show what collisions cost; the 1980 minimum frame, and 1973's median packet (about 32 bytes, Shoch and Hupp)
  v1: { trafficBytes: 32, offered: 0.2 },
  v2: { trafficBytes: 46, offered: 0.2 },
};

/** The cable: one 1980 segment of 500 m; the 1973 Ethernet's 1 km. */
export const CABLE_M: Record<H3Version, number> = { v1: 1000, v2: 500 };

/** Your message in a frame: the text and the characters of the message it carries. */
export interface MessageData {
  text: string;
  chars: number;
  units: ReturnType<typeof encodeAscii>;
}

export interface H3Station {
  index: number;
  name: string;
  /** Its address on the cable, as people wrote it ('#12', '00-00-00-00-00-05'). */
  address: string;
  /** Metres along the cable. */
  x: number;
  node: NetNode;
  port: EthernetPort;
  /** Sending frames of its own (load). */
  busy: boolean;
}

/** A measured point on the load curve. */
export interface LoadPoint {
  /** Stations sending. */
  q: number;
  /** Offered load, share of the cable. */
  load: number;
  /** Share of the cable's time carrying frames that got through. */
  throughput: number;
  /** Share lost to collisions. */
  collided: number;
  /** Sim time measured, µs. */
  time: Time;
}

/** One attempt by your station, for the Paper lens and the wall. */
export interface Attempt {
  t: Time;
  n: number;
  outcome: 'sent' | 'collided' | 'given up';
  range?: number;
  slots?: number;
  waitUs?: Time;
}

export interface H3Model extends StationModel {
  readonly version: H3Version;
  readonly spec: EthernetSpec;
  readonly net: Network;
  readonly segment: EthernetSegment;
  readonly stations: H3Station[];
  readonly config: Readonly<H3Config>;
  configure(patch: Partial<H3Config>): void;
  setBusy(i: number, on: boolean): void;
  toggleBusy(i: number): void;
  /** Every station but yours sends (on), or none does (off). */
  everyoneElse(on: boolean): void;
  /** Two stations each put one frame on the cable at the same instant. */
  twoAtOnce(a?: number, b?: number): void;
  /** Your station sends (what is left of) your message to your friend's. */
  sendMessage(maxChars?: number): void;
  /** Busy stations now. */
  readonly load: number;
  /** The load curve so far, one point per number of busy stations. */
  points(): LoadPoint[];
  /** Your station's attempts, oldest first. */
  readonly attempts: Attempt[];
  /** Your message as your friend's station has received it. */
  readonly received: string;
  readonly changed: Emitter<void>;
  stats(): H3Stats;
}

export interface H3Stats {
  /** Your message frames sent whole, and still to go. */
  framesOut: number;
  framesWaiting: number;
  collisions: number;
  givenUp: number;
  /** From your first try to your last frame received whole, µs. */
  took: Time | null;
  /** Longest wait in backoff for one frame of yours, µs. */
  longestBackoff: Time;
  /** Others sending while yours went. */
  othersSending: number;
  /** Share of the cable carrying good frames over the last few milliseconds. */
  recentThroughput: number;
}

const DOES: Record<Step, Doer> = {
  write: 'none',
  encode: 'machine', // the workstation turns the keys' characters into ASCII bytes in a frame
  send: 'machine', // its Ethernet interface: listen, send, listen, back off
  carry: 'machine', // the one coax cable
  route: 'none', // one cable: every station hears every frame; there is no path to choose
  hold: 'machine', // the interfaces' frame buffers
  deliver: 'machine', // your friend's interface keeps the frame with its own address
  decode: 'machine', // your friend's screen shows the text
  understand: 'person',
  reply: 'none',
};

export function versionOf(v: string | null): H3Version {
  return v === 'v1' ? 'v1' : 'v2';
}

export function createEthernet(ctx: ModelContext): H3Model {
  const { sim, courier, wire, paper } = ctx;
  const version = versionOf(ctx.version);
  const spec = version === 'v1' ? ETHERNET_1973 : ETHERNET_1980;
  const cfg: H3Config = { ...DEFAULTS[version] };
  if (typeof ctx.params.trafficBytes === 'number') cfg.trafficBytes = ctx.params.trafficBytes;
  if (typeof ctx.params.offered === 'number') cfg.offered = ctx.params.offered;
  const lengthM = CABLE_M[version];
  const net = new Network(sim, 'the Ether');
  const segment = net.segment(spec, { name: version === 'v1' ? 'the Ether (1973)' : 'the Ethernet coax', lengthM });
  const changed = new Emitter<void>();

  // ---- the stations: equally spaced, on the 2.5 m marks of the 1980 cable ----------------------------------------------
  const stations: H3Station[] = [];
  const margin = lengthM * 0.02;
  for (let i = 0; i < STATIONS; i++) {
    const raw = margin + ((lengthM - 2 * margin) * i) / (STATIONS - 1);
    const x = Math.round(raw / 2.5) * 2.5;
    const n = i + 1;
    const name = version === 'v1' ? `Alto ${formatEtherAddress(spec, n)}` : `Station ${n}`;
    const node = new NetNode(net, `S${n}`, name);
    const address = formatEtherAddress(spec, n);
    const port = segment.attach(node, x, { mac: address, name: `${name}’s transceiver` });
    stations.push({ index: i, name, address, x, node, port, busy: false });
  }
  const you = stations[YOU];
  const friend = stations[FRIEND];

  // ---- the load: each busy station puts its next frame in after a pause that makes its offered share ---------------------
  const trafficFt = () => frameTime(spec, frameBits(spec, cfg.trafficBytes));
  const turnaround = () => Math.max(0, trafficFt() / Math.max(0.01, cfg.offered) - trafficFt() - spec.gapUs);
  const trafficOffs = new Map<number, Unsub>();
  const sendTraffic = (s: H3Station) => {
    if (!s.busy) return;
    // to some other station, at random
    let to = sim.rng.int(STATIONS - 1);
    if (to >= s.index) to++;
    s.port.send(s.port.frame(stations[to].address, null, { dataBytes: cfg.trafficBytes, label: `${s.index + 1}→${to + 1}`, type: 0 }));
  };
  const setBusy = (i: number, on: boolean) => {
    const s = stations[i];
    if (!s || s === you || s.busy === on) return;
    s.busy = on;
    if (on) {
      s.port.turnaroundUs = turnaround();
      trafficOffs.set(i, s.port.drained.on(() => sendTraffic(s)));
      if (!s.port.busy) sendTraffic(s);
    } else {
      trafficOffs.get(i)?.();
      trafficOffs.delete(i);
      s.port.queue.length = 0; // the frame going out (if any) finishes
      s.port.turnaroundUs = 0;
    }
    loadChanged();
    changed.emit();
  };

  // ---- measuring the load curve, live ----------------------------------------------------------------------------------------
  // the cable's use is measured in 1 ms windows, 2 ms behind (so every frame in a window has ended), and filed under the
  // number of busy stations; the first 2 ms after the load changes are left out while the queues settle
  const WINDOW = ms(1);
  const LAG = ms(2);
  const SETTLE = ms(2);
  const buckets = new Map<number, { time: Time; good: number; collided: number }>();
  let q = 0;
  let sampler: Unsub | null = null;
  let measuredTo: Time = 0;
  const qAt: { t: Time; q: number }[] = [{ t: 0, q: 0 }];
  const qFor = (t0: Time, t1: Time): number | null => {
    // the window must sit inside one stable stretch of load
    for (let i = qAt.length - 1; i >= 0; i--) {
      const e = qAt[i];
      if (e.t <= t0) return t1 <= (qAt[i + 1]?.t ?? Infinity) && t0 >= e.t + SETTLE ? e.q : null;
    }
    return null;
  };
  const sample = () => {
    const to = sim.now - LAG;
    while (measuredTo + WINDOW <= to) {
      const a = measuredTo;
      const b = measuredTo + WINDOW;
      measuredTo = b;
      const qq = qFor(a, b);
      if (qq === null || qq === 0) continue;
      const u = segment.utilization(a, b);
      let bucket = buckets.get(qq);
      if (!bucket) buckets.set(qq, (bucket = { time: 0, good: 0, collided: 0 }));
      bucket.time += WINDOW;
      bucket.good += u.good * WINDOW;
      bucket.collided += u.collided * WINDOW;
    }
    if (q === 0 && measuredTo >= (qAt[qAt.length - 1]?.t ?? 0)) {
      sampler?.();
      sampler = null;
    }
  };
  const loadChanged = () => {
    const nq = stations.filter((s) => s.busy).length;
    if (nq === q) return;
    q = nq;
    qAt.push({ t: sim.now, q });
    if (qAt.length > 400) qAt.splice(0, 100);
    if (q > 0 && !sampler) {
      measuredTo = Math.max(measuredTo, Math.floor(sim.now / WINDOW) * WINDOW);
      sampler = sim.every(WINDOW, sample, 'the load meter reads the cable');
    }
    qTrack.push(q);
  };
  const points = (): LoadPoint[] =>
    [...buckets.entries()]
      .filter(([, b]) => b.time >= ms(3))
      .sort((a, b) => a[0] - b[0])
      .map(([qq, b]) => ({ q: qq, load: qq * cfg.offered, throughput: b.good / b.time, collided: b.collided / b.time, time: b.time }));

  // ---- Wire lens -------------------------------------------------------------------------------------------------------------
  wire.span = version === 'v1' ? ms(2) : ms(0.6);
  const lanes = stations.map((s) => s.name);
  const frames = wire.sequence({ id: 'frames', label: 'Every frame, from its station to the one it is addressed to (✕: collided)', lanes });
  const byMac = new Map(stations.map((s) => [s.node.address, s]));
  const offHop = [
    net.hopArrived.on((r) => frames.send({ t0: r.t0, t1: r.t1, from: byMac.get(r.from)!.name, to: byMac.get(r.to)?.name ?? lanes[0], label: frameLabel(r.packet), color: r.from === you.node.address ? '#ffb347' : undefined })),
    net.hopLost.on((r) => {
      const to = byMac.get(r.to)?.name;
      if (!to) return;
      frames.send({ t0: r.t0, t1: r.t1, from: byMac.get(r.from)!.name, to, label: frameLabel(r.packet), lost: true });
    }),
  ];
  const youTx = wire.track({ id: 'you-tx', label: `${you.name} (you): transmitter`, kind: 'digital', high: 'sending', low: 'quiet', color: '#ffb347' });
  const youCarrier = wire.track({ id: 'you-carrier', label: `${you.name}: others’ signals at your tap`, kind: 'analog', unit: 'signals', min: 0, max: 3, color: '#6fd3ff' });
  const friendRx = wire.track({ id: 'friend', label: `${friend.name} (your friend): signals at its tap`, kind: 'analog', unit: 'signals', min: 0, max: 3, color: '#7ee081' });
  const qTrack = wire.track({ id: 'load', label: 'Stations sending frames of their own', kind: 'analog', unit: 'stations', min: 0, max: STATIONS - 1, color: '#c9a2ff' });
  youTx.push(false);
  youCarrier.push(0);
  friendRx.push(0);
  qTrack.push(0);
  const offSig = [
    segment.burstStarted.on((b) => {
      if (b.port === you.port) youTx.push(true, b.t0);
    }),
    segment.burstEnded.on((b) => {
      if (b.port !== you.port) return;
      youTx.push(false, b.t1);
      if (b.jamAt !== null) {
        youTx.mark(b.t0, b.jamAt, 'frame', 0, '#ffb347');
        youTx.mark(b.jamAt, b.t1, 'JAM', 0, '#ff5a5a');
      } else youTx.mark(b.t0, b.t1, 'frame: whole', 0, '#7ee081');
    }),
  ];
  // signals at a tap: counted from the arrive/leave events the cable sends that tap
  const tapCount = (s: H3Station, track: typeof youCarrier) => {
    let last = -1;
    return () => {
      const n = s.port.present.size;
      if (n !== last) {
        last = n;
        track.push(n);
      }
    };
  };
  const youCount = tapCount(you, youCarrier);
  const friendCount = tapCount(friend, friendRx);
  const offEv = sim.onEvent(() => {
    youCount();
    friendCount();
  });

  // ---- Paper lens: every attempt of every frame, by every station ---------------------------------------------------------------
  paper.define('Every attempt to send: CSMA/CD', [
    { key: 'station', label: 'Station', hint: 'who tried', predict: false },
    { key: 'frame', label: 'Frame', hint: 'to whom', predict: false },
    { key: 'n', label: 'Collisions', hint: 'how many collisions this frame has had now' },
    { key: 'result', label: 'Result', hint: 'went out whole, collided (jam, then back off), or given up' },
    { key: 'range', label: 'Wait range', hint: `0 … 2^min(collisions, ${spec.backoffLimit}) − 1 slots` },
    { key: 'r', label: 'Drawn', hint: 'the random number of slots', predict: false },
    { key: 'wait', label: 'Wait µs', hint: `slots × ${spec.slotUs} µs` },
  ]);
  const attempts: Attempt[] = [];
  const portOffs: Unsub[] = [];
  for (const s of stations) {
    portOffs.push(
      s.port.collided.on((c) => {
        paper.row({ station: s.name, frame: frameLabel(c.packet), n: c.attempt, result: 'collided', range: `0–${c.range - 1}`, r: c.slots, wait: +c.waitUs.toFixed(1) });
        if (s === you) attempts.push({ t: c.t, n: c.attempt, outcome: 'collided', range: c.range, slots: c.slots, waitUs: c.waitUs });
        if (s === you) changed.emit();
      }),
      s.port.frameSent.on((e) => {
        paper.row({ station: s.name, frame: frameLabel(e.packet), n: e.attempts, result: 'went out whole', range: '', r: '', wait: '' });
        if (s === you) attempts.push({ t: e.t, n: e.attempts, outcome: 'sent' });
      }),
      s.port.gaveUp.on((e) => {
        paper.row({ station: s.name, frame: frameLabel(e.packet), n: spec.attemptLimit, result: `given up after ${spec.attemptLimit}`, range: '', r: '', wait: '' });
        if (s === you) attempts.push({ t: e.t, n: spec.attemptLimit, outcome: 'given up' });
      }),
    );
  }

  // ---- your message: your station to your friend's ------------------------------------------------------------------------------
  let received = '';
  let firstTry: Time | null = null;
  let lastIn: Time | null = null;
  let longestBackoff: Time = 0;
  let othersSending = 0;
  let framesOut = 0;
  const pending = new Set<number>(); // your frames not yet received
  const encode = (t: string) => encodeAscii(t, { version: 1967 });
  const sendMessage = (maxChars?: number) => {
    const rest = Array.from(courier.remaining());
    if (!rest.length) return;
    const n = Math.min(maxChars ?? Infinity, rest.length);
    const chunk = rest.slice(0, n);
    firstTry ??= sim.now;
    othersSending = Math.max(othersSending, stations.filter((s) => s.busy).length);
    // as many frames as the data field needs
    for (let i = 0; i < chunk.length; i += spec.maxDataBytes) {
      const piece = chunk.slice(i, i + spec.maxDataBytes);
      const text = piece.join('');
      const units = encode(text);
      const f = you.port.frame<MessageData>(friend.address, { text, chars: piece.length, units }, { dataBytes: Math.max(1, units.length), label: 'your message', color: '#ffb347' });
      f.header.data = `"${text}"`;
      pending.add(f.id);
      you.port.send(f);
    }
    courier.record(
      'encode',
      'machine',
      version === 'v1' ? 'your Alto' : 'your workstation',
      `${encode(chunk.join('')).map((u) => u.code).join(' ')} (ASCII bytes in the frame’s data)`,
    );
    changed.emit();
  };
  const offMsg = [
    you.port.frameSent.on((e) => {
      const d = (e.packet as Packet<EtherPayload<MessageData>>).payload.data;
      if (!d || typeof d !== 'object') return;
      framesOut++;
      courier.advance(d.chars);
      courier.record(
        'send',
        'machine',
        `${version === 'v1' ? 'your Alto' : 'your'}’s Ethernet interface (CSMA/CD)`,
        `a ${e.packet.bits}-bit frame to ${friend.address} after ${e.attempts} collision${e.attempts === 1 ? '' : 's'}`,
      );
      courier.record('carry', 'machine', version === 'v1' ? 'the 1973 coax, 2.94 Mbit/s' : 'the coax, 10 Mbit/s', `${e.packet.bits + spec.preambleBits} bits, ${frameTime(spec, e.packet.bits).toFixed(1)} µs on the cable, heard by every station`);
    }),
    you.port.collided.on((c) => {
      longestBackoff = Math.max(longestBackoff, c.waitUs);
    }),
    you.port.gaveUp.on((e) => {
      // the program on your workstation tries again
      const d = (e.packet as Packet<EtherPayload<MessageData>>).payload.data;
      if (d && typeof d === 'object') {
        const again = you.port.frame<MessageData>(friend.address, d, { dataBytes: Math.max(1, d.units.length), label: 'your message (again)', color: '#ffb347' });
        again.header.data = `"${d.text}"`;
        pending.delete(e.packet.id);
        pending.add(again.id);
        you.port.send(again);
      }
    }),
    friend.port.frameReceived.on(({ packet, t }) => {
      const d = (packet as Packet<EtherPayload<MessageData>>).payload.data;
      if (packet.src !== you.address || !d || typeof d !== 'object' || !pending.has(packet.id)) return;
      pending.delete(packet.id);
      const text = decodeAscii(d.units, { version: 1967 });
      received += text;
      lastIn = t;
      courier.receive(text);
      courier.record('hold', 'machine', 'the interfaces’ frame buffers', `the whole frame, ${packet.bits} bits, in ${friend.name}’s buffer`);
      courier.record('deliver', 'machine', `${friend.name}’s interface`, `destination ${friend.address}: its own address, so it keeps the frame (the other ${STATIONS - 2} stations heard it and let it go)`);
      courier.record('decode', 'machine', version === 'v1' ? 'your friend’s Alto screen' : 'your friend’s screen', received);
      courier.record('understand', 'person', 'your friend', received);
      changed.emit();
    }),
  ];

  const twoAtOnce = (a = 2, b = 6) => {
    for (const i of [a, b]) {
      const s = stations[i];
      let to = (i + 4) % STATIONS;
      if (to === i) to = (to + 1) % STATIONS;
      s.port.send(s.port.frame(stations[to].address, null, { dataBytes: cfg.trafficBytes, label: `${i + 1}→${to + 1}`, type: 0 }));
    }
    changed.emit();
  };

  const configure = (patch: Partial<H3Config>) => {
    Object.assign(cfg, patch);
    cfg.trafficBytes = Math.max(spec.minDataBytes, Math.min(spec.maxDataBytes, Math.round(cfg.trafficBytes)));
    cfg.offered = Math.max(0.05, Math.min(1, cfg.offered));
    for (const s of stations) if (s.busy) s.port.turnaroundUs = turnaround();
    // a new frame size or share makes a new curve
    buckets.clear();
    qAt.push({ t: sim.now, q });
    changed.emit();
  };

  const stats = (): H3Stats => {
    const recent = segment.utilization(Math.max(0, sim.now - LAG - ms(5)), Math.max(1, sim.now - LAG));
    return {
      framesOut,
      framesWaiting: pending.size,
      collisions: you.port.stats.collisions,
      givenUp: you.port.stats.gaveUp,
      took: firstTry !== null && lastIn !== null && pending.size === 0 ? lastIn - firstTry : null,
      longestBackoff,
      othersSending,
      recentThroughput: recent.good,
    };
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'ASCII (1967), in Ethernet frames',
    encode: (t) => encode(t),
    decode: (u) => decodeAscii(u, { version: 1967 }),
    carry: (o) => sendMessage(o?.maxChars),
  };

  const state = (): Record<string, unknown> => {
    const s = stats();
    return {
      version,
      cable: `${lengthM} m, ${spec.bitsPerSecond / 1e6 >= 10 ? '10' : (spec.bitsPerSecond / 1e6).toFixed(2)} Mbit/s`,
      'stations sending': q,
      'your state': you.port.state,
      'your collisions': s.collisions,
      'your frames out whole': s.framesOut,
      'your frames still to go': s.framesWaiting,
      'friend has': received,
      'cable carrying good frames (last 5 ms)': `${Math.round(s.recentThroughput * 100)}%`,
    };
  };

  return {
    version,
    spec,
    net,
    segment,
    stations,
    adapter,
    get config() {
      return cfg;
    },
    configure,
    setBusy,
    toggleBusy: (i) => setBusy(i, !stations[i]?.busy),
    everyoneElse: (on) => stations.forEach((s) => s !== you && setBusy(s.index, on)),
    twoAtOnce,
    sendMessage,
    get load() {
      return q;
    },
    points,
    attempts,
    get received() {
      return received;
    },
    changed,
    stats,
    state,
    dispose() {
      sampler?.();
      for (const off of [...offHop, ...offSig, ...portOffs, ...offMsg, ...trafficOffs.values()]) off();
      offEv();
      net.dispose();
      changed.clear();
    },
  };
}

/** 'S3→S7' style label for a frame on the Wire lens. */
function frameLabel(p: Packet): string {
  return p.label;
}

export type { MacState };
