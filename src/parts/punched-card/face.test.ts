/**
 * The card's face, drawn on a recording 2D context (no browser needed): writing on any card
 * (FaceOptions.text, the label), and holes cut right through.
 */
import { describe, expect, it } from 'vitest';
import { HOLLERITH_1890, IBM_80, jacquardFormat, PunchedCard } from './index';
import { drawCardFace, faceText } from './view';

interface Op {
  op: 'fillText' | 'fill' | 'fillRect' | 'stroke';
  text?: string;
  x?: number;
  y?: number;
  fillStyle: string;
  font: string;
  composite: string;
}

/** Just enough of CanvasRenderingContext2D for drawCardFace, recording what it draws. */
function recorder(widthPx: number, heightPx: number) {
  const ops: Op[] = [];
  const g = {
    canvas: { width: widthPx, height: heightPx },
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    textAlign: 'start',
    textBaseline: 'alphabetic',
    font: '10px sans-serif',
    globalCompositeOperation: 'source-over',
    saved: [] as string[][],
    rec(op: Op['op'], extra: Partial<Op> = {}) {
      ops.push({ op, fillStyle: String(g.fillStyle), font: g.font, composite: g.globalCompositeOperation, ...extra });
    },
    clearRect() {},
    save() {
      g.saved.push([g.fillStyle, g.globalCompositeOperation]);
    },
    restore() {
      [g.fillStyle, g.globalCompositeOperation] = g.saved.pop()!;
    },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    rect() {},
    arc() {},
    fill() {
      g.rec('fill');
    },
    stroke() {
      g.rec('stroke');
    },
    fillRect() {
      g.rec('fillRect');
    },
    fillText(text: string, x: number, y: number) {
      g.rec('fillText', { text, x, y });
    },
    measureText(s: string) {
      return { width: s.length * 18 };
    },
  };
  return { g: g as unknown as CanvasRenderingContext2D, ops };
}

const PPM = 6;
const draw = (card: PunchedCard, o: Parameters<typeof drawCardFace>[3] = {}) => {
  const f = card.format;
  const { g, ops } = recorder(Math.round(f.lengthMm * PPM), Math.round(f.widthMm * PPM));
  drawCardFace(g, card, PPM, o);
  return ops;
};

describe('punched card: the face', () => {
  it('prints `text` along an IBM card’s top edge, each character over its column, as a printing keypunch does', () => {
    const card = PunchedCard.ibm('      DO 20 K = 1, 50', '026-fortran');
    const ops = draw(card, { text: (c) => c.ibmText('026-fortran').trimEnd() });
    // (the card's own printing, the digits 0–9 and the column numbers, is all below the 12 row)
    const printed = ops.filter((o) => o.op === 'fillText' && o.y! < IBM_80.holeAt(0, 0).y * PPM);
    expect(printed.map((o) => o.text).join('')).toBe('DO20K=1,50');
    // D over column 7, the 0 of 50 over column 21; all above the 12 row's holes
    expect(printed[0].x).toBeCloseTo(IBM_80.holeAt(0, 6).x * PPM, 6);
    expect(printed[printed.length - 1].x).toBeCloseTo(IBM_80.holeAt(0, 20).x * PPM, 6);
    for (const o of printed) expect(o.y! / PPM).toBeLessThan(IBM_80.holeAt(0, 0).y - IBM_80.hole.acrossMm / 2);
  });

  it('writes `text` in ink across any other card, from the top left, wrapping long lines (a telegram on its card)', () => {
    const card = new PunchedCard(HOLLERITH_1890, 'telegram 3');
    const ops = draw(card, { text: 'To Baltimore: arriving Thursday on the evening train, meet me\nA. B.' });
    const ink = ops.filter((o) => o.op === 'fillText' && /italic/.test(o.font));
    expect(ink.length).toBeGreaterThanOrEqual(3); // wrapped, and the second paragraph on its own line
    expect(ink[0].text!.startsWith('To Baltimore:')).toBe(true);
    expect(ink[ink.length - 1].text).toBe('A. B.');
    expect(ink.every((o) => o.x === 9 * PPM)).toBe(true);
    expect(ink[1].y!).toBeGreaterThan(ink[0].y!);
    // no writing unless asked, and a function may say none
    expect(draw(card).filter((o) => o.op === 'fillText')).toHaveLength(0);
    expect(draw(card, { text: () => null }).filter((o) => o.op === 'fillText')).toHaveLength(0);
    expect(faceText({ text: (c) => c.label.toUpperCase() }, card)).toBe('TELEGRAM 3');
  });

  it('writes the label on loom cards by default, and on any card when asked', () => {
    const loom = new PunchedCard(jacquardFormat({ hooks: 16 }), '12');
    expect(draw(loom).filter((o) => o.op === 'fillText').map((o) => o.text)).toEqual(['12']);
    expect(draw(loom, { label: false }).filter((o) => o.op === 'fillText')).toHaveLength(0);
    const census = new PunchedCard(HOLLERITH_1890, 'person 12');
    expect(draw(census).filter((o) => o.op === 'fillText')).toHaveLength(0);
    expect(draw(census, { label: true }).filter((o) => o.op === 'fillText').map((o) => o.text)).toEqual(['person 12']);
  });

  it('cuts every hole right through, whatever was last printed (no faint holes on an unprinted census card)', () => {
    for (const card of [new PunchedCard(HOLLERITH_1890), PunchedCard.ibm('HOLES'), new PunchedCard(jacquardFormat({ hooks: 16 }), '1')]) {
      if (card.format.kind !== 'ibm') {
        card.punch(0, 0);
        card.punch(3, 1);
      }
      const cuts = draw(card).filter((o) => o.composite === 'destination-out');
      expect(cuts.length).toBe(card.count + card.format.extraHoles.length);
      for (const c of cuts) expect(c.fillStyle).toBe('#000');
    }
  });
});
