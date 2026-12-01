/**
 * The clay envelope: a skin of clay wrapped around what it keeps, and sealed.
 *
 *  'bulla'  a hollow clay ball around tokens (from about 3500 BCE). Nothing
 *           inside can be seen, changed or counted without breaking it.
 *  'case'   a clay case around a letter or contract tablet (from the third
 *           millennium; common in the Old Assyrian and Old Babylonian periods),
 *           with the address and the sender's seal on the outside.
 *
 * Marks pressed on the outside before it is closed say what is inside: each
 * token pressed into the wet surface, then put in. Breaking it is the only way
 * to check them against the contents. Headless.
 */
import type { TokenKind } from '../tokens/model';
import { tally } from '../tokens/model';
import type { ClayTablet } from '../tablet/model';
import { Emitter } from '../../../core/emitter';
import type { Sim } from '../../../core/sim';
import type { Time } from '../../../core/time';

export type EnvelopeKind = 'bulla' | 'case';

export interface OutsideMark {
  /** A token pressed into the surface ('sheep'), or 'seal' for a rolled seal, or 'address'. */
  kind: TokenKind | 'seal' | 'address';
  at: Time;
  /** For seals: whose. For the address: its words. */
  text?: string;
}

export interface EnvelopeOptions {
  name?: string;
  kind?: EnvelopeKind;
  /** Diameter of a bulla, or the case's margin around a tablet, m. */
  size?: number;
}

export class ClayEnvelope {
  readonly name: string;
  readonly kind: EnvelopeKind;
  readonly size: number;
  /** Tokens inside (a bulla). */
  readonly tokens: TokenKind[] = [];
  /** The tablet inside (a case). */
  tablet: ClayTablet | null = null;
  /** Marks on the outside, in the order they were made. */
  readonly outside: OutsideMark[] = [];
  closedAt: Time | null = null;
  brokenAt: Time | null = null;
  brokenBy = '';
  readonly changed = new Emitter<void>();

  constructor(
    private readonly sim: Sim,
    o: EnvelopeOptions = {},
  ) {
    this.kind = o.kind ?? 'bulla';
    this.name = o.name ?? (this.kind === 'bulla' ? 'clay envelope' : 'clay case');
    this.size = o.size ?? (this.kind === 'bulla' ? 0.065 : 0.008);
  }

  get closed(): boolean {
    return this.closedAt !== null;
  }

  get broken(): boolean {
    return this.brokenAt !== null;
  }

  /** Whether it is closed and still whole. */
  get sealed(): boolean {
    return this.closed && !this.broken;
  }

  /** Press a token into the wet outside (before it goes in). */
  impress(kind: TokenKind): boolean {
    if (this.closed) return false;
    this.outside.push({ kind, at: this.sim.now });
    this.changed.emit();
    return true;
  }

  /** Put a token inside (a bulla). */
  enclose(kind: TokenKind): boolean {
    if (this.closed || this.kind !== 'bulla') return false;
    this.tokens.push(kind);
    this.changed.emit();
    return true;
  }

  /** Wrap the case around a tablet. */
  wrap(tablet: ClayTablet): boolean {
    if (this.closed || this.kind !== 'case' || this.tablet) return false;
    this.tablet = tablet;
    this.changed.emit();
    return true;
  }

  /** Write the address on the case (before closing). */
  address(text: string): void {
    if (this.closed) return;
    this.outside.push({ kind: 'address', at: this.sim.now, text });
    this.changed.emit();
  }

  /** Close it and roll a seal over the clay. */
  close(sealOf: string): boolean {
    if (this.closed) return false;
    this.outside.push({ kind: 'seal', at: this.sim.now, text: sealOf });
    this.closedAt = this.sim.now;
    this.changed.emit();
    return true;
  }

  /** Break it open. What is inside can now be counted or read. */
  break(by: string): boolean {
    if (!this.closed || this.broken) return false;
    this.brokenAt = this.sim.now;
    this.brokenBy = by;
    this.changed.emit();
    return true;
  }

  /** Tokens pressed on the outside, in order. */
  get outsideTokens(): TokenKind[] {
    return this.outside.filter((m): m is OutsideMark & { kind: TokenKind } => m.kind !== 'seal' && m.kind !== 'address').map((m) => m.kind);
  }

  /** The outside says the same as the inside: the same tokens, as many of each. */
  outsideMatchesInside(): boolean {
    const a = tally(this.outsideTokens);
    const b = tally(this.tokens);
    if (a.length !== b.length) return false;
    return a.every((x) => b.some((y) => y.kind === x.kind && y.n === x.n));
  }

  state(): Record<string, string | number | boolean> {
    const t = tally(this.tokens);
    const o = tally(this.outsideTokens);
    return {
      envelope: this.broken ? `broken open by ${this.brokenBy}` : this.closed ? 'sealed' : 'open',
      inside: this.kind === 'bulla' ? t.map((x) => `${x.n} ${x.kind}`).join(', ') || 'nothing' : this.tablet ? 'a tablet' : 'nothing',
      outside: o.length ? o.map((x) => `${x.n} ${x.kind} pressed`).join(', ') : this.outside.some((m) => m.kind === 'address') ? 'address and seal' : this.closed ? 'a seal only' : 'smooth clay',
      'outside matches inside': this.kind === 'bulla' ? (o.length ? this.outsideMatchesInside() : 'no marks to compare') : 'n/a',
    };
  }

  dispose(): void {
    this.changed.clear();
  }
}
