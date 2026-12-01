/**
 * From the workstation to paper: the letter goes as a file over the Ethernet
 * to the printer, which turns each character into dots on the page.
 *
 *  v1  the Alto and EARS (in service from the autumn of 1974): Starkweather's
 *      laser printer, "500 spots per inch ... at a page a second", run by an
 *      Alto of its own and Ron Rider's character generator. The EARS
 *      interface did "require the document to include the bitmaps for all the
 *      fonts to be used in printing it" (Lampson 1986), so the file carries
 *      the fonts' pictures at 500 dots an inch as well as the text. It goes
 *      by EFTP, "a simple ack-per-packet protocol built on level 1 of Pup ...
 *      used ... by Bravo and Gears to send files to Ears for printing":
 *      a packet of the file, then wait for its acknowledgment, then the next;
 *      at the end an End, the receiver's EndReply, and the sender's echoing
 *      EndReply (Metcalfe and Boggs 1975). A Pup is a 20-byte header, up to
 *      532 bytes of contents and a 2-byte checksum; on the 2.94 Mbit/s
 *      Ethernet it rides in a 4-byte header and a 2-byte check.
 *  v2  the Star and its print server: the document goes with its fonts named
 *      by family and size (the server keeps its own), and the server's laser
 *      printer images it at 300 dots an inch. Its protocols (Xerox's XNS) are
 *      drawn here as EFTP's packet-and-acknowledgment, over the 10 Mbit/s
 *      Ethernet.
 *
 * The file is the bench's own layout, in the spirit of Press (Sproull,
 * Newman and Maleson): positions in micas (1/2540 inch), fonts named by
 * family and size. The printer's fonts are the bench's outline face filled at
 * the printer's resolution once and kept as pictures (bitmap fonts at the
 * printer's resolution, as EARS's and the servers' were).
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { altoBitBlt } from '../../parts/glyphs/altoblt';
import { Bitmap } from '../../parts/glyphs/bitmap';
import { bitmapFontFromOutlines, type BitmapFont } from '../../parts/glyphs/bitmapfont';
import { BENCH_SANS } from '../../parts/glyphs/outline';
import {
  ETHERNET_1973,
  ETHERNET_1980,
  formatEtherAddress,
  NetNode,
  Network,
  type EtherPayload,
  type EthernetPort,
  type EthernetSegment,
  type EthernetSpec,
  type Packet,
} from '../../systems/net';
import type { Size } from './letter';

const PRINTABLE = Array.from({ length: 95 }, (_, i) => String.fromCharCode(0x20 + i));

export interface PrinterSpec {
  name: string;
  /** Who runs it, for the trail. */
  server: string;
  dpi: number;
  /** Time to print a page. */
  pageTime: Time;
  /** The file carries the fonts' pictures (EARS) or only their names (a server that keeps its own). */
  fontsTravel: boolean;
  ethernet: EthernetSpec;
  /** Host numbers on the cable. */
  you: number;
  printer: number;
  /** Metres along the cable. */
  youAt: number;
  printerAt: number;
  lengthM: number;
  /** Bytes of the file in each data packet. */
  packetData: number;
  /** Bytes a packet carries besides the file: the Pup header and checksum. */
  packetHeader: number;
  /** The software's time to deal with a packet at each end (an ESTIMATE: no figure was found). */
  turnaround: Time;
  /** How long the sender waits for an acknowledgment before sending the packet again (an ESTIMATE). */
  timeout: Time;
}

export const EARS_PRINTER: PrinterSpec = {
  name: 'EARS',
  server: 'EARS’s own Alto and the character generator',
  dpi: 500,
  pageTime: sec(1),
  fontsTravel: true,
  ethernet: ETHERNET_1973,
  you: 0o21,
  printer: 0o7,
  youAt: 4,
  printerAt: 34,
  lengthM: 40,
  packetData: 512,
  packetHeader: 22,
  turnaround: ms(2),
  timeout: ms(500),
};

export const STAR_PRINTER: PrinterSpec = {
  name: 'the laser printer',
  server: 'the print server',
  dpi: 300,
  // 12 pages a minute: Curbow's figure for the first 8000-series print server's printer (assumed for this one)
  pageTime: sec(5),
  fontsTravel: false,
  ethernet: ETHERNET_1980,
  you: 0x21,
  printer: 0x07,
  youAt: 4,
  printerAt: 34,
  lengthM: 40,
  packetData: 512,
  packetHeader: 22,
  turnaround: ms(1),
  timeout: ms(500),
};

/** One line of the letter as the file gives it: where, in which font, and which of its characters are the message's. */
export interface DocLine {
  text: string;
  size: Size;
  /** Position on the page, in screen dots from the top-left of the text area (the screen's ~72 to the inch). */
  x: number;
  baseline: number;
  underline: boolean;
  /** For each character: its place in the shared message (an index into what this bench carries), or −1. */
  message: number[];
}

export interface PrintedChar {
  ch: string;
  size: Size;
  /** Where its picture went on the page, in printer dots. */
  x: number;
  y: number;
  w: number;
  h: number;
  message: number;
}

export interface PrintedPage {
  number: number;
  job: number;
  dpi: number;
  bitmap: Bitmap;
  chars: PrintedChar[];
  /** The page's text, line by line. */
  text: string;
  printedAt: Time;
}

export interface PrintJob {
  n: number;
  lines: DocLine[];
  /** The file: its length, and how much of it is fonts. */
  bytes: number;
  fontBytes: number;
  /** Byte offset in the file of each message character (in message order). */
  messageAt: { offset: number; index: number }[];
  packets: number;
  /** Data packets acknowledged so far; sends including repeats. */
  acked: number;
  sends: number;
  state: 'sending' | 'ending' | 'printing' | 'printed';
  submittedAt: Time;
  receivedAt: Time | null;
  printedAt: Time | null;
  /** Fonts by size: the name the file gives them. */
  fonts: string[];
}

interface EftpData {
  job: number;
  kind: 'data' | 'ack' | 'end' | 'endreply' | 'echo';
  seq: number;
  /** File bytes in a data packet: from, to. */
  from?: number;
  to?: number;
}

export interface PacketEvent {
  job: PrintJob;
  kind: EftpData['kind'];
  seq: number;
  bits: number;
  t0: Time;
  t1: Time;
  from: 'you' | 'printer';
  /** For data packets: the file bytes it carried. */
  bytes?: [number, number];
}

const fontCache = new Map<string, BitmapFont>();
/** The printer's font for a size: the bench's outlines filled at the printer's resolution, once. */
export function printerFont(size: Size, dpi: number): BitmapFont {
  const dots = Math.round((size * dpi) / 72);
  const key = `${dots}`;
  let f = fontCache.get(key);
  if (!f) fontCache.set(key, (f = bitmapFontFromOutlines(BENCH_SANS, 'Bench', dots, PRINTABLE)));
  return f;
}

/** Bytes a font's pictures take in the file: its strike and its tables. */
function fontFileBytes(f: BitmapFont): number {
  return f.bytes;
}

/** 1/2540 inch: Press's unit. */
export const MICAS_PER_INCH = 2540;

/** The page's margin, inches, and the screen's dots to the inch (about 72: 606 dots over 8½ inches). */
const MARGIN_IN = 1;
const SCREEN_DPI = 72;

export class Printing {
  readonly net: Network;
  readonly segment: EthernetSegment;
  readonly you: EthernetPort;
  readonly printerPort: EthernetPort;
  readonly jobs: PrintJob[] = [];
  readonly pages: PrintedPage[] = [];
  /** Every packet on the cable for a job (for the Wire lens and the view). */
  readonly packet = new Emitter<PacketEvent>();
  readonly printed = new Emitter<PrintedPage>();
  readonly changed = new Emitter<void>();
  private current: { job: PrintJob; seq: number; timer: EventHandle | null; sentAt: Map<number, Time> } | null = null;
  private readonly queue: PrintJob[] = [];
  private printTimer: EventHandle | null = null;
  private readonly timers = new Set<EventHandle>();
  private count = 0;

  constructor(
    private readonly sim: Sim,
    readonly spec: PrinterSpec,
  ) {
    this.net = new Network(sim, 'the Ether');
    this.segment = this.net.segment(spec.ethernet, { name: spec.ethernet === ETHERNET_1973 ? 'the Ether (2.94 Mbit/s)' : 'the Ethernet (10 Mbit/s)', lengthM: spec.lengthM });
    const a = formatEtherAddress(spec.ethernet, spec.you);
    const p = formatEtherAddress(spec.ethernet, spec.printer);
    this.you = this.segment.attach(new NetNode(this.net, a, 'your workstation'), spec.youAt, { mac: a, name: 'your Ethernet interface' });
    this.printerPort = this.segment.attach(new NetNode(this.net, p, spec.server), spec.printerAt, { mac: p, name: `${spec.name}’s Ethernet interface` });
    this.you.node.received.on(({ packet }) => this.atYou(packet as Packet<EtherPayload<EftpData>>));
    this.printerPort.node.received.on(({ packet }) => this.atPrinter(packet as Packet<EtherPayload<EftpData>>));
  }

  get busy(): boolean {
    return this.current !== null || this.queue.length > 0 || this.printTimer !== null;
  }

  get youAddress(): string {
    return this.you.mac;
  }

  get printerAddress(): string {
    return this.printerPort.mac;
  }

  /** What the print program says now. */
  status(): string {
    if (this.current) {
      const j = this.current.job;
      return j.state === 'ending' ? `Sending: the end of the file` : `Sending: packet ${Math.min(j.packets, this.current.seq + 1)} of ${j.packets}`;
    }
    if (this.printTimer) return `${this.spec.name} is printing`;
    const last = this.pages[this.pages.length - 1];
    return last ? `Printed: page ${last.number}` : 'Ready';
  }

  /** The file for a letter: its size, the fonts it names (and carries), where each message character sits in it. */
  plan(lines: DocLine[]): Pick<PrintJob, 'bytes' | 'fontBytes' | 'messageAt' | 'packets' | 'fonts'> {
    const sizes = [...new Set(lines.map((l) => l.size))].sort((a, b) => a - b);
    // a short header; then for each font its directory entry (Press's is 32 bytes: a family of 20, face, size, rotation …)
    let offset = 32 + sizes.length * 32;
    let fontBytes = 0;
    if (this.spec.fontsTravel) for (const s of sizes) fontBytes += fontFileBytes(printerFont(s, this.spec.dpi));
    offset += fontBytes;
    // then each line: font, x and y in micas, a count, then its characters
    const messageAt: PrintJob['messageAt'] = [];
    for (const l of lines) {
      offset += 6;
      for (let i = 0; i < l.text.length; i++) {
        if (l.message[i] >= 0) messageAt.push({ offset, index: l.message[i] });
        offset++;
      }
    }
    const bytes = offset;
    return { bytes, fontBytes, messageAt, packets: Math.max(1, Math.ceil(bytes / this.spec.packetData)), fonts: sizes.map((s) => `BENCH ${s}`) };
  }

  /** Send a letter to be printed. */
  submit(lines: DocLine[]): PrintJob {
    const job: PrintJob = { n: ++this.count, lines, ...this.plan(lines), acked: 0, sends: 0, state: 'sending', submittedAt: this.sim.now, receivedAt: null, printedAt: null };
    this.jobs.push(job);
    this.queue.push(job);
    if (!this.current) this.next();
    this.changed.emit();
    return job;
  }

  private later(dt: Time, fn: () => void, label: string): EventHandle {
    const h = this.sim.after(dt, () => {
      this.timers.delete(h);
      fn();
    }, label);
    this.timers.add(h);
    return h;
  }

  private next(): void {
    const job = this.queue.shift();
    if (!job) return;
    this.current = { job, seq: 0, timer: null, sentAt: new Map() };
    this.later(this.spec.turnaround, () => this.sendData(), 'your workstation starts the file');
  }

  /** A Pup of `contentBytes` contents in the port's own Ethernet frame (a full Pup fits either Ethernet), EFTP's fields in its header. */
  private frame(from: EthernetPort, to: string, d: EftpData, contentBytes: number, label: string): Packet<EtherPayload<EftpData>> {
    const f = from.frame<EftpData>(to, d, { type: 0o1000, dataBytes: this.spec.packetHeader + contentBytes, label, color: d.kind === 'data' ? '#ffb347' : '#7ee081' });
    delete f.header.data;
    Object.assign(f.header, { type: 'Pup (1000B)', eftp: d.kind, seq: d.seq });
    return f;
  }

  private send(from: 'you' | 'printer', d: EftpData, contentBytes: number, label: string): void {
    const port = from === 'you' ? this.you : this.printerPort;
    const to = from === 'you' ? this.printerPort.mac : this.you.mac;
    const f = this.frame(port, to, d, contentBytes, label);
    const job = this.jobs.find((j) => j.n === d.job)!;
    const off = port.frameSent.on(({ packet, t }) => {
      if (packet.id !== f.id) return;
      off();
      // whole at the far tap one propagation delay after the last bit left
      const t1 = t + this.segment.delay(this.you.x, this.printerPort.x);
      const t0 = t - (f.bits + this.spec.ethernet.preambleBits) * (1e6 / this.spec.ethernet.bitsPerSecond);
      this.packet.emit({ job, kind: d.kind, seq: d.seq, bits: f.bits, t0, t1, from, bytes: d.from !== undefined ? [d.from, d.to!] : undefined });
    });
    port.send(f);
  }

  /** Your workstation sends the current data packet (or the end), and waits. */
  private sendData(): void {
    const c = this.current;
    if (!c) return;
    const job = c.job;
    const D = this.spec.packetData;
    if (c.seq < job.packets) {
      const from = c.seq * D;
      const to = Math.min(job.bytes, from + D);
      job.sends++;
      this.send('you', { job: job.n, kind: 'data', seq: c.seq, from, to }, to - from, `data ${c.seq}`);
    } else {
      job.state = 'ending';
      this.send('you', { job: job.n, kind: 'end', seq: c.seq }, 0, `end ${c.seq}`);
    }
    // no acknowledgment in time: send it again
    this.sim.cancel(c.timer);
    c.timer = this.later(this.spec.timeout, () => this.sendData(), 'no acknowledgment yet: send the packet again');
    this.changed.emit();
  }

  /** Something arrived at your workstation: an acknowledgment, or the EndReply. */
  private atYou(p: Packet<EtherPayload<EftpData>>): void {
    const d = p.payload.data;
    const c = this.current;
    if (!c || d.job !== c.job.n || d.seq !== c.seq) return;
    this.sim.cancel(c.timer);
    c.timer = null;
    if (d.kind === 'ack') {
      c.job.acked = c.seq + 1;
      c.seq++;
      this.later(this.spec.turnaround, () => this.sendData(), 'your workstation reads the next page of the file');
    } else if (d.kind === 'endreply') {
      // the echoing EndReply, and the transfer is over
      const job = c.job;
      this.later(this.spec.turnaround, () => this.send('you', { job: job.n, kind: 'echo', seq: d.seq }, 0, `endreply ${d.seq}`), 'your workstation answers the EndReply');
      this.current = null;
      this.next();
    }
    this.changed.emit();
  }

  /** Something arrived at the printer: a data packet (acknowledge it), or the End (reply, then print). */
  private atPrinter(p: Packet<EtherPayload<EftpData>>): void {
    const d = p.payload.data;
    const job = this.jobs.find((j) => j.n === d.job);
    if (!job) return;
    if (d.kind === 'data') this.later(this.spec.turnaround, () => this.send('printer', { job: job.n, kind: 'ack', seq: d.seq }, 0, `ack ${d.seq}`), `${this.spec.name} keeps the packet and acknowledges it`);
    else if (d.kind === 'end' && job.receivedAt === null) {
      job.receivedAt = this.sim.now;
      this.later(this.spec.turnaround, () => this.send('printer', { job: job.n, kind: 'endreply', seq: d.seq }, 0, `endreply ${d.seq}`), `${this.spec.name} has the whole file`);
      this.print(job);
    }
  }

  /** The printer prints the page: each character's picture from its font, at its place, at the printer's resolution. */
  private print(job: PrintJob): void {
    job.state = 'printing';
    const start = () => {
      this.printTimer = this.later(this.spec.pageTime, () => {
        this.printTimer = null;
        const page = this.image(job);
        job.state = 'printed';
        job.printedAt = this.sim.now;
        this.pages.push(page);
        this.printed.emit(page);
        this.changed.emit();
        const waiting = this.jobs.find((j) => j.state === 'printing' && j !== job && j.printedAt === null);
        if (waiting) this.print(waiting);
      }, `${this.spec.name} prints the page`);
    };
    if (!this.printTimer) start();
    this.changed.emit();
  }

  /** The page's dots. */
  image(job: PrintJob): PrintedPage {
    const dpi = this.spec.dpi;
    const page = new Bitmap(Math.round(8.5 * dpi), Math.round(11 * dpi));
    const scale = dpi / SCREEN_DPI;
    const chars: PrintedChar[] = [];
    const textLines: string[] = [];
    for (const l of job.lines) {
      const f = printerFont(l.size, dpi);
      let pen = Math.round(MARGIN_IN * dpi + l.x * scale);
      const base = Math.round(MARGIN_IN * dpi + l.baseline * scale);
      const startPen = pen;
      for (let i = 0; i < l.text.length; i++) {
        const ch = l.text[i];
        const g = f.glyphs.get(ch.charCodeAt(0)) ?? f.missing;
        const x = pen + g.offset;
        const y = base - f.ascent;
        if (g.width > 0 && ch !== ' ') altoBitBlt({ operation: 'paint', source: f.strike, slx: g.strikeX, sty: 0, dest: page, dlx: x, dty: y, dw: g.width, dh: f.ascent + f.descent });
        chars.push({ ch, size: l.size, x, y, w: g.width, h: f.ascent + f.descent, message: l.message[i] });
        pen += g.advance;
      }
      if (l.underline && pen > startPen) page.fillRect(startPen, base + Math.round(scale * 2), pen - startPen, Math.max(1, Math.round(scale * 0.8)), 1);
      textLines.push(l.text);
    }
    return { number: this.pages.length + 1, job: job.n, dpi, bitmap: page, chars, text: textLines.join('\n'), printedAt: this.sim.now };
  }

  dispose(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.timers.clear();
    this.net.dispose();
    this.packet.clear();
    this.printed.clear();
    this.changed.clear();
  }
}
