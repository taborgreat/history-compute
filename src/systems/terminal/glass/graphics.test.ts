/**
 * The glass terminals' graphics, headless: the VT100's whole special graphics
 * set and the United Kingdom set's £ from the character ROM (the glyphs
 * part), the VT52's own graphics set from its own ROM, and a VT100 in VT52
 * mode keeping its line pieces.
 */
import { describe, expect, it } from 'vitest';
import { charTime } from '../../../core/serial';
import { Sim } from '../../../core/sim';
import { ms } from '../../../core/time';
import { BENCH_ROM, romGlyphRows, VT52_ROM } from '../../../parts/glyphs/rom';
import { GlassTerminal, type GlassKind } from './index';

function rig(kind: GlassKind = 'vt100') {
  const sim = new Sim({ seed: 1 });
  const vt = new GlassTerminal(sim, { kind });
  const send = (s: string) => {
    vt.port.send(s);
    sim.runFor(charTime(vt.line.format) * (s.length + 2) + ms(1));
  };
  return { sim, vt, send };
}

/** The characters 0x5F–0x7E, which the graphics sets replace. */
const SET_CHARS = String.fromCharCode(...Array.from({ length: 32 }, (_, i) => 0x5f + i));

describe('the VT100’s graphics', () => {
  it('ESC ( 0: every character of the special graphics set comes from the ROM (HT FF CR LF NL VT, the scan bars, ≤ ≥ π ≠ £ ° ±)', () => {
    const { vt, send } = rig();
    send(`\x1b(0${SET_CHARS}\x1b(B`);
    expect(vt.screen.rowText(0)).toBe(' ◆▒␉␌␍␊°±␤␋┘┐┌└┼⎺⎻─⎼⎽├┤┴┬│≤≥π≠£·');
    // no longer blank: each has its dots in the ROM
    for (let c = 1; c < 32; c++) expect(romGlyphRows(vt.rom, vt.screen.code(0, c)).join('').includes('#'), `code ${c}`).toBe(true);
    expect(vt.rom).toBe(BENCH_ROM);
  });

  it('ESC ( A: the United Kingdom set has £ where ASCII has #', () => {
    const { vt, send } = rig();
    send('\x1b(A#5\x1b(B #');
    expect(vt.screen.rowText(0)).toBe('£5 #');
  });

  it('a VT100 in VT52 mode shows its own line pieces for ESC F', () => {
    const { vt, send } = rig();
    send('\x1b[?2l\x1bFlqqk\x1bG');
    expect(vt.screen.rowText(0)).toBe('┌──┐');
  });
});

describe('the VT52’s own graphics set', () => {
  it('ESC F: a solid rectangle, the fractions, ° ± → … ÷ ↓, bars at eight heights, subscripts 0–9, ¶ (0x60 reserved)', () => {
    const { vt, send } = rig('vt52');
    expect(vt.rom).toBe(VT52_ROM);
    send(`\x1bF${SET_CHARS}\x1bG ok`);
    expect(vt.screen.rowText(0)).toBe('  █¹³⁵⁷°±→…÷↓▔🭶🭷🭸🭹🭺🭻▁₀₁₂₃₄₅₆₇₈₉¶ ok');
    // the bars stand one scan lower each, across the whole cell
    const bars = Array.from({ length: 8 }, (_, i) => romGlyphRows(VT52_ROM, 0x0d + i).findIndex((r) => r === '########'));
    expect(bars).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    // found by column, though six of the bars take two UTF-16 units each
    expect(vt.screen.find('ok')).toEqual({ row: 0, col: 33 });
  });

  it('out of graphics mode the VT52 prints the letters as before', () => {
    const { vt, send } = rig('vt52');
    send('lqk');
    expect(vt.screen.rowText(0)).toBe('lqk');
  });
});
