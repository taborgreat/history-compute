import { describe, expect, it } from 'vitest';
import { combinationOf, encodeIta2, fiveUnitLookup, ITA2, MURRAY, US_TTY } from '../../codes';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import {
  bitPairedShift,
  createKeyboard,
  keyForChar,
  keyIdForComputerKey,
  layout,
  LAYOUT_IDS,
  letterRows,
  model33Layout,
  SHOLES_GLIDDEN_BANKS,
  teleprinterLayout,
} from './index';

describe('the keyboard part: one QWERTY, many machines', () => {
  it('every layout keeps the Sholes and Glidden letters in their banks', () => {
    for (const id of LAYOUT_IDS) {
      const joined = letterRows(layout(id)).join(' ');
      expect(joined, id).toMatch(/QWERTYUIOP/);
      expect(joined, id).toMatch(/ASDFGHJKL/);
    }
  });

  it('the 1874 Sholes & Glidden: 44 keys in four banks of eleven, capitals only, no 1 or 0', () => {
    const l = layout('sholes-glidden-1874');
    const chars = l.keys.filter((k) => k.kind === 'char');
    expect(chars.length).toBe(44);
    expect(SHOLES_GLIDDEN_BANKS.map((b) => b.length)).toEqual([11, 11, 11, 11]);
    expect(l.cases).toBe('capitals');
    expect(chars.some((k) => k.char === '1' || k.char === '0')).toBe(false);
    expect(chars.every((k) => !/[a-z]/.test(k.char!))).toBe(true);
    expect(letterRows(l)).toEqual(['QWERTYUIOP', 'ASDFGHJKLM', 'ZCXVBN']);
  });

  it('the 1878 Remington No. 2 has Upper Case and Lower Case keys, and the modern top row', () => {
    const l = layout('remington-2-1878');
    expect(l.keys.length).toBe(41); // 40 keys and the spacer bar
    expect(
      l.keys
        .filter((k) => k.kind === 'shift')
        .map((k) => k.shift)
        .sort(),
    ).toEqual(['lower', 'upper']);
    expect(keyForChar(l, 'a')?.key.id).toBe('A');
    expect(keyForChar(l, 'A')?.alt).toBe(true);
    expect(keyForChar(l, '.')?.alt).toBe(true); // the period is an upper-case sign on the No. 2
  });

  it('the teleprinter keys carry the combinations of the code in use, and its legends', () => {
    for (const code of [ITA2, US_TTY]) {
      const l = teleprinterLayout(code);
      for (const k of l.keys.filter((x) => x.kind === 'char')) {
        expect(fiveUnitLookup(code, k.char!)?.combination, k.id).toBe(k.code);
        expect(k.alt ?? null).toBe(code.figures[k.code!]);
      }
      expect(l.keys.find((k) => k.id === 'figs')!.code).toBe(0x1b);
      expect(l.keys.find((k) => k.id === 'ltrs')!.code).toBe(0x1f);
      expect(l.keys.find((k) => k.id === 'cr')!.code).toBe(0x08);
      expect(l.keys.find((k) => k.id === 'lf')!.code).toBe(0x02);
      expect(l.keys.find((k) => k.id === 'space')!.code).toBe(0x04);
    }
    const ita = teleprinterLayout(ITA2);
    expect(ita.keys.find((k) => k.id === 'J')!.sub).toBe('BELL');
    expect(ita.keys.find((k) => k.id === 'D')!.sub).toBe('WRU');
    expect(teleprinterLayout(US_TTY).keys.find((k) => k.id === 'S')!.sub).toBe('BELL');
    const m = teleprinterLayout(MURRAY);
    expect(m.keys.find((k) => k.id === 'ltrs')!.label).toBe('LTR SP');
    expect(m.keys.find((k) => k.id === 'figs')!.code).toBe(MURRAY.figs);
  });

  it('has a key for every combination ITA2 sends', () => {
    const l = teleprinterLayout(ITA2);
    const codes = new Set(l.keys.map((k) => k.code));
    for (const u of encodeIta2('THE QUICK BROWN FOX 1234567890 ?:(),.\r\n')) expect(codes.has(combinationOf(u))).toBe(true);
  });

  it('the Model 33 shifts by the bit-paired rule', () => {
    expect(bitPairedShift('1')).toBe('!');
    expect(bitPairedShift('K')).toBe('[');
    expect(bitPairedShift('P')).toBe('@');
    expect(bitPairedShift(';')).toBe('+');
    // the four keys whose shifted character is above them in the table: , - . / → < = > ?
    expect([',', '-', '.', '/'].map(bitPairedShift)).toEqual(['<', '=', '>', '?']);
    const l = layout('model-33');
    for (const [ch, key] of [['<', ','], ['=', '-'], ['>', '.'], ['?', '/']] as const) {
      const hit = keyForChar(l, ch);
      expect(hit?.key.char).toBe(key);
      expect(hit?.alt).toBe(true);
    }
    expect(l.keys.find((k) => k.id === 'O')!.alt).toBe('_');
    expect(l.keys.find((k) => k.id === 'cr')!.code).toBe(0x0d);
  });

  it('the Model 33 keyboard as on a 1963 set: ALT MODE, ↑ and ←, the control legends, REPT and BREAK after RUB OUT', () => {
    const l = layout('model-33');
    expect(l).toBe(model33Layout(1963));
    const key = (id: string) => l.keys.find((k) => k.id === id)!;
    expect(key('esc').label).toBe('ALT MODE');
    expect(key('esc').code).toBe(0x7d); // 7/13 on most 1963 sets
    expect([key('N').sub, key('O').sub]).toEqual(['↑', '←']);
    expect([key('N').alt, key('O').alt]).toEqual(['^', '_']); // the code's characters: SHIFT N sends 5/14, SHIFT O 5/15
    const legends = Object.fromEntries(l.keys.filter((k) => k.control).map((k) => [k.id, `${k.control!.crossed ? 'crossed ' : ''}${k.control!.label}`]));
    expect(legends).toEqual({ Q: 'X-ON', E: 'WRU', R: 'TAPE', T: 'crossed TAPE', S: 'X-OFF', D: 'EOT', F: 'RU', G: 'BELL' });
    const [rub, rept, brk] = [key('rubout'), key('rept'), key('break')];
    expect([rept.fn, brk.fn]).toEqual(['repeat', 'break']);
    expect([rept.row, brk.row]).toEqual([2, 2]); // the A row
    expect(rept.x - rub.x).toBeCloseTo(1.45);
    expect(brk.x - rub.x).toBeCloseTo(2.5);
    expect(rept.code).toBeUndefined(); // they send no code of their own
    // a set built for the 1967 code
    const l67 = model33Layout(1967);
    expect(l67.keys.find((k) => k.id === 'esc')!.label).toBe('ESC');
    expect(l67.keys.find((k) => k.id === 'N')!.sub).toBe('^');
    expect(l67.keys.find((k) => k.id === 'O')!.sub).toBe('_');
    expect(letterRows(l67)).toEqual(letterRows(l));
  });

  it('keys go down and come up on the sim clock, and the machine can refuse one', () => {
    const sim = new Sim();
    const kb = createKeyboard(sim, layout('sholes-glidden-1874'));
    const seen: string[] = [];
    kb.pressed.on((e) => seen.push(`${e.key.id}+`));
    kb.released.on((e) => seen.push(`${e.key.id}-`));
    expect(kb.press('Q', true)).toBe(true);
    expect(kb.press('Q', true)).toBe(false); // already down
    sim.runFor(ms(20));
    expect(kb.travel('Q')).toBeCloseTo(1);
    kb.press('Q', false);
    kb.tap('W', ms(50));
    sim.runToIdle();
    expect(seen).toEqual(['Q+', 'Q-', 'W+', 'W-']);
    expect(kb.strokes).toBe(2);
    let why = '';
    kb.refused.on((e) => (why = e.reason));
    kb.lock = () => 'locked';
    expect(kb.press('E', true)).toBe(false);
    expect(why).toBe('locked');
  });

  it('computer keys find the key in the same place', () => {
    const sg = layout('sholes-glidden-1874');
    expect(keyIdForComputerKey(sg, 'q')).toBe('Q');
    expect(keyIdForComputerKey(sg, ' ')).toBe('space');
    expect(keyIdForComputerKey(sg, '1')).toBeNull(); // no 1 on the S&G (the station types I)
    const tp = teleprinterLayout(US_TTY);
    expect(keyIdForComputerKey(tp, 'Enter')).toBe('cr');
    expect(keyIdForComputerKey(tp, '1')).toBe('Q'); // 1 is the figure on the Q key
  });
});
