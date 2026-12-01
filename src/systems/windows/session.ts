/**
 * A workstation's screen, keyboard and mouse as Unix sees them: the window
 * system (SunWindows lived in the kernel: "Each window in the system is
 * represented by a /dev/win* device ... The window driver multiplexes
 * keyboard and mouse input among the several windows, tracks the mouse with
 * a cursor on the screen", win(4S), 1983), and the console.
 *
 *  - Before the window system starts (and after it stops) the screen is the
 *    console: a terminal of 80 columns and 34 lines (Sun's console size)
 *    drawn straight onto the frame buffer, attached to the machine's
 *    /dev/console; the keyboard types into it.
 *  - `suntools` (a Unix program) takes the screen: the pattern, then the
 *    tools in the user's ~/.suntools, each one a Unix process with a window.
 *    The keyboard goes to the window under the pointer.
 *
 * The bench's system calls for the tools (stand-ins for SunView's library
 * calls and the window driver's ioctls):
 *   wincreate({ kind: 'tty' | 'mail', title, x, y, w, h, cols, rows }) → a descriptor for the window
 *     read(fd)  what is typed in it (a tty window)       write(fd, bytes)  onto its terminal
 *   winevent(fd, timeout)   the next button or choice in it (null when the time runs out)
 *   winctl(fd, op, arg)     'title', 'mail' (what the mail tool shows), 'close'
 *   suntools(op)            'enter' (the window system takes the screen), 'wait' (until Exit is chosen), 'leave'
 *   notty()                 give up the controlling terminal (4.2BSD's TIOCNOTTY), before opening a pty's slave
 */
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import type { PortChar, TerminalPort } from '../terminal/line';
import { glassFormat } from '../terminal/glass/kinds';
import { EBADF, EBUSY, EINVAL, ENXIO } from '../unix/errno';
import type { Kernel } from '../unix/kernel';
import { OpenFile, type FileOps } from '../unix/file';
import type { Proc } from '../unix/proc';
import { kcpu, ksleep } from '../unix/program';
import type { UnixSystem } from '../unix/system';
import { Desktop, type MenuItem, type Win } from './desktop';
import { consoleFont } from './fonts';
import type { RasterQueue } from './raster';
import { SunTerm } from './term';
import { MailWindow, TtyWindow, type MailView, type WindowInput } from './tools';

/** The console's size (console(4S): "34 lines of 80 ASCII characters per line"). */
export const CONSOLE_COLS = 80;
export const CONSOLE_ROWS = 34;

/** Instructions a tool's process spends drawing a character it writes to its window (an estimate). */
export const DRAW_INSTR_PER_CHAR = 60;

/**
 * The console's terminal port: what the machine sends to /dev/console goes
 * onto the console's terminal (gathered for the rest of the moment, so a
 * burst of output is drawn as runs of text); keys come in when the
 * console has the keyboard.
 */
export class ConsolePort implements TerminalPort {
  readonly name = 'console';
  readonly format = glassFormat(9600);
  readonly charUs: Time = 0;
  readonly received = new Emitter<PortChar>();
  readonly sentByte = new Emitter<{ byte: number; t: Time }>();
  readonly drained = new Emitter<{ t: Time }>();
  readonly terminalOnLine = true;
  private pending = '';
  private armed = false;

  constructor(
    private readonly sim: Sim,
    private readonly sink: (bytes: string) => void,
  ) {}

  send(data: number | string | Iterable<number>): void {
    const s = typeof data === 'number' ? String.fromCharCode(data & 0xff) : typeof data === 'string' ? data : String.fromCharCode(...Array.from(data, (b) => b & 0xff));
    this.pending += s;
    for (let i = 0; i < s.length; i++) this.sentByte.emit({ byte: s.charCodeAt(i), t: this.sim.now });
    if (this.armed) return;
    this.armed = true;
    this.sim.after(0, () => {
      this.armed = false;
      const out = this.pending;
      this.pending = '';
      if (out) this.sink(out);
      this.drained.emit({ t: this.sim.now });
    }, 'the console draws what came');
  }

  get idle(): boolean {
    return !this.pending;
  }

  get queued(): number {
    return 0;
  }

  flush(): void {
    this.pending = '';
  }

  /** A key typed on the console. */
  type(code: number): void {
    const byte = code & 0xff;
    this.received.emit({ byte, code: byte & 0x7f, evenParity: true, framingError: false, t: this.sim.now });
  }
}

/** One tool window as the kernel knows it. */
export interface ToolWindow {
  n: number;
  /** '/dev/win3' */
  name: string;
  kind: 'tty' | 'mail';
  content: TtyWindow | MailWindow;
  input: WindowInput;
  /** The process that made it. */
  pid: number;
  /** Descriptors open on it. */
  opens: number;
  /** What readers sleep on. */
  readonly chan: object;
}

/** A session: who is using the window system, and its first process (suntools). */
export interface Session {
  user: string;
  uid: number;
  pid: number;
  /** Exit was chosen from the menu. */
  exiting: boolean;
}

/** The menu's choices, as a session offers them (the bench's words). */
export interface RootMenuChoice {
  label: string;
  /** A tool to start ('shelltool', 'mailtool' and its arguments), or 'exit'. */
  run: string;
}

export const ROOT_MENU: RootMenuChoice[] = [
  { label: 'Shell', run: 'shelltool' },
  { label: 'Mail', run: 'mailtool' },
  { label: 'Editor (ed)', run: 'shelltool ed' },
  { label: 'Leave the window system', run: 'exit' },
];

export class WindowSystem {
  readonly desk: Desktop;
  readonly console: SunTerm;
  readonly consolePort: ConsolePort;
  readonly tools = new Map<number, ToolWindow>();
  session: Session | null = null;
  /** The session's menu choices waiting for suntools to act on. */
  readonly menuPicks: string[] = [];
  readonly changed = new Emitter<void>();
  /** A tool window opened or closed. */
  readonly windowsChanged = new Emitter<void>();
  private nextWin = 0;
  private kernel: Kernel | null = null;
  readonly sessionChan = {};

  constructor(
    readonly sim: Sim,
    readonly queue: RasterQueue,
    readonly menu: RootMenuChoice[] = ROOT_MENU,
  ) {
    this.desk = new Desktop(queue, { rootMenu: () => this.rootMenu() });
    const f = consoleFont();
    const W = queue.screen.width;
    const H = queue.screen.height;
    const cw = CONSOLE_COLS * f.cellW;
    const ch = CONSOLE_ROWS * f.cellH;
    this.console = new SunTerm(queue, f, CONSOLE_ROWS, CONSOLE_COLS, { bitmap: queue.screen, x: Math.floor((W - cw) / 2), y: Math.floor((H - ch) / 2), name: 'screen' });
    this.consolePort = new ConsolePort(sim, (s) => this.console.write(s));
    // the console starts white and empty
    queue.now({ op: 0, dest: queue.screen, dx: 0, dy: 0, w: W, h: H });
  }

  /** The window system has the screen. */
  get active(): boolean {
    return !!this.session;
  }

  get screen() {
    return this.queue.screen;
  }

  private rootMenu(): MenuItem[] {
    return this.menu.map((m) => ({ label: m.label, pick: () => this.pick(m.run) }));
  }

  /** A menu choice: handed to suntools, which starts the tool (or leaves). */
  pick(run: string): void {
    if (!this.session) return;
    this.menuPicks.push(run);
    if (run === 'exit') this.session.exiting = true;
    this.kernel?.wakeup(this.sessionChan);
    this.changed.emit();
  }

  // ---- input (from the keyboard and mouse drivers) ---------------------------------------------------------------------------
  /** A character typed: to the window under the pointer, or to the console. */
  key(code: number): void {
    if (this.session) this.desk.key(code);
    else this.consolePort.type(code);
  }

  pointerTo(x: number, y: number): void {
    if (this.session) this.desk.pointerTo(x, y);
    else this.desk.pointer = { x: Math.round(x), y: Math.round(y) };
  }

  button(i: number, down: boolean): void {
    if (this.session) this.desk.button(i, down);
  }

  // ---- the screen changing hands --------------------------------------------------------------------------------------------
  /** suntools takes the screen: the console stops drawing, the pattern goes down. */
  enter(s: Session): void {
    this.session = s;
    this.console.setVisible(false);
    this.desk.composeNow();
    this.queue.version++;
    this.changed.emit();
  }

  /** The window system lets go: every window closed, the console drawn again. */
  leave(): void {
    for (const t of [...this.tools.values()]) this.closeTool(t);
    this.desk.closeAll();
    this.session = null;
    this.menuPicks.length = 0;
    this.queue.now({ op: 0, dest: this.screen, dx: 0, dy: 0, w: this.screen.width, h: this.screen.height });
    this.console.setVisible(true);
    this.queue.version++;
    this.changed.emit();
  }

  // ---- tool windows --------------------------------------------------------------------------------------------------------------
  openTool(kind: 'tty' | 'mail', o: { title: string; x: number; y: number; w?: number; h?: number; cols?: number; rows?: number }, pid: number): ToolWindow {
    const content = kind === 'tty' ? new TtyWindow(this.desk, { title: o.title, x: o.x, y: o.y, cols: o.cols ?? 80, rows: o.rows ?? 24 }) : new MailWindow(this.desk, { title: o.title, x: o.x, y: o.y, w: o.w ?? 470, h: o.h ?? 560 });
    const n = this.nextWin++;
    const t: ToolWindow = { n, name: `/dev/win${n}`, kind, content, input: content.input, pid, opens: 1, chan: {} };
    content.input.arrived.on(() => this.kernel?.wakeup(t.chan));
    this.tools.set(n, t);
    this.windowsChanged.emit();
    this.changed.emit();
    return t;
  }

  closeTool(t: ToolWindow): void {
    if (!this.tools.has(t.n)) return;
    this.tools.delete(t.n);
    const w: Win = t.content.win;
    this.desk.close(w);
    t.input.close();
    this.windowsChanged.emit();
    this.changed.emit();
  }

  /** The tool windows, front to back, with what is in them. */
  list(): ToolWindow[] {
    const order = this.desk.windows.map((w) => w.id);
    return [...this.tools.values()].sort((a, b) => order.indexOf(b.content.win.id) - order.indexOf(a.content.win.id));
  }

  /** @internal */
  bindKernel(k: Kernel): void {
    this.kernel = k;
  }
}

// ---- the kernel's side -------------------------------------------------------------------------------------------------------------

function windowOps(ws: WindowSystem, t: ToolWindow): FileOps {
  return {
    kind: 'window',
    target: t,
    *read(k, _p, _f, count) {
      for (;;) {
        if (t.input.bytes.length) {
          const s = t.input.bytes.slice(0, Math.max(1, count));
          t.input.bytes = t.input.bytes.slice(s.length);
          return s;
        }
        if (t.input.closed) return '';
        yield ksleep(t.chan, k.pri.TTIPRI, `${t.name}: waiting for typing`);
      }
    },
    *write(_k, _p, _f, data) {
      if (t.input.closed) return data.length;
      yield kcpu(40 + data.length * DRAW_INSTR_PER_CHAR);
      if (t.content instanceof TtyWindow) t.content.output(data);
      return data.length;
    },
    close() {
      t.opens--;
      if (t.opens <= 0) ws.closeTool(t);
    },
    describe: () => t.name,
  };
}

function toolOf(k: Kernel, p: Proc, fd: number): ToolWindow | number {
  const f = k.getFile(p, fd);
  if (!f) return -EBADF;
  if (f.ops.kind !== 'window') return -EINVAL;
  return f.ops.target as ToolWindow;
}

/** Put a workstation's window system into its Unix: the calls above. */
export function installWindowSystem(unix: UnixSystem, ws: WindowSystem): void {
  const k = unix.kernel;
  ws.bindKernel(k);
  if (k.syscalls.has('wincreate')) return;

  k.defineSyscall('wincreate', function* (k, p, c) {
    yield kcpu(3000);
    if (!ws.session) return -ENXIO;
    const kind = c.kind === 'mail' ? 'mail' : 'tty';
    const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);
    const t = ws.openTool(kind, { title: String(c.title ?? kind), x: num(c.x, 40), y: num(c.y, 40), w: c.w === undefined ? undefined : num(c.w, 470), h: c.h === undefined ? undefined : num(c.h, 560), cols: num(c.cols, 80), rows: num(c.rows, 24) }, p.pid);
    const fd = k.installFile(p, new OpenFile(windowOps(ws, t), { read: true, write: true }));
    if (fd < 0) ws.closeTool(t);
    return fd;
  });

  k.defineSyscall('winevent', function* (k, p, c) {
    const t = toolOf(k, p, Number(c.fd));
    if (typeof t === 'number') return t;
    const timeout = c.timeout === undefined || c.timeout === null ? null : Math.max(0, Number(c.timeout));
    const deadline = timeout === null ? Infinity : k.sim.now + timeout;
    let timer: ReturnType<Kernel['after']> | null = null;
    try {
      for (;;) {
        if (t.input.events.length) return t.input.events.shift()!;
        if (t.input.closed) return { kind: 'closed' };
        if (k.sim.now >= deadline) return null;
        if (deadline < Infinity && !timer) timer = k.after(deadline - k.sim.now, () => k.wakeup(t.chan), 'a tool’s wait for its window runs out');
        yield ksleep(t.chan, k.pri.TTIPRI, `${t.name}: waiting for the person`);
      }
    } finally {
      if (timer) k.sim.cancel(timer);
    }
  });

  k.defineSyscall('winctl', function* (k, p, c) {
    const t = toolOf(k, p, Number(c.fd));
    if (typeof t === 'number') return t;
    yield kcpu(500);
    switch (c.op) {
      case 'title':
        ws.desk.retitle(t.content.win, String(c.arg ?? ''));
        return 0;
      case 'mail': {
        if (!(t.content instanceof MailWindow)) return -EINVAL;
        const v = c.arg as Partial<MailView>;
        // drawing the lines costs the tool its time: about the characters it shows
        const chars = (v.headers ?? []).reduce((s, h) => s + h.length, 0) + (v.letter?.length ?? 0);
        yield kcpu(chars * DRAW_INSTR_PER_CHAR);
        t.content.set(v);
        return 0;
      }
      case 'close':
        ws.closeTool(t);
        return 0;
      default:
        return -EINVAL;
    }
  });

  // eslint-disable-next-line require-yield
  k.defineSyscall('notty', function* (_k, p) {
    p.tty = null;
    return 0;
  });

  k.defineSyscall('suntools', function* (k, p, c) {
    switch (c.op) {
      case 'enter': {
        if (ws.session) return -EBUSY;
        yield kcpu(20000);
        const users = unix.users;
        ws.enter({ user: users.find((u) => u.uid === p.uid)?.name ?? String(p.uid), uid: p.uid, pid: p.pid, exiting: false });
        return 0;
      }
      case 'wait': {
        // until a menu choice comes: the tool to start, or 'exit'
        for (;;) {
          if (!ws.session || ws.session.pid !== p.pid) return 'exit';
          if (ws.menuPicks.length) return ws.menuPicks.shift()!;
          yield ksleep(ws.sessionChan, k.pri.PZERO + 1, 'suntools: waiting for the menu');
        }
      }
      case 'leave':
        if (ws.session?.pid === p.pid) ws.leave();
        return 0;
      default:
        return -EINVAL;
    }
  });
}
