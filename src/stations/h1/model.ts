/**
 * H1 · Packet switching (1960s): Paul Baran's distributed network, headless.
 *
 *   you ─ multiplexing station A ─ node A ═╦═ … eight switching nodes, fourteen microwave links … ═╦═ node H ─ multiplexing station H ─ your friend
 *
 * The multiplexing station at A cuts the message into numbered message
 * blocks: 1024 bits each, a 94-bit header (to, from, handover number, block
 * number…) and the text. Each switching node stores a block whole, confirms
 * it to the node it came from, learns from its handover number which way its
 * sender lies, and passes it on at once: on the link its table says is
 * shortest to the destination, or, if that one is busy, the next best that is
 * free ("hot potato"). It keeps a carbon copy until the next node confirms;
 * if a link dies with blocks on it, the copies go out another way. At H the
 * blocks arrive by different paths, out of order and sometimes twice, and are
 * put back in order by number.
 *
 * Every number is in microseconds on the sim clock: a 1024-bit block takes
 * 683 µs to send at 1.5 Mbit/s and up to 0.8 ms more to cross 150 miles.
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step, Unit } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { ms, type Time } from '../../core/time';
import {
  HandoverTable,
  HopAck,
  milesToMetres,
  NetNode,
  Network,
  propagationTime,
  Reassembler,
  shortestPaths,
  traceHops,
  txTime,
  type CarbonCopy,
  type Link,
  type Packet,
  type Port,
} from '../../systems/net';
import { LINKS, linkMiles, NODES } from './mesh';

/** "A universally standardized message block would be composed of perhaps 1024 bits" (Baran 1964). */
export const BLOCK_BITS = 1024;
/** Header and housekeeping bits (RM-3763, Table II): to 10, from 10, handover 8, trace 24, reversed header 1, start 8, block number 8, error check 22, valid 1, error spotter 2. */
export const HEADER_BITS = 94;
/** What is left for text: 930 bits, 116 eight-bit characters. */
export const TEXT_BITS = BLOCK_BITS - HEADER_BITS;
export const CHAR_BITS = 8;
/** "1024-bit message at 1,500,000 bits/sec = 2/3 msec message time" (Baran 1964). */
export const LINK_RATE = 1.5e6;
/** A confirmation back to the sending node: its size is not given in the sources found (assumed: 32 bits). */
export const CONFIRM_BITS = 32;
/** "Messages found in the network with a handover number exceeding a maximum allowable value are dropped": 40 (RM-3103). */
export const MAX_HANDOVER = 40;
/** The learning constant K (RM-3103 simulated K = 0.6, 0.8 and 1.0). */
export const LEARN_K = 0.8;

export const SOURCE = 'A';
export const DEST = 'H';

export interface H1Config {
  /** Characters of text in each block (Baran's block held up to 116). */
  charsPerBlock: number;
  maxHandover: number;
  learnK: number;
}

export const DEFAULTS: H1Config = { charsPerBlock: 4, maxHandover: MAX_HANDOVER, learnK: LEARN_K };

export interface BlockPayload {
  /** Block number, end to end. */
  seq: number;
  /** Which sending this block belongs to. */
  run: number;
  /** The characters it carries, as ASCII codes. */
  units: Unit[];
  /** How many characters of the message it carries (some may have no code). */
  chars: number;
  /** The text as sent. */
  text: string;
}

export type Block = Packet<BlockPayload>;

/** One node's choice for one block: what the table said, what was busy, where it went. */
export interface Decision {
  t: Time;
  block: number;
  node: string;
  /** Where it came from ('A's station' for a new block). */
  from: string;
  handover: number;
  /** The table's entries for the destination, best first: the neighbour across each link. */
  ranked: { to: string; est: number; busy: boolean }[];
  /** The neighbour it was sent to. */
  to: string;
  rank: number;
  why: string;
}

/** One sending of (part of) the message from A. */
export interface Run {
  id: number;
  firstSeq: number;
  blocks: number;
  chars: number;
  startedAt: Time;
  /** When the last block was delivered in order at H. */
  doneAt: Time | null;
  delivered: number;
  /** Links cut while its blocks were in the network. */
  cutsDuring: number;
}

/** A link of the mesh, by its two nodes. */
export interface MeshLink {
  index: number;
  a: string;
  b: string;
  miles: number;
  link: Link;
}

const fmt = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));

/**
 * Baran's switching node: store, confirm, learn, and pass on at once by the
 * hot-potato rule, keeping a carbon copy until the next node confirms.
 */
export class SwitchingNode extends NetNode {
  readonly table: HandoverTable;
  readonly hop: HopAck;
  /** Blocks waiting because every usable link is busy. */
  readonly store: { block: Block; from: Port | null; since: Time }[] = [];
  readonly decided = new Emitter<Decision>();
  /** A block for this node's station arrived (it may be a repeat). */
  readonly arrivedHere = new Emitter<{ block: Block; t: Time }>();
  maxHandover = MAX_HANDOVER;
  /** Carbon copies sent again (a link died, or no confirmation came). */
  resent = 0;
  private readonly cameFrom = new Map<number, Port | null>();
  private readonly offs: (() => void)[] = [];

  constructor(net: Network, id: string, k: number) {
    super(net, id, `Node ${id}`);
    this.table = new HandoverTable(this, { learn: k, forget: k, unknown: MAX_HANDOVER });
    this.hop = new HopAck(this, {
      ackBits: CONFIRM_BITS,
      ackKind: 'confirm',
      // a confirmation is due back one round trip after the block's last bit left, plus the time it
      // may wait for a block already going out the other way (confirmations go ahead of the rest)
      timeout: (p) => 2 * ((p as { link?: Link }).link?.delay ?? 0) + txTime(BLOCK_BITS + CONFIRM_BITS, LINK_RATE) + ms(0.2),
      onTimeout: (c) => this.again(c),
    });
  }

  /** Watch the node's links: a link that dies sends its carbon copies another way; any link that frees takes a waiting block. */
  wire(): void {
    for (const p of this.ports) {
      this.offs.push(
        p.sent.on(() => this.tryForward()),
        p.lineChanged.on(({ up }) => {
          if (!up) for (const c of this.hop.release(p)) this.again(c);
          this.tryForward();
        }),
      );
    }
  }

  receive(packet: Packet, port: Port): void {
    if (this.hop.handle(packet)) return;
    this.hop.confirm(packet, port);
    const b = packet as Block;
    const h = Number(b.header.handover);
    this.table.learn(b.src, port, h);
    if (b.dst === this.address) {
      this.arrivedHere.emit({ block: b, t: this.net.sim.now });
      return;
    }
    const next = h + 1;
    if (next > this.maxHandover) {
      this.net.drop(b, this.address, 'handover number over the limit');
      return;
    }
    b.header.handover = next; // passed on: the handover number goes up
    b.header.path = `${b.header.path} ${this.address}`;
    this.store.push({ block: b, from: port, since: this.net.sim.now });
    this.tryForward();
  }

  /** A new block from this node's multiplexing station. */
  originate(b: Block): void {
    this.store.push({ block: b, from: null, since: this.net.sim.now });
    this.tryForward();
  }

  /** Pass on every waiting block that has a free link. */
  tryForward(): void {
    for (let i = 0; i < this.store.length; ) {
      const s = this.store[i];
      const choice = this.table.choose(s.block.dst, s.from);
      if (!choice) {
        i++;
        continue;
      }
      this.store.splice(i, 1);
      const ranked = choice.ranked.map((r) => ({ to: r.port.peer!.address, est: r.est, busy: r.port.busy && r.port !== choice.port }));
      const why =
        choice.rank === 0
          ? ranked.length > 1 && ranked[1].est === choice.est
            ? 'best (a tie, chosen at random)'
            : 'best link'
          : `best ${ranked
              .slice(0, choice.rank)
              .map((r) => r.to)
              .join(', ')} busy: next best free`;
      const c = this.hop.send(s.block, choice.port);
      this.cameFrom.set(c.hopSeq, s.from);
      this.decided.emit({
        t: this.net.sim.now,
        block: s.block.payload.seq,
        node: this.address,
        from: s.from?.peer?.address ?? `${this.address}'s station`,
        handover: Number(s.block.header.handover),
        ranked,
        to: choice.port.peer!.address,
        rank: choice.rank,
        why,
      });
    }
  }

  /** Send a carbon copy again: back into the store, ahead of the rest. */
  private again(c: CarbonCopy): void {
    this.resent++;
    const from = this.cameFrom.get(c.hopSeq) ?? null;
    this.cameFrom.delete(c.hopSeq);
    this.store.unshift({ block: c.packet as Block, from, since: this.net.sim.now });
    this.tryForward();
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.hop.dispose();
    this.table.dispose();
    this.decided.clear();
    this.arrivedHere.clear();
    super.dispose();
  }
}

export interface H1Model extends StationModel {
  readonly net: Network;
  readonly nodes: Map<string, SwitchingNode>;
  readonly links: MeshLink[];
  readonly config: Readonly<H1Config>;
  configure(patch: Partial<H1Config>): void;
  /** Send what is left of the message from A (the multiplexing station cuts it into blocks). */
  send(maxChars?: number): void;
  cut(index: number): void;
  mend(index: number): void;
  toggle(index: number): void;
  mendAll(): void;
  /** At H: blocks held for a gap, the next number wanted, the text delivered in order. */
  readonly reassembly: Reassembler<Block>;
  /** The text H has delivered to your friend's teleprinter. */
  readonly delivered: string;
  /** Every block sent so far, by number (as it left A). */
  readonly blocks: Map<number, Block>;
  /** The nodes each block went through, by number (repeats show as more than one path). */
  readonly paths: Map<number, string[][]>;
  /** The order blocks reached H (numbers, repeats included). */
  readonly arrivals: number[];
  readonly runs: Run[];
  readonly decisions: Decision[];
  /** Fires when anything a view or lens shows changes (a send, a cut, a delivery). */
  readonly changed: Emitter<void>;
  stats(): H1Stats;
}

export interface H1Stats {
  blocks: number;
  delivered: number;
  inNetwork: number;
  /** Blocks that went more hops than the shortest path. */
  detours: number;
  /** Arrivals at H ahead of a lower-numbered block. */
  outOfOrder: number;
  duplicates: number;
  resent: number;
  cuts: number;
  /** Cuts made while the current run's blocks were in the network. */
  cutsMidSend: number;
  /** Shortest path A to H when the run started, hops. */
  shortest: number;
  /** From the first block leaving A to the last delivered in order, µs. */
  took: Time | null;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // the message was written before it reached the station
  encode: 'machine', // the multiplexing station puts the characters into numbered blocks
  send: 'machine', // switching node A puts them on its links
  carry: 'machine', // microwave links, node to node
  route: 'machine', // every node's handover table: hot potato
  hold: 'machine', // each node's store, and its carbon copies until confirmed
  deliver: 'machine', // the multiplexing station at H puts the blocks back in order
  decode: 'machine', // the teleprinter at H prints the characters
  understand: 'person', // your friend reads it
  reply: 'none',
};

export function createPacketNet(ctx: ModelContext): H1Model {
  const { sim, courier, wire, paper } = ctx;
  const cfg: H1Config = { ...DEFAULTS };
  const p = ctx.params;
  if (typeof p.charsPerBlock === 'number') cfg.charsPerBlock = p.charsPerBlock;
  if (typeof p.maxHandover === 'number') cfg.maxHandover = p.maxHandover;
  if (typeof p.learnK === 'number') cfg.learnK = p.learnK;

  const net = new Network(sim, 'the distributed network');
  const nodes = new Map<string, SwitchingNode>();
  for (const n of NODES) nodes.set(n.id, new SwitchingNode(net, n.id, cfg.learnK));
  const links: MeshLink[] = LINKS.map(([a, b], index) => {
    const miles = linkMiles(a, b);
    const link = net.link(nodes.get(a)!, nodes.get(b)!, {
      name: `${a}–${b}`,
      bitsPerSecond: LINK_RATE,
      // microwave: the signal goes at the speed of light
      delay: propagationTime(milesToMetres(miles), 1),
    });
    return { index, a, b, miles, link };
  });
  for (const n of nodes.values()) {
    n.maxHandover = cfg.maxHandover;
    n.table.seed(net); // as if the network had been carrying traffic for a while
    n.wire();
  }
  const changed = new Emitter<void>();

  // ---- the multiplexing station at H: back in order by number ------------------------------------------
  const reassembly = new Reassembler<Block>();
  let delivered = '';
  const arrivals: number[] = [];
  const paths = new Map<number, string[][]>();
  const blocks = new Map<number, Block>();
  const runs: Run[] = [];
  const decisions: Decision[] = [];
  let seq = 0;
  let cuts = 0;
  let shortest = shortestPaths(net, SOURCE).get(DEST)?.hops ?? 0;
  const inFlight = new Set<number>(); // block numbers sent and not yet delivered at H
  const gone = new Set<number>(); // block numbers whose characters have been counted as sent from A

  // ---- Wire lens ----------------------------------------------------------------------------------------
  wire.span = ms(14);
  const hopTrack = wire.sequence({ id: 'blocks', label: 'Every block, node to node (✕: lost when its link was cut)', lanes: NODES.map((n) => `Node ${n.id}`) });
  traceHops(net, hopTrack, {
    filter: (r) => r.packet.kind === 'block',
    lane: (a) => `Node ${a}`,
    label: (r) => `#${(r.packet.payload as BlockPayload).seq} h${r.packet.header.handover}`,
    color: (r) => blockColor((r.packet.payload as BlockPayload).seq),
  });
  const countTrack = wire.track({ id: 'in-network', label: 'Blocks in the network', kind: 'analog', unit: 'blocks', min: 0, max: 8, color: '#6fd3ff' });
  const heldTrack = wire.track({ id: 'held', label: 'Blocks held at H for a gap', kind: 'analog', unit: 'blocks', min: 0, max: 4, color: '#ffb347' });
  countTrack.push(0);
  heldTrack.push(0);

  // ---- Paper lens: every node's choice -------------------------------------------------------------------
  paper.define('Each node’s choice: the hot-potato rule', [
    { key: 'block', label: 'Block', hint: 'the block’s number' },
    { key: 'node', label: 'At node', hint: 'the node choosing' },
    { key: 'from', label: 'Came from', hint: 'the node it arrived from' },
    { key: 'h', label: 'Handover', hint: 'its handover number as it leaves this node (it goes up by one at every node after A)' },
    { key: 'table', label: `Table for ${DEST}`, hint: `this node’s handover numbers for ${DEST}, link by link (lowest = shortest)`, predict: false },
    { key: 'busy', label: 'Busy', hint: 'links busy sending another block' },
    { key: 'sent', label: 'Sent to', hint: 'the best link that is free (the link it came in on is used only if there is no other)' },
    { key: 'why', label: 'Why', predict: false },
  ]);

  const recordCarry = (b: Block, to: string, from: string) => {
    courier.record('carry', 'machine', 'microwave links, 1.5 Mbit/s', `block #${b.payload.seq} on the ${from}–${to} link: 1024 bits, ${fmtBits(b)}`);
  };

  for (const n of nodes.values()) {
    n.decided.on((d) => {
      decisions.push(d);
      if (decisions.length > 4000) decisions.splice(0, 1000);
      paper.row({
        block: `#${d.block}`,
        node: d.node,
        from: d.from,
        h: d.handover,
        table: d.ranked.map((r) => `${r.to}:${fmt(r.est)}`).join(' '),
        busy: d.ranked.filter((r) => r.busy).map((r) => r.to).join(' ') || '—',
        sent: d.to,
        why: d.why,
      });
      const b = blocks.get(d.block);
      if (b && d.node === SOURCE && d.from === `${SOURCE}'s station` && !gone.has(d.block)) {
        gone.add(d.block);
        // the block's first bits leave A: its characters have gone out from here
        courier.advance(b.payload.chars);
        courier.record('send', 'machine', 'switching node A', `${b.payload.text ? `"${b.payload.text}"` : 'a block'} in block #${b.payload.seq}, out on the link to ${d.to}`);
      }
      if (b) recordCarry(b, d.to, d.node);
      courier.record('route', 'machine', 'every node’s handover table (hot potato)', `block #${d.block} at ${d.node}: ${d.why}, sent to ${d.to}`);
      changed.emit();
    });
  }

  net.hopLost.on(() => changed.emit());

  nodes.get(DEST)!.arrivedHere.on(({ block, t }) => {
    arrivals.push(block.payload.seq);
    // the way this copy came, node by node
    let list = paths.get(block.payload.seq);
    if (!list) paths.set(block.payload.seq, (list = []));
    list.push(`${block.header.path} ${DEST}`.split(' '));
    const { duplicate, ready } = reassembly.accept(block.payload.seq, block);
    if (duplicate) {
      paper.row({ block: `#${block.payload.seq}`, node: DEST, from: '', h: Number(block.header.handover), table: '', busy: '', sent: 'thrown away', why: 'a repeat: this number was already delivered' });
      changed.emit();
      return;
    }
    const held = [...reassembly.held.keys()].sort((a, b) => a - b);
    paper.row({
      block: `#${block.payload.seq}`,
      node: DEST,
      from: '',
      h: Number(block.header.handover),
      table: '',
      busy: '',
      sent: ready.length ? `delivered ${ready.map((r) => '#' + r.payload.seq).join(' ')}` : 'held',
      why: ready.length ? (held.length ? `still holding ${held.map((h) => '#' + h).join(' ')}` : 'in order') : `waiting for #${reassembly.next}`,
    });
    for (const r of ready) {
      const text = decodeAscii(r.payload.units, { version: 1963 });
      delivered += text;
      inFlight.delete(r.payload.seq);
      const run = runs.find((x) => r.payload.seq >= x.firstSeq && r.payload.seq < x.firstSeq + x.blocks);
      if (run) {
        run.delivered++;
        if (run.delivered === run.blocks) run.doneAt = t;
      }
      courier.receive(text);
    }
    if (ready.length) {
      courier.record('hold', 'machine', 'each node’s store and its carbon copies', `${reassembly.held.size} block${reassembly.held.size === 1 ? '' : 's'} held at H for a gap; copies kept at each node until confirmed`);
      courier.record('deliver', 'machine', 'the multiplexing station at H', `blocks back in order by number: ${arrivals.map((a) => '#' + a).join(' ')} arrived`);
      courier.record('decode', 'machine', 'the teleprinter at H', delivered);
      courier.record('understand', 'person', 'your friend', delivered);
    }
    heldTrack.push(reassembly.held.size);
    changed.emit();
  });

  // blocks in the network, for the Wire lens
  const countIn = () => countTrack.push(inFlight.size);
  net.hopStarted.on(countIn);
  net.hopArrived.on(countIn);

  // ---- the multiplexing station at A ---------------------------------------------------------------------
  const encode = (text: string) => encodeAscii(text, { version: 1963 });
  const send = (maxChars?: number) => {
    const rest = Array.from(courier.remaining());
    if (!rest.length) return;
    const n = Math.min(maxChars ?? Infinity, rest.length);
    const chunk = rest.slice(0, n);
    const per = Math.max(1, Math.min(Math.floor(TEXT_BITS / CHAR_BITS), Math.round(cfg.charsPerBlock)));
    shortest = shortestPaths(net, SOURCE).get(DEST)?.hops ?? shortest;
    const run: Run = { id: runs.length + 1, firstSeq: seq, blocks: 0, chars: n, startedAt: sim.now, doneAt: null, delivered: 0, cutsDuring: 0 };
    runs.push(run);
    const nodeA = nodes.get(SOURCE)!;
    const made: Block[] = [];
    for (let i = 0; i < chunk.length; i += per) {
      const piece = chunk.slice(i, i + per).join('');
      const units = encode(piece);
      const s = seq++;
      const b = net.packet<BlockPayload>({
        kind: 'block',
        src: SOURCE,
        dst: DEST,
        bits: BLOCK_BITS,
        header: { to: DEST, from: SOURCE, handover: 0, block: s % 256, path: SOURCE },
        payload: { seq: s, run: run.id, units, chars: Array.from(piece).length, text: piece },
        label: `#${s}`,
        color: blockColor(s),
      });
      blocks.set(s, b);
      inFlight.add(s);
      made.push(b);
    }
    run.blocks = made.length;
    courier.record(
      'encode',
      'machine',
      'the multiplexing station at A',
      made.map((b) => `#${b.payload.seq} "${b.payload.text}"`).join(' · ') + ` (each 1024 bits: ${HEADER_BITS} of header, the text in 8-bit ASCII)`,
    );
    for (const b of made) nodeA.originate(b);
    changed.emit();
  };

  // ---- cutting links --------------------------------------------------------------------------------------
  const cut = (i: number) => {
    const l = links[i];
    if (!l || !l.link.up) return;
    l.link.cut();
    cuts++;
    if (inFlight.size) for (const r of runs) if (r.doneAt === null) r.cutsDuring++;
    changed.emit();
  };
  const mend = (i: number) => {
    const l = links[i];
    if (!l || l.link.up) return;
    l.link.mend();
    changed.emit();
  };

  const configure = (patch: Partial<H1Config>) => {
    Object.assign(cfg, patch);
    cfg.charsPerBlock = Math.max(1, Math.min(116, Math.round(cfg.charsPerBlock)));
    cfg.maxHandover = Math.max(4, Math.min(255, Math.round(cfg.maxHandover)));
    cfg.learnK = Math.max(0.1, Math.min(1, cfg.learnK));
    for (const n of nodes.values()) {
      n.maxHandover = cfg.maxHandover;
      n.table.k1 = n.table.k2 = cfg.learnK;
    }
    changed.emit();
  };

  const stats = (): H1Stats => {
    const run = runs[runs.length - 1] ?? null;
    let detours = 0;
    for (const [, list] of paths) if (list.some((pth) => pth[pth.length - 1] === DEST && pth.length - 1 > shortest)) detours++;
    let resent = 0;
    for (const n of nodes.values()) resent += n.resent;
    return {
      blocks: blocks.size,
      delivered: reassembly.next,
      inNetwork: inFlight.size,
      detours,
      outOfOrder: reassembly.early,
      duplicates: reassembly.duplicates,
      resent,
      cuts,
      cutsMidSend: run?.cutsDuring ?? 0,
      shortest,
      took: run && run.doneAt !== null ? run.doneAt - run.startedAt : null,
    };
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'ASCII (1963), in numbered 1024-bit message blocks',
    encode: (text) => encode(text),
    decode: (units) => decodeAscii(units, { version: 1963 }),
    carry: (opts) => send(opts?.maxChars),
  };

  const state = (): Record<string, unknown> => {
    const s = stats();
    const cutLinks = links.filter((l) => !l.link.up).map((l) => `${l.a}–${l.b}`);
    return {
      'characters a block': cfg.charsPerBlock,
      'blocks sent': s.blocks,
      'delivered in order at H': s.delivered,
      'in the network': s.inNetwork,
      'held at H for a gap': reassembly.held.size,
      'arrived out of order': s.outOfOrder,
      'repeats thrown away': s.duplicates,
      'carbon copies sent again': s.resent,
      'links cut': cutLinks.join(', ') || 'none',
      'cuts while sending': s.cutsMidSend,
      'took detours': s.detours,
      'text at H': delivered,
    };
  };

  return {
    adapter,
    net,
    nodes,
    links,
    get config() {
      return cfg;
    },
    configure,
    send,
    cut,
    mend,
    toggle: (i) => (links[i]?.link.up ? cut(i) : mend(i)),
    mendAll: () => links.forEach((l) => mend(l.index)),
    reassembly,
    get delivered() {
      return delivered;
    },
    blocks,
    paths,
    arrivals,
    runs,
    decisions,
    changed,
    stats,
    state,
    dispose() {
      net.dispose();
      changed.clear();
    },
  };
}

/** A colour for each block number, so the eye can follow one across the mesh. */
export function blockColor(seq: number): string {
  const hue = (seq * 47) % 360;
  return `hsl(${hue}, 70%, 62%)`;
}

function fmtBits(b: Block): string {
  return `handover ${b.header.handover}, "${b.payload.text}"`;
}
