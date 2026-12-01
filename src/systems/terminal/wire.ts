/**
 * The Wire lens for a Model 33: both loops of its line and its selector
 * magnet as timing diagrams, the eleven units marked under each character
 * (S, 1–7, 8, stop) and the character itself decoded underneath, plus a byte
 * log. G3 calls it once per terminal with a prefix ('tty1 ') to show four
 * lines at once.
 */
import type { FrameUnit } from '../../core/serial';
import type { WireRecorder } from '../../core/wire';
import type { Model33 } from './model33';
import { model33Name } from './typewheel';

export interface TraceOptions {
  /** Put before each track's label ('tty2: '). */
  prefix?: string;
  /** Who is at the far end, for the labels ('the computer', 'CTSS'). */
  host?: string;
  /** Draw the selector magnet with the cams' sampling points (default true). */
  selector?: boolean;
  /** Keep a byte log (default true). */
  bytes?: boolean;
}

const MARK = '#ffb347';
const SPACE = '#50555c';
const FRAME = '#c9a2ff';

/** S, 1–7 (the ASCII bits, low-order first), P (the eighth unit: the keyboard's parity bit), stop. */
function unitLabel(u: FrameUnit): string {
  if (u.kind === 'start') return 'S';
  if (u.kind === 'stop') return 'stop';
  if (u.kind === 'parity' || u.index === 7) return 'P';
  return String(u.index + 1);
}

/** Record a Model 33's line on the Wire lens. Returns a function that stops recording. */
export function traceModel33(wire: WireRecorder, tty: Model33, o: TraceOptions = {}): () => void {
  const p = o.prefix ?? '';
  const host = o.host ?? 'the computer';
  const id = p.replace(/\W+/g, '-');
  const offs: (() => void)[] = [];
  const send = wire.track({ id: `${id}send`, label: `${p}Send loop: your keyboard and tape → ${host}`, kind: 'digital', high: 'mark (20 mA)', low: 'space', color: MARK });
  offs.push(send.bind(tty.line.toHost));
  const recv = wire.track({ id: `${id}receive`, label: `${p}Receive loop: ${host} → your printer`, kind: 'digital', high: 'mark (20 mA)', low: 'space', color: '#7ee081' });
  offs.push(recv.bind(tty.line.toTerminal));
  const sel =
    o.selector === false
      ? null
      : wire.track({ id: `${id}selector`, label: `${p}Selector magnet (· where the cams sample)`, kind: 'digital', high: 'attracted', low: 'released', color: '#6fd3ff' });
  if (sel) offs.push(sel.bind(tty.selectorInput));
  const log = o.bytes === false ? null : wire.bytes({ id: `${id}bytes`, label: `${p}Bytes on the line (tx: to ${host}, rx: to the printer)` });

  // the units as they go out: on the send loop when on LINE (on LOCAL they only go round the local loop)
  offs.push(
    tty.distributor.unit.on((u) => {
      if (tty.mode !== 'line') return;
      send.mark(u.t0, u.t1, unitLabel(u), 0, u.kind === 'data' ? (u.value ? MARK : SPACE) : FRAME);
    }),
  );
  offs.push(
    tty.sent.on((c) => {
      if (!c.toLine) return;
      send.mark(c.t, c.t + tty.port.charUs, model33Name(c.code, tty.ascii), 1);
      log?.push(c.byte & 0x7f, 'tx', c.t);
    }),
  );
  offs.push(tty.line.hostTx.unit.on((u) => recv.mark(u.t0, u.t1, unitLabel(u), 0, u.kind === 'data' ? (u.value ? MARK : SPACE) : FRAME)));
  offs.push(
    tty.line.hostTx.started.on(({ code, t }) => {
      recv.mark(t, t + tty.port.charUs, model33Name(code, tty.ascii), 1);
      log?.push(code & 0x7f, 'rx', t);
    }),
  );
  if (sel) {
    offs.push(tty.selector.sampled.on((s) => sel.mark(s.t - 900, s.t + 900, s.kind === 'stop' ? '▴' : '·', 0, s.kind === 'start' || s.kind === 'stop' ? FRAME : '#6fd3ff')));
    offs.push(
      tty.received.on((c) => {
        const what = c.action.kind === 'print' ? c.action.ch! : c.action.kind === 'none' ? `${model33Name(c.code, tty.ascii)} (nothing)` : model33Name(c.code, tty.ascii);
        sel.mark(c.start, c.start + tty.port.charUs, what, 1);
      }),
    );
  }
  return () => {
    for (const off of offs) off();
  };
}
