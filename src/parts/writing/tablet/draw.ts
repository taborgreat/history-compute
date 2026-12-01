/**
 * Drawing cuneiform onto a canvas as signs pressed into clay. The glyphs come
 * from the system's cuneiform font (Segoe UI Historic on Windows, Noto Sans
 * Cuneiform elsewhere); if none is installed the reading is pressed in as
 * small letters instead, so the tablet still says what it says.
 */
const FONT_STACK = '"Segoe UI Historic", "Noto Sans Cuneiform", "Noto Sans Cuneiform Regular", "Akkadian", "Esagil", serif';

export function cuneiformFont(px: number): string {
  return `${Math.round(px)}px ${FONT_STACK}`;
}

let available: boolean | null = null;

/** Whether this browser can draw cuneiform glyphs (checked once, by comparing with an unassigned code point). */
export function hasCuneiformFont(): boolean {
  if (available !== null) return available;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 40;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) return (available = false);
    const draw = (s: string) => {
      g.clearRect(0, 0, 40, 40);
      g.font = cuneiformFont(30);
      g.fillStyle = '#000';
      g.textBaseline = 'top';
      g.fillText(s, 2, 2);
      return g.getImageData(0, 0, 40, 40).data;
    };
    const sign = draw(String.fromCodePoint(0x1230b)); // U, the corner wedge
    const none = draw(String.fromCodePoint(0x123fe)); // unassigned: a missing-glyph box
    let diff = 0;
    let ink = 0;
    for (let i = 3; i < sign.length; i += 4) {
      if (sign[i] > 40) ink++;
      if (Math.abs(sign[i] - none[i]) > 40) diff++;
    }
    available = ink > 8 && diff > 8;
  } catch {
    available = false;
  }
  return available;
}

/** Clay colours for each state, as CSS. */
export const CLAY_CSS = {
  wet: ['#8a5a3a', '#7a4f33'],
  'leather-hard': ['#a77650', '#956a47'],
  dry: ['#c49a70', '#b38a62'],
  baked: ['#b8744c', '#a4643f'],
} as const;

/** Paint a clay ground with a little mottling (deterministic). */
export function paintClay(ctx: CanvasRenderingContext2D, w: number, h: number, base: string, mottle: string, seed = 1): void {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = mottle;
  for (let i = 0; i < 90; i++) {
    const r = 2 + rnd() * Math.min(w, h) * 0.04;
    ctx.beginPath();
    ctx.arc(rnd() * w, rnd() * h, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/**
 * One sign pressed into clay at (x, y) (top-left), `px` high. `amount` 0–1
 * draws a sign half pressed. Returns its width.
 */
export function pressSign(ctx: CanvasRenderingContext2D, glyph: string, reading: string, x: number, y: number, px: number, amount = 1, ink = 'rgba(52,30,16,0.92)'): number {
  ctx.save();
  ctx.textBaseline = 'top';
  if (hasCuneiformFont()) {
    ctx.font = cuneiformFont(px);
    const w = ctx.measureText(glyph).width;
    ctx.globalAlpha = 0.25 + 0.75 * amount;
    // light catches the far wall of each wedge: a pale offset under a dark impression
    ctx.fillStyle = 'rgba(255,236,210,0.35)';
    ctx.fillText(glyph, x + px * 0.035, y + px * 0.035);
    ctx.fillStyle = ink;
    ctx.fillText(glyph, x, y);
    ctx.restore();
    return w;
  }
  ctx.font = `italic ${Math.round(px * 0.5)}px Georgia, serif`;
  const w = ctx.measureText(reading).width + px * 0.2;
  ctx.globalAlpha = 0.25 + 0.75 * amount;
  ctx.fillStyle = ink;
  ctx.fillText(reading, x, y + px * 0.25);
  ctx.restore();
  return w;
}

/** Width a sign will take. */
export function signWidth(ctx: CanvasRenderingContext2D, glyph: string, reading: string, px: number): number {
  ctx.save();
  if (hasCuneiformFont()) {
    ctx.font = cuneiformFont(px);
    const w = ctx.measureText(glyph).width;
    ctx.restore();
    return w;
  }
  ctx.font = `italic ${Math.round(px * 0.5)}px Georgia, serif`;
  const w = ctx.measureText(reading).width + px * 0.2;
  ctx.restore();
  return w;
}
