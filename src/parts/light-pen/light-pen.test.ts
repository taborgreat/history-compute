/** The light gun and light pen, headless: a photocell that fires on the beam's flash; what was picked is decided by time. */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { CrtFace } from '../crt/model';
import { LIGHT_GUN_SAGE, LIGHT_PEN_1960S, LightPen } from './model';

/** A tiny display: plots a list of named spots one after another, and remembers what it is drawing. */
function display(sim: Sim, face: CrtFace, spots: { name: string; x: number; y: number; b: number }[], every = ms(1)) {
  let drawing: string | null = null;
  spots.forEach((s, i) =>
    sim.at((i + 1) * every, () => {
      drawing = s.name;
      face.plot(s.x, s.y, s.b);
    }),
  );
  return { drawingAt: () => drawing };
}

describe('light pen part', () => {
  it('a gun fires once per pull, on the first bright flash under it, and the computer names it by time', () => {
    const sim = new Sim();
    const face = new CrtFace(sim, { mode: 'points' });
    const gun = new LightPen<string>(sim, LIGHT_GUN_SAGE);
    const d = display(sim, face, [
      { name: 'dim under the gun', x: 0.2, y: 0.2, b: 0.4 },
      { name: 'bright elsewhere', x: -0.5, y: 0.1, b: 1 },
      { name: 'bright under the gun', x: 0.21, y: 0.19, b: 1 },
      { name: 'bright under the gun again', x: 0.2, y: 0.2, b: 1 },
    ]);
    gun.watch(face, d.drawingAt);
    gun.aimAt(0.2, 0.2);
    gun.pull();
    const hits: string[] = [];
    gun.hit.on((h) => hits.push(`${h.item}@${h.seq}`));
    sim.runToIdle();
    expect(hits).toEqual(['bright under the gun@3']);
    expect(gun.lastHit!.flashT).toBe(ms(3));
    expect(gun.lastHit!.t).toBe(ms(3) + LIGHT_GUN_SAGE.latency!);
    expect(gun.armed).toBe(false);
    expect(gun.flag).toBe(true);
    expect(face.points.length).toBe(4); // the face still drew every spot
  });

  it('timing, not distance: of two bright spots under the aperture, the one drawn first after the pull is picked', () => {
    const sim = new Sim();
    const face = new CrtFace(sim, { mode: 'points' });
    const gun = new LightPen<string>(sim, LIGHT_GUN_SAGE);
    // the gun points right at B, but A is also inside the patch and is drawn first
    const d = display(sim, face, [
      { name: 'A', x: 0.02, y: 0, b: 1 },
      { name: 'B', x: 0, y: 0, b: 1 },
    ]);
    gun.watch(face, d.drawingAt);
    gun.aimAt(0, 0);
    gun.pull();
    sim.runToIdle();
    expect(gun.lastHit?.item).toBe('A');
  });

  it('a pen is live all the time and pulses for every flash it sees', () => {
    const sim = new Sim();
    const face = new CrtFace(sim, { mode: 'points' });
    const pen = new LightPen<string>(sim, LIGHT_PEN_1960S);
    const d = display(sim, face, [
      { name: 'a', x: 0.5, y: 0.5, b: 1 },
      { name: 'b', x: 0, y: 0, b: 1 },
      { name: 'c', x: 0.505, y: 0.5, b: 1 },
    ]);
    pen.watch(face, d.drawingAt);
    pen.aimAt(0.5, 0.5);
    const got: string[] = [];
    pen.hit.on((h) => got.push(h.item!));
    let pulses = 0;
    pen.photocell.on((c) => c.value && pulses++);
    sim.runToIdle();
    expect(got).toEqual(['a', 'c']);
    expect(pulses).toBe(2);
  });

  it('a slow photocell names whatever is being drawn when its pulse arrives (identification is by time)', () => {
    const sim = new Sim();
    const face = new CrtFace(sim, { mode: 'points' });
    const pen = new LightPen<string>(sim, { ...LIGHT_PEN_1960S, latency: ms(1.5) });
    const d = display(sim, face, [
      { name: 'under the pen', x: 0, y: 0, b: 1 },
      { name: 'the next spot', x: 0.8, y: 0.8, b: 1 },
    ]);
    pen.watch(face, d.drawingAt);
    pen.aimAt(0, 0);
    sim.runToIdle();
    expect(pen.lastHit?.item).toBe('the next spot');
    expect(pen.lastHit?.seq).toBe(2);
  });

  it('watching listens to the face’s plotted spots, and unwatching stops listening', () => {
    const sim = new Sim();
    const face = new CrtFace(sim, { mode: 'points' });
    const a = new LightPen(sim);
    const b = new LightPen(sim);
    const offA = a.watch(face);
    const offB = b.watch(face);
    const offA2 = a.watch(face); // a second watch of the same face: still one listener for that pen
    let bFlashes = 0;
    b.flashed.on(() => bFlashes++);
    expect(face.plotted.size).toBe(2);
    expect(Object.prototype.hasOwnProperty.call(face, 'plot')).toBe(false); // the face's own plot, not wrapped
    face.plot(0, 0);
    expect(a.drawn()).toBe(1);
    expect(b.drawn()).toBe(1);
    offA();
    expect(face.plotted.size).toBe(2);
    offA2();
    expect(face.plotted.size).toBe(1);
    offB();
    expect(face.plotted.size).toBe(0);
    face.plot(0.1, 0.1);
    expect(face.points.length).toBe(2);
    expect(bFlashes).toBe(1); // b no longer sees the face
  });
});
