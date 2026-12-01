/** The mouse: each wheel turns only for motion along its direction; a diagonal turns both; stops, lifting, turning. */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { createMouse, MOUSE_SRI_1968, type MouseVariant } from './index';

const R = MOUSE_SRI_1968.wheels[0].diameter / 2;

describe('the 1968 two-wheel mouse', () => {
  it('moving straight right turns only the X wheel; the Y wheel slides sideways without turning', () => {
    const m = createMouse(new Sim());
    m.move(0.02, 0);
    expect(m.wheels[0].angle).toBeCloseTo(0.02 / R, 9);
    expect(m.wheels[1].angle).toBeCloseTo(0, 9);
    expect(m.wheels[1].slid).toBeCloseTo(0.02, 9);
    expect(m.wheels[0].slid).toBeCloseTo(0, 9);
  });

  it('moving straight forward turns only the Y wheel', () => {
    const m = createMouse(new Sim());
    m.move(0, -0.03);
    expect(m.wheels[1].angle).toBeCloseTo(0.03 / R, 9);
    expect(m.wheels[0].angle).toBeCloseTo(0, 9);
    expect(m.wheels[0].slid).toBeCloseTo(0.03, 9);
  });

  it('a diagonal move turns both wheels, each by its share, and each slides by the other share', () => {
    const m = createMouse(new Sim());
    m.move(0.03, -0.04);
    expect(m.wheels[0].angle).toBeCloseTo(0.03 / R, 9);
    expect(m.wheels[1].angle).toBeCloseTo(0.04 / R, 9);
    expect(m.wheels[0].slid).toBeCloseTo(0.04, 9);
    expect(m.wheels[1].slid).toBeCloseTo(0.03, 9);
  });

  it('the wipers give voltages in proportion, read by the A/D converter as numbers', () => {
    const m = createMouse(new Sim());
    const t = MOUSE_SRI_1968.transducer;
    if (t.kind !== 'potentiometer') throw new Error('expected potentiometers');
    expect(m.voltage(0)).toBeCloseTo(t.volts / 2, 9);
    const mid = m.read();
    expect(mid.x).toBe(Math.round(m.codeMax / 2));
    m.move(0.01, 0);
    const turns = 0.01 / (Math.PI * MOUSE_SRI_1968.wheels[0].diameter);
    expect(m.voltage(0)).toBeCloseTo(t.volts * (0.5 + turns / t.turns), 9);
    expect(m.read().x - mid.x).toBe(Math.round((0.5 + turns / t.turns) * m.codeMax) - mid.x);
    expect(m.read().y).toBe(mid.y);
  });

  it('turned 90°, the same push across the table turns the other wheel', () => {
    const m = createMouse(new Sim());
    m.turn(Math.PI / 2);
    const a0 = m.wheels.map((w) => w.angle);
    m.move(-0.02, 0); // to the world's left is the turned mouse's forward
    expect(m.wheels[1].angle - a0[1]).toBeCloseTo(0.02 / R, 6);
    expect(m.wheels[0].angle - a0[0]).toBeCloseTo(0, 6);
  });

  it('turning it in place moves the spot: both wheels are off the centre it turns about', () => {
    const m = createMouse(new Sim());
    m.turn(0.3);
    expect(Math.abs(m.wheels[0].angle)).toBeGreaterThan(0.1);
    expect(Math.abs(m.wheels[1].angle)).toBeGreaterThan(0.01);
  });

  it('lifted, it moves without turning anything, so the spot stays put', () => {
    const m = createMouse(new Sim());
    m.move(0.01, 0);
    const before = m.read();
    m.setLifted(true);
    m.move(-0.05, 0.03);
    expect(m.read()).toEqual(before);
    expect(m.x).toBeCloseTo(-0.04, 9);
  });

  it('at a potentiometer stop the wheel locks and skids; lift and set down to carry on', () => {
    const m = createMouse(new Sim());
    m.move(m.reach + 0.05, 0);
    expect(m.wheels[0].atStop).toBe(1);
    expect(m.read().x).toBe(m.codeMax);
    expect(m.wheels[0].skidded).toBeCloseTo(0.05, 6);
    // coming back turns it off the stop at once
    m.move(-0.01, 0);
    expect(m.wheels[0].atStop).toBe(0);
    expect(m.read().x).toBeLessThan(m.codeMax);
  });

  it('an encoder variant counts turns with no stops (for later mice)', () => {
    const enc: MouseVariant = { ...MOUSE_SRI_1968, id: 'enc', transducer: { kind: 'encoder', countsPerTurn: 200 } };
    const m = createMouse(new Sim(), enc);
    m.move(Math.PI * enc.wheels[0].diameter * 10, 0); // ten turns
    expect(m.read().x).toBe(2000);
    expect(m.wheels[0].atStop).toBe(0);
  });

  it('buttons and outputs are signals on the sim clock', () => {
    const sim = new Sim();
    const m = createMouse(sim);
    m.press(2, true);
    expect(m.buttonSignals[2].value).toBe(true);
    m.move(0.01, 0);
    expect(m.xOut.value).toBeCloseTo(m.voltage(0), 9);
  });
});
