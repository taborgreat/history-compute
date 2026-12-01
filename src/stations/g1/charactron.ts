/**
 * Characters on the situation display. SAGE's 19-inch Charactron shaped the
 * beam through a stencil of 64 characters and struck the whole character at
 * once. The bench draws the few it needs (track numbers) as small 3 × 5 dot
 * stencils, every dot of a character struck at the same instant. The shapes
 * are the bench's, and drawn larger than SAGE's so they can be read here.
 */
const STENCIL: Record<string, string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '.##', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '.#.', '.#.', '.#.'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
  F: ['###', '#..', '##.', '#..', '#..'],
  U: ['#.#', '#.#', '#.#', '#.#', '###'],
};

/** Dot pitch of a character on the face (crt part's units). */
export const CHAR_DOT = 0.0105;

/** The dots of a string of characters, from (x, y) its lower left, in face units. */
export function charDots(text: string, x: number, y: number, dot = CHAR_DOT): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  [...text].forEach((ch, i) => {
    const rows = STENCIL[ch];
    if (!rows) return;
    rows.forEach((row, r) => {
      for (let c = 0; c < 3; c++) if (row[c] === '#') out.push({ x: x + (i * 4 + c) * dot, y: y + (4 - r) * dot });
    });
  });
  return out;
}
