/** The Alto's ball mouse (born at I3's part, a variant added at I4): encoders, about 100 counts an inch, no end stops. */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { createMouse, MOUSE_ALTO_1973, MOUSE_STAR_1981 } from './index';

const INCH = 0.0254;

describe('the Alto mouse', () => {
  it('counts about 100 points an inch along each axis, and a diagonal counts on both', () => {
    const m = createMouse(new Sim(), MOUSE_ALTO_1973);
    const r0 = m.read();
    m.move(INCH, 0);
    expect(m.read().x - r0.x).toBe(100);
    expect(m.read().y - r0.y).toBe(0);
    // away from you is +y on the encoder (the program turns it into up the screen)
    m.move(0, -INCH);
    expect(m.read().y - r0.y).toBe(100);
    m.move(-0.5 * INCH, 0.5 * INCH);
    expect(m.read().x - r0.x).toBe(50);
    expect(m.read().y - r0.y).toBe(50);
  });

  it('has three buttons, no end stops, and counts nothing while lifted', () => {
    const m = createMouse(new Sim(), MOUSE_ALTO_1973);
    expect(m.buttons.length).toBe(3);
    m.move(40 * INCH, 0);
    expect(m.read().x).toBe(4000);
    expect(m.wheels[0].atStop).toBe(0);
    m.setLifted(true);
    m.move(-10 * INCH, 0);
    expect(m.read().x).toBe(4000);
  });

  it('the Star’s has two buttons, SELECT and ADJUST', () => {
    const m = createMouse(new Sim(), MOUSE_STAR_1981);
    expect(m.buttons.length).toBe(2);
    m.move(INCH, 0);
    expect(m.read().x).toBe(100);
  });
});
