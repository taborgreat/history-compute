import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseReadingLinks, parseSpec, readingOrder, splitTitle, parseLeadsTo } from './parse';

const root = resolve(__dirname, '../..');
const specMd = readFileSync(resolve(root, 'history-of-computing-sim.md'), 'utf8');
const readingMd = readFileSync(resolve(root, 'history-of-computing.md'), 'utf8');
const spec = parseSpec(specMd);
const byId = new Map(spec.stations.map((s) => [s.id, s]));

describe('spec parser', () => {
  it('finds every branch and station', () => {
    expect(spec.branches.map((b) => b.id)).toEqual(['M', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J']);
    expect(spec.stations.length).toBeGreaterThanOrEqual(66);
    for (const id of ['m1', 'a2', 'a3b', 'd1b', 'g5', 'h9', 'j3', 'z', 'n']) expect(byId.has(id)).toBe(true);
  });

  it('splits titles from their dates', () => {
    expect(splitTitle('Electric telegraph and Morse code (1837–1844)')).toEqual({
      title: 'Electric telegraph and Morse code',
      when: '1837–1844',
    });
    expect(splitTitle('Colossus (Bletchley Park, 1943–1944)').when).toBe('Bletchley Park, 1943–1944');
  });

  it('parses A2 fully', () => {
    const a2 = byId.get('a2')!;
    expect(a2.branch).toBe('A');
    expect(a2.title).toBe('Electric telegraph and Morse code');
    expect(a2.five?.input).toBe('the key');
    expect(a2.versions.map((v) => v.id)).toEqual(['v1', 'v2', 'v3']);
    expect(a2.versions[0].title).toBe('the embossing register (1844)');
    expect(a2.mission?.brief).toMatch(/30-word telegram/);
    expect(a2.mission?.wall).toMatch(/trained operator/);
    expect(a2.doneWhen.length).toBe(3);
    expect(a2.leadsTo).toEqual(['a3', 'b1', 'd2']);
    expect(Object.keys(a2.lenses)).toEqual(['Inside', 'Wire', 'Paper']);
    expect(a2.how[0].steps.length).toBe(4);
  });

  it('every station has the core blocks', () => {
    for (const s of spec.stations) {
      expect(s.whatItIs, s.id).not.toBe('');
      if (s.id !== 'n') {
        expect(s.five, s.id).not.toBeNull();
        expect(s.mission, s.id).not.toBeNull();
      }
      expect(s.doneWhen.length, s.id).toBeGreaterThan(0);
    }
  });

  it('parses leads-to lists with branch letters and notes', () => {
    const first = { F: 'f1', G: 'g1', J: 'j1', C: 'c1' };
    expect(parseLeadsTo('F, G, J.', first)).toEqual(['f1', 'g1', 'j1']);
    expect(parseLeadsTo('Z (the 1986 lab), with SCCS and C.', first)).toEqual(['z']);
    expect(parseLeadsTo('D6, D7, E1, and the carried part "flip-flop."', first)).toEqual(['d6', 'd7', 'e1']);
    expect(parseLeadsTo('A5 (the teleprinter\'s keyboard), A6 (CR and LF).', first)).toEqual(['a5', 'a6']);
  });

  it('parses non-contiguous versions (G5)', () => {
    expect(byId.get('g5')!.versions.map((v) => v.id)).toEqual(['v1', 'v3', 'v4', 'v6', 'v7']);
    expect(byId.get('e2')!.versions.map((v) => v.id)).toEqual(['v1', 'v2', 'v3', 'v4']);
  });
});

describe('the Reading is the spine (Part 6, gate check)', () => {
  const links = parseReadingLinks(readingMd);

  it('every bench link opens a station and version that exist', () => {
    for (const l of links) {
      const s = byId.get(l.station);
      expect(s, `bench:${l.station}`).toBeDefined();
      if (l.version) expect(s!.versions.map((v) => v.id), `bench:${l.station}@${l.version}`).toContain(l.version);
    }
  });

  it('every station and every version is linked from the Reading', () => {
    const linked = new Set(links.map((l) => l.station));
    const linkedV = new Set(links.filter((l) => l.version).map((l) => `${l.station}@${l.version}`));
    for (const s of spec.stations) {
      expect(linked.has(s.id), `station ${s.id} not linked`).toBe(true);
      for (const v of s.versions) expect(linkedV.has(`${s.id}@${v.id}`), `${s.id}@${v.id} not linked`).toBe(true);
    }
  });

  it('learn order starts at M1 and ends at N', () => {
    const order = readingOrder(readingMd);
    expect(order[0]).toBe('m1');
    expect(order[order.length - 1]).toBe('n');
    expect(new Set(order).size).toBe(spec.stations.length);
  });
});
