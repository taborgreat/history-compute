/**
 * The IBM keypunches' keyboards in the keyboard part's registry (K-7): the 026
 * Printing Card Punch's combination keyboard (A24-0520-3, Figure 28) and the
 * 029's 64-character keyboard (A24-3332-3, Figures 28 and 29). Every legend
 * comes from the card code by the holes the manual says the key punches.
 */
import { describe, expect, it } from 'vitest';
import { punchesFor, type CardCodeSet } from '../../codes/card';
import { Sim } from '../../core/sim';
import {
  createKeyboard,
  keyForChar,
  keypunchLayout,
  KEYPUNCH_KEYS,
  KEYPUNCH_LAYOUTS,
  KEYPUNCH_SWITCHES,
  keytopCode,
  layout,
  layoutIds,
  letterRows,
  PROGRAM_CARD_CODES,
  type KeyboardLayout,
} from './index';
import { IBM_026_LOOK, IBM_029_LOOK } from './keypunch-view';
import { keyboardLook } from './view';

const key = (l: KeyboardLayout, id: string) => l.keys.find((k) => k.id === id)!;
const sorted = (p: readonly number[] | null | undefined) => (p ? [...p].sort((a, b) => a - b) : null);

describe('the IBM 026 Printing Card Punch’s combination keyboard (1949)', () => {
  it('is registered, QWERTY in its letters, every key of the manual’s chart (1–45) and the space bar', () => {
    for (const id of KEYPUNCH_LAYOUTS) expect(layoutIds()).toContain(id);
    const l = layout('ibm-026');
    expect(l.year).toBe('1949');
    expect(l.shape).toBe('round');
    expect(l.keys).toHaveLength(46);
    expect(KEYPUNCH_KEYS['026'].map((k) => k.n).sort((a, b) => a - b)).toEqual(Array.from({ length: 45 }, (_, i) => i + 1));
    expect(letterRows(l)).toEqual(['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM']);
    // the back row, left to right: MULT PCH, the four special keys, DUP, the dash-skip, 0 /, CORR, REL, ALT PROG
    const back = l.keys.filter((k) => k.row === 0).sort((a, b) => a.x - b.x);
    expect(back.map((k) => k.id)).toEqual(['mult-pch', 'k40', 'k41', 'k42', 'k43', 'dup', 'dash-skip', 'k20', 'corr', 'rel', 'alt-prog']);
    // NUM at the left of the bottom row, ALPH at the right; FEED, SKIP, REG at the right of theirs
    expect(key(l, 'num')).toMatchObject({ kind: 'shift', shift: 'figs', label: 'NUM', row: 3 });
    expect(key(l, 'alph')).toMatchObject({ kind: 'shift', shift: 'ltrs', label: 'ALPH', row: 3 });
    expect(['feed', 'skip', 'reg', 'rel', 'dup', 'aux-dup', 'alt-prog', 'mult-pch'].map((id) => key(l, id).kind)).toEqual(
      Array(8).fill('function'),
    );
    // the green correction key
    expect(key(l, 'corr').colors?.top).toMatch(/^#/);
  });

  it('the numeric shift: the right hand’s letter keys carry the figures, 1 2 3 on U I O, 4 5 6 on J K L, 7 8 9 on M and the two keys beside it, 0 on the /', () => {
    const l = layout('ibm-026');
    expect(['U', 'I', 'O', 'J', 'K', 'L', 'M', 'k28', 'k29', 'k20'].map((id) => key(l, id).alt ?? key(l, id).char)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '0',
    ]);
    expect(keyForChar(l, '4')).toEqual({ key: key(l, 'J'), alt: true });
    expect(keyForChar(l, 'J')).toEqual({ key: key(l, 'J'), alt: false });
    // keys 1–18 have no numeric shift (the machine locks)
    expect(['Q', 'W', 'A', 'Z', 'N'].map((id) => key(l, id).alt)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    // the figure is the small legend above the letter
    expect(key(l, 'U')).toMatchObject({ label: 'U', sub: '1' });
    // 8 and 9 punch in either shift
    expect(keyForChar(l, '8')).toEqual({ key: key(l, 'k28'), alt: false });
  });

  it('the special keys from the card code: IBM’s chart (commercial) and the FORTRAN keytops on the same holes', () => {
    const com = layout('ibm-026');
    const fort = layout('ibm-026-fortran');
    const two = (l: KeyboardLayout, id: string) => `${key(l, id).sub} ${key(l, id).label}`;
    expect(['k40', 'k41', 'k42', 'k43', 'P'].map((id) => two(com, id))).toEqual(['# @', ', %', '$ *', '. ¤', '& P']);
    expect(['k40', 'k41', 'k42', 'k43', 'P'].map((id) => two(fort, id))).toEqual(["= '", ', (', '$ *', '. )', '+ P']);
    expect(key(com, 'dash-skip')).toMatchObject({ label: 'SKIP', sub: '-', char: '-', fn: 'dash-skip' });
  });

  it('every key punches, in each shift, the holes the manual gives: the legends and the card code agree', () => {
    for (const [model, sets] of [
      ['026', ['026-commercial', '026-fortran']],
      ['029', ['029']],
    ] as const) {
      for (const set of sets as readonly CardCodeSet[]) {
        const l = keypunchLayout(model, set);
        for (const k of KEYPUNCH_KEYS[model]) {
          const d = key(l, k.id);
          if (d.char && d.kind === 'char')
            expect(sorted(punchesFor(d.char, set)), `${model} ${set} ${k.id} ${d.char}`).toEqual(sorted(k.alpha ?? k.numeric));
          if (d.alt) expect(sorted(punchesFor(d.alt, set)), `${model} ${set} ${k.id} alt ${d.alt}`).toEqual(sorted(k.numeric));
        }
      }
    }
  });

  it('works as a keyboard: the keys go down and come back, NUM held for a figure', () => {
    const sim = new Sim();
    const kb = createKeyboard(sim, layout('ibm-026-fortran'));
    kb.press('num', true);
    kb.tap('J');
    expect(kb.last?.shifts).toEqual(['figs']);
    sim.runFor(30_000);
    expect(kb.travel('J')).toBeGreaterThan(0.9);
    sim.runToIdle();
    kb.press('num', false);
    sim.runFor(50_000); // the key comes back up in its travel time
    expect(kb.travel('J')).toBe(0);
    expect(kb.strokes).toBe(2);
  });
});

describe('the IBM 029 Card Punch’s 64-character keyboard (1964)', () => {
  it('every key of Figure 28: ERROR RESET and LEFT ZERO two rows high at the ends, MC blank, PROG ONE and PROG TWO', () => {
    const l = layout('ibm-029');
    expect(l.year).toBe('1964');
    expect(l.shape).toBe('square');
    expect(KEYPUNCH_KEYS['029'].map((k) => k.n).sort((a, b) => a - b)).toEqual(Array.from({ length: 48 }, (_, i) => i + 1));
    expect(l.keys).toHaveLength(49);
    expect(letterRows(l)).toEqual(['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM']);
    expect(key(l, 'error-reset')).toMatchObject({ h: 2, row: 1, fn: 'error-reset' });
    expect(key(l, 'left-zero')).toMatchObject({ h: 2, row: 1, fn: 'left-zero' });
    expect(key(l, 'error-reset').x).toBeLessThan(key(l, 'A').x);
    expect(key(l, 'left-zero').x).toBeGreaterThan(key(l, 'reg').x);
    expect(key(l, 'mc')).toMatchObject({ label: '', fn: 'master-card' });
    expect(key(l, 'prog-one').label).toBe('PROG ONE');
    expect(key(l, 'prog-two').label).toBe('PROG TWO');
    expect(key(l, 'num').label).toBe('NUMERIC');
    expect(key(l, 'alph').label).toBe('ALPHA');
  });

  it('Figure 29: every key but A and Z has a numeric character; key 5’s 0-8-2 has no graphic, so its holes are on the keytop', () => {
    const l = layout('ibm-029');
    const figs = (ids: string[]) => ids.map((id) => key(l, id).sub);
    expect(figs(['Q', 'W', 'E', 'R', 'T', 'Y'])).toEqual(['+', '_', ')', '¢', '0-8-2', '|']);
    expect(figs(['S', 'D', 'F', 'G', 'H'])).toEqual(['>', ':', ';', '¬', "'"]);
    expect(figs(['X', 'C', 'V', 'B', 'N'])).toEqual(['?', '"', '=', '!', '(']);
    expect(key(l, 'A').sub).toBeUndefined();
    expect(key(l, 'Z').sub).toBeUndefined();
    expect(key(l, 'T').alt).toBeUndefined();
    expect(keytopCode([0, 2, 8])).toBe('0-8-2');
    expect(['k40', 'k41', 'k42', 'k43', 'k28', 'k29'].map((id) => `${key(l, id).sub} ${key(l, id).label}`)).toEqual([
      '# @',
      ', %',
      '$ *',
      '. <',
      '8 ,',
      '9 .',
    ]);
  });

  it('its keys punch all 64 characters of the System/360 card code (arrangement EL), the space and 0-8-2 among them', () => {
    const l = layout('ibm-029');
    const chars = new Set<string>();
    for (const k of l.keys) for (const c of [k.char, k.alt]) if (c) chars.add(c);
    expect(chars.size + 1).toBe(64); // with 0-8-2, which has no character
    for (const c of chars) expect(punchesFor(c, '029'), c).not.toBeNull();
  });
});

describe('the program unit’s controls and the looks', () => {
  it('the program card’s rows as the manuals give them; the 029’s Program Two on rows 4 to 7; the switches', () => {
    expect(PROGRAM_CARD_CODES['026'].map((c) => `${c.row} ${c.does}`)).toEqual([
      '12 field definition',
      '11 start automatic skip',
      '0 start automatic duplication',
      '1 alphabetic shift',
      '2 left zero print',
      '3 print suppression',
    ]);
    expect(PROGRAM_CARD_CODES['029'].filter((c) => c.program === 2).map((c) => c.row)).toEqual([4, 5, 6, 7]);
    expect(KEYPUNCH_SWITCHES['026']).toContain('AUTO SKIP AND AUTO DUP');
    expect(KEYPUNCH_SWITCHES['029']).toEqual(['AUTO SKIP/DUP', 'PROG SEL', 'AUTO FEED', 'CLEAR', 'PRINT', 'LZ PRINT']);
  });

  it('the keypunch looks are defined: the 026’s grey keys with blue lettering and blue control keys', () => {
    expect(keyboardLook('ibm-026')).toBe(IBM_026_LOOK);
    expect(keyboardLook('ibm-029')).toBe(IBM_029_LOOK);
    expect(layout('ibm-026').style).toBe('ibm-026');
    expect(layout('ibm-029').style).toBe('ibm-029');
  });
});
