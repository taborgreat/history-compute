/**
 * Tapes carried between Benches. A tape torn off a Model 33's punch at A7 is
 * an ordinary eight-hole ASCII tape (the shared paper-tape part, ECMA-10:
 * channels 1–7 the code, channel 8 the parity bit); put on the rack, it can be
 * taken down at F1 or G5 and read in through their own reader.
 *
 *   tapeRack.put(tty.tearOffTape()!, 'a7');        // A7: keep the tape
 *   const t = tapeRack.take(tapeRack.list()[0].id);  // F1: load it
 *   tty.loadReader(t!); tty.setReaderLever('start');
 *
 * The rack lives in the browser's storage (like the message thread), so a
 * tape survives going from one Bench to another and reloading the page. In
 * tests it is in memory.
 */
import { withAsciiParity } from '../../codes/ascii';
import { Emitter } from '../../core/emitter';
import { PaperTape, type TapeChannels } from '../../parts/paper-tape';

export interface StoredTape {
  id: string;
  label: string;
  channels: TapeChannels;
  /** Each row's holes, bit 0 = channel 1. */
  rows: number[];
  /** The station it was punched at ('a7'). */
  from: string;
  /** Wall-clock ms, for ordering. */
  savedAt: number;
}

const KEY = 'bench.tapes.v1';
const MAX = 40;

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export class TapeRack {
  readonly changed = new Emitter<void>();
  private tapes: StoredTape[];

  constructor(private readonly store: Storage | null = storage()) {
    this.tapes = this.load();
  }

  /** The tapes on the rack, newest first. */
  list(): StoredTape[] {
    return [...this.tapes].sort((a, b) => b.savedAt - a.savedAt);
  }

  /** Put a tape on the rack. */
  put(tape: PaperTape, from: string, label = tape.label): StoredTape {
    const t: StoredTape = { id: Math.random().toString(36).slice(2, 10), label: label || 'a tape', channels: tape.channels, rows: [...tape.rows], from, savedAt: Date.now() };
    this.tapes.push(t);
    if (this.tapes.length > MAX) this.tapes.splice(0, this.tapes.length - MAX);
    this.save();
    this.changed.emit();
    return t;
  }

  /** A copy of a stored tape as a fresh strip, ready for a reader (the rack keeps its own). */
  take(id: string): PaperTape | null {
    const t = this.tapes.find((x) => x.id === id);
    return t ? tapeFromRows(t.rows, t.channels, t.label) : null;
  }

  remove(id: string): void {
    this.tapes = this.tapes.filter((x) => x.id !== id);
    this.save();
    this.changed.emit();
  }

  private load(): StoredTape[] {
    try {
      const raw = this.store?.getItem(KEY);
      const v = raw ? (JSON.parse(raw) as StoredTape[]) : [];
      return Array.isArray(v) ? v.filter((t) => Array.isArray(t.rows) && (t.channels === 5 || t.channels === 8)) : [];
    } catch {
      return [];
    }
  }

  private save(): void {
    try {
      this.store?.setItem(KEY, JSON.stringify(this.tapes));
    } catch {
      /* storage full or blocked: the rack still works for this session */
    }
  }
}

/** The one rack the Benches share. */
export const tapeRack = new TapeRack();

/** A strip of tape with these rows. */
export function tapeFromRows(rows: readonly number[], channels: TapeChannels = 8, label = ''): PaperTape {
  const t = new PaperTape(channels, label);
  rows.forEach((r) => t.append(r));
  return t;
}

/**
 * What an ASR punches for a text typed on LOCAL: blank leader, each character
 * with even parity in channel 8 (a new line as CR LF), blank trailer. For
 * tests and for Benches that need a ready-made tape.
 */
export function asciiTape(text: string, opts: { leader?: number; trailer?: number; parity?: 'even' | 'mark'; label?: string } = {}): PaperTape {
  const t = new PaperTape(8, opts.label ?? '');
  t.blank(opts.leader ?? 10);
  for (const ch of text.replace(/\r?\n/g, '\r\n').toUpperCase()) {
    const c = ch.charCodeAt(0);
    if (c > 0x7f) continue;
    t.append(opts.parity === 'mark' ? c | 0x80 : withAsciiParity(c, 'even'));
  }
  t.blank(opts.trailer ?? 10);
  return t;
}
