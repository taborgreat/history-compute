/** The Alto's and the Star's keyboards (added at I4): the Alto's 61 keys, each one bit in four words; the Star's function keys. */
import { describe, expect, it } from 'vitest';
import { ALTO_KEY_BITS, altoKeyBit, keyForChar, keyIdForComputerKey, layout, letterRows } from './index';

describe('the Alto keyboard (HW79 Figure 6)', () => {
  it('has the 61 keys of the Microswitch keyboard, each on its own bit of the four keyboard words', () => {
    const l = layout('alto');
    expect(l.keys.length).toBe(61);
    const named = ALTO_KEY_BITS.flat().filter(Boolean);
    expect(named.length).toBe(61);
    const codes = l.keys.map((k) => k.code);
    expect(codes.every((c) => typeof c === 'number' && c >= 0 && c < 64)).toBe(true);
    expect(new Set(codes).size).toBe(61);
    // a few from the table: 5 is word 0 bit 0, BS word 0 bit 15, ESC word 2 bit 1, SPACE word 3 bit 9
    expect(l.keys.find((k) => k.label === '5')!.code).toBe(0);
    expect(l.keys.find((k) => k.id === 'bs')!.code).toBe(15);
    expect(l.keys.find((k) => k.id === 'esc')!.code).toBe(33);
    expect(l.keys.find((k) => k.kind === 'space')!.code).toBe(57);
    expect(altoKeyBit('blank-bottom')).toBe(61);
  });

  it('is QWERTY, with SHIFT for capitals and the signs', () => {
    const l = layout('alto');
    expect(letterRows(l)).toEqual(['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM']);
    expect(keyForChar(l, 'a')).toEqual({ key: l.keys.find((k) => k.id === 'A'), alt: false });
    expect(keyForChar(l, 'A')!.alt).toBe(true);
    expect(keyForChar(l, '!')!.key.label).toBe('1');
    expect(keyForChar(l, "'")!.key.label).toBe('"');
    expect(keyIdForComputerKey(l, 'Backspace')).toBe('bs');
    expect(keyIdForComputerKey(l, 'Enter')).toBe('cr');
  });
});

describe('the Star keyboard', () => {
  it('has the generic command keys on the left and the soft keys along the top', () => {
    const l = layout('star');
    for (const id of ['again', 'delete', 'find', 'copy', 'same', 'move', 'open', 'props', 'center', 'larger-smaller', 'undo', 'stop']) expect(l.keys.some((k) => k.id === id), id).toBe(true);
    const move = l.keys.find((k) => k.id === 'move')!;
    const q = l.keys.find((k) => k.id === 'Q')!;
    expect(move.x).toBeLessThan(q.x);
    expect(letterRows(l)).toEqual(['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM']);
  });
});
