/**
 * A person at a Sun, as an auto-operator: steps on the sim clock, each one
 * waiting until the machine is ready for it (the console says "login:", the
 * mail tool has opened, a button is showing), then done with the real
 * keyboard and mouse: keys pressed on the keyboard part, the mouse pushed
 * across its pad until the cursor is where the hand wants it. Nothing is
 * done to the machine that a hand didn't do.
 */
import type { Sim, EventHandle } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import type { Rect } from '../../parts/glyphs/bitmap';
import type { SunWorkstation } from '../../systems/sun';
import { MailWindow, TtyWindow } from '../../systems/windows';

export type Doing = 'away' | 'idle' | 'typing' | 'pointing' | 'reading' | 'waiting' | 'walking';

export interface Step {
  /** What the person is doing, in words (for the HUD). */
  label: string;
  /** Wait until this holds (checked every 50 ms). */
  until?: () => boolean;
  /** Give up waiting after this long (default a minute). */
  within?: Time;
  /** Do it; return the time it will have finished by (or nothing: at once). */
  act?: () => Time | void;
  doing?: Doing;
}

export class Operator {
  doing: Doing = 'idle';
  /** What the person is doing now, in words. */
  task = '';
  private steps: Step[] = [];
  private timer: EventHandle | null = null;
  private waitedSince = 0;
  /** Steps given up on (waited too long). */
  readonly failed: string[] = [];

  constructor(
    readonly sim: Sim,
    readonly sun: SunWorkstation,
    readonly who: string,
  ) {}

  get busy(): boolean {
    return this.steps.length > 0 || this.timer !== null;
  }

  /** Do these, after anything already in hand. */
  run(steps: Step[]): void {
    this.steps.push(...steps);
    if (!this.timer) this.next();
  }

  stop(): void {
    this.sim.cancel(this.timer);
    this.timer = null;
    this.steps = [];
    this.sun.kbd.keyboard.releaseAll('auto');
    for (let i = 0; i < 3; i++) if (this.sun.mouse.mouse.buttons[i]) this.sun.button(i, false);
    this.doing = 'idle';
    this.task = '';
  }

  private next(): void {
    this.timer = null;
    const s = this.steps[0];
    if (!s) {
      if (this.doing !== 'away' && this.doing !== 'walking') this.doing = 'idle';
      this.task = '';
      return;
    }
    this.task = s.label;
    if (s.until && !s.until()) {
      if (!this.waitedSince) this.waitedSince = this.sim.now;
      if (this.sim.now - this.waitedSince > (s.within ?? sec(60))) {
        this.failed.push(s.label);
        this.steps.shift();
        this.waitedSince = 0;
      }
      if (s.doing === undefined || s.doing === 'waiting') this.doing = this.doing === 'away' ? 'away' : 'waiting';
      this.timer = this.sim.after(ms(50), () => this.next(), `${this.who} waits: ${s.label}`);
      return;
    }
    this.waitedSince = 0;
    this.steps.shift();
    if (s.doing) this.doing = s.doing;
    const until = s.act?.() ?? this.sim.now;
    this.timer = this.sim.after(Math.max(0, until - this.sim.now), () => this.next(), `${this.who}: ${s.label}`);
  }

  // ---- the hand on the mouse ------------------------------------------------------------------------------------------------
  /** Push the mouse to bring the cursor to a point, in a few strokes over a third of a second. Returns when it is there. */
  glide(x: number, y: number, dur: Time = ms(320)): Time {
    const from = this.sun.aim;
    const n = 6;
    for (let k = 1; k <= n; k++) {
      const f = k / n;
      this.sim.after((dur * k) / n, () => this.sun.pointTo(from.x + (x - from.x) * f, from.y + (y - from.y) * f), `${this.who} moves the mouse`);
    }
    // the last sample needs a moment on the line
    return this.sim.now + dur + ms(60);
  }

  /** Steps: point at the middle of a rectangle (found when the step comes), then click it. */
  clickOn(label: string, where: () => Rect | null, until?: () => boolean): Step[] {
    let r: Rect | null = null;
    return [
      { label, until: until ?? (() => (r = where()) !== null), doing: 'waiting' },
      {
        label,
        doing: 'pointing',
        act: () => {
          r = where();
          if (!r) return;
          return this.glide(r.x + r.w / 2, r.y + Math.min(r.h / 2, 9));
        },
      },
      { label, act: () => this.sun.click(0) + ms(120) },
    ];
  }

  // ---- what a person does at a Sun ----------------------------------------------------------------------------------------------
  /** Log in at the console; .profile starts the window system. */
  logIn(user: string): Step[] {
    const sun = this.sun;
    const already = () => sun.sessionUser === user;
    return [
      { label: `waiting for ${sun.hostname}’s console to say “login:”`, until: () => already() || (sun.mounted && !sun.ws.active && /login: *$/.test(sun.consoleText().trimEnd() + ' ')), within: sec(120) },
      { label: `typing “${user}” at the console`, doing: 'typing', act: () => (already() ? undefined : sun.login(user) + ms(200)) },
      { label: 'waiting for the windows', until: () => sun.ws.active && !!this.mailWindow() && !!this.shellWindow(), within: sec(120), doing: 'waiting' },
    ];
  }

  mailWindow(): MailWindow | null {
    for (const t of this.sun.ws.tools.values()) if (t.content instanceof MailWindow) return t.content;
    return null;
  }

  shellWindow(): TtyWindow | null {
    for (const t of this.sun.ws.tools.values()) if (t.content instanceof TtyWindow) return t.content;
    return null;
  }

  /** Write a letter in the mail tool and send it: Write, the name, Return, the text, Send. */
  writeLetter(to: string, text: () => string): Step[] {
    const mail = () => this.mailWindow();
    let typedUntil = 0;
    return [
      ...this.clickOn('pressing Write in the mail tool', () => mail()?.buttonAt('write') ?? null),
      { label: 'waiting for a new letter', until: () => mail()?.view.mode === 'write', within: sec(20) },
      {
        label: 'pointing into the letter',
        doing: 'pointing',
        act: () => {
          const r = mail()!.textAt();
          return this.glide(r.x + 120, r.y + 60);
        },
      },
      {
        label: `typing the letter to ${to}`,
        doing: 'typing',
        act: () => {
          typedUntil = this.sun.type(`${to}\r${text()}`, { cps: 6 });
          return typedUntil + ms(300);
        },
      },
      ...this.clickOn('pressing Send', () => mail()?.buttonAt('send') ?? null),
      { label: 'waiting for the mail host to take it', until: () => /^(Sent|Not sent)/.test(mail()?.view.status ?? ''), within: sec(30) },
    ];
  }

  /** Leave the window system (the menu on the background, its last item), then log out at the console (^D). */
  leave(): Step[] {
    const sun = this.sun;
    const desk = () => sun.ws.desk;
    /** A point on the background, not under any window. */
    const bare = (): { x: number; y: number } => {
      const d = desk();
      for (let y = d.height - 20; y > 20; y -= 37) for (let x = d.width - 24; x > 20; x -= 41) if (!d.windowAt(x, y)) return { x, y };
      return { x: d.width - 4, y: d.height - 4 };
    };
    return [
      {
        label: 'pointing at the background',
        doing: 'pointing',
        act: () => {
          const p = bare();
          return this.glide(p.x, p.y);
        },
      },
      { label: 'holding the right button for the menu', act: () => (sun.button(2, true), this.sim.now + ms(250)) },
      {
        label: 'choosing “Leave the window system”',
        until: () => !!desk().menu,
        within: sec(5),
        act: () => {
          const m = desk().menu!;
          const k = m.items.length - 1;
          return this.glide(m.win.rect.x + 30, m.win.rect.y + 3 + k * 18 + 9, ms(250));
        },
      },
      { label: 'letting the button go', act: () => (sun.button(2, false), this.sim.now + ms(100)) },
      { label: 'waiting for the console', until: () => !sun.ws.active, within: sec(30) },
      { label: 'logging out (^D)', doing: 'typing', act: () => sun.type('\u0004', { at: this.sim.now + ms(600) }) + ms(200) },
      { label: 'waiting for “login:”', until: () => /login: *$/.test(sun.consoleText().trimEnd() + ' '), within: sec(30) },
    ];
  }
}
