/**
 * v3 · the LaserWriter (1985) and its driver. To print, the Macintosh's
 * LaserWriter driver writes the document as a PostScript program and sends
 * it over AppleTalk; the printer's own computer (a Motorola 68000) runs the
 * program, filling each letter from its outline into page memory at 300 dots
 * an inch (through a font cache: a letter is filled once per size, then
 * copied), and at `showpage` the Canon engine prints the page.
 *
 * Times: AppleTalk's 230.4 kbit/s; the engine's 8 pages a minute; the
 * interpreter's speed is an estimate (common.ts).
 */
import type { Courier } from '../../contracts/thread';
import type { Emitter } from '../../core/emitter';
import type { PaperRecorder } from '../../core/paper';
import { boolSignal, type Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import { formatDuration, type Time } from '../../core/time';
import type { BytesTrack, SequenceTrack, WireRecorder } from '../../core/wire';
import type { Bitmap } from '../../parts/glyphs/bitmap';
import { BENCH_SANS, outlineWidth } from '../../parts/glyphs/outline';
import { Interpreter, PageDevice, repr, type ShownGlyph } from '../../systems/postscript';
import { appleTalkTime, LASERWRITER, stepTime } from './common';

export interface PrintLine {
  text: string;
  size: number;
  /** The characters of the shared message this line carries (indexes into the job's message text), if any. */
  message?: boolean;
}

export interface DriverOutput {
  source: string;
  /** For each character of the message in the job, the byte offset in the program where it goes out. */
  messageOffsets: number[];
  messageText: string;
}

/** Escape a string for a PostScript ( ) literal. */
export function psString(s: string): string {
  return s.replace(/[\\()]/g, (c) => '\\' + c);
}

/**
 * The driver: paragraphs of text at sizes into a PostScript program, set from
 * one inch down the page, broken into lines that fit 6½ inches, a new page
 * when one fills. Characters of the shared message are tracked, so the
 * courier can be moved on as their bytes leave the Mac.
 */
export function writeProgram(paragraphs: { text: string; size: number; fromMessage: boolean }[], fontName = BENCH_SANS.name): DriverOutput {
  const lines: string[] = ['%!PS-Adobe-1.0', '%%Creator: the bench’s LaserWriter driver', '%%BoundingBox: 72 72 540 720'];
  const offsets: number[] = [];
  let messageText = '';
  let y = 792 - 72;
  let first = true;
  let lastSize = -1;
  const length = () => lines.reduce((n, l) => n + l.length + 1, 0);
  for (const p of paragraphs) {
    if (lastSize !== p.size) {
      lines.push(`/${fontName} findfont ${p.size} scalefont setfont`);
      lastSize = p.size;
    }
    const lead = Math.round(p.size * 1.2);
    y -= first ? p.size : Math.round(p.size * 0.5);
    first = false;
    // break into lines at spaces (and at newlines in the text)
    const chars = Array.from(p.text);
    let line = '';
    let lineIdx: number[] = [];
    const flush = (dropped: number[]) => {
      if (y < 72 + p.size * 0.25) {
        lines.push('showpage');
        lines.push(`/${fontName} findfont ${p.size} scalefont setfont`);
        y = 792 - 72 - p.size;
      }
      const prefix = `72 ${y} moveto (`;
      const start = length() + prefix.length;
      let esc = 0;
      const text = psString(line);
      // each character's byte offset, escapes and all
      let k = 0;
      for (const c of Array.from(line)) {
        if (p.fromMessage) offsets[lineIdx[k]] = start + k + esc;
        if (c === '\\' || c === '(' || c === ')') esc++;
        k++;
      }
      lines.push(`${prefix}${text}) show`);
      const end = length();
      for (const d of dropped) if (p.fromMessage) offsets[d] = end - 1;
      y -= lead;
      line = '';
      lineIdx = [];
    };
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      const mi = p.fromMessage ? messageText.length + i : -1;
      if (c === '\n') {
        flush([mi]);
        continue;
      }
      const tryLine = line + c;
      if (c !== ' ' && outlineWidth(BENCH_SANS, tryLine, p.size) > 468 && line.includes(' ')) {
        // break at the last space: the word moves to the next line, the space is dropped
        const cut = line.lastIndexOf(' ');
        const keep = line.slice(0, cut);
        const carry = line.slice(cut + 1);
        const keepIdx = lineIdx.slice(0, cut);
        const dropIdx = lineIdx[cut];
        const carryIdx = lineIdx.slice(cut + 1);
        line = keep;
        lineIdx = keepIdx;
        flush([dropIdx]);
        line = carry;
        lineIdx = carryIdx;
      }
      line += c;
      lineIdx.push(mi);
    }
    if (line.length) flush([]);
    if (p.fromMessage) messageText += p.text;
  }
  lines.push('showpage');
  return { source: lines.join('\n') + '\n', messageOffsets: offsets.filter((o) => o !== undefined), messageText };
}

export interface PrintedPage {
  number: number;
  page: Bitmap;
  /** Every letter on it: where, at what size, from which line of the program. */
  glyphs: ShownGlyph[];
  /** When it came out of the engine. */
  t: Time;
  job: number;
}

export interface JobRecord {
  n: number;
  bytes: number;
  sentAt: Time;
  receivedAt: Time | null;
  doneAt: Time | null;
  error: string | null;
  steps: number;
  rasterized: number;
  cached: number;
  messageText: string;
  delivered: boolean;
}

export interface LaserWriterOptions {
  sim: Sim;
  courier: Courier;
  wire: WireRecorder;
  paper: PaperRecorder;
  changed: Emitter<void>;
}

export class LaserWriter {
  readonly device = new PageDevice(LASERWRITER.dpi);
  readonly interp = new Interpreter({ device: this.device });
  status: 'idle' | 'receiving' | 'processing' | 'printing' = 'idle';
  /** The program line being run now (for the Code lens), or null. */
  currentLine: number | null = null;
  readonly jobs: JobRecord[] = [];
  readonly pages: PrintedPage[] = [];
  /** The source of the job being run (or the last one). */
  source = '';
  /** The last letter filled from its outline: when the fill ran (for the Inside view). */
  lastFill: { char: string; size: number; t0: Time; t1: Time } | null = null;
  readonly busyLine: Signal<boolean>;
  private queue: { out: DriverOutput }[] = [];
  private timer: EventHandle | null = null;
  private pageGlyphStart = 0;
  private printing = 0;
  private readonly sim: Sim;
  private readonly courier: Courier;
  private readonly paper: PaperRecorder;
  private readonly changed: Emitter<void>;
  private readonly bytes: BytesTrack;
  private readonly seq: SequenceTrack;
  private readonly offs: (() => void)[] = [];
  private receivedHere = '';

  constructor(o: LaserWriterOptions) {
    this.sim = o.sim;
    this.courier = o.courier;
    this.paper = o.paper;
    this.changed = o.changed;
    o.wire.span = 2e6;
    this.busyLine = boolSignal(o.sim, 'AppleTalk', false);
    o.wire.track({ id: 'appletalk', label: 'AppleTalk, 230.4 kbit/s', kind: 'digital', high: 'sending', low: 'quiet', color: '#6fd3ff' }).bind(this.busyLine);
    this.bytes = o.wire.bytes({ id: 'program', label: 'The PostScript program, as it goes to the LaserWriter' });
    this.seq = o.wire.sequence({ id: 'job', label: 'The print job', lanes: ['Macintosh', 'LaserWriter', 'Engine'] });
    o.paper.define('The LaserWriter running the program', [
      { key: 'line', label: 'Line', hint: 'the program line it is on', predict: false },
      { key: 'op', label: 'Object', hint: 'the number, string, name or operator just run' },
      { key: 'stack', label: 'Operand stack', hint: 'the top of the stack afterwards (top on the right)' },
      { key: 'point', label: 'Current point', hint: 'in device dots, 300 to the inch, from the top-left of the page' },
      { key: 'filled', label: 'Letters filled', hint: 'letters filled from their outlines this step (first time at this size)' },
      { key: 'copied', label: 'From the cache', hint: 'letters copied from the font cache this step' },
    ]);
    this.offs.push(
      this.device.printed.on(({ page, number }) => {
        const glyphs = this.interp.shown.slice(this.pageGlyphStart);
        this.pageGlyphStart = this.interp.shown.length;
        const job = this.jobs[this.jobs.length - 1];
        this.printing++;
        this.status = 'printing';
        const t0 = this.sim.now;
        this.seq.send({ t0, t1: t0 + LASERWRITER.pageTime, from: 'LaserWriter', to: 'Engine', label: `page ${number}: 2550 × 3300 dots` });
        this.sim.after(LASERWRITER.pageTime, () => {
          this.printing--;
          this.pages.push({ number, page, glyphs, t: this.sim.now, job: job?.n ?? 0 });
          if (this.pages.length > 6) this.pages.splice(0, this.pages.length - 6);
          // the message's characters are on paper when the job's first page comes out
          if (job && job.messageText && !job.delivered) {
            job.delivered = true;
            this.deliver(job.messageText);
          }
          if (!this.printing) this.status = this.timer || this.queue.length ? 'processing' : 'idle';
          this.changed.emit();
        }, 'the engine prints the page');
        this.changed.emit();
      }),
    );
  }

  get busy(): boolean {
    return this.status !== 'idle' || this.queue.length > 0;
  }

  /** The last page out of the engine, or null. */
  get lastPage(): PrintedPage | null {
    return this.pages[this.pages.length - 1] ?? null;
  }

  /** Send a job from the Mac: its bytes go over AppleTalk in packets, then the printer runs it. */
  submit(out: DriverOutput): void {
    this.queue.push({ out });
    if (this.status === 'idle' || (this.status === 'printing' && !this.timer)) this.startNext();
  }

  private startNext(): void {
    const next = this.queue.shift();
    if (!next) return;
    const { out } = next;
    const n = this.jobs.length + 1;
    const t0 = this.sim.now;
    const job: JobRecord = { n, bytes: out.source.length, sentAt: t0, receivedAt: null, doneAt: null, error: null, steps: 0, rasterized: 0, cached: 0, messageText: out.messageText, delivered: false };
    this.jobs.push(job);
    this.source = out.source;
    this.status = 'receiving';
    this.busyLine.set(true);
    const total = appleTalkTime(out.source.length);
    this.seq.send({ t0, t1: t0 + total, from: 'Macintosh', to: 'LaserWriter', label: `job ${n}: ${out.source.length} bytes of PostScript` });
    // packets: each one's bytes are on the wire in turn; the message's characters have gone when their bytes have
    const per = LASERWRITER.packetBytes;
    let sent = 0;
    for (let off = 0; off < out.source.length; off += per) {
      const end = Math.min(out.source.length, off + per);
      const t = t0 + appleTalkTime(end);
      this.sim.at(t, () => {
        this.bytes.push(out.source.slice(off, end), 'tx');
        const now = out.messageOffsets.filter((o) => o < end).length;
        if (now > sent) {
          this.courier.advance(now - sent);
          sent = now;
          this.courier.record('encode', 'machine', 'the LaserWriter driver', `a PostScript program: (…) show`);
          this.courier.record('send', 'machine', 'the Macintosh', `${out.source.length} bytes of PostScript over AppleTalk`);
          this.courier.record('carry', 'machine', 'AppleTalk', 'LocalTalk cable, 230.4 kbit/s');
        }
      }, 'a packet goes over AppleTalk');
    }
    this.sim.at(t0 + total, () => {
      this.busyLine.set(false);
      job.receivedAt = this.sim.now;
      this.status = 'processing';
      this.interp.load(out.source);
      this.pageGlyphStart = 0;
      this.seq.send({ t0: this.sim.now, t1: this.sim.now + 1000, from: 'LaserWriter', to: 'Macintosh', label: 'status: busy; source: AppleTalk' });
      this.timer = this.sim.after(0, () => this.stepOnce(job), 'the interpreter runs the next object');
      this.changed.emit();
    }, 'the job has arrived');
    this.changed.emit();
  }

  private stepOnce(job: JobRecord): void {
    this.timer = null;
    const info = this.interp.step();
    if (!info) {
      job.doneAt = this.sim.now;
      job.error = this.interp.error ? `${this.interp.error.name}: ${this.interp.error.command} (line ${this.interp.error.line})` : null;
      this.currentLine = null;
      this.seq.send({ t0: this.sim.now, t1: this.sim.now + 1000, from: 'LaserWriter', to: 'Macintosh', label: job.error ? `%%[ Error: ${this.interp.error!.name} ]%%` : 'status: idle' });
      if (this.queue.length) this.startNext();
      else if (!this.printing) this.status = 'idle';
      this.changed.emit();
      return;
    }
    job.steps++;
    if (info.work.glyphsRasterized) {
      const filled = this.interp.shown.filter((g) => g.rasterized);
      const g = filled[filled.length - 1];
      if (g) this.lastFill = { char: g.char, size: g.size, t0: this.sim.now, t1: this.sim.now + stepTime(info.work) };
    }
    job.rasterized += info.work.glyphsRasterized;
    job.cached += info.work.glyphsCached;
    this.currentLine = info.line;
    const cp = this.interp.gs.path.currentPoint;
    this.paper.row({
      line: info.line,
      op: info.text,
      stack: this.interp.stack.slice(-4).map((v) => repr(v)).join(' '),
      point: cp ? `${Math.round(cp[0])}, ${Math.round(cp[1])}` : '—',
      filled: info.work.glyphsRasterized,
      copied: info.work.glyphsCached,
    });
    this.timer = this.sim.after(stepTime(info.work), () => this.stepOnce(job), 'the interpreter runs the next object');
    this.changed.emit();
  }

  private deliver(text: string): void {
    this.courier.receive(text);
    this.receivedHere += text;
    this.courier.record('hold', 'machine', 'the LaserWriter’s page memory, then the page', 'about a megabyte: 2550 × 3300 dots, one bit each');
    this.courier.record('decode', 'machine', 'the PostScript interpreter, filling outlines', this.receivedHere);
  }

  /** A readout of the last job. */
  describeJob(j: JobRecord | undefined = this.jobs[this.jobs.length - 1]): string {
    if (!j) return 'no job yet';
    const parts = [`job ${j.n}: ${j.bytes} bytes`];
    if (j.receivedAt !== null) parts.push(`sent in ${formatDuration(j.receivedAt - j.sentAt)}`);
    parts.push(`${j.rasterized} letters filled, ${j.cached} copied from the cache`);
    if (j.error) parts.push(j.error);
    return parts.join(' · ');
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.sim.cancel(this.timer);
  }
}
