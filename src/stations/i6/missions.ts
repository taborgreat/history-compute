/**
 * I6's missions (spec: "Print the same message at three sizes. In v2, the
 * size you didn't draw comes out blocky; in v3, every size is smooth. The
 * wall: None to the next station here: this is where letters stopped
 * depending on the machine drawing them."). One for each version, walked in
 * order: the terminal can only double its one grid; the Mac draws the sizes it
 * has pictures for and stretches the rest; the LaserWriter fills outlines at
 * any size. Goals are read from the model only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import { isBlocky, smallestStep } from '../../parts/glyphs/bitmap';
import { ROM_ROWS } from '../../parts/glyphs/rom';
import type { FontsModel } from './model';

type Ctx = MissionContext<FontsModel>;

const squash = (s: string) => s.replace(/\s+/g, '');

/** The message as the terminal shows it on one line (forty characters on a double-size line). */
function lineText(c: Ctx, max: number): string {
  return c.model.messageText().replace(/\s+/g, ' ').slice(0, max).trimEnd();
}

function rowsOfSize(c: Ctx, size: string): string[] {
  const t = c.model.term;
  if (!t) return [];
  return t.rows.map((r, i) => (r.size === size ? t.rowText(i) : null)).filter((x): x is string => x !== null);
}

export const oneGrid: MissionDef<FontsModel> = {
  id: 'one-grid',
  version: 'v1',
  brief: 'Show your message on the terminal, then at two bigger sizes: the VT100 can make a line double width, or double width and double height.',
  goals: [
    { text: 'The host sends your message and the beam paints it from the character ROM', done: (c) => c.courier.allSent && (c.model.term?.messagePainted.length ?? 0) > 0 && !c.model.term?.busy },
    { text: 'Show it again on a double-width line', done: (c) => rowsOfSize(c, 'double-width').some((r) => r.length > 0 && r === lineText(c, 40)) },
    { text: 'Show it again double height: a top half and a bottom half', done: (c) => rowsOfSize(c, 'double-top').some((r) => r.length > 0 && r === lineText(c, 40)) && rowsOfSize(c, 'double-bottom').some((r) => r.length > 0 && r === lineText(c, 40)) },
  ],
  wall: {
    text(c) {
      const t = c.model.term;
      const n = t?.painted.length ?? 0;
      return (
        `The beam painted ${n} characters, each from the same ROM: 8 dots across and ${ROM_ROWS} scans down, 2,048 bytes for all 128 codes. ` +
        `The bigger sizes are the same dots, shown twice: a double-width line shows each dot two across, so it holds only 40 characters; double height shows each ROM row on two scans, the top half of every letter on one line and the bottom half on the next. ` +
        `Three sizes, but one picture of each letter, getting blockier. To draw a letter well at another size, someone has to draw it again at that size: that is what bitmap fonts did (v2).`
      );
    },
  },
  next: 'i5',
};

/** The paragraphs that are the message, fully drawn, by size. */
function drawnSizes(c: Ctx): Map<number, { how: string; scaled: boolean }> {
  const m = c.model.mac;
  const out = new Map<number, { how: string; scaled: boolean }>();
  if (!m) return out;
  const want = squash(c.model.messageText());
  for (const p of m.paragraphs) {
    if (!p.message || p.drawn < Array.from(p.text).length || !want.length) continue;
    if (!want.startsWith(squash(p.text)) && squash(p.text) !== want) continue;
    out.set(p.size, { how: p.how, scaled: !m.outlines && !m.hasPictures(p.size) });
  }
  return out;
}

export const bitmapSizes: MissionDef<FontsModel> = {
  id: 'bitmap-sizes',
  version: 'v2',
  brief: 'Set your message on the Macintosh at three different sizes from the Size menu. The font has pictures for 12 and 24 point; see what QuickDraw does for a size it has none for.',
  goals: [
    { text: 'Set the message at three different sizes', done: (c) => drawnSizes(c).size >= 3 },
    { text: 'One of them is a size the font has no pictures for', done: (c) => [...drawnSizes(c).values()].some((v) => v.scaled) },
  ],
  wall: {
    text(c) {
      const m = c.model.mac!;
      const sizes = [...drawnSizes(c).entries()].sort((a, b) => a[0] - b[0]);
      const fam = m.family;
      const bytes = [...fam.sizes.values()].map((f) => `${f.size} point ${f.bytes.toLocaleString('en-US')} bytes`).join(', ');
      const scaled = sizes.filter(([, v]) => v.scaled);
      const sc = scaled[0];
      let blocky = '';
      if (sc) {
        const choice = m.choice(sc[0]);
        const big = m.draws.filter((d) => d.size === sc[0] && d.picture.width > 4).sort((a, b) => b.picture.countOn() - a.picture.countOn())[0];
        const step = big ? smallestStep(big.picture) : NaN;
        blocky = `At ${sc[0]} point the font had no pictures, so the Font Manager chose the ${choice.font.size}-point ones (${choice.how}) and QuickDraw stretched them ×${+choice.scale.toFixed(2)}${Number.isFinite(step) ? `: the shortest step along a letter's edge is ${step} dots, where a letter drawn for that size steps by one` : ''}. `;
        if (Number.isInteger(choice.scale) && big && isBlocky(big.picture, choice.scale)) blocky += `Every dot is a ${choice.scale} × ${choice.scale} block. `;
      }
      return (
        `You set it at ${sizes.map(([s, v]) => `${s} point (${v.how})`).join(', ')}. ${blocky}` +
        `A bitmap font is a separate set of pictures for every size (${bytes}), each drawn dot by dot; a size nobody drew comes out blocky. ` +
        `In 1984 Adobe's PostScript described each letter once, as curves, to be filled at any size (v3).`
      );
    },
  },
  next: 'i5',
};

/** The sizes at which the whole message appears on the last job's pages, with their letters' smoothness. */
function printedSizes(c: Ctx): Map<number, { smooth: boolean; step: number; letters: number }> {
  const p = c.model.printer;
  const out = new Map<number, { smooth: boolean; step: number; letters: number }>();
  if (!p || !p.pages.length) return out;
  const want = squash(c.model.messageText());
  if (!want) return out;
  const job = p.pages[p.pages.length - 1].job;
  // only letters that landed on the paper count (a program can show text off the edge of the page)
  const glyphs = p.pages
    .filter((pg) => pg.job === job)
    .flatMap((pg) => pg.glyphs.filter((g) => g.x >= 0 && g.y >= 0 && g.x + g.picture.width - g.ox <= pg.page.width && g.y <= pg.page.height));
  const bySize = new Map<number, typeof glyphs>();
  for (const g of glyphs) bySize.set(g.size, [...(bySize.get(g.size) ?? []), g]);
  for (const [size, gs] of bySize) {
    const text = squash(gs.map((g) => g.char).join(''));
    if (!text.includes(want)) continue;
    const biggest = gs.filter((g) => g.char.trim()).sort((a, b) => b.picture.countOn() - a.picture.countOn())[0];
    const step = biggest ? smallestStep(biggest.picture) : Infinity;
    out.set(size, { smooth: step === 1 && !isBlocky(biggest!.picture, 2), step, letters: gs.length });
  }
  return out;
}

export const threeSizes: MissionDef<FontsModel> = {
  id: 'three-sizes',
  version: 'v3',
  brief: 'Print your message at three sizes on the LaserWriter: set it at three sizes on the Mac and print, or write the PostScript yourself in the Code lens.',
  goals: [
    { text: 'The LaserWriter prints the message at three different sizes', done: (c) => printedSizes(c).size >= 3 },
    { text: 'Every size comes out smooth, filled from the same outlines', done: (c) => printedSizes(c).size >= 3 && [...printedSizes(c).values()].every((v) => v.smooth) },
  ],
  wall: {
    text(c) {
      const p = c.model.printer!;
      const sizes = [...printedSizes(c).keys()].sort((a, b) => a - b);
      const job = p.jobs[p.jobs.length - 1];
      const sent = job && job.receivedAt !== null ? formatDuration(job.receivedAt - job.sentAt) : '';
      return (
        `The LaserWriter printed your message at ${sizes.join(', ')} points from one set of outlines, each letter filled dot by dot at 300 dots an inch${job ? `: ${job.rasterized} letters filled from their curves the first time at each size, ${job.cached} copied from the font cache` : ''}. ` +
        `${job ? `The program was ${job.bytes} bytes, ${sent} over AppleTalk; the page in memory was 2,550 × 3,300 dots, about a megabyte. ` : ''}` +
        `Every size is smooth, on paper as it would be on any screen: this is where letters stopped depending on the machine drawing them. ` +
        `(No wall here: the outline and the program that fills it carried on, into every screen and printer since.)`
      );
    },
  },
  next: 'i5',
};

export const missions = [oneGrid, bitmapSizes, threeSizes];
