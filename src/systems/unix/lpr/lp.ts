/**
 * /dev/lp: a line printer on an LP11 interface, and its driver, in the
 * kernel (for Z, the 1986 lab: 4.3BSD's vaxuba/lp.c is the model).
 *
 * The LP11 (DEC: interrupt priority 4, vector 200) takes characters one at
 * a time into the printer's line buffer while its DONE bit is set; a line
 * feed, a form feed or a full line starts the printer, and DONE drops until
 * the line is printed. With IENABLE set, DONE coming back is an interrupt.
 *
 * The driver here is the lab's own (the bench's): 4.3BSD's lp.c with its
 * clist replaced by a ring of its own and a count of the characters waiting
 * in it, `lp_count`. Two pieces of code change that count:
 *
 *   lpwrite, in the process that writes (lpd), for each chunk of up to 1024
 *   bytes: it waits for room, then copies the count into a register, puts
 *   the chunk's characters into the ring one by one (lpcanon's work: tabs,
 *   columns), counting them in the register, and stores the register back:
 *
 *       cnt = lp_count;                  ← read
 *       … the chunk into the ring, cnt++ for each character (tens of ms) …
 *       lp_count = cnt;                  ← write
 *
 *   lpintr, at interrupt level when the printer is ready: it hands the
 *   printer characters from the ring while DONE stays set, lp_count-- for
 *   each (one instruction, decl, which nothing can cut in two).
 *
 * If the printer's interrupt comes between the read and the write, lpintr's
 * decrements happen to memory while lpwrite's register still holds the old
 * count; the write puts the old count (plus the chunk) back, and the
 * characters lpintr took are counted again: a lost update. Nothing fails at
 * once. The count stays too high; when the ring is really empty the driver
 * still thinks characters wait, and hands the printer whatever stale bytes
 * lie in the ring after the last real one: a scrap of old text prints. And
 * lp_out has now run ahead of lp_in, so the next job's first characters are
 * passed over and as many stale ones follow it: the fault travels on.
 *
 * The cure is the processor's priority. `spl4()` raises it to 20 (0x14, the
 * LP11's level), so the printer's interrupt is held until `splx(s)` lowers
 * it again; then it is taken at once. With `spl: true` lpwrite does that
 * round the read and the write, as 4.3BSD's own driver did round every
 * change to its queue (putc raised the priority itself).
 *
 * Every step is reported (`trace`) with the state a programmer would write
 * down walking it by hand: who runs, the line of C, the priority, lpwrite's
 * register, lp_count, what is really in the ring, the printer. Z's Paper
 * lens is that sheet.
 */
import { Emitter } from '../../../core/emitter';
import type { Time } from '../../../core/time';
import type { LinePrinter } from '../../../parts/line-printer';
import { EBUSY, EINVAL } from '../errno';
import type { FileOps, OpenFile } from '../file';
import type { Kernel } from '../kernel';
import type { Proc } from '../proc';
import { kcpu, ksleep, type KGen } from '../program';

/** The character device's major number (4.3BSD's lp on the VAX was 15). */
export const MAJOR_LP = 15;
/** The ring, and the chunk lpwrite takes from the process at a time (4.3BSD's LPBUFSIZE). */
export const LPRING = 2048;
export const LPBUFSIZE = 1024;
/** lpintr wakes a waiting writer once the ring has room for a whole chunk. */
export const LPLWAT = LPRING - LPBUFSIZE;
/** The LP11's interrupt priority: BR4, IPL 0x14. */
export const IPL_LP = 0x14;
/** Instructions for lpcanon's work on one character (columns, tabs, the ring): an estimate, about 150 µs on the VAX-11/780. */
export const CANON_INSTR = 150;
/** Characters copied between looks at the clock (how finely the copy is cut into sim events). */
const PIECE = 64;
const MAXCOL = 132;

export type LpWho = 'process' | 'interrupt';

/** One step of the driver, as a desk-check row. */
export interface LpStep {
  t: Time;
  who: LpWho;
  /** 'lpd (pid 87)' or 'the LP11' */
  by: string;
  routine: 'lpwrite' | 'lpintr' | 'lpstart' | 'splx';
  /** The line of C that ran. */
  line: string;
  /** The processor's priority while it ran. */
  ipl: number;
  /** lpwrite's register (null outside lpwrite's copy). */
  cnt: number | null;
  /** lp_count, in memory. */
  count: number;
  /** Characters really waiting in the ring (in − out). */
  ring: number;
  printer: string;
  /** Characters this step handed to the printer (lpintr). */
  sent?: number;
  /** An interrupt was asked for and held. */
  held?: boolean;
  note: string;
}

export interface LpStats {
  jobs: number;
  chunks: number;
  interrupts: number;
  /** Interrupts held by spl4, and taken at splx. */
  held: number;
  /** Stores that lost an interrupt's decrements, and how many characters they lost. */
  lostUpdates: number;
  lostChars: number;
  /** Stale characters handed to the printer because the count was too high. */
  ghosts: number;
  /** Characters put in the ring and written over before the printer had them. */
  overwritten: number;
}

/** The driver's C, for the Code lens: with or without the spl round the count. */
export function lpSource(spl: boolean): string {
  const s = (line: string) => (spl ? line : null);
  return [
    '/*',
    ' * lp.c: the lab\'s driver for the LP26 band printer on an LP11,',
    ' * after 4.3BSD\'s vaxuba/lp.c, with a ring of its own instead of a clist.',
    ' */',
    '#define	LPRING	2048',
    '#define	LPBUFSIZE	1024',
    '#define	LPLWAT	(LPRING - LPBUFSIZE)',
    '#define	LPPRI	(PZERO+8)',
    '',
    'char	lp_ring[LPRING];',
    'int	lp_in, lp_out;		/* where characters go in, and come out */',
    'int	lp_count;		/* how many are waiting */',
    'int	lp_asleep;',
    '',
    'lpwrite(dev, uio)',
    '	dev_t dev;',
    '	struct uio *uio;',
    '{',
    '	register int n, cnt, s;',
    '	register char *cp;',
    '',
    '	while (n = MIN(LPBUFSIZE, uio->uio_resid)) {',
    '		uiomove(cp = lpbuf, n, UIO_WRITE, uio);',
    '		while (lp_count + n > LPRING) {',
    '			lp_asleep = 1;',
    '			sleep((caddr_t)&lp_count, LPPRI);',
    '		}',
    s('		s = spl4();			/* hold the printer\'s interrupt */'),
    '		cnt = lp_count;			/* keep the count in a register */',
    '		do {',
    '			lp_ring[lp_in] = lpcanon(*cp++);',
    '			lp_in = (lp_in + 1) % LPRING;',
    '			cnt++;',
    '		} while (--n);',
    '		lp_count = cnt;			/* and put it back */',
    s('		splx(s);'),
    '		lpstart();',
    '	}',
    '}',
    '',
    'lpstart()',
    '{',
    '	register int s;',
    '',
    '	s = spl4();',
    '	lpintr();',
    '	splx(s);',
    '}',
    '',
    'lpintr()	/* the printer is ready for more */',
    '{',
    '	register int c;',
    '',
    '	LPADDR->lpsr &= ~IENABLE;',
    '	while (lp_count > 0 && (LPADDR->lpsr & DONE)) {',
    '		c = lp_ring[lp_out];',
    '		lp_out = (lp_out + 1) % LPRING;',
    '		lp_count--;',
    '		LPADDR->lpbuf = c;',
    '	}',
    '	if (lp_count > 0)',
    '		LPADDR->lpsr |= IENABLE;',
    '	if (lp_count <= LPLWAT && lp_asleep) {',
    '		lp_asleep = 0;',
    '		wakeup((caddr_t)&lp_count);',
    '	}',
    '}',
  ]
    .filter((l): l is string => l !== null)
    .join('\n');
}

/** What lpcanon did with a chunk: tabs to spaces (stops every 8), backspaces and returns dropped, the rest as typed. */
export function lpcanon(chunk: string, col: { n: number }): string {
  let out = '';
  for (const c of chunk) {
    if (c === '\t') {
      do {
        out += ' ';
        col.n++;
      } while (col.n % 8 && col.n < MAXCOL);
    } else if (c === '\n' || c === '\f') {
      out += c;
      col.n = 0;
    } else if (c === '\r' || c === '\b') {
      // overstrikes are left out here
      if (c === '\r') col.n = 0;
    } else if (c >= ' ' && c <= '~') {
      out += c;
      col.n++;
    }
  }
  return out;
}

/** The LP11 and the printer behind it: a line buffer filled while DONE is set; a line feed prints it. */
class Lp11 {
  /** DONE: the printer will take another character. */
  ready = true;
  ienable = false;
  /** Characters waiting for the line to end, the line feeds before it, and a form feed. */
  line = '';
  space = 0;
  form = false;
  printing = false;
  lines = 0;

  constructor(
    private readonly printer: LinePrinter,
    private readonly onDone: () => void,
  ) {}

  /** A character written to LPBUF. */
  take(c: string): void {
    if (c === '\n') {
      if (this.line.length) this.print();
      else this.space++;
      return;
    }
    if (c === '\f') {
      if (this.line.length) this.print();
      this.form = true;
      this.space = 0;
      return;
    }
    if (c < ' ' || c > '~') return;
    this.line += c;
    if (this.line.length >= MAXCOL) this.print();
  }

  private print(): void {
    const before: number | 'form' = this.form ? 'form' : 1 + this.space;
    const text = this.line;
    this.line = '';
    this.space = 0;
    this.form = false;
    this.ready = false;
    this.printing = true;
    this.lines++;
    this.printer.print(text, {
      before,
      done: () => {
        this.printing = false;
        this.ready = true;
        this.onDone();
      },
    });
  }

  describe(): string {
    if (this.printing) return `printing line ${this.lines}`;
    return this.line.length ? `ready (${this.line.length} in its line buffer)` : 'ready';
  }
}

export interface LpDriverOptions {
  /** The fix: lpwrite raises the priority round its read and write of the count. Default false: the lab's bug. */
  spl?: boolean;
}

/** The driver: the ring and its count, lpwrite, lpintr, the LP11. Install with `install(kernel)` (lprPackage does it). */
export class LpDriver {
  spl: boolean;
  readonly ring: string[] = new Array<string>(LPRING).fill('\0');
  /** Which places hold a character put in and not yet handed to the printer. */
  private readonly fresh: boolean[] = new Array<boolean>(LPRING).fill(false);
  private freshCount = 0;
  in = 0;
  out = 0;
  /** lp_count. */
  count = 0;
  /** The processor's priority as far as this device is concerned (spl4 in a process raises it). */
  ipl = 0;
  /** An interrupt request held by the priority. */
  pending = false;
  asleep = false;
  /** lpwrite's register while it copies (null otherwise), and the process. */
  cnt: number | null = null;
  writer: Proc | null = null;
  open = false;
  readonly lp11: Lp11;
  readonly trace = new Emitter<LpStep>();
  readonly changed = new Emitter<void>();
  readonly stats: LpStats = { jobs: 0, chunks: 0, interrupts: 0, held: 0, lostUpdates: 0, lostChars: 0, ghosts: 0, overwritten: 0 };
  private k: Kernel | null = null;
  private readonly chan = {};
  private readonly col = { n: 0 };

  constructor(
    readonly printer: LinePrinter,
    o: LpDriverOptions = {},
  ) {
    this.spl = o.spl ?? false;
    this.lp11 = new Lp11(printer, () => this.request());
  }

  /** Characters really waiting in the ring: put in by lpwrite and not yet handed to the printer. */
  get waiting(): number {
    return this.freshCount;
  }

  /** How far lp_count is from what is really in the ring (more than zero: updates have been lost). */
  get drift(): number {
    return this.count - this.waiting;
  }

  install(k: Kernel): void {
    this.k = k;
    k.defineDevice(MAJOR_LP, () => (this.open ? -EBUSY : this.ops()));
  }

  private ops(): FileOps {
    this.open = true;
    this.stats.jobs++;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const d = this;
    return {
      kind: 'lp',
      target: this,
      // eslint-disable-next-line require-yield
      *read() {
        return -EINVAL;
      },
      write: (k, p, _f, data) => d.lpwrite(k, p, data),
      close: () => {
        d.open = false;
        d.changed.emit();
      },
      describe: (_f: OpenFile) => '/dev/lp',
    };
  }

  private now(): Time {
    return this.k?.sim.now ?? 0;
  }

  private step(s: Omit<LpStep, 't' | 'count' | 'ring' | 'printer' | 'cnt' | 'ipl'> & { cnt?: number | null; ipl?: number }): void {
    this.trace.emit({ t: this.now(), cnt: s.cnt === undefined ? this.cnt : s.cnt, ipl: s.ipl ?? this.ipl, count: this.count, ring: this.waiting, printer: this.lp11.describe(), ...s });
    this.changed.emit();
  }

  /** lpwrite: the process side, one chunk at a time. */
  private *lpwrite(k: Kernel, p: Proc, data: string): KGen<number> {
    const by = `${p.name} (pid ${p.pid})`;
    let done = 0;
    while (done < data.length) {
      const chunk = data.slice(done, done + LPBUFSIZE);
      // uiomove: the chunk copied in from the process
      yield kcpu(60 + chunk.length * 0.5);
      const text = lpcanon(chunk, this.col);
      while (this.count + text.length > LPRING) {
        this.asleep = true;
        this.step({ who: 'process', by, routine: 'lpwrite', line: 'sleep((caddr_t)&lp_count, LPPRI);', note: `no room for ${text.length} more: wait for the printer` });
        yield ksleep(this.chan, k.pri.PZERO + 8, 'lpwrite: the ring is full');
      }
      this.stats.chunks++;
      this.writer = p;
      if (this.spl) {
        this.ipl = IPL_LP;
        this.step({ who: 'process', by, routine: 'lpwrite', line: 's = spl4();', note: 'the priority up to 20: the printer’s interrupt must wait' });
      }
      const driftBefore = this.drift;
      this.cnt = this.count;
      this.step({ who: 'process', by, routine: 'lpwrite', line: 'cnt = lp_count;', note: `lp_count copied into a register; ${text.length} characters to put in the ring` });
      for (let i = 0; i < text.length; i += PIECE) {
        const piece = text.slice(i, i + PIECE);
        yield kcpu(piece.length * CANON_INSTR);
        for (const c of piece) {
          // a place still holding a character the printer never had: that one is lost now
          if (this.fresh[this.in]) this.stats.overwritten++;
          else this.freshCount++;
          this.ring[this.in] = c;
          this.fresh[this.in] = true;
          this.in = (this.in + 1) % LPRING;
          this.cnt = (this.cnt ?? 0) + 1;
        }
      }
      this.count = this.cnt ?? this.count;
      const lost = this.drift - driftBefore;
      if (lost > 0) {
        this.stats.lostUpdates++;
        this.stats.lostChars += lost;
      }
      this.step({ who: 'process', by, routine: 'lpwrite', line: 'lp_count = cnt;', note: `the register stored back into lp_count` });
      this.cnt = null;
      this.writer = null;
      if (this.spl) {
        this.ipl = 0;
        this.step({ who: 'process', by, routine: 'splx', line: 'splx(s);', cnt: null, note: this.pending ? 'the priority down: the held interrupt is taken now' : 'the priority back down' });
        if (this.pending) {
          this.pending = false;
          this.lpintr('interrupt', 'the LP11 (held, taken at splx)');
        }
      }
      // lpstart: s = spl4(); lpintr(); splx(s);
      const save = this.ipl;
      this.ipl = IPL_LP;
      this.lpintr('process', by, 'lpstart');
      this.ipl = save;
      if (this.pending && this.ipl < IPL_LP) {
        this.pending = false;
        this.lpintr('interrupt', 'the LP11');
      }
      done += chunk.length;
    }
    return data.length;
  }

  /** The LP11 asks for an interrupt (DONE came back with IENABLE set). */
  private request(): void {
    if (!this.lp11.ienable) return;
    this.stats.interrupts++;
    if (this.ipl >= IPL_LP) {
      this.pending = true;
      this.stats.held++;
      this.step({ who: 'interrupt', by: 'the LP11', routine: 'lpintr', line: '(interrupt asked for)', held: true, note: 'held: the processor is at priority 20, as high as the printer’s' });
      return;
    }
    this.lpintr('interrupt', 'the LP11');
  }

  /** lpintr: hand the printer characters while it is ready, lp_count-- for each. */
  private lpintr(who: LpWho, by: string, routine: 'lpintr' | 'lpstart' = 'lpintr'): void {
    const before = this.count;
    let sent = 0;
    let ghosts = 0;
    let text = '';
    this.lp11.ienable = false;
    while (this.count > 0 && this.lp11.ready) {
      const c = this.ring[this.out];
      // a place nobody has put a character in since it was last printed: a stale one
      if (this.fresh[this.out]) {
        this.fresh[this.out] = false;
        this.freshCount--;
      } else ghosts++;
      this.out = (this.out + 1) % LPRING;
      this.count--;
      sent++;
      if (c !== '\0') text += c;
      this.lp11.take(c);
    }
    this.stats.ghosts += ghosts;
    if (this.count > 0) this.lp11.ienable = true;
    if (sent || who === 'interrupt') {
      const shown = text.replace(/\n/g, '⏎').replace(/\f/g, '⇟').slice(0, 40);
      this.step({
        who,
        by,
        routine,
        line: sent ? `lp_count--;  (${sent} times: ${before} → ${this.count})` : 'while (lp_count > 0 && DONE) …',
        ipl: IPL_LP,
        sent,
        note: sent ? `${sent} characters to the printer: “${shown}${text.length > 40 ? '…' : ''}”${ghosts ? ` (${ghosts} of them stale: the ring was empty)` : ''}` : 'nothing waiting',
      });
    }
    if (this.asleep && this.count <= LPLWAT) {
      this.asleep = false;
      this.step({ who, by, routine, line: 'wakeup((caddr_t)&lp_count);', ipl: IPL_LP, note: 'room in the ring: the writer may go on' });
      this.k?.wakeup(this.chan);
    }
  }

  dispose(): void {
    this.trace.clear();
    this.changed.clear();
  }
}
