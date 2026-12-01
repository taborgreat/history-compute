/**
 * The Wire lens for a glass terminal: both directions of its line as timing
 * diagrams, each unit marked (S, 1–8, stop), each character decoded under it,
 * and under that what the terminal made of it: the escape sequence and what
 * it did (CUP: cursor to line 5, column 10). A byte log with the controls
 * made visible beside them.
 */
import { unitTime, type FrameUnit } from '../../../core/serial';
import type { WireRecorder } from '../../../core/wire';
import { byteName, seqText, type GlassTerminal } from './terminal';

export interface GlassTraceOptions {
  /** Put before each track's label ('your VT100: '). */
  prefix?: string;
  /** Who is at the far end ('the host'). */
  host?: string;
  /** Keep a byte log (default true). */
  bytes?: boolean;
  /** Mark what the terminal did with each sequence (default true). */
  sequences?: boolean;
}

const OUT = '#ffb347';
const IN = '#7ee081';
const SPACE = '#50555c';
const FRAME = '#c9a2ff';

function unitLabel(u: FrameUnit): string {
  if (u.kind === 'start') return 'S';
  if (u.kind === 'stop') return 'stop';
  if (u.kind === 'parity') return 'P';
  return String(u.index + 1);
}

/** Record a glass terminal's line on the Wire lens. Returns a function that stops recording. */
export function traceGlass(wire: WireRecorder, term: GlassTerminal, o: GlassTraceOptions = {}): () => void {
  const p = o.prefix ?? '';
  const host = o.host ?? 'the host';
  const id = p.replace(/\W+/g, '-');
  const offs: (() => void)[] = [];
  const u = unitTime(term.line.format);
  const baud = `${term.baud} baud`;
  const keys = wire.track({ id: `${id}keys`, label: `${p}Keyboard → ${host} (${baud})`, kind: 'digital', high: 'mark', low: 'space', color: OUT });
  offs.push(keys.bind(term.line.toHost));
  const screen = wire.track({ id: `${id}screen`, label: `${p}${host} → screen (${baud})`, kind: 'digital', high: 'mark', low: 'space', color: IN });
  offs.push(screen.bind(term.line.toTerminal));
  const log = o.bytes === false ? null : wire.bytes({ id: `${id}bytes`, label: `${p}Bytes (tx: keys to ${host}; rx: ${host} to the screen)` });

  offs.push(term.uartTx.unit.on((x) => keys.mark(x.t0, x.t1, unitLabel(x), 0, x.kind === 'data' ? (x.value ? OUT : SPACE) : FRAME)));
  offs.push(
    term.sentByte.on((s) => {
      keys.mark(s.t, s.t + term.port.charUs, s.from === 'key' ? byteName(s.byte) : `${byteName(s.byte)} (${s.label})`, 1);
      log?.push(s.byte, 'tx', s.t);
    }),
  );
  offs.push(term.line.hostTx.unit.on((x) => screen.mark(x.t0, x.t1, unitLabel(x), 0, x.kind === 'data' ? (x.value ? IN : SPACE) : FRAME)));
  offs.push(
    term.line.hostTx.started.on(({ code, t }) => {
      screen.mark(t, t + term.port.charUs, byteName(code), 1);
      log?.push(code & 0x7f, 'rx', t);
    }),
  );
  if (o.sequences !== false) {
    offs.push(
      term.acted.on((a) => {
        if (a.kind === 'print') return;
        // from the first byte's start unit to just after the last one's stop unit was sampled
        const t1 = a.t + u * 0.5;
        const t0 = Math.max(0, t1 - a.bytes.length * term.port.charUs);
        screen.mark(t0, t1, a.bytes.length > 1 ? `${a.name}: ${seqText(a.bytes)}` : a.name, 2, a.kind === 'lost' ? '#ff5a5a' : undefined);
      }),
    );
  }
  return () => {
    for (const off of offs) off();
  };
}
