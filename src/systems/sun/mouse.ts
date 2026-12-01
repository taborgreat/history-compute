/**
 * The Sun's mouse on its serial line, and the kernel's side of it.
 *
 * "Each mouse sample in the byte stream consists of three bytes: the first
 * byte gives the button state with value 0x87|~but … a 0 (zero) bit means
 * that a button is pressed … if the left button is down the value of this
 * sample is 0x83, while if the right button is down the byte is 0x86. The
 * next two bytes … x and y delta's … as signed bytes. The mouse uses a
 * lower-left coordinate system … The beginning of a sample is identifiable
 * because the delta's are constrained to not have values in the range
 * 0x80-0x87." (mouse(4S), SunOS 1.1–3.2.) The bench sends a sample whenever
 * the mouse has moved or a button has changed and the line is free, at
 * 1200 baud (a speed from later Sun documents: three bytes take 25 ms).
 *
 * The window driver adds each sample's deltas to the cursor (y turned
 * downward for the screen) and passes the buttons on (SunView's mouse
 * acceleration is not modelled: one count, one dot).
 */
import { Emitter } from '../../core/emitter';
import { serialLink, type SerialFormat } from '../../core/serial';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { createMouse, type Mouse } from '../../parts/mouse';
import { MOUSE_SUN_OPTICAL } from '../../parts/mouse/optical';

export const SUN_MOUSE_LINE: SerialFormat = { baud: 1200, dataBits: 8, parity: 'none', stopBits: 1 };

/** Button bits in the first byte: left 4, middle 2, right 1 (a 0 bit means pressed). */
export const MOUSE_BUTTON_BITS = [4, 2, 1] as const;

/** The first byte of a sample for these buttons. */
export const syncByte = (buttons: boolean[]) => 0x80 | (~MOUSE_BUTTON_BITS.reduce((m, b, i) => (buttons[i] ? m | b : m), 0) & 7);

export interface MouseSample {
  /** The three bytes as sent. */
  bytes: [number, number, number];
  buttons: boolean[];
  dx: number;
  dy: number;
  t: Time;
}

/** A delta as the mouse can send it: a signed byte that is not 0x80–0x87 (−128…−121). */
const clampDelta = (d: number) => Math.max(-120, Math.min(127, Math.round(d)));

export class SunMouse {
  readonly mouse: Mouse;
  readonly link: ReturnType<typeof serialLink>;
  /** Samples sent by the mouse, and taken apart by the workstation. */
  readonly sent = new Emitter<MouseSample>();
  readonly received = new Emitter<MouseSample>();
  private last: { x: number; y: number; buttons: boolean[] };
  private rxBytes: number[] = [];
  private readonly offs: (() => void)[] = [];

  constructor(
    readonly sim: Sim,
    at: [number, number],
  ) {
    this.mouse = createMouse(sim, MOUSE_SUN_OPTICAL, at);
    this.link = serialLink(sim, SUN_MOUSE_LINE, 'mouse to the workstation');
    const r = this.mouse.read();
    this.last = { x: r.x, y: r.y, buttons: [...this.mouse.buttons] };
    this.offs.push(
      this.mouse.changed.on(() => this.maybeSend()),
      this.link.tx.sent.on(() => {
        if (this.link.tx.idle) this.maybeSend();
      }),
      this.link.rx.received.on((c) => this.take(c.code & 0xff, c.t)),
    );
  }

  /** The mouse's own controller: a sample of what changed, when the line is free. */
  private maybeSend(): void {
    if (!this.link.tx.idle) return;
    const r = this.mouse.read();
    const buttons = [...this.mouse.buttons];
    const dx = clampDelta(r.x - this.last.x);
    // the mouse counts y up (away from you); so does the sample
    const dy = clampDelta(r.y - this.last.y);
    const changed = dx !== 0 || dy !== 0 || buttons.some((b, i) => b !== this.last.buttons[i]);
    if (!changed) return;
    this.last = { x: this.last.x + dx, y: this.last.y + dy, buttons };
    const bytes: [number, number, number] = [syncByte(buttons), dx & 0xff, dy & 0xff];
    for (const b of bytes) this.link.tx.send(b);
    this.sent.emit({ bytes, buttons, dx, dy, t: this.sim.now });
  }

  /** The workstation's driver: three bytes make a sample (a byte 0x80–0x87 starts one). */
  private take(b: number, t: Time): void {
    if (b >= 0x80 && b <= 0x87) this.rxBytes = [b];
    else if (this.rxBytes.length) this.rxBytes.push(b);
    if (this.rxBytes.length < 3) return;
    const [s, x, y] = this.rxBytes;
    this.rxBytes = [];
    const signed = (v: number) => (v & 0x80 ? v - 256 : v);
    const buttons = MOUSE_BUTTON_BITS.map((bit) => (s & bit) === 0);
    this.received.emit({ bytes: [s, x, y], buttons, dx: signed(x), dy: signed(y), t });
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.mouse.dispose();
    this.sent.clear();
    this.received.clear();
  }
}
