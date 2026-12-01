import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { createDial, DialPulseCounter, GPO_DIAL, STANDARD_DIAL } from './index';

describe('the rotary dial: real dial pulses', () => {
  it('sends one break per unit of the digit, ten for 0, ten a second', () => {
    for (const d of [1, 5, 0]) {
      const sim = new Sim();
      const dial = createDial(sim);
      const breaks: { t0: number; t1: number }[] = [];
      dial.pulse.on((p) => breaks.push(p));
      dial.pull(d);
      sim.runToIdle();
      expect(breaks.length).toBe(d === 0 ? 10 : d);
      for (let k = 1; k < breaks.length; k++) expect(breaks[k].t0 - breaks[k - 1].t0).toBe(ms(100));
      for (const b of breaks) expect(b.t1 - b.t0).toBeCloseTo(ms(60)); // 60 % break
    }
  });

  it('the break ratio is a property of the dial (a GPO dial breaks 66⅔ %)', () => {
    const sim = new Sim();
    const dial = createDial(sim, GPO_DIAL);
    let len = 0;
    dial.pulse.on((p) => (len = p.t1 - p.t0));
    dial.pull(3);
    sim.runToIdle();
    expect(len / 1000).toBeCloseTo(66.667, 1);
  });

  it('the line is made at rest, broken only on the run back, and off-normal while away', () => {
    const sim = new Sim();
    const dial = createDial(sim);
    expect(dial.contact.value).toBe(true);
    dial.pull(2);
    sim.runFor(ms(50));
    expect(dial.state).toBe('winding');
    expect(dial.offNormal.value).toBe(true);
    expect(dial.contact.value).toBe(true);
    sim.runToIdle();
    expect(dial.state).toBe('rest');
    expect(dial.offNormal.value).toBe(false);
    expect(dial.contact.value).toBe(true);
  });

  it('the exchange counts a dialled number, digit by digit, from the pauses', () => {
    const sim = new Sim();
    const dial = createDial(sim);
    const counter = new DialPulseCounter(sim, dial.contact);
    dial.dialNumber('4072');
    sim.runToIdle();
    expect(counter.number).toBe('4072');
  });

  it('a hurried finger can catch the plate in its lost motion: the pause is cut short and two digits run together', () => {
    const sim = new Sim();
    const dial = createDial(sim);
    const counter = new DialPulseCounter(sim, dial.contact);
    const done: { digit: number; caught?: boolean }[] = [];
    dial.finished.on((f) => done.push({ digit: f.digit, caught: f.caught }));
    let atRest = 0;
    dial.offNormal.on((c) => !c.value && atRest++);
    dial.pull(2); // wound by 135 ms, let go at 225 ms: breaks at 225 and 325, the last make at 385, home at 525
    sim.runFor(ms(330));
    expect(dial.pull(3, { catchPlate: true })).toBe(false); // the second break is still being sent
    sim.runFor(ms(70));
    expect(dial.inLostMotion).toBe(true);
    expect(dial.pull(3)).toBe(false); // an ordinary pull waits for the plate to come home
    expect(dial.pull(3, { catchPlate: true, windUs: ms(40) })).toBe(true);
    sim.runToIdle();
    expect(counter.number).toBe('5'); // 2 and 3 counted as one train
    expect(done).toEqual([
      { digit: 2, caught: true },
      { digit: 3, caught: undefined },
    ]);
    expect(atRest).toBe(1); // the plate reached its rest only at the very end
    expect(dial.history.map((h) => h.digit)).toEqual([2, 3]);
  });

  it('a patient hand keeps the digits apart: without catchPlate the plate is never caught', () => {
    const sim = new Sim();
    const dial = createDial(sim);
    const counter = new DialPulseCounter(sim, dial.contact);
    dial.pull(2);
    sim.runFor(ms(400));
    expect(dial.inLostMotion).toBe(true);
    expect(dial.pull(3)).toBe(false);
    sim.runToIdle();
    dial.pull(3);
    sim.runToIdle();
    expect(counter.number).toBe('23');
  });

  it('digits sent with too short a pause run together (as in real life)', () => {
    const sim = new Sim();
    const dial = createDial(sim, { ...STANDARD_DIAL, lostSteps: 0, windUsPerStep: ms(5), releaseUs: 0 });
    const counter = new DialPulseCounter(sim, dial.contact, { interDigitUs: ms(200), minBreakUs: ms(15) });
    dial.dialNumber('23', { pauseUs: 0 });
    sim.runToIdle();
    expect(counter.number).toBe('5');
  });
});
