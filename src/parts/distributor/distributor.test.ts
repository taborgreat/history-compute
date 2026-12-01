/**
 * The synchronous distributor's rule, headless: the brush turns at its governed
 * speed, work hung on segments runs in order at the right times, a correction
 * holds the brush back without it ever running backwards, and two distributors'
 * phase can be read off.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { sec } from '../../core/time';
import { createDistributor, phaseLead, positionOf } from './model';
import { spec } from './spec';

describe('the synchronous distributor', () => {
  it('turns at its governed speed: 180 turns a minute over 24 segments is 72 segments a second', () => {
    const sim = new Sim();
    const d = createDistributor(sim, { segments: 24, rpm: 180 });
    expect(d.turnTime).toBeCloseTo(sec(1) / 3, 3);
    expect(d.baud).toBeCloseTo(72, 6);
    sim.runFor(sec(10));
    expect(d.position().turn).toBe(30);
    expect(d.angle()).toBeCloseTo(30, 9);
  });

  it('runs work on each segment in order, at the right offset, and only on the segments asked for', () => {
    const sim = new Sim();
    const d = createDistributor(sim, { segments: 4, rpm: 60 }); // a turn a second, a segment every 250 ms
    const seen: string[] = [];
    d.onSegment(0, (turn, k) => seen.push(`${turn}:${k}@${Math.round(sim.now / 1000)}`));
    const mids: number[] = [];
    d.onSegment(0.5, (_t, k) => mids.push(k), { only: [2] });
    sim.runFor(sec(2.01));
    expect(seen).toEqual(['0:1@250', '0:2@500', '0:3@750', '1:0@1000', '1:1@1250', '1:2@1500', '1:3@1750', '2:0@2000']);
    expect(mids).toEqual([2, 2]);
  });

  it('a correction holds the brush back by the angle asked, as a pause: it never runs backwards', () => {
    const sim = new Sim();
    const d = createDistributor(sim, { segments: 24, rpm: 180 });
    sim.runFor(sec(1));
    const a0 = d.angle();
    d.retard(1 / 90);
    expect(d.held()).toBe(true);
    sim.runFor(1000);
    expect(d.angle()).toBe(a0);
    sim.runFor(sec(1));
    // 1.001 s at 3 turns a second, less the 1/90 of a turn it was held back
    expect(d.angle()).toBeCloseTo(a0 + 3 * 1.001 - 1 / 90, 9);
    expect(d.retards).toBe(1);
    // every segment still comes once, in order
    const ks: number[] = [];
    d.onSegment(0, (_t, k) => ks.push(k));
    d.retard(1 / 30);
    sim.runFor(sec(1));
    for (let i = 1; i < ks.length; i++) expect(ks[i]).toBe((ks[i - 1] + 1) % 24);
  });

  it('a change of speed takes effect from now, and the work follows it', () => {
    const sim = new Sim();
    const d = createDistributor(sim, { segments: 10, rpm: 60 });
    const times: number[] = [];
    d.onSegment(0, () => times.push(sim.now));
    sim.runFor(sec(0.5));
    d.setRpm(120);
    sim.runFor(sec(0.5));
    // 5 segments at 100 ms each, then 10 at 50 ms each
    expect(times.length).toBe(5 + 10);
    expect(times[times.length - 1] - times[times.length - 2]).toBeCloseTo(50_000, 3);
  });

  it('reads the phase between two distributors, wrapped to half a turn either way', () => {
    const sim = new Sim();
    const a = createDistributor(sim, { segments: 24, rpm: 180 });
    const b = createDistributor(sim, { segments: 24, rpm: 181 });
    expect(phaseLead(a, b)).toBe(0);
    sim.runFor(sec(20)); // b gains 1/180 of a turn a turn: 60 turns → a third of a turn = 8 segments
    expect(phaseLead(a, b)).toBeCloseTo(8, 6);
    sim.runFor(sec(30)); // 20 segments ahead is 4 behind
    expect(phaseLead(a, b)).toBeCloseTo(-4, 6);
    expect(positionOf(2.5, 24)).toMatchObject({ turn: 2, segment: 12, frac: 0 });
  });

  it('is in the parts library, born at A4', () => {
    expect(spec.id).toBe('distributor');
    expect(spec.bornAt).toBe('a4');
    expect(spec.rule.length).toBeGreaterThan(50);
  });
});
