/**
 * The front panel's rule, headless: toggles make a word (switch 0 the most
 * significant bit), they can sit on a machine's own register, keys spring
 * back and work only their own way, and lamps follow their bits with a
 * filament's lag (a flickering bit glows at its average).
 */
import { describe, expect, it } from 'vitest';
import { Emitter } from '../../core/emitter';
import { partSpec } from '../registry';
import { bindToggles, LampRow, MomentaryKey, ToggleRow } from './model';

describe('front panel', () => {
  it('a row of toggles makes a word, the leftmost switch the most significant bit', () => {
    const sr = new ToggleRow(12);
    sr.set(0, true);
    sr.set(11, true);
    expect(sr.value).toBe(0o4001);
    sr.setValue(0o7756);
    expect([...Array(12)].map((_, i) => (sr.isUp(i) ? 1 : 0)).join('')).toBe('111111101110');
    expect(sr.throws).toBe(2 + 10);
  });

  it('the levers can stand on a register the machine keeps itself', () => {
    let bits = 0;
    const changed = new Emitter<unknown>();
    const bank = bindToggles(
      8,
      (i) => ((bits >> (7 - i)) & 1) === 1,
      (i, up) => {
        bits = up ? bits | (1 << (7 - i)) : bits & ~(1 << (7 - i));
        changed.emit(bits);
      },
      changed,
    );
    bank.set(7, true);
    expect(bits).toBe(1);
    expect(bank.isUp(7)).toBe(true);
  });

  it('a key springs back when let go, and goes only the way it is made to', () => {
    const dep = new MomentaryKey('dep', { directions: ['up'] });
    const log: string[] = [];
    dep.pressed.on(({ dir }) => log.push(`press ${dir}`));
    dep.released.on(({ dir }) => log.push(`release ${dir}`));
    expect(dep.press('down')).toBe(false);
    expect(dep.press()).toBe(true);
    expect(dep.position).toBe('up');
    dep.release();
    expect(dep.position).toBe('rest');
    expect(log).toEqual(['press up', 'release up']);
    const exam = new MomentaryKey('examine', { directions: ['up', 'down'], label: 'EXAMINE', labelDown: 'EXAMINE NEXT' });
    expect(exam.press('down')).toBe(true);
    expect(exam.press('up')).toBe(false); // already held
  });

  it('lamps follow their bits with a filament’s lag; a bit flickering evenly glows at half', () => {
    let v = 0b101;
    const row = new LampRow(3, () => v, { kind: 'incandescent' });
    row.update(0.5);
    expect(row.brightness(0)).toBeGreaterThan(0.99);
    expect(row.brightness(1)).toBeLessThan(0.01);
    v = 0;
    row.update(0.01);
    expect(row.brightness(0)).toBeGreaterThan(0.7); // a filament doesn't go out at once
    for (let k = 0; k < 400; k++) row.update(0.001, [0b100, 0b000]);
    expect(row.brightness(0)).toBeGreaterThan(0.4);
    expect(row.brightness(0)).toBeLessThan(0.6);
    const led = new LampRow(1, () => 1, { kind: 'led' });
    led.update(0.016);
    expect(led.brightness(0)).toBeGreaterThan(0.99);
  });

  it('is a library part born at F1 and used again at J3', () => {
    const s = partSpec('front-panel')!;
    expect(s.bornAt).toBe('f1');
    expect(s.showsUpAt).toContain('j3');
  });
});
