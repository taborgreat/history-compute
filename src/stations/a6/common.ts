/**
 * What A6's bench is made of, in numbers: the code (ASA X3.4-1963 and USAS
 * X3.4-1967, from src/codes/ascii.ts), a start-stop line at the Teletype
 * Model 33's 110 baud (1 start, 7 data bits low-order first, a parity bit,
 * 2 stop: 11 units, 10 characters a second), and a page printer's carriage.
 */
import type { AsciiParity, AsciiVersion } from '../../codes';
import type { SerialFormat } from '../../core/serial';
import { ms, type Time } from '../../core/time';

export type A6Version = 'v1' | 'v2';

export function yearOf(v: string | null): AsciiVersion {
  return v === 'v1' ? 1963 : 1967;
}

export interface AsciiConfig {
  /** The eighth bit. The Model 33 was shipped with even parity. */
  parity: AsciiParity;
  /** Line speed, units a second. */
  baud: number;
  /** 1963 only: lower case typed is sent as capitals ('fold', as on a capitals-only keyboard) or not at all ('drop'). */
  lowercase: 'fold' | 'drop';
}

export const DEFAULTS: AsciiConfig = { parity: 'even', baud: 110, lowercase: 'fold' };

export function formatFor(cfg: AsciiConfig): SerialFormat {
  return { baud: cfg.baud, dataBits: 7, parity: cfg.parity === 'none' ? 'none' : cfg.parity, stopBits: 2 };
}

/** Horizontal tab stops every 8 columns (assumed: the receiving printer's stops). */
export const TAB_EVERY = 8;
/** The auto-typist's pause between characters, on top of waiting for the line (assumed). */
export const TYPIST_GAP: Time = ms(20);

/** The flow colours of the chart: what was sent, what arrived, what failed its parity check. */
export const SENT_COLOR = '#ffc861';
export const RECEIVED_COLOR = '#6fd3ff';
export const ERROR_COLOR = '#ff5a5a';

/** Bit names as the standard writes them, b7 first. */
export const BIT_NAMES = ['b7', 'b6', 'b5', 'b4', 'b3', 'b2', 'b1'] as const;

/** Bits of a 7-bit code as the standard writes them, b7 first: 'R' → [1,0,1,0,0,1,0]. */
export function bitsB7First(code: number): number[] {
  const out: number[] = [];
  for (let i = 6; i >= 0; i--) out.push((code >> i) & 1);
  return out;
}

export type { AsciiParity, AsciiVersion };
