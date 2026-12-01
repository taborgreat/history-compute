/**
 * N · Now: the Done-when list, headless.
 *  - Every row opens its ancestor Bench: every linked id is a real station of
 *    the spec, every layer but Sealed has one, and a click on a row or a chip
 *    lands on that Bench's address.
 *  - The Reading's chapter 17 links here.
 * And: the rows are the spec's own table; the adapter says a machine does
 * every step but understanding, the person's.
 */
import { describe, expect, it } from 'vitest';
import { STEPS } from '../../contracts/thread';
import { readingMarkdown } from '../../spec/data';
import { mountHeadless } from '../../testing/harness';
import { readingLinks, station } from '../catalog';
import station_ from './index';
import type { NowModel } from './model';
import { hitPanel, panelLayout } from './panel';
import { benchFor, benchHash, layers, parseCameFrom } from './rows';

describe('N: every row opens its ancestor Bench', () => {
  const rows = layers();

  it('the rows are the spec’s table, in order', () => {
    expect(rows.map((r) => r.layer)).toEqual(['Keys', 'Characters', 'The program', 'The connection', 'Sealed', 'Reliable', 'Addressed', 'Names', 'Local link', 'Every hop', 'The request', 'Held', 'Drawn', 'Shown', 'Reply']);
    expect(parseCameFrom('H1, H2, H4')).toEqual(['H1', 'H2', 'H4']);
    expect(parseCameFrom('—')).toEqual([]);
  });

  it('every linked id is a real station in the spec, and every layer but Sealed has one', () => {
    let links = 0;
    for (const r of rows) {
      if (r.layer === 'Sealed') {
        expect(r.ancestors).toEqual([]);
        expect(benchFor(r)).toBeNull();
        continue;
      }
      expect(r.ancestors.length, r.layer).toBeGreaterThan(0);
      for (const a of r.ancestors) {
        const meta = station(a.id);
        expect(meta, `${r.layer}: ${a.code}`).toBeDefined();
        expect(meta!.code).toBe(a.code);
        expect(a.id.startsWith('_')).toBe(false);
        links++;
      }
      expect(benchFor(r)).toBe(r.ancestors[0].id);
    }
    expect(links).toBe(22);
  });

  it('a click on a layer opens its first Bench; a click on a chip opens that one; Sealed opens none', () => {
    const L = panelLayout(rows);
    rows.forEach((r, i) => {
      const row = L.rows[i];
      const onRow = hitPanel(rows, 200, row.y + row.h / 2);
      expect(onRow?.row).toBe(i);
      expect(onRow?.id).toBe(r.ancestors[0]?.id ?? null);
      for (const c of row.chips) expect(hitPanel(rows, c.x + c.w / 2, c.y + c.h / 2)).toEqual({ row: i, id: c.id });
    });
    // the address the shell opens, the same the Map and the Reading use
    expect(benchHash('a3b')).toBe('#/bench/a3b');
  });
});

describe('N: the Reading’s chapter 17 links here', () => {
  it('chapter 17 holds the link bench:n', () => {
    const md = readingMarkdown as string;
    const start = md.search(/^## 17\. /m);
    expect(start).toBeGreaterThan(0);
    const rest = md.slice(start + 3);
    const end = rest.search(/^## /m);
    const chapter = rest.slice(0, end < 0 ? undefined : end);
    expect(chapter).toMatch(/\]\(bench:n\)/);
    expect(readingLinks.some((l) => l.station === 'n')).toBe(true);
  });
});

describe('N: the message, shown, not carried', () => {
  it('a side station whose adapter says a machine does every step here but understanding, the person’s', () => {
    expect(station_.sideStation).toBe(true);
    const b = mountHeadless(station_, { message: 'Arrived safely. Write back soon.' });
    const m = b.model as NowModel;
    const does = m.adapter.does;
    expect(does.understand).toBe('person');
    for (const s of STEPS) if (s !== 'understand') expect(does[s] === 'machine' || does[s] === 'none', s).toBe(true);
    expect(STEPS.filter((s) => does[s] === 'machine').length).toBe(7);
    // the message as UTF-8: ASCII characters are their ASCII codes, an accent takes two bytes
    expect(m.bytes().slice(0, 3)).toEqual([0x41, 0x72, 0x72]);
    expect(m.adapter.decode(m.adapter.encode('café'))).toBe('café');
    expect(b.paper.rows.length).toBe(32);
    b.dispose();
  });
});
