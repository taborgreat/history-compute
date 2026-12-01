/**
 * Putting words in by hand: a row of switches set bit by bit, deposited into
 * the store (the front-panel way: F1's minicomputer, J3's Altair). The Baby's
 * own way (a "typewriter" of 32 buttons writing straight onto a line of the
 * tube) is in machines/baby.ts, since it worked differently.
 *
 *   const sw = new SwitchRegister(12);
 *   sw.toggle(3); sw.toggle(7);            // set bits by hand
 *   sw.deposit(store, 0o200, 'switches');  // into the store, announced as a change by the switches
 */
import { Emitter } from '../../core/emitter';
import { bit, mask, withBit } from './bits';
import type { WordMemory } from './memory';

export class SwitchRegister {
  value = 0;
  readonly changed = new Emitter<number>();

  constructor(readonly bits: number) {}

  isUp(k: number): boolean {
    return bit(this.value, k) === 1;
  }

  set(k: number, on: boolean): void {
    const v = withBit(this.value, k, on, this.bits);
    if (v === this.value) return;
    this.value = v;
    this.changed.emit(v);
  }

  toggle(k: number): void {
    this.set(k, !this.isUp(k));
  }

  setValue(v: number): void {
    const m = mask(v, this.bits);
    if (m === this.value) return;
    this.value = m;
    this.changed.emit(m);
  }

  /** Copy the switches into a store word. */
  deposit(mem: WordMemory, addr: number, by = 'switches'): void {
    mem.write(addr, this.value, by);
  }
}
