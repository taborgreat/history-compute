/**
 * H5's Done-when list, headless:
 *  - typed text crosses as audible tones and prints on the far side
 *  - noise causes visible garbled characters
 * plus: the dial's pulses are counted at the exchange; the handshake (the
 * answer tone, then the caller's carrier); the tones follow the units; the
 * Paper lens; the adapter; auto-carry mid-message; the mission.
 */
import { describe, expect, it } from 'vitest';
import { sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { MISSION_TEXT } from './missions';
import type { H5Model } from './model';

function mount(message = 'Hello from home.', params: Record<string, unknown> = {}, seed = 1) {
  const b = mountHeadless(station, { message, params, seed });
  return { b, m: b.model as H5Model };
}

/** The strongest a frequency gets in any 10 ms of the line's sound (Goertzel over 80 samples, normalized: a full tone of amplitude A gives (A/2)²). */
function energyAt(samples: Float32Array, hz: number): number {
  const w = (2 * Math.PI * hz) / 8000;
  const c = 2 * Math.cos(w);
  const N = 80;
  let best = 0;
  for (let at = 0; at + N <= samples.length; at += N / 2) {
    let s1 = 0;
    let s2 = 0;
    for (let i = at; i < at + N; i++) {
      const s0 = samples[i] + c * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    best = Math.max(best, (s1 * s1 + s2 * s2 - c * s1 * s2) / (N * N));
  }
  return best;
}

const screenText = (m: H5Model) => Array.from({ length: 20 }, (_, r) => m.term.screen.rowText(r)).join('\n');

describe('H5 · typed text crosses as audible tones and prints on the far side', () => {
  it('dial, couple, type: the message goes out as 1070/1270 Hz tones and the operator’s Model 33 prints it', () => {
    const { b, m } = mount();
    // the line's sound, as the view would play it, while you type
    const heard: Float32Array[] = [];
    m.line.block.on(({ samples }) => {
      if (m.typist.busy) heard.push(samples);
    });
    m.adapter.carry!();
    b.sim.runUntilTrue(() => m.messages.length > 0, { maxTime: sec(90) });
    b.sim.runFor(sec(10));
    expect(m.dialled).toBe('5553100');
    expect(m.messages).toEqual(['Hello from home.']);
    // printed on the far side: the console's roll
    expect(m.console.paperText()).toMatch(/MESSAGE FROM LINE 3, \d\d:\d\d\s+HELLO FROM HOME\./);
    // and echoed to your screen
    expect(screenText(m)).toMatch(/HELLO FROM HOME\./);
    expect(screenText(m)).toMatch(/SENT TO THE OPERATOR\./);
    // the sound carried both modems' tones: yours (1070, 1270) and the computer's (2025, 2225)
    const all = new Float32Array(heard.reduce((n, a) => n + a.length, 0));
    let k = 0;
    for (const a of heard) all.set(a, (k += a.length) - a.length);
    const talk = all;
    expect(talk.length).toBeGreaterThan(8000 * 2);
    for (const hz of [1070, 1270, 2025, 2225]) expect(energyAt(talk, hz), `${hz} Hz`).toBeGreaterThan(1e-3);
    // and very little at a frequency neither modem uses
    expect(energyAt(talk, 1650)).toBeLessThan(energyAt(talk, 1270) / 4);
    expect(b.message.received.trim()).toBe('Hello from home.');
  });

  it('the dial’s pulses are counted at the exchange; the data set answers with 2225 Hz; then the caller’s carrier', () => {
    const { b, m } = mount();
    m.liftHandset();
    b.sim.runFor(sec(1));
    expect(m.stage).toBe('dial tone');
    m.dialNumber();
    b.sim.runUntilTrue(() => m.stage === 'answered', { maxTime: sec(40) });
    expect(m.dialled).toBe('5553100');
    expect(m.line.answer.tone.value).toBe(0); // its silence first
    b.sim.runFor(sec(2.1));
    expect(m.line.answer.tone.value).toBe(2225);
    expect(m.line.originate.tone.value).toBe(0); // the handset is still at your ear
    m.couple();
    b.sim.runFor(sec(1));
    expect(m.line.originate.tone.value).toBe(1270);
    expect(m.line.up).toBe(true);
    expect(m.stage).toBe('connected');
  });

  it('a wrong number gets the busy tone', () => {
    const { b, m } = mount();
    m.liftHandset();
    b.sim.runFor(sec(1));
    for (const d of [5, 5, 5, 1, 2, 3, 4]) {
      m.dialDigit(d);
      b.sim.runUntilTrue(() => !m.dial.busy, { maxTime: b.sim.now + sec(5) });
      b.sim.runFor(sec(0.5));
    }
    b.sim.runFor(sec(4));
    expect(m.dialled).toBe('5551234');
    expect(m.stage).toBe('busy');
  });
});

describe('H5 · noise causes visible garbled characters', () => {
  it('on a noisy line some characters arrive wrong or from nowhere, on the computer’s side and on your screen', () => {
    let garbled = 0;
    let onScreen = 0;
    const text = 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG, TWICE: THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG.';
    for (const seed of [1, 2, 3]) {
      const { b, m } = mount(text, { noise: 'storm' }, seed);
      m.adapter.carry!();
      b.sim.runUntilTrue(() => m.messages.length > 0 || (m.stats().typed >= text.length + 2 && b.sim.now > sec(80)), { maxTime: sec(120) });
      b.sim.runFor(sec(5));
      const s = m.stats();
      garbled += s.garbledOut + s.garbledEcho;
      // what the screen shows differs from what you typed
      if (!screenText(m).includes(text)) onScreen++;
      expect(s.clicks).toBeGreaterThan(0);
    }
    expect(garbled).toBeGreaterThan(5);
    expect(onScreen).toBe(3);
  });

  it('a quiet line carries the same text clean', () => {
    const text = 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG.';
    const { b, m } = mount(text, { noise: 'quiet' });
    m.adapter.carry!();
    b.sim.runUntilTrue(() => m.messages.length > 0, { maxTime: sec(90) });
    expect(m.messages[0]).toBe(text);
    expect(m.stats().garbledOut).toBe(0);
    expect(screenText(m)).toContain(text);
  });

  it('the Paper lens writes each character unit by unit, with the tones, and names a garbled one', () => {
    const { b, m } = mount('HI', { noise: 'quiet' });
    m.adapter.carry!();
    b.sim.runUntilTrue(() => m.messages.length > 0, { maxTime: sec(90) });
    const row = b.paper.rows.find((r) => r.cells.dir === '→ computer' && r.cells.char === 'H')!;
    // 'H' is 0x48: low bit first 00010010; start 0, stop 1
    expect(row.cells.bits).toBe('0 00010010 1');
    expect(row.cells.tones).toBe('1070 1070 1070 1070 1270 1070 1070 1270 1070 1270');
    expect(row.cells.heard).toBe('0 00010010 1');
    expect(row.cells.got).toBe('H');
    expect(row.cells.note).toBe('clean');
    const echo = b.paper.rows.find((r) => r.cells.dir === '← echo' && r.cells.char === 'H')!;
    expect(echo.cells.tones.split(' ')[0]).toBe('2025');
  });
});

describe('H5 · the shared message', () => {
  it('the adapter encodes in ASCII and decodes back', () => {
    const { m } = mount();
    expect(m.adapter.decode(m.adapter.encode('Meet me at noon.'))).toBe('Meet me at noon.');
    expect(m.adapter.does.carry).toBe('machine');
    expect(m.adapter.does.understand).toBe('person');
  });

  it('auto-carry picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('Arrived safely. Write back soon.');
    const one = mountHeadless(station, { thread });
    one.model.adapter.carry!({ maxChars: 8 });
    one.sim.runUntilTrue(() => thread.current!.received.length >= 8, { maxTime: sec(90) });
    expect(thread.current!.sent).toBe(8);
    expect(thread.current!.received).toBe('Arrived ');
    const two = mountHeadless(station, { thread });
    expect(two.courier.peek()).toBe('s');
    two.model.adapter.carry!();
    const m2 = two.model as H5Model;
    two.sim.runUntilTrue(() => m2.messages.length > 0, { maxTime: sec(120) });
    expect(thread.current!.received.replace(/\s+/g, ' ').trim()).toBe('Arrived safely. Write back soon.');
  });

  it('the mission: send your message from home through a noisy line; the wall is slow and garbled', () => {
    const b = mountHeadless(station, { mission: 'noisy-call', seed: 2 });
    const run = b.mission('noisy-call');
    const m = b.model as H5Model;
    expect(m.noise).toBe('noisy');
    m.adapter.carry!();
    b.sim.runUntilTrue(() => m.messages.length > 0, { maxTime: sec(150) });
    b.sim.runFor(sec(2));
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    const wall = run.wallText('');
    expect(wall).toMatch(new RegExp(`${MISSION_TEXT.length} characters`));
    expect(wall).toMatch(/30 characters a second/);
    expect(wall).toMatch(/garbled \d+ character/);
  });
});
