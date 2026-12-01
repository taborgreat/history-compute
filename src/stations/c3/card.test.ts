/**
 * C3's census card is the punched-card part's Hollerith 1890 card: the places
 * where C3's own format put them (1/4 in apart, centred on the 3 1/4 × 6 5/8 in
 * card), and every answer of both jobs in a place of its own on it.
 */
import { describe, expect, it } from 'vitest';
import { HOLLERITH_1890 } from '../../parts/punched-card';
import { CENSUS_CARD, posKey, QUESTIONS } from './card';

const INCH = 25.4;

describe('C3 · the 1890 census card', () => {
  it('is Hollerith’s card from the part: the same size and places as C3’s own format had them', () => {
    expect(CENSUS_CARD.kind).toBe('hollerith');
    expect(CENSUS_CARD.name).toBe('Census card, 1890 (288 places)');
    expect([CENSUS_CARD.lengthMm, CENSUS_CARD.widthMm]).toEqual([HOLLERITH_1890.lengthMm, HOLLERITH_1890.widthMm]);
    expect(CENSUS_CARD.lengthMm).toBeCloseTo(6.625 * INCH, 9);
    expect(CENSUS_CARD.widthMm).toBeCloseTo(3.25 * INCH, 9);
    expect(CENSUS_CARD.hole).toEqual({ shape: 'round', alongMm: (3 / 16) * INCH, acrossMm: (3 / 16) * INCH });
    expect(CENSUS_CARD.stock).toBe('#e8dcba');
    expect(CENSUS_CARD.cornerCut).toBe('top-left');
    for (let r = 0; r < 12; r++)
      for (let c = 0; c < 24; c++) {
        // C3's own format: x = (5/16 + 1/8 + c/4) in, y = (1/8 + 1/8 + r/4) in
        const p = CENSUS_CARD.holeAt(r, c);
        expect(p.x).toBeCloseTo((0.3125 + 0.125 + c * 0.25) * INCH, 9);
        expect(p.y).toBeCloseTo((0.125 + 0.125 + r * 0.25) * INCH, 9);
      }
  });

  it('every answer of the census and the telegram job has a place of its own on the card', () => {
    for (const job of ['census', 'telegrams'] as const) {
      const seen = new Set<string>();
      for (const q of QUESTIONS[job])
        for (const a of q.answers) {
          const [r, c] = a.pos;
          expect(r >= 0 && r < CENSUS_CARD.rows && c >= 0 && c < CENSUS_CARD.cols).toBe(true);
          expect(seen.has(posKey(a.pos))).toBe(false);
          seen.add(posKey(a.pos));
          const p = CENSUS_CARD.holeAt(r, c);
          expect(p.x - CENSUS_CARD.hole.alongMm / 2).toBeGreaterThan(0);
          expect(p.x + CENSUS_CARD.hole.alongMm / 2).toBeLessThan(CENSUS_CARD.lengthMm);
          expect(p.y + CENSUS_CARD.hole.acrossMm / 2).toBeLessThan(CENSUS_CARD.widthMm);
        }
    }
  });
});
