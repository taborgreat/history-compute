/**
 * G2 at a fast clock: the PDP-1 runs ahead of the clock between events
 * (model.setFast, the runner's `ahead`) and every point is still plotted at its
 * real time: the scope, the frames and the key-to-scope times are the same as
 * with one event per instruction, for a tenth of the events or fewer.
 */
import { describe, expect, it } from 'vitest';
import { sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import station from './index';
import type { Control, G2Model, ProgramName } from './model';

function run(program: ProgramName, fast: boolean, seconds: number) {
  const b = mountHeadless<G2Model>(station, { params: { program } });
  const m = b.model;
  m.setFast(fast);
  const points: string[] = [];
  m.pdp1.plotted.on((p) => points.push(`${p.x},${p.y},${p.brightness}@${p.t}`));
  const frames: string[] = [];
  m.changed.on(() => {
    const f = `${m.frame.frames} ${m.frame.frameUs} ${m.frame.pointsPerFrame} ${m.orbit.swept}`;
    if (frames[frames.length - 1] !== f) frames.push(f);
  });
  // a person at control box 1, on the clock
  const box = (t: number, c: Control, on: boolean) => b.sim.at(t, () => m.setControl(0, c, on));
  box(sec(0.4), 'thrust', true);
  box(sec(0.8), 'thrust', false);
  box(sec(1.1), 'left', true);
  box(sec(1.4), 'left', false);
  if (program === 'typewriter') m.typeText('Hello, PDP-1.');
  b.sim.runFor(sec(seconds));
  return { m, points, frames, events: b.sim.eventsRun, latencies: m.latencies.slice(), face: m.face.points.map((p) => `${p.x},${p.y},${p.intensity}@${p.t}`) };
}

describe('G2 at a fast clock: the PDP-1 runs ahead of the clock, every point at its real time', () => {
  it('the orbit: the same points at the same times, the same frames, for a tenth of the events', () => {
    const exact = run('orbit', false, 2);
    const fast = run('orbit', true, 2);
    expect(fast.m.fast).toBe(true);
    expect(fast.m.runner.ahead).toBeGreaterThan(0);
    expect(fast.points.length).toBeGreaterThan(10_000);
    expect(fast.points).toEqual(exact.points);
    expect(fast.frames).toEqual(exact.frames);
    expect(fast.face).toEqual(exact.face);
    expect(fast.events).toBeLessThan(exact.events / 8);
  });

  it('the typewriter: typed text drawn with the same points, and the same key-to-scope times', () => {
    const exact = run('typewriter', false, 2.5);
    const fast = run('typewriter', true, 2.5);
    expect(fast.m.screenText()).toBe('Hello, PDP-1.');
    expect(fast.points).toEqual(exact.points);
    expect(fast.latencies).toEqual(exact.latencies);
    expect(fast.latencies.length).toBe(13);
    expect(fast.events).toBeLessThan(exact.events / 4);
  });
});
