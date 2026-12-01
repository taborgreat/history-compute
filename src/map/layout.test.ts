/**
 * The Map's layout, checked headless: every station has a place, no two
 * nodes overlap, every Leads-to line is drawn, and every carried part can be
 * followed from where it was born to the 1986 lab (spec Part 6).
 */
import { describe, expect, it } from 'vitest';
import { PARTS } from '../parts/registry';
import { STATIONS } from '../stations/catalog';
import { buildLayout, GEO, mainOffset, spread, traceOf } from './layout';

const layout = buildLayout();

describe('map layout', () => {
  it('places every station in the spec once', () => {
    expect(layout.nodes.length).toBe(STATIONS.length);
    for (const s of STATIONS) expect(layout.byId.has(s.id), s.id).toBe(true);
  });

  it('keeps every node inside the drawing', () => {
    for (const n of layout.nodes) {
      expect(n.x - n.w / 2, n.id).toBeGreaterThanOrEqual(GEO.gutter - 1);
      expect(n.x + n.w / 2, n.id).toBeLessThanOrEqual(layout.width);
      expect(n.y - n.h / 2, n.id).toBeGreaterThanOrEqual(GEO.padTop - 1);
      expect(n.y + n.h / 2, n.id).toBeLessThanOrEqual(layout.height);
    }
  });

  it('never overlaps two nodes', () => {
    const ns = layout.nodes;
    for (let i = 0; i < ns.length; i++)
      for (let j = i + 1; j < ns.length; j++) {
        const a = ns[i];
        const b = ns[j];
        const apartX = Math.abs(a.x - b.x) >= (a.w + b.w) / 2 + 4;
        const apartY = Math.abs(a.y - b.y) >= (a.h + b.h) / 2 + 4;
        expect(apartX || apartY, `${a.id} overlaps ${b.id}`).toBe(true);
      }
  });

  it('runs time upward: the roots at the bottom, Z above every column, N at the top', () => {
    const y = (id: string) => layout.byId.get(id)!.y;
    expect(y('m1')).toBeGreaterThan(y('m8'));
    expect(y('m8')).toBeGreaterThan(layout.rows.groundY);
    expect(y('a1')).toBeLessThan(layout.rows.groundY);
    for (const n of layout.nodes) if (n.col !== null) expect(n.y, n.id).toBeGreaterThan(y('z'));
    expect(y('h8')).toBeLessThan(y('z'));
    expect(y('h9')).toBeLessThan(y('h8'));
    expect(y('n')).toBeLessThan(y('h9'));
    // the time scale itself runs one way
    for (let yr = 1790; yr < 1986; yr++) expect(mainOffset(yr + 1)).toBeLessThan(mainOffset(yr));
  });

  it('keeps each column in time order', () => {
    for (const c of layout.columns) {
      const col = layout.nodes.filter((n) => n.x === c.x && n.col !== null).sort((a, b) => a.y - b.y);
      for (let i = 1; i < col.length; i++) expect(col[i].meta.year, `${col[i - 1].id} / ${col[i].id}`).toBeLessThanOrEqual(col[i - 1].meta.year);
    }
  });

  it('draws every Leads-to line, and the join into Z', () => {
    for (const s of STATIONS)
      for (const t of s.leadsTo) expect(layout.edges.some((e) => e.from === s.id && e.to === t), `${s.id} → ${t}`).toBe(true);
    const intoZ = layout.edges.filter((e) => e.to === 'z').map((e) => e.from);
    expect(intoZ.length).toBeGreaterThanOrEqual(8);
    expect(layout.edges.some((e) => e.from === 'z' && e.to === 'h8')).toBe(true);
    for (const e of layout.edges) expect(e.d).not.toMatch(/NaN|Infinity/);
  });

  it('shows the cross-branch joins', () => {
    const cross = (a: string, b: string) => layout.edges.find((e) => e.from === a && e.to === b)?.cross;
    expect(cross('a2', 'd2')).toBe(true);
    expect(cross('a5', 'd6')).toBe(true);
    expect(cross('a7', 'g3')).toBe(true);
    expect(cross('a7', 'g5')).toBe(true);
    expect(cross('a1', 'a2')).toBe(false);
  });
});

describe('carried parts', () => {
  const carried = PARTS.filter((p) => p.carried);

  for (const part of carried) {
    it(`follows ${part.id} from where it was born to the 1986 lab`, () => {
      const t = traceOf(part, layout);
      expect(t.stops[0]).toMatchObject({ id: part.bornAt, role: 'born' });
      if (part.id === 'message') {
        expect(t.everywhere).toBe(true);
        return;
      }
      const ids = t.stops.map((s) => s.id);
      expect(ids).toContain('z');
      for (const id of part.showsUpAt) expect(ids, id).toContain(id);
      // ends at Z, or at N straight after Z
      const last = ids[ids.length - 1];
      expect(last === 'z' || (last === 'n' && ids[ids.length - 2] === 'z')).toBe(true);
      expect(t.legs.length).toBe(t.stops.length - 1);
      for (const l of t.legs) expect(l.d).not.toMatch(/NaN|Infinity/);
    });
  }

  it('puts the relay on its real path: A2, B3, D2, D3, D4, then on into Z', () => {
    const t = traceOf(PARTS.find((p) => p.id === 'relay')!, layout);
    expect(t.stops.map((s) => s.id)).toEqual(['a2', 'b3', 'd2', 'd3', 'd4', 'z']);
    expect(t.legs[t.legs.length - 1].onward).toBe(true);
  });

  it('follows your message along its own trail', () => {
    const t = traceOf(PARTS.find((p) => p.id === 'message')!, layout, ['m2', 'a2', '_test', 'a5']);
    expect(t.stops.map((s) => s.id)).toEqual(['m1', 'm2', 'a2', 'a5']);
  });
});

describe('spread', () => {
  it('moves crowded positions apart as little as it can', () => {
    expect(spread([0, 0], 10)).toEqual([-5, 5]);
    expect(spread([0, 100, 104], 10)).toEqual([0, 97, 107]);
    expect(spread([0, 50], 10)).toEqual([0, 50]);
  });
});
