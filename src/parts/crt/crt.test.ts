/** The CRT face, headless: a raster from a source, and plotted points fading with the phosphor's persistence. */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { CRT_FACE_UNIT, CrtFace, type CrtPoint } from './model';
import { flashWeight, PHOSPHOR_IDS, PHOSPHORS, type PersistenceClass } from './phosphor';

describe('CRT face', () => {
  it('raster mode reads its bits from a source (dot 0, dash 1, digit 0 at the left)', () => {
    const face = new CrtFace(new Sim());
    const words = [0b101, 0];
    face.raster = { rows: 2, cols: 3, bit: (r, c) => ((words[r] >> c) & 1) === 1 };
    expect([0, 1, 2].map((c) => face.raster!.bit(0, c))).toEqual([true, false, true]);
  });

  it('points mode: spots fade with the persistence, newest first', () => {
    const sim = new Sim();
    const face = new CrtFace(sim, { mode: 'points', persistenceUs: ms(100) });
    face.plot(0, 0);
    sim.runFor(ms(100));
    face.plot(0.5, 0.5);
    const g = face.glowing();
    expect(g[0]).toMatchObject({ x: 0.5, y: 0.5, b: 1 });
    expect(g[1].b).toBeCloseTo(Math.exp(-1), 6);
    sim.runFor(ms(400));
    expect(face.glowing().length).toBe(0);
  });

  it('plotted fires for every spot as it is plotted, already on the face', () => {
    const sim = new Sim();
    const face = new CrtFace(sim, { mode: 'points' });
    const seen: (CrtPoint & { onFace: boolean })[] = [];
    const off = face.plotted.on((p) => seen.push({ ...p, onFace: face.points.includes(p) }));
    sim.runFor(ms(3));
    face.plot(0.25, -0.5, 0.6);
    face.plot(-1, 1);
    expect(seen).toEqual([
      { x: 0.25, y: -0.5, t: ms(3), intensity: 0.6, onFace: true },
      { x: -1, y: 1, t: ms(3), intensity: 1, onFace: true },
    ]);
    off();
    face.plot(0, 0);
    expect(seen.length).toBe(2);
    expect(face.points.length).toBe(3);
  });

  it('forEachGlowing walks the same spots as glowing(), newest first, with their ages, and can stop', () => {
    const sim = new Sim();
    const face = new CrtFace(sim, { mode: 'points', persistenceUs: ms(50) });
    for (let i = 0; i < 6; i++) {
      face.plot(i / 10, 0, 1);
      sim.runFor(ms(20));
    }
    const list = face.glowing();
    const walked: { x: number; b: number; age: number }[] = [];
    face.forEachGlowing((x, _y, b, age) => void walked.push({ x, b, age }));
    expect(walked.map((w) => w.x)).toEqual(list.map((p) => p.x));
    walked.forEach((w, i) => expect(w.b).toBeCloseTo(list[i].b, 12));
    expect(walked[0].age).toBe(ms(20));
    let n = 0;
    face.forEachGlowing(() => ++n < 2);
    expect(n).toBe(2);
  });

  it('a phosphor gives the face its afterglow time unless a persistence is given', () => {
    const sim = new Sim();
    expect(new CrtFace(sim, { mode: 'points', phosphor: 'P7' }).persistenceUs).toBe(PHOSPHORS.P7.persistenceUs);
    expect(new CrtFace(sim, { mode: 'points', phosphor: 'P7', persistenceUs: ms(90) }).persistenceUs).toBe(ms(90));
    expect(new CrtFace(sim, { mode: 'points' }).persistenceUs).toBe(1_500_000);
    expect(new CrtFace(sim, { phosphor: 'P14' }).phosphor).toBe('P14');
    // face units: the ±1 square fits inside the round face
    expect(CRT_FACE_UNIT * Math.SQRT2).toBeLessThan(0.66);
  });
});

describe('phosphors', () => {
  // JEDEC/EIA persistence classes: time to fall to 10% of peak
  const RANGE: Record<PersistenceClass, [number, number]> = {
    'very short': [0, 1],
    short: [1, 10],
    'medium short': [10, 1_000],
    medium: [1_000, 100_000],
    long: [100_000, 1_000_000],
    'very long': [1_000_000, Infinity],
  };

  it('each time sits in its persistence class, and the exponential fade reaches 10% at it', () => {
    for (const id of PHOSPHOR_IDS) {
      const p = PHOSPHORS[id];
      const [a, b] = RANGE[p.classes.afterglow];
      expect(p.afterglow10, `${id} afterglow`).toBeGreaterThanOrEqual(a);
      expect(p.afterglow10, `${id} afterglow`).toBeLessThanOrEqual(b);
      const [fa, fb] = RANGE[p.classes.flash];
      expect(p.flash10, `${id} flash`).toBeGreaterThanOrEqual(fa);
      expect(p.flash10, `${id} flash`).toBeLessThanOrEqual(fb);
      expect(Math.exp(-p.afterglow10 / p.persistenceUs)).toBeCloseTo(0.1, 3);
      expect(flashWeight(p, p.flash10)).toBeCloseTo(0.1, 6);
      expect(flashWeight(p, 0)).toBe(1);
    }
  });

  it('the radar screens flash in one colour and glow in another, long after; the others are one colour', () => {
    const { P7, P14, P1, P31 } = PHOSPHORS;
    // P7: blue-white flash, yellow-green afterglow; P14: purple flash, orange afterglow
    expect(P7.flash[2]).toBeGreaterThan(P7.flash[1] - 1);
    expect(P7.afterglow[1]).toBeGreaterThan(P7.afterglow[2]);
    expect(P7.afterglow[0]).toBeGreaterThan(P7.afterglow[2]);
    expect(P14.flash[2]).toBeGreaterThan(P14.flash[1]);
    expect(P14.afterglow[0]).toBeGreaterThan(P14.afterglow[1]);
    expect(P14.afterglow[1]).toBeGreaterThan(P14.afterglow[2]);
    for (const p of [P7, P14]) expect(p.afterglow10).toBeGreaterThan(p.flash10 * 1000);
    for (const p of [P1, P31]) expect(p.flash).toEqual(p.afterglow);
    expect(P7.peakNm).toEqual({ flash: 440, afterglow: 558 });
    expect(P14.peakNm.afterglow).toBe(601);
  });
});
