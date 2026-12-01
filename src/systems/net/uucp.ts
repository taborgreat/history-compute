/**
 * UUCP: Unix-to-Unix copy (Mike Lesk, Bell Labs, 1976; Version 2 with Dave
 * Nowitz and Greg Chesson, in Seventh Edition Unix, 1978–79), headless.
 * Built at H6; Z's lab calls out over it at night.
 *
 * A machine keeps outgoing work in its spool, one job per letter or news
 * batch: a data file (D.) and an execute file (X.) that tells the far machine
 * what to run on it ("rmail cedar!dogwood!friend", "rnews"). At the hour
 * its L.sys allows, uucico has the automatic calling unit dial the
 * neighbour; the modems connect; the caller logs in as uucp; the two
 * uucicos say who they are (Shere, S, ROK), agree on the 'g' protocol (P, U),
 * and copy the files across in checksummed packets. The receiver's uuxqt
 * then runs the X. file: rmail takes the first name off the bang path and
 * either delivers the letter or queues it for the next machine, to go on the
 * next call. News works the same way: an article is passed to every
 * neighbour except the one it came from, and a machine that has seen it
 * before (its history) throws it away.
 *
 * The 'g' protocol (Chesson), as Ian Lance Taylor's UUCP manual describes it:
 * every packet starts with a 6-byte header, DLE (^P), k (the data size
 * 2^(k+4); 9 for a control packet), a 16-bit checksum (low byte first), the
 * control byte (tt << 6 | xxx << 3 | yyy) and the XOR of bytes 2–5. Data
 * packets carry 64 bytes (k = 2), numbered 0–7 (xxx), each also
 * acknowledging the last packet received (yyy); a short packet (tt = 3)
 * says in its first byte how much of it is not data. A window of 3 packets
 * may be unacknowledged. RR acknowledges, RJ asks for everything after the
 * last good packet again, INITA, INITB and INITC start the protocol, CLOSE
 * ends it. The checksum is igchecksum over the data, and 0xAAAA − (check ^
 * control) in the header. Commands go as data ending in a NUL; a file ends
 * with a short packet holding nothing.
 *
 * Byte streams only: a machine's port is anything with send() and a
 * `received` emitter (a TerminalPort fits). UucpCall joins two machines'
 * ports with two Bell 103 modems (src/parts/modem) and a dialled call.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { createDial, DialPulseCounter, STANDARD_DIAL, type DialSpec } from '../../parts/dial';
import { Bell103, LINE_NOISE, ModemLine, type LineNoiseSpec } from '../../parts/modem';
import { boolSignal } from '../../core/signal';

export const DLE = 0x10;

// ---- the 'g' protocol's checksum and packets ----------------------------------------------------------------------------

/** igchecksum (Taylor UUCP's description of Chesson's routine): a rotating 16-bit sum. */
export function gChecksum(data: ArrayLike<number>): number {
  let c1 = 0xffff;
  let c2 = 0;
  const n = data.length;
  for (let i = 0; i < n; i++) {
    const pos = n - i;
    c1 = ((c1 << 1) | (c1 >>> 15)) & 0xffff;
    const b = data[i] & 0xff;
    const sum = c1 + b;
    c1 = sum & 0xffff;
    c2 = (c2 + (c1 ^ pos)) & 0xffff;
    if (b === 0 || sum > 0xffff) c1 = (c1 ^ c2) & 0xffff;
  }
  return c1;
}

export const G_CONTROL = { CLOSE: 1, RJ: 2, SRJ: 3, RR: 4, INITC: 5, INITB: 6, INITA: 7 } as const;
const CONTROL_NAMES: Record<number, string> = { 1: 'CLOSE', 2: 'RJ', 3: 'SRJ', 4: 'RR', 5: 'INITC', 6: 'INITB', 7: 'INITA' };

/** The data size of a packet whose size byte is k: 2^(k+4). */
export const gSize = (k: number) => 1 << (k + 4);

/** A packet as bytes: header (DLE, k, checksum low, high, control, xor) and, for data, the data field. */
export function encodeGPacket(control: number, data: number[] | null, k = 2): number[] {
  const kk = data ? k : 9;
  const sum = data ? (0xaaaa - (gChecksum(data) ^ control)) & 0xffff : (0xaaaa - control) & 0xffff;
  const lo = sum & 0xff;
  const hi = (sum >> 8) & 0xff;
  const x = kk ^ lo ^ hi ^ control;
  return [DLE, kk, lo, hi, control, x, ...(data ?? [])];
}

/** A data packet's data field for `bytes` (padded short packet when there are fewer than the size). */
export function gDataField(bytes: number[], size: number): { field: number[]; short: boolean } {
  if (bytes.length === size) return { field: bytes, short: false };
  const missing = size - bytes.length;
  const head = missing < 128 ? [missing] : [0x80 | (missing & 0x7f), missing >> 7];
  const field = [...head, ...bytes];
  while (field.length < size) field.push(0);
  return { field: field.slice(0, size), short: true };
}

/** The valid data of a short packet's field. */
export function gShortData(field: Uint8Array): Uint8Array {
  const b1 = field[0];
  if (b1 < 128) return field.slice(1, 1 + field.length - b1);
  const missing = (b1 & 0x7f) + (field[1] << 7);
  return field.slice(2, 2 + field.length - missing);
}

export function describeControl(c: number): string {
  const tt = c >> 6;
  const xxx = (c >> 3) & 7;
  const yyy = c & 7;
  if (tt === 0) return `${CONTROL_NAMES[xxx] ?? 'control ' + xxx} ${yyy}`;
  return `${tt === 3 ? 'short ' : ''}data #${xxx} ack ${yyy}`;
}

export interface GEvent {
  t: Time;
  dir: 'out' | 'in';
  what: 'data' | 'control' | 'bad' | 'resend' | 'timeout';
  /** 'data #3 ack 2', 'RR 3', 'RJ 1'. */
  label: string;
  bytes: number;
  note?: string;
}

export interface GLinkOptions {
  window?: number;
  /** Size byte k for data packets (2: 64 bytes). */
  k?: number;
  /** No acknowledgment in this long and the unacknowledged packets go again (assumed). */
  timeout?: Time;
}

/**
 * One end of a 'g' protocol link over a byte stream. Feed it every byte that
 * arrives; it calls `send` with bytes to go out. Data you give it arrives at
 * the other end in order, packet by packet (an empty packet marks the end of
 * a file), whatever the line does to the bytes in between.
 */
export class GLink {
  readonly window: number;
  readonly k: number;
  readonly size: number;
  readonly timeout: Time;
  /** Started: the INIT packets have been exchanged. */
  started = false;
  closed = false;
  /** The data of each packet received in order (an empty array: end of file). */
  readonly data = new Emitter<Uint8Array>();
  readonly ready = new Emitter<void>();
  readonly closedE = new Emitter<void>();
  readonly events = new Emitter<GEvent>();
  readonly stats = { sent: 0, received: 0, bad: 0, rejects: 0, resent: 0, timeouts: 0 };
  /** Packets waiting to go, as data fields (short packets already formed). */
  private readonly outQ: { field: number[]; short: boolean }[] = [];
  /** Sent and not yet acknowledged, by sequence number. */
  private readonly unacked: { seq: number; field: number[]; short: boolean }[] = [];
  private nextSeq = 1;
  /** The last packet received in order (its number). */
  private lastIn = 0;
  private timer: EventHandle | null = null;
  private initSeen = new Set<number>();
  // the receiver's packet parser
  private buf: number[] = [];

  constructor(
    readonly sim: Sim,
    private readonly send: (bytes: number[]) => void,
    o: GLinkOptions = {},
  ) {
    this.window = o.window ?? 3;
    this.k = o.k ?? 2;
    this.size = gSize(this.k);
    this.timeout = o.timeout ?? sec(15);
  }

  /** Begin: send INITA (the caller first; the called end answers each INIT with its own). */
  start(): void {
    this.sendInit(G_CONTROL.INITA);
  }

  /** Queue data to go (cut into packets; the last may be short). */
  sendBytes(bytes: number[]): void {
    for (let i = 0; i < bytes.length; i += this.size) {
      const piece = bytes.slice(i, i + this.size);
      this.outQ.push(gDataField(piece, this.size));
    }
    this.pump();
  }

  /** A command: its text and a NUL. */
  sendCommand(text: string): void {
    this.sendBytes([...Array.from(text, (c) => c.charCodeAt(0) & 0xff), 0]);
  }

  /** The end of a file: a short packet holding nothing. */
  sendEof(): void {
    this.outQ.push(gDataField([], this.size));
    this.pump();
  }

  /** Everything queued has been acknowledged. */
  get idle(): boolean {
    return this.outQ.length === 0 && this.unacked.length === 0;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.sim.cancel(this.timer);
    this.control(G_CONTROL.CLOSE, 0);
  }

  /** A byte from the line. */
  feed(b: number): void {
    if (this.closed && this.buf.length === 0 && b !== DLE) return;
    const buf = this.buf;
    if (buf.length === 0 && b !== DLE) return; // noise between packets
    buf.push(b & 0xff);
    if (buf.length < 6) return;
    const [, k, lo, hi, c, x] = buf;
    if ((k ^ lo ^ hi ^ c) !== x || (k !== 9 && (k < 1 || k > 8))) {
      // not a header: drop the DLE and look again from the next byte
      this.buf = [];
      for (const r of buf.slice(1)) this.feed(r);
      return;
    }
    if (k === 9) {
      this.buf = [];
      const ok = ((0xaaaa - c) & 0xffff) === (lo | (hi << 8));
      if (ok) this.onControl(c);
      return;
    }
    const want = 6 + gSize(k);
    if (buf.length < want) return;
    this.buf = [];
    const field = Uint8Array.from(buf.slice(6, want));
    const sum = (0xaaaa - (gChecksum(field) ^ c)) & 0xffff;
    if (sum !== (lo | (hi << 8))) {
      this.stats.bad++;
      this.stats.rejects++;
      this.events.emit({ t: this.sim.now, dir: 'in', what: 'bad', label: `bad checksum on ${describeControl(c)}`, bytes: want, note: 'the line garbled it: reject, and ask again from the last good packet' });
      this.control(G_CONTROL.RJ, this.lastIn);
      return;
    }
    this.onData(c, field, want);
  }

  private onData(c: number, field: Uint8Array, bytes: number): void {
    const tt = c >> 6;
    const seq = (c >> 3) & 7;
    const ack = c & 7;
    this.takeAck(ack);
    if (seq !== ((this.lastIn + 1) & 7)) {
      // out of order or a repeat: acknowledge what we have
      this.control(G_CONTROL.RR, this.lastIn);
      return;
    }
    this.lastIn = seq;
    this.stats.received++;
    const data = tt === 3 ? gShortData(field) : field;
    this.events.emit({ t: this.sim.now, dir: 'in', what: 'data', label: describeControl(c), bytes });
    this.control(G_CONTROL.RR, this.lastIn);
    this.data.emit(data);
  }

  private onControl(c: number): void {
    const type = (c >> 3) & 7;
    const y = c & 7;
    this.events.emit({ t: this.sim.now, dir: 'in', what: 'control', label: describeControl(c), bytes: 6 });
    switch (type) {
      case G_CONTROL.INITA:
      case G_CONTROL.INITB:
      case G_CONTROL.INITC: {
        // a repeated INIT means the other end has not started (ours was lost on the way): once we have
        // started, answer it again; before that, our own timer says ours again (no echoing back and forth)
        if (this.initSeen.has(type)) {
          if (this.started) this.sendInit(type, true);
          return;
        }
        this.initSeen.add(type);
        // answer each INIT with our own (once), then go on to the next
        this.sendInit(type);
        if (type === G_CONTROL.INITA) this.sendInit(G_CONTROL.INITB);
        else if (type === G_CONTROL.INITB) this.sendInit(G_CONTROL.INITC);
        else if (!this.started) {
          this.started = true;
          this.sim.cancel(this.initTimer);
          this.ready.emit();
          this.pump();
        }
        return;
      }
      case G_CONTROL.RR:
        this.takeAck(y);
        return;
      case G_CONTROL.RJ:
        this.takeAck(y);
        this.resendAll('rejected: send again after the last good one');
        return;
      case G_CONTROL.CLOSE:
        if (!this.closed) {
          this.closed = true;
          this.sim.cancel(this.timer);
          this.control(G_CONTROL.CLOSE, 0);
        }
        this.closedE.emit();
        return;
    }
  }

  private readonly initsSent = new Set<number>();
  private initTimer: EventHandle | null = null;
  private sendInit(type: number, again = false): void {
    if (this.initsSent.has(type) && !again) return;
    this.initsSent.add(type);
    // INITA and INITC carry the window; INITB the packet size (2^(y+5))
    this.control(type, type === G_CONTROL.INITB ? this.k - 1 : this.window);
    // an INIT lost to noise: say the last ones again until the protocol has started (the interval assumed)
    this.sim.cancel(this.initTimer);
    this.initTimer = this.sim.after(
      sec(8),
      () => {
        this.initTimer = null;
        if (this.started || this.closed) return;
        for (const t of [...this.initsSent]) this.sendInit(t, true);
      },
      'g protocol: INIT again',
    );
  }

  private takeAck(n: number): void {
    // every unacknowledged packet up to and including n is acknowledged
    const i = this.unacked.findIndex((u) => u.seq === n);
    if (i < 0) return;
    this.unacked.splice(0, i + 1);
    this.sim.cancel(this.timer);
    this.timer = null;
    if (this.unacked.length) this.arm();
    this.pump();
  }

  private pump(): void {
    if (!this.started || this.closed) return;
    while (this.outQ.length && this.unacked.length < this.window) {
      const p = this.outQ.shift()!;
      const seq = this.nextSeq;
      this.nextSeq = (this.nextSeq + 1) & 7;
      this.unacked.push({ seq, field: p.field, short: p.short });
      this.transmit(seq, p.field, p.short, false);
    }
  }

  private transmit(seq: number, field: number[], short: boolean, again: boolean): void {
    const c = ((short ? 3 : 2) << 6) | (seq << 3) | this.lastIn;
    const bytes = encodeGPacket(c, field, this.k);
    this.stats.sent++;
    if (again) this.stats.resent++;
    this.events.emit({ t: this.sim.now, dir: 'out', what: again ? 'resend' : 'data', label: describeControl(c), bytes: bytes.length });
    this.send(bytes);
    this.arm();
  }

  private resendAll(why: string): void {
    if (!this.unacked.length) return;
    this.events.emit({ t: this.sim.now, dir: 'out', what: 'resend', label: `again from #${this.unacked[0].seq}`, bytes: 0, note: why });
    for (const u of this.unacked) this.transmit(u.seq, u.field, u.short, true);
  }

  private arm(): void {
    if (this.timer) return;
    this.timer = this.sim.after(
      this.timeout,
      () => {
        this.timer = null;
        if (!this.unacked.length || this.closed) return;
        this.stats.timeouts++;
        this.events.emit({ t: this.sim.now, dir: 'out', what: 'timeout', label: 'no acknowledgment', bytes: 0 });
        this.resendAll('no acknowledgment in time');
      },
      'g protocol timer',
    );
  }

  private control(type: number, y: number): void {
    const c = (type << 3) | (y & 7);
    const bytes = encodeGPacket(c, null);
    this.events.emit({ t: this.sim.now, dir: 'out', what: 'control', label: describeControl(c), bytes: 6 });
    this.send(bytes);
  }

  dispose(): void {
    this.sim.cancel(this.timer);
    this.sim.cancel(this.initTimer);
    this.data.clear();
    this.ready.clear();
    this.closedE.clear();
    this.events.clear();
  }
}

// ---- a machine: its spool, its mail and its news -------------------------------------------------------------------------

/** L.sys: a neighbour this machine may call, its number, and the hour its calls go out. */
export interface UucpNeighbor {
  name: string;
  /** Its telephone number (the bench's made-up numbers). */
  phone: string;
  /** The hour (0–24, local time) at which this machine calls it each night, or null: it never calls (it is called). */
  callAt: number | null;
}

export interface UucpFile {
  name: string;
  body: string;
}

/** One job in the spool: for one neighbour, a data file and an execute file. */
export interface UucpJob {
  id: number;
  /** The neighbour it goes to. */
  to: string;
  what: 'mail' | 'news';
  data: UucpFile;
  exec: UucpFile;
  /** For lenses: 'letter for cedar!dogwood!friend'. */
  summary: string;
  queuedAt: Time;
}

export interface Letter {
  /** The return path, as rmail writes it: 'cedar!birch!alder!you'. */
  from: string;
  to: string;
  body: string;
  /** Machines it passed through (oldest first). */
  route: string[];
  sentAt: Time;
  arrivedAt: Time;
}

/** A news article in the A News form (1979–80): id, newsgroups, path, date, title, body. */
export interface Article {
  id: string;
  groups: string;
  path: string;
  date: string;
  title: string;
  body: string;
  arrivedAt: Time;
}

export type UucpEventKind = 'queued' | 'delivered' | 'forwarded' | 'bounced' | 'posted' | 'news' | 'duplicate' | 'call' | 'hangup' | 'sent' | 'got';

export interface UucpEvent {
  t: Time;
  system: string;
  what: UucpEventKind;
  note: string;
  job?: UucpJob;
}

export class UucpSystem {
  readonly neighbors = new Map<string, UucpNeighbor>();
  readonly spool: UucpJob[] = [];
  readonly mailboxes = new Map<string, Letter[]>();
  readonly news: Article[] = [];
  readonly history = new Set<string>();
  readonly events = new Emitter<UucpEvent>();
  /** Letters it could not deliver or pass on, with why. */
  readonly bounced: { letter: string; why: string; t: Time }[] = [];
  private seq = 1;
  private articleSeq = 1;
  /** What a letter carries for the bench (its body and where it began), kept beside its data file. */
  private readonly meta = new Map<string, { route: string[]; sentAt: Time }>();

  constructor(
    readonly sim: Sim,
    readonly name: string,
    /** The users who have mailboxes here. */
    readonly users: string[] = [],
  ) {}

  addNeighbor(n: UucpNeighbor): void {
    this.neighbors.set(n.name, n);
  }

  /** Jobs waiting for one neighbour. */
  jobsFor(name: string): UucpJob[] {
    return this.spool.filter((j) => j.to === name);
  }

  /**
   * Mail a letter (the mail program, or rmail run by uuxqt). A bang path:
   * the first name is the next machine; if it is this machine, it is taken
   * off; with no ! left it is a user here.
   */
  mail(from: string, address: string, body: string, carried?: { route: string[]; sentAt: Time }): 'delivered' | 'queued' | 'bounced' {
    const route = carried?.route ?? [this.name];
    const sentAt = carried?.sentAt ?? this.sim.now;
    const parts = address.split('!').filter(Boolean);
    while (parts.length > 1 && parts[0] === this.name) parts.shift();
    if (parts.length === 1) {
      const user = parts[0];
      if (!this.users.includes(user)) return this.bounce(address, `no such user "${user}" on ${this.name}`);
      let box = this.mailboxes.get(user);
      if (!box) this.mailboxes.set(user, (box = []));
      box.push({ from, to: user, body, route, sentAt, arrivedAt: this.sim.now });
      this.events.emit({ t: this.sim.now, system: this.name, what: 'delivered', note: `a letter from ${from} into ${user}’s mailbox` });
      return 'delivered';
    }
    const next = parts[0];
    if (!this.neighbors.has(next)) return this.bounce(address, `${this.name} has no line to "${next}" (it isn't in L.sys)`);
    const rest = parts.slice(1).join('!');
    const id = this.seq++;
    const tag = `${this.name.slice(0, 6)}${String(id).padStart(4, '0')}`;
    const letterText = `From ${from} ${dateText(this.sim)} remote from ${this.name}\n${body}\n`;
    const job: UucpJob = {
      id,
      to: next,
      what: 'mail',
      data: { name: `D.${tag}`, body: letterText },
      exec: { name: `D.${tag}X`, body: `U uucp ${this.name}\nF D.${tag}\nI D.${tag}\nC rmail ${rest}\n` },
      summary: `letter for ${rest}`,
      queuedAt: this.sim.now,
    };
    this.meta.set(job.data.name, { route, sentAt });
    this.spool.push(job);
    this.events.emit({ t: this.sim.now, system: this.name, what: carried ? 'forwarded' : 'queued', note: `a letter for ${rest} waits in the spool for the call to ${next}`, job });
    return 'queued';
  }

  /** Post a news article: kept here and passed to every neighbour. */
  post(groups: string, title: string, body: string, from: string): Article {
    const id = `${this.name}.${this.articleSeq++}`;
    const a: Article = { id, groups, path: `${this.name}!${from}`, date: dateText(this.sim), title, body, arrivedAt: this.sim.now };
    this.history.add(id);
    this.news.push(a);
    this.events.emit({ t: this.sim.now, system: this.name, what: 'posted', note: `article ${id} in ${groups}: "${title}"` });
    this.flood(a, null);
    return a;
  }

  /** An article came in (rnews): keep it unless it has been seen; pass it on to every neighbour not already on its path. */
  rnews(text: string, from: string): void {
    const a = parseArticle(text, this.sim.now);
    if (!a) return;
    if (this.history.has(a.id)) {
      this.events.emit({ t: this.sim.now, system: this.name, what: 'duplicate', note: `article ${a.id} again, from ${from}: already in the history file, thrown away` });
      return;
    }
    this.history.add(a.id);
    const kept: Article = { ...a, path: `${this.name}!${a.path}` };
    this.news.push(kept);
    this.events.emit({ t: this.sim.now, system: this.name, what: 'news', note: `article ${a.id} "${a.title}" from ${from}; path ${kept.path}` });
    this.flood(kept, from);
  }

  private flood(a: Article, cameFrom: string | null): void {
    const onPath = new Set(a.path.split('!'));
    for (const n of this.neighbors.values()) {
      if (n.name === cameFrom || onPath.has(n.name)) continue;
      const id = this.seq++;
      const tag = `${this.name.slice(0, 6)}${String(id).padStart(4, '0')}`;
      const job: UucpJob = {
        id,
        to: n.name,
        what: 'news',
        data: { name: `D.${tag}`, body: articleText(a) },
        exec: { name: `D.${tag}X`, body: `U uucp ${this.name}\nF D.${tag}\nI D.${tag}\nC rnews\n` },
        summary: `article ${a.id}`,
        queuedAt: this.sim.now,
      };
      this.spool.push(job);
      this.events.emit({ t: this.sim.now, system: this.name, what: 'queued', note: `article ${a.id} waits for the call to ${n.name}`, job });
    }
  }

  /** @internal A job has been copied to its neighbour: it leaves the spool. */
  sent(job: UucpJob): void {
    const i = this.spool.indexOf(job);
    if (i >= 0) this.spool.splice(i, 1);
    this.events.emit({ t: this.sim.now, system: this.name, what: 'sent', note: `${job.summary} copied to ${job.to}`, job });
  }

  /** @internal What a neighbour copied in: run its execute file (uuxqt). */
  execute(from: string, data: UucpFile, exec: UucpFile, carried?: { route: string[]; sentAt: Time }): void {
    const cmd = /^C (.*)$/m.exec(exec.body)?.[1] ?? '';
    this.events.emit({ t: this.sim.now, system: this.name, what: 'got', note: `from ${from}: ${data.name} and ${exec.name}; uuxqt runs "${cmd}"` });
    if (cmd.startsWith('rmail ')) {
      const to = cmd.slice(6).trim();
      // rmail: the letter's first line says who it is from, and from which machine; the return path grows
      const m = /^From (\S+) .* remote from (\S+)\n([\s\S]*)$/.exec(data.body);
      const sender = m ? `${m[2]}!${m[1]}` : `${from}!unknown`;
      const body = m ? m[3].replace(/\n$/, '') : data.body;
      const route = [...(carried?.route ?? [from]), this.name];
      this.mail(sender, to, body, { route, sentAt: carried?.sentAt ?? this.sim.now });
    } else if (cmd === 'rnews') this.rnews(data.body, from);
  }

  /** @internal Carried along with a job's data file (the bench's bookkeeping: where the letter has been). */
  metaFor(name: string): { route: string[]; sentAt: Time } | undefined {
    return this.meta.get(name);
  }

  private bounce(address: string, why: string): 'bounced' {
    this.bounced.push({ letter: address, why, t: this.sim.now });
    this.events.emit({ t: this.sim.now, system: this.name, what: 'bounced', note: why });
    return 'bounced';
  }

  dispose(): void {
    this.events.clear();
  }
}

/** The date as Unix mail wrote it: 'Mon Nov 19 21:05 1979' (from the sim's calendar and clock, when it has them). */
export function dateText(sim: Sim): string {
  const d = sim.dateAt();
  const tod = sim.timeOfDay();
  if (!d || tod === null) return `day ${sim.dayNumber()}`;
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const jd = Math.floor(Date.UTC(d.year, d.month - 1, d.day) / 864e5);
  const wd = days[(jd + 4) % 7];
  const hh = String(Math.floor(tod)).padStart(2, '0');
  const mm = String(Math.floor((tod % 1) * 60)).padStart(2, '0');
  return `${wd} ${months[d.month - 1]} ${d.day} ${hh}:${mm} ${d.year}`;
}

/** An article in the A News form: A<id>, newsgroups, path, date, title, then the body. */
export function articleText(a: Article): string {
  return `A${a.id}\n${a.groups}\n${a.path}\n${a.date}\n${a.title}\n${a.body}\n`;
}

export function parseArticle(text: string, t: Time): Article | null {
  const lines = text.split('\n');
  if (!lines[0]?.startsWith('A')) return null;
  return { id: lines[0].slice(1), groups: lines[1] ?? '', path: lines[2] ?? '', date: lines[3] ?? '', title: lines[4] ?? '', body: lines.slice(5).join('\n').replace(/\n$/, ''), arrivedAt: t };
}

// ---- the session: login, Shere, the g protocol, the files ---------------------------------------------------------------

/** A machine's serial port toward its modem (a TerminalPort fits). */
export interface UucpPort {
  send(data: number | string | Iterable<number>): void;
  /** Bytes arriving from the modem (a TerminalPort's `received` fits). */
  readonly received: { on(fn: (c: { byte: number }) => void): () => void };
}

export interface SessionResult {
  ok: boolean;
  why: string;
  /** Jobs copied each way. */
  sent: UucpJob[];
  got: number;
}

/** The chat a caller's L.sys gives (login name and password: the bench's own). */
export const UUCP_LOGIN = 'uucp';
export const UUCP_PASSWORD = 'mypasswd';

/**
 * One end of a UUCP conversation, from the first byte after the carrier to
 * the last. The caller is master first; when it has no more work it asks to
 * hang up (H); a slave with work for it answers HN and becomes master.
 */
export class UucpSession {
  readonly done = new Emitter<SessionResult>();
  /** Every line of the conversation as text, for the Wire lens (commands; files summarized). */
  readonly said = new Emitter<{ t: Time; who: string; text: string }>();
  readonly link: GLink;
  private phase: 'login' | 'password' | 'hello' | 'g' | 'end' = 'login';
  private text = '';
  private master: boolean;
  private readonly sentJobs: UucpJob[] = [];
  /** Jobs this end has copied to the other so far. */
  get jobsSent(): number {
    return this.sentJobs.length;
  }
  private gotFiles = 0;
  private incoming: { cmd: string; data: number[]; name: string } | null = null;
  private pendingFiles: { job: UucpJob; step: 'data' | 'exec' } | null = null;
  /** Files received this call, held until each job's pair is complete. */
  private readonly received = new Map<string, string>();
  private finished = false;
  private readonly offs: (() => void)[] = [];
  private timer: EventHandle | null = null;

  constructor(
    readonly sim: Sim,
    readonly sys: UucpSystem,
    readonly port: UucpPort,
    readonly role: 'caller' | 'called',
    /** The other machine's name (the caller knows it; the called end learns it from S). */
    public remote: string,
    /** For the bench's bookkeeping of where letters have been: the remote's system (to read a job's route). */
    private readonly remoteSys?: UucpSystem,
  ) {
    this.master = role === 'caller';
    this.link = new GLink(sim, (bytes) => port.send(bytes));
    this.offs.push(port.received.on(({ byte }) => this.onByte(byte & 0xff)));
    this.link.data.on((d) => this.onPacket(d));
    this.link.ready.on(() => this.onReady());
    this.link.closedE.on(() => this.finish(true, 'the conversation ended'));
    // a whole conversation that takes over ten minutes has gone wrong: give up (assumed)
    this.timer = sim.after(sec(600), () => this.finish(false, 'timed out'), 'uucico gives up');
  }

  /** The called end speaks first: its getty asks for a login. The caller starts its chat's timer. */
  begin(): void {
    if (this.role === 'called') this.prompt();
    else this.armChat();
  }

  private prompt(): void {
    this.port.send('\r\nlogin: ');
    this.say(this.sys.name, 'login:');
  }

  private say(who: string, text: string): void {
    this.said.emit({ t: this.sim.now, who, text });
  }

  private onByte(b: number): void {
    if (this.finished) return;
    if (this.phase === 'g' || this.phase === 'end') {
      this.link.feed(b);
      return;
    }
    const ch = String.fromCharCode(b & 0x7f);
    this.text += ch;
    if (this.text.length > 400) this.text = this.text.slice(-200);
    if (this.role === 'caller') this.callerChat();
    else this.calledChat(b & 0x7f);
  }

  /**
   * The caller's chat from L.sys, "login:--login: uucp ssword: …": expect a
   * string, send the answer; if the expected string doesn't come in time (the
   * line garbled it), send a RETURN so the far end asks again (the "--" part).
   */
  private chatTimer: EventHandle | null = null;
  private chatTries = 0;
  private armChat(): void {
    this.sim.cancel(this.chatTimer);
    this.chatTimer = this.sim.after(
      sec(12),
      () => {
        this.chatTimer = null;
        if (this.finished || this.phase === 'g') return;
        if (++this.chatTries > 5) {
          this.finish(false, 'the login chat failed: the line was too noisy');
          return;
        }
        if (this.phase !== 'hello') this.phase = 'login';
        this.text = '';
        this.port.send('\r');
        this.say(this.sys.name, '↵ (nothing it expected came: ask again)');
        this.armChat();
      },
      'uucico waits for the far machine',
    );
  }

  private callerChat(): void {
    const t = this.text;
    // the getty asked again (a garbled answer, a wrong password): start over
    if ((this.phase === 'password' || this.phase === 'hello') && t.endsWith('ogin: ')) this.phase = 'login';
    if (this.phase === 'login' && t.endsWith('ogin: ')) {
      this.text = '';
      this.phase = 'password';
      this.port.send(UUCP_LOGIN + '\r');
      this.say(this.sys.name, UUCP_LOGIN + '↵');
      this.armChat();
    } else if (this.phase === 'password' && t.endsWith('ssword:')) {
      this.text = '';
      this.phase = 'hello';
      this.port.send(UUCP_PASSWORD + '\r');
      this.say(this.sys.name, '(the password)↵');
      this.armChat();
    } else if (this.phase === 'hello') {
      const m = /\x10(S|R|P)([^\x00]*)\x00/.exec(t);
      if (!m) return;
      this.text = t.slice(m.index + m[0].length);
      if (m[1] === 'S' && m[2].startsWith('here')) {
        this.port.send('\x10S' + this.sys.name + '\x00');
        this.say(this.sys.name, '^PS' + this.sys.name);
        this.armChat();
      } else if (m[1] === 'R') {
        // a real refusal ends the call; a reply the line garbled is ignored (the chat timer asks again)
        if (m[2] !== 'OK' && /^(LCK|CB|BADSEQ|LOGIN|You are unknown)/.test(m[2])) this.finish(false, 'the other machine said R' + m[2]);
      } else if (m[1] === 'P') {
        // no g in the list: garbled on the way (every machine here speaks g); wait for it to be said again
        if (!m[2].includes('g')) return;
        this.sim.cancel(this.chatTimer);
        this.chatTimer = null;
        this.port.send('\x10Ug\x00');
        this.say(this.sys.name, '^PUg');
        this.phase = 'g';
        this.link.start();
        return;
      }
      if (this.text.includes('\x10')) this.callerChat();
    }
  }

  /** The called end: getty and login, then uucico as slave. */
  private calledChat(code: number): void {
    if (this.phase === 'login' || this.phase === 'password') {
      // the terminal driver echoes the name, not the password
      if (this.phase === 'login' && code !== 13) this.port.send(code);
      if (code !== 13) return;
      const line = this.text.replace(/\r$/, '').trim();
      this.text = '';
      if (this.phase === 'login') {
        if (!line) {
          this.prompt();
          return;
        }
        this.port.send('\r\nPassword:');
        this.say(this.sys.name, 'Password:');
        this.phase = 'password';
        this.loginName = line;
        return;
      }
      if (this.loginName !== UUCP_LOGIN || line !== UUCP_PASSWORD) {
        this.port.send('\r\nLogin incorrect');
        this.say(this.sys.name, 'Login incorrect');
        this.phase = 'login';
        this.prompt();
        return;
      }
      this.phase = 'hello';
      this.sayHere();
      return;
    }
    if (this.phase === 'hello') {
      // a RETURN from the caller means it heard nothing it understood: say who we are again
      if (code === 13 && !this.text.includes('\x10')) {
        this.text = '';
        this.sayHere();
        return;
      }
      const m = /\x10(S|U)([^\x00]*)\x00/.exec(this.text);
      if (!m) return;
      this.text = this.text.slice(m.index + m[0].length);
      if (m[1] === 'S') {
        this.remote = m[2].split(' ')[0];
        this.port.send('\x10ROK\x00');
        this.say(this.sys.name, '^PROK');
        this.port.send('\x10Pg\x00');
        this.say(this.sys.name, '^PPg');
      } else if (m[1] === 'U') {
        this.phase = 'g';
      }
    }
  }
  private loginName = '';

  private sayHere(): void {
    this.port.send('\x10Shere\x00');
    this.say(this.sys.name, '^PShere');
  }

  /** The protocol has started: the master sends its first job, or asks to hang up. */
  private onReady(): void {
    if (this.role === 'caller') this.say(this.sys.name, 'g protocol started: INITA, INITB, INITC each way');
    if (this.master) this.nextWork();
  }

  /** As master: copy the next job's files, or ask to hang up. */
  private nextWork(): void {
    const job = this.sys.jobsFor(this.remote).find((j) => !this.sentJobs.includes(j));
    if (!job) {
      this.command('H');
      return;
    }
    this.pendingFiles = { job, step: 'data' };
    this.command(`S ${job.data.name} ${job.data.name} uucp - ${job.data.name} 0666`);
  }

  private command(text: string): void {
    this.say(this.sys.name, text);
    this.link.sendCommand(text);
  }

  /** A packet's data: a command (until its NUL) or part of a file (until an empty packet). */
  private cmdBuf: number[] = [];
  private onPacket(d: Uint8Array): void {
    if (this.incoming) {
      if (d.length === 0) {
        // end of file
        const f = this.incoming;
        this.incoming = null;
        this.received.set(f.name, String.fromCharCode(...f.data));
        this.gotFiles++;
        this.command('CY');
        this.runCompleteJobs();
        return;
      }
      this.incoming.data.push(...d);
      return;
    }
    for (const b of d) {
      if (b === 0) {
        const cmd = String.fromCharCode(...this.cmdBuf);
        this.cmdBuf = [];
        this.onCommand(cmd);
      } else this.cmdBuf.push(b);
    }
  }

  private onCommand(cmd: string): void {
    const word = cmd.split(' ')[0];
    if (word === 'S') {
      // the other side sends a file: say yes, and take it in
      const name = cmd.split(' ')[2] ?? cmd.split(' ')[1];
      this.incoming = { cmd, data: [], name };
      this.command('SY');
    } else if (word === 'SY' && this.pendingFiles) {
      // send the file's bytes, then an empty packet
      const { job, step } = this.pendingFiles;
      const f = step === 'data' ? job.data : job.exec;
      this.link.sendBytes(Array.from(f.body, (c) => c.charCodeAt(0) & 0xff));
      this.link.sendEof();
      this.say(this.sys.name, `(${f.body.length} bytes of ${f.name})`);
    } else if (word === 'CY' && this.pendingFiles) {
      const p = this.pendingFiles;
      if (p.step === 'data') {
        p.step = 'exec';
        this.command(`S ${p.job.exec.name} ${p.job.exec.name.replace(/^D\./, 'X.')} uucp - ${p.job.exec.name} 0666`);
      } else {
        this.pendingFiles = null;
        this.sentJobs.push(p.job);
        this.sys.sent(p.job);
        this.nextWork();
      }
    } else if (word === 'SN' || word.startsWith('SN') || word.startsWith('CN')) {
      this.pendingFiles = null;
      this.finish(false, `refused: ${cmd}`);
    } else if (word === 'H') {
      // the master has nothing more: have we work for it?
      if (this.sys.jobsFor(this.remote).length) {
        this.command('HN');
        this.master = true;
        this.nextWork();
      } else {
        this.command('HY');
        this.link.close();
      }
    } else if (word === 'HN') {
      this.master = false;
    } else if (word === 'HY') {
      // the slave agrees: the protocol shuts down with CLOSE packets
      this.link.close();
    }
  }

  /** A data file and its execute file have both come: uuxqt runs it. */
  private runCompleteJobs(): void {
    for (const [name, body] of [...this.received]) {
      if (!name.startsWith('X.')) continue;
      const dataName = /^F (\S+)/m.exec(body)?.[1];
      if (!dataName || !this.received.has(dataName)) continue;
      const data = this.received.get(dataName)!;
      this.received.delete(name);
      this.received.delete(dataName);
      const carried = this.remoteSys?.metaFor(dataName);
      // uuxqt runs after the call in the real thing; here a moment later
      this.sim.after(sec(5), () => this.sys.execute(this.remote, { name: dataName, body: data }, { name, body }, carried), 'uuxqt runs the job');
    }
  }

  private finish(ok: boolean, why: string): void {
    if (this.finished) return;
    this.finished = true;
    this.phase = 'end';
    this.sim.cancel(this.timer);
    this.sim.cancel(this.chatTimer);
    if (ok) this.port.send(this.role === 'caller' ? '\x10OOOOOO\x00' : '\x10OOOOOOO\x00');
    this.done.emit({ ok, why, sent: this.sentJobs, got: this.gotFiles });
  }

  dispose(): void {
    this.sim.cancel(this.timer);
    this.sim.cancel(this.chatTimer);
    for (const off of this.offs) off();
    this.link.dispose();
    this.done.clear();
    this.said.clear();
  }
}

// ---- the call: an automatic calling unit, two Bell 103s, a session each end -------------------------------------------

/** The Bell 801 automatic calling unit sends dial pulses at the dial's rate, with no finger to wind (its pauses assumed). */
export const ACU_DIAL: DialSpec = { ...STANDARD_DIAL, windUsPerStep: 0, releaseUs: 0, betweenDigitsUs: ms(700) };

/** A machine on the telephone network: its UUCP, and the serial line its modem is on. */
export interface UucpMachine {
  sys: UucpSystem;
  /** The computer's end of its modem line (it sends with port.send, hears port.received). */
  port: UucpPort;
  /** The two data lines between the computer and its modem: the computer drives `td`, the modem `rd`. */
  td: import('../../core/signal').Signal<boolean>;
  rd: import('../../core/signal').Signal<boolean>;
  phone: string;
}

export type CallStage = 'dialling' | 'ringing' | 'connecting' | 'talking' | 'done' | 'failed';

/**
 * One night's call from one machine to another: the caller's automatic
 * calling unit dials the number, the exchange rings the other machine, its
 * data set answers, the two Bell 103s connect, and the two uucicos talk.
 */
export class UucpCall {
  stage: CallStage = 'dialling';
  readonly line: ModemLine;
  readonly changed = new Emitter<void>();
  readonly done = new Emitter<{ ok: boolean; why: string; result?: SessionResult }>();
  readonly said = new Emitter<{ t: Time; who: string; text: string }>();
  caller: UucpSession | null = null;
  called: UucpSession | null = null;
  readonly startedAt: Time;
  endedAt: Time | null = null;
  result: SessionResult | null = null;
  readonly dialled: number[] = [];
  private readonly timers = new Set<EventHandle>();
  private readonly offs: (() => void)[] = [];
  private finished = false;

  constructor(
    readonly sim: Sim,
    readonly from: UucpMachine,
    readonly to: UucpMachine,
    opts: { noise?: LineNoiseSpec; numberFor?: (phone: string) => UucpMachine | null } = {},
  ) {
    this.startedAt = sim.now;
    this.line = new ModemLine(sim, { originate: new Bell103(sim, 'originate', `${from.sys.name}’s modem`), answer: new Bell103(sim, 'answer', `${to.sys.name}’s modem`) });
    this.line.originate.attach(from.td, from.rd);
    this.line.answer.attach(to.td, to.rd);
    this.line.setNoise(opts.noise ?? LINE_NOISE.quiet);
    // the ACU: dial pulses at the dial's rate, counted at the exchange
    const dial = createDial(sim, ACU_DIAL);
    const loop = boolSignal(sim, `${from.sys.name}’s line`, true);
    this.offs.push(dial.contact.on((c) => loop.set(c.value)));
    const counter = new DialPulseCounter(sim, loop);
    this.offs.push(
      counter.digit.on(({ digit }) => {
        this.dialled.push(digit);
        this.changed.emit();
        if (this.dialled.length < to.phone.replace(/\D/g, '').length) return;
        const number = this.dialled.join('');
        const target = opts.numberFor ? opts.numberFor(number) : number === to.phone.replace(/\D/g, '') ? to : null;
        if (target !== to) {
          this.fail(`no answer at ${number}`);
          return;
        }
        this.stage = 'ringing';
        this.changed.emit();
        // the exchange sets up the call, the far set rings once and answers
        this.later(sec(2.5) + sec(2), () => {
          this.stage = 'connecting';
          this.line.setThrough(true);
          this.line.answerCall();
          this.line.setOnLine('originate', true);
          this.changed.emit();
        });
      }),
    );
    this.offs.push(() => {
      dial.dispose();
      counter.dispose();
    });
    this.offs.push(
      this.line.connected.on(() => {
        this.stage = 'talking';
        this.changed.emit();
        this.caller = new UucpSession(sim, from.sys, from.port, 'caller', to.sys.name, to.sys);
        this.called = new UucpSession(sim, to.sys, to.port, 'called', from.sys.name, from.sys);
        for (const s of [this.caller, this.called]) s.said.on((x) => this.said.emit(x));
        this.caller.done.on((r) => {
          this.result = r;
          this.later(sec(1), () => this.end(r.ok, r.why, r));
        });
        this.called.begin();
        this.caller.begin();
      }),
    );
    this.offs.push(this.line.lost.on(() => this.later(sec(2), () => this.fail('the carrier was lost'))));
    dial.dialNumber(to.phone.replace(/\D/g, ''));
    // no connection in 90 s: give up
    this.later(sec(90), () => {
      if (this.stage !== 'talking' && !this.finished) this.fail('no connection');
    });
  }

  private later(dt: Time, fn: () => void): void {
    const h = this.sim.after(
      dt,
      () => {
        this.timers.delete(h);
        fn();
      },
      'the call',
    );
    this.timers.add(h);
  }

  private fail(why: string): void {
    this.end(false, why);
  }

  private end(ok: boolean, why: string, result?: SessionResult): void {
    if (this.finished) return;
    this.finished = true;
    this.stage = ok ? 'done' : 'failed';
    this.endedAt = this.sim.now;
    this.line.hangUp();
    // the data lines rest at mark again
    this.from.rd.set(true);
    this.to.rd.set(true);
    this.changed.emit();
    this.done.emit({ ok, why, result });
  }

  dispose(): void {
    for (const h of this.timers) this.sim.cancel(h);
    for (const off of this.offs) off();
    this.caller?.dispose();
    this.called?.dispose();
    this.line.dispose();
    this.changed.clear();
    this.done.clear();
    this.said.clear();
  }
}
