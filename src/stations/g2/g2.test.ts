/**
 * G2's Done-when list, headless (adapted by the lead: an original orbit
 * demonstration instead of Spacewar!):
 *  - a person steers the ship around the star under real gravity, drawn point by point
 *  - typed text appears on the scope as it's typed
 * plus the frame rate the PDP-1 reaches, the adapter, and the mission.
 */
import { describe, expect, it } from 'vitest';
import { ms, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { onesValue } from '../../systems/cpu/machines/pdp1';
import station from './index';
import { decodeConcise, encodeConcise, typeable, type G2Model } from './model';

function word(m: G2Model, name: string): number {
  const a = m.asm[m.program!].symbols.get(name)!;
  return onesValue(m.pdp1.core.read(a));
}

/** Run in steps until `pred`, or give up after `limit` µs of sim time. */
function runUntil(b: ReturnType<typeof mountHeadless<G2Model>>, pred: () => boolean, limit: number, step = ms(10)): boolean {
  const end = b.sim.now + limit;
  while (b.sim.now < end) {
    if (pred()) return true;
    b.sim.runFor(step);
  }
  return pred();
}

/** A person at control box 1: thrust (the rocket starts pointing along its orbit) until it has about orbital speed, then let go. */
function flyAnOrbit(b: ReturnType<typeof mountHeadless<G2Model>>): void {
  const m = b.model;
  m.setControl(0, 'thrust', true);
  runUntil(b, () => m.orbit.speed >= 1.85, sec(5), ms(2));
  m.setControl(0, 'thrust', false);
}

describe('G2: the PDP-1', () => {
  it('typed text appears on the scope as it is typed: each key interrupts the program, and the letter is drawn within a frame', () => {
    const b = mountHeadless(station, { message: 'Hello, PDP-1.' });
    const m = b.model;
    expect(m.program).toBe('typewriter');
    const text = 'Hello, PDP-1.';
    const before = m.face.points.length;
    m.typeText(text);
    // as each key goes down, the scope has it a frame later
    let seen = '';
    for (let i = 0; i < 400 && (m.typing > 0 || seen !== typeable(text)); i++) {
      b.sim.runFor(ms(20));
      const now = m.screenText();
      expect(typeable(text).startsWith(now)).toBe(true);
      seen = now;
    }
    expect(m.screenText()).toBe(typeable(text));
    b.sim.runFor(ms(200));
    expect(m.latencies.length).toBe(Array.from(typeable(text)).length);
    expect(Math.max(...m.latencies)).toBeLessThan(ms(100));
    expect(m.paper).toBe(text);
    expect(m.face.points.length).toBeGreaterThan(before);
  });

  it('the scope is drawn point by point: one point at a time, at most 20,000 a second', () => {
    const b = mountHeadless(station, {});
    const m = b.model;
    m.typeText('Point by point');
    b.sim.runFor(sec(4));
    const pts = m.face.points.slice(-500);
    for (let i = 1; i < pts.length; i++) expect(pts[i].t - pts[i - 1].t).toBeGreaterThanOrEqual(50);
    // a frame of text: every lit dot of every letter, plus the cursor
    expect(m.frame.pointsPerFrame).toBeGreaterThan(80);
    expect(m.frame.fps).toBeGreaterThan(10);
  });

  it('a person steers the rocket round the star under the star’s gravity, drawn point by point', () => {
    const b = mountHeadless(station, { params: { program: 'orbit' } });
    const m = b.model;
    expect(m.program).toBe('orbit');
    // left alone at rest, the star pulls it in
    b.sim.runFor(sec(3));
    expect(m.orbit.crashes).toBeGreaterThan(0);
    // back to the start (the box's button), then thrust into orbit and coast
    m.setControl(0, 'button', true);
    b.sim.runFor(ms(30));
    m.setControl(0, 'button', false);
    const crashes = m.orbit.crashes;
    flyAnOrbit(b);
    expect(runUntil(b, () => m.orbit.best >= 1, sec(20))).toBe(true);
    expect(m.orbit.crashes).toBe(crashes);
    // each frame plots the star, the trail and the rocket, point by point
    expect(m.frame.pointsPerFrame).toBeGreaterThanOrEqual(5 + 64 + 7);
    expect(m.frame.frameUs).toBeGreaterThan(m.frame.pointsPerFrame * 50);
    expect(m.frame.fps).toBeGreaterThan(40);
    expect(m.frame.fps).toBeLessThan(300);
  });

  it('the pull is inverse-square: the acceleration times r² is the same near and far', () => {
    const b = mountHeadless(station, { params: { program: 'orbit' } });
    const m = b.model;
    // falling from rest at 300 points: measure a = Δv per frame at two distances
    const samples: { r: number; a: number }[] = [];
    let lastFrames = m.frame.frames;
    let lastV = word(m, 'vx');
    for (let i = 0; i < 4000 && samples.length < 400; i++) {
      b.sim.runFor(ms(1));
      if (m.frame.frames === lastFrames) continue;
      const frames = m.frame.frames - lastFrames;
      lastFrames = m.frame.frames;
      const v = word(m, 'vx');
      const r = -word(m, 'sx') / 256;
      if (frames === 1 && m.orbit.crashes === 0) samples.push({ r, a: (v - lastV) / 8192 });
      lastV = v;
    }
    const far = samples.find((s) => s.r < 290)!;
    const near = samples.find((s) => s.r < 150)!;
    expect(far && near).toBeTruthy();
    const kFar = far.a * far.r * far.r;
    const kNear = near.a * near.r * near.r;
    expect(Math.abs(kFar - kNear) / kFar).toBeLessThan(0.08);
    expect(kFar).toBeGreaterThan(900);
    expect(kFar).toBeLessThan(1100);
  });

  it('the typewriter’s code round-trips, capitals by the shift codes; it is a side station', () => {
    const b = mountHeadless(station, {});
    const a = b.model.adapter;
    expect(station.sideStation).toBe(true);
    const units = encodeConcise('Meet me at noon.');
    expect(units[0].code).toBe('74'); // Upper Case
    expect(decodeConcise(units)).toBe('Meet me at noon.');
    expect(a.decode(a.encode('Arrived safely: write!'))).toBe('Arrived safely write');
  });

  it('the mission: type the message, read in the orbit tape, fly once round the star', () => {
    const b = mountHeadless(station, { mission: 'type-and-fly', message: 'Meet me at noon.' });
    const run = b.mission();
    const m = b.model;
    m.typeText(b.message.text);
    runUntil(b, () => m.typing === 0, sec(10));
    b.sim.runFor(ms(300));
    run.check();
    expect(run.state.goals.slice(0, 2)).toEqual([true, true]);
    m.readIn('orbit');
    expect(m.loading).not.toBeNull();
    runUntil(b, () => m.program === 'orbit', sec(20), ms(100));
    run.check();
    expect(run.state.goals[2]).toBe(true);
    flyAnOrbit(b);
    runUntil(b, () => m.orbit.best >= 1, sec(20));
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/frames a second/);
    expect(wall).toMatch(/\$120,000/);
  });
});
