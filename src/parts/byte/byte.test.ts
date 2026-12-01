/**
 * The byte's rule, headless: bytes with their own addresses, a word as several
 * of them in a row (big-endian on the 360, little-endian on the 8080), and the
 * character each stands for.
 */
import { describe, expect, it } from 'vitest';
import { ebcdicChar } from '../../codes/ebcdic';
import { WordMemory } from '../../systems/cpu/memory';
import { partSpec } from '../registry';
import { asciiChar, byteBits, bytesAt, cellAt, hex2, hexAddress, wordAt } from './model';

function store(at: number, bytes: number[]): WordMemory {
  const m = new WordMemory('memory', 4096, 8);
  bytes.forEach((v, i) => m.write(at + i, v));
  return m;
}

describe('the byte', () => {
  it('each byte has its own address, eight bits, a value and a character', () => {
    const m = store(0x100, [0x48, 0x49, 0x0d, 0x00]);
    expect(bytesAt(m, 0x100, 4)).toEqual([0x48, 0x49, 0x0d, 0x00]);
    expect(cellAt(m, 0x101)).toEqual({ address: 0x101, value: 0x49, bits: '01001001', char: 'I' });
    expect(cellAt(m, 0x102).char).toBe('·'); // CR prints nothing
    expect(byteBits(5)).toBe('00000101');
    expect(hex2(0x3c)).toBe('3C');
    expect(hexAddress(0x2f8, 6)).toBe('0002F8');
    expect(asciiChar(0x41)).toBe('A');
    expect(asciiChar(0x20)).toBe('·');
  });

  it('a word is bytes in a row: the 360’s fullword most significant first on a boundary of four, the 8080’s low byte first', () => {
    const m = store(0x2f8, [0x61, 0x5c, 0xc4, 0xc5]);
    const w = wordAt(m, 0x2fa, { size: 4, endian: 'big', align: true, charOf: ebcdicChar });
    expect(w.address).toBe(0x2f8);
    expect(w.bytes.map((b) => b.address)).toEqual([0x2f8, 0x2f9, 0x2fa, 0x2fb]);
    expect(w.value).toBe(0x615cc4c5);
    expect(w.bytes.map((b) => b.char).join('')).toBe('/*DE');
    const d = wordAt(store(0x10, [0x34, 0x12]), 0x10, { size: 2, endian: 'little' });
    expect(d.value).toBe(0x1234);
  });

  it('is the carried part born at F4, shown again at J1', () => {
    const s = partSpec('byte')!;
    expect(s.bornAt).toBe('f4');
    expect(s.showsUpAt).toContain('j1');
    expect(s.carried).toBe(true);
  });
});
