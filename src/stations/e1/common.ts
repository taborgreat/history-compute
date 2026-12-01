/**
 * What E1's three machines share: the model surface the view, the Code lens
 * and the missions use, how much detail the traces record, and the message as
 * numbers (the teleprinter code the Manchester group's machines used).
 */
import { decodeIta2, encodeIta2 } from '../../codes/ita2';
import type { StationModel } from '../../contracts/station';
import type { Unit } from '../../contracts/thread';
import type { Emitter } from '../../core/emitter';
import type { CpuRunner } from '../../systems/cpu/runner';
import type { Machine } from '../../systems/cpu/types';

export type E1Version = 'v1' | 'v2' | 'v3';

export function versionOf(v: string | null): E1Version {
  return v === 'v2' || v === 'v3' ? v : 'v1';
}

/**
 * How much the traces record. 'full': every instruction on the Paper sheet and
 * every digit on the Wire; 'cycles': Paper rows and Wire marks, no digits;
 * 'quiet': nothing per instruction (the machine is running far faster than
 * anyone could read). The view picks it from the clock's speed.
 */
export type Detail = 'full' | 'cycles' | 'quiet';

export interface E1Common extends StationModel {
  readonly version: E1Version;
  readonly kind: 'baby' | 'edsac' | 'ferranti';
  readonly machine: Machine;
  readonly runner: CpuRunner;
  /** Fires when something the view or the Code lens shows changed outside the clock (a load, a switch). */
  readonly changed: Emitter<void>;
  detail: Detail;
  setDetail(d: Detail): void;
}

/** The message as teleprinter codes (ITA2: the Manchester machines' code; Turing's base 32 is the same codes). */
export function messageUnits(text: string): Unit[] {
  return encodeIta2(text, { shift: 'letters' });
}

export function messageCodes(text: string): number[] {
  return messageUnits(text).map((u) => codeOf(u));
}

export function codeOf(u: Unit): number {
  if (u.bits && u.bits.length === 5) return u.bits.reduce((v, b, i) => v + (b << i), 0);
  let n = 0;
  [...u.code].forEach((c, i) => {
    if (c === '1') n |= 1 << i;
  });
  return n;
}

export function decodeCodes(codes: number[]): string {
  return decodeIta2(codes, { shift: 'letters' });
}

/** A Wire/Paper timing: the speed the clock runs at decides the detail (sim µs per wall second). */
export function detailFor(simPerWall: number): Detail {
  if (simPerWall <= 2.5e6) return 'full';
  if (simPerWall <= 3e7) return 'cycles';
  return 'quiet';
}
