/** The office sending position, headless: the operator keys the message in Morse on a real key and line. */
import { describe, expect, it } from 'vitest';
import { morseTiming, morseUnitUs } from '../../codes';
import { Sim } from '../../core/sim';
import { ThreadStore } from '../../thread/store';
import { LineSender } from './index';

function office(text: string) {
  const sim = new Sim();
  const thread = new ThreadStore(null);
  thread.write(text);
  const courier = thread.courier('d1', null, () => sim.now);
  const sender = new LineSender(sim, courier, { wpm: 15, variant: 'international', volts: 60, lineOhms: 1200, who: 'the operator' });
  return { sim, thread, courier, sender };
}

describe('the office sending position', () => {
  it('keys the message in International Morse at the set speed, moving the message on as each letter goes', () => {
    const { sim, courier, sender } = office('SOS');
    const u = morseUnitUs(15, 'international');
    const marks: { t0: number; len: number }[] = [];
    let downAt = 0;
    sender.key.down.on((c) => (c.value ? (downAt = c.t) : marks.push({ t0: downAt, len: c.t - downAt })));
    const sent: string[] = [];
    sender.sentChar.on((ch) => sent.push(ch));
    let done = -1;
    sender.done.on((n) => (done = n));
    sender.send('the south line');
    expect(sender.sending).toBe(true);
    sim.runToIdle();
    expect(sent).toEqual(['S', 'O', 'S']);
    expect(courier.allSent).toBe(true);
    expect(done).toBe(3);
    expect(sender.sending).toBe(false);
    expect(sender.form).toBe('... --- ...');
    // dots one unit, dashes three, after the hand settles for three units
    expect(marks.map((m) => Math.round(m.len / u))).toEqual([1, 1, 1, 3, 3, 3, 1, 1, 1]);
    expect(Math.round(marks[0].t0 / u)).toBe(3);
  });

  it('leaves 3 units between letters and 7 between words (ITU-R M.1677-1), keying exactly what the codes library times', () => {
    const text = 'SOS  HELP ME'; // two spaces are still one word space
    const { sim, courier, sender } = office(text);
    const u = morseUnitUs(15, 'international');
    const edges: { down: boolean; t: number }[] = [];
    sender.key.down.on((c) => edges.push({ down: c.value, t: c.t }));
    let doneAt = -1;
    sender.done.on(() => (doneAt = sim.now));
    sender.send('the line');
    sim.runToIdle();
    expect(courier.allSent).toBe(true);
    // the key's stretches down and up, from the first press to the last release, unit for unit as morseTiming gives them
    const stretches = edges.slice(1).map((e, i) => [edges[i].down, Math.round((e.t - edges[i].t) / u)]);
    expect(stretches).toEqual(morseTiming(text, 15, 'international').map((s) => [s.down, Math.round(s.us / u)]));
    const gaps = stretches.filter(([down]) => !down).map(([, n]) => n);
    expect(gaps.filter((n) => n === 7)).toHaveLength(2); // SOS · HELP · ME
    expect(gaps.every((n) => n === 1 || n === 3 || n === 7)).toBe(true);
    expect(sender.form).toBe('... --- ... / .... . .-.. .--. / -- .');
    // the hand comes off the key a letter gap after the last letter
    expect(Math.round((doneAt - edges[edges.length - 1].t) / u)).toBe(3);
  });

  it('a batch that ends at a space ends with a word gap; the next starts with the next word once the hand settles', () => {
    const u = morseUnitUs(15, 'international');
    // H, I and the space: the hand comes off the key a word gap after the I, and the space has gone with it
    const a = office('HI THERE');
    let lastUp = -1;
    a.sender.key.down.on((c) => !c.value && (lastUp = c.t));
    let doneAt = -1;
    a.sender.done.on(() => (doneAt = a.sim.now));
    a.sender.send('the line', 3);
    a.sim.runToIdle();
    expect(a.courier.remaining()).toBe('THERE');
    expect(Math.round((doneAt - lastUp) / u)).toBe(7);
    // picking up at the space: the T is keyed as soon as the hand has settled
    const b = office('HI THERE');
    b.sender.send('the line', 2);
    b.sim.runToIdle();
    expect(b.courier.remaining()).toBe(' THERE');
    const t0 = b.sim.now;
    let first = -1;
    b.sender.key.down.on((c) => c.value && first < 0 && (first = c.t));
    b.sender.send('the line');
    b.sim.runToIdle();
    expect(Math.round((first - t0) / u)).toBe(3);
    expect(b.courier.allSent).toBe(true);
    expect(b.sender.form).toBe('.... .. / - .... . .-. .');
  });

  it('a sign Morse has no signal for goes out as nothing and takes no time', () => {
    const { sim, courier, sender } = office('E#E');
    const u = morseUnitUs(15, 'international');
    const edges: number[] = [];
    sender.key.down.on((c) => edges.push(c.t));
    sender.send('the line');
    sim.runToIdle();
    expect(courier.allSent).toBe(true);
    expect(Math.round((edges[2] - edges[1]) / u)).toBe(3); // E, a letter gap, E
    expect(sender.form).toBe('. .');
  });

  it('closes a real circuit: current flows on the line only while the key is down', () => {
    const { sim, sender } = office('E');
    expect(sender.line.current).toBe(0);
    let peak = 0;
    sender.current.on((c) => (peak = Math.max(peak, c.value)));
    sender.send('the line');
    sim.runToIdle();
    expect(peak).toBeGreaterThan(0.03); // about 60 V through some 1,200 Ω
    expect(peak).toBeLessThan(0.06);
    expect(sender.line.current).toBe(0);
  });

  it('sends a part of the message, and stops at once when told', () => {
    const { sim, courier, sender } = office('HELLO');
    sender.send('the line', 2);
    sim.runToIdle();
    expect(courier.remaining()).toBe('LLO');
    sender.send('the line');
    sim.runFor(morseUnitUs(15, 'international') * 4); // into the first L
    sender.stop();
    sim.runToIdle();
    expect(sender.key.isDown).toBe(false);
    expect(sender.sending).toBe(false);
    expect(courier.remaining()).toBe('LLO');
  });
});
