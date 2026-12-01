/** Gate 1 (spec 7.4): a test message moves through all ten steps with a dummy adapter; a dummy mission completes. */
import { describe, expect, it } from 'vitest';
import { STEPS } from '../../contracts/thread';
import { mountHeadless } from '../../testing/harness';
import station from './index';

describe('Gate 1', () => {
  it('a message moves through all ten steps with the dummy adapter', () => {
    const b = mountHeadless(station, { message: 'Hello, Baltimore.' });
    const original = b.message;
    b.model.adapter.carry!();
    b.sim.runToIdle();
    const steps = original.trail.map((t) => t.step);
    for (const s of STEPS) expect(steps, s).toContain(s);
    expect(original.step).toBe('reply');
    expect(original.received).toBe('Hello, Baltimore.');
    expect(b.message.replyTo).toBe(original.id);
    expect(b.message.text).toBe('Got it.');
    expect(b.paper.rows.length).toBe(9);
  });

  it('switching stations keeps the place: half sent on one visit, the rest on the next', () => {
    const first = mountHeadless(station, { message: 'ABCDEFGH' });
    const msg = first.message;
    first.model.adapter.carry!({ maxChars: 4 });
    first.sim.runToIdle();
    expect(msg.sent).toBe(4);
    expect(msg.received).toBe('ABCD');
    expect(msg.step).not.toBe('deliver');
    // a second visit: a fresh machine and clock, the same thread
    const second = mountHeadless(station, { thread: first.thread });
    expect(second.courier.peek()).toBe('E');
    second.model.adapter.carry!();
    second.sim.runToIdle();
    expect(msg.sent).toBe(8);
    expect(msg.received).toBe('ABCDEFGH');
    expect(new Set(msg.trail.map((t) => t.visit)).size).toBe(3); // write + two visits
    expect(second.message.replyTo).toBe(msg.id);
  });

  it('the dummy mission completes', () => {
    const b = mountHeadless(station, { message: 'Test' });
    const run = b.mission('ten-steps');
    run.check();
    expect(run.state.complete).toBe(false);
    b.model.press(true);
    run.check(); // goals stay done once done
    b.model.press(false);
    b.model.adapter.carry!();
    b.sim.runToIdle();
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.state.complete).toBe(true);
    expect(run.wallText('')).toMatch(/simulated seconds/);
  });

  it('the key lights the lamp through the circuit solver', () => {
    const b = mountHeadless(station);
    expect(b.model.lamp.brightness).toBeLessThan(0.01);
    b.model.press(true);
    expect(b.model.lamp.current).toBeCloseTo(6 / 12.05, 2);
    expect(b.wire.tracks[0].samples.at(-1)?.v).toBe(1);
  });
});

describe('the courier', () => {
  it('can start a fresh message at a station, not only reply', () => {
    const b = mountHeadless(station, { message: 'What is 7 × 8?' });
    const q = b.message;
    const a = b.courier.write('56.', { from: 'friend', to: 'you', who: 'the reckoner' });
    expect(b.message.id).toBe(a.id);
    expect(a.replyTo).toBeUndefined();
    expect(a.trail[0]).toMatchObject({ step: 'write', station: '_test', who: 'the reckoner', by: 'person' });
    expect(q.text).toBe('What is 7 × 8?');
  });
});

describe('replies', () => {
  it('the recipient answers a message that has arrived; the reply becomes the current one', () => {
    const b = mountHeadless(station, { message: 'Are you well?' });
    const q = b.message;
    b.model.adapter.carry!({ maxChars: 100 });
    b.sim.runToIdle();
    // the dummy adapter replies itself; answer the reply by hand too
    const r = b.thread.replyTo(b.message.id, 'Very well, thank you.')!;
    expect(r.replyTo).toBeDefined();
    expect(b.thread.current?.id).toBe(r.id);
    expect(q.step).toBe('reply');
  });
});
