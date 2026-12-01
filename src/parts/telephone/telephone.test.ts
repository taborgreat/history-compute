/** The telephone's parts, headless: speech, transmitter, receiver, hook, bell, generator, line noise, resampling. */
import { describe, expect, it } from 'vitest';
import { Circuit } from '../../core/circuit';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { bestCorrelation, Resampler, rms, VOICE_RATE } from './dsp';
import { LINE_KINDS, LineNoise } from './line';
import { createTelephoneSet, SOLID_BACK_CB } from './model';
import { MACHINE_RINGING, RingingMachine } from './ringing';
import { countSyllables, planWords, renderWord, VOICES, wordsPerMinute } from './speech';
import { addHeard, sampleAt, Talker } from './talk';

describe('speech, headless', () => {
  it('counts syllables the way the words are said', () => {
    const cases: [string, number][] = [
      ['arrived', 2],
      ['safely.', 2],
      ['write', 1],
      ['back', 1],
      ['soon.', 1],
      ['Monday.', 2],
      ['celebrate.', 3],
      ['the', 1],
      ['table', 2],
      ['asked', 1],
      ['lines', 1],
      ['wanted', 2],
      ['roses', 2],
      ['seven', 2],
      ['1844', 4],
      ['Watson,', 2],
    ];
    for (const [w, n] of cases) expect(countSyllables(w), w).toBe(n);
  });

  it('plans words that carry every character of the text, at a realistic speaking rate', () => {
    const text = 'I got the job at the bank! I start on Monday. Come to dinner on Sunday and we will celebrate.';
    const { lead, words } = planWords(text);
    expect(lead).toBe('');
    expect(words.reduce((s, w) => s + w.chars, 0)).toBe(Array.from(text).length);
    const wpm = wordsPerMinute(words);
    expect(wpm).toBeGreaterThan(120);
    expect(wpm).toBeLessThan(200);
    // a sentence's end pauses longer than a word's
    expect(words.find((w) => w.text === 'bank!')!.pause).toBeGreaterThan(words.find((w) => w.text === 'got')!.pause);
  });

  it('renders a voice-like word: the right length, the voice’s loudness, the same every time', () => {
    const { words } = planWords('celebrate');
    const a = renderWord('celebrate', VOICES.man, { dur: words[0].dur });
    const b = renderWord('celebrate', VOICES.man, { dur: words[0].dur });
    expect(a.length).toBe(Math.round((words[0].dur / 1e6) * VOICE_RATE));
    expect(Array.from(a)).toEqual(Array.from(b));
    const r = rms(a);
    expect(r).toBeGreaterThan(0.6);
    expect(r).toBeLessThan(3);
    // a woman's voice is higher: more zero crossings in a vowel
    const crossings = (x: Float32Array) => {
      let n = 0;
      for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 !== x[i] < 0) n++;
      return n;
    };
    const w = renderWord('aaaa', VOICES.woman, { dur: sec(0.5) });
    const m = renderWord('aaaa', VOICES.man, { dur: sec(0.5) });
    expect(crossings(w)).toBeGreaterThan(crossings(m));
  });
});

describe('the telephone set', () => {
  /** A battery, a set, and nothing else: the talking path across the battery through 200 Ω of line. */
  function bench() {
    const sim = new Sim();
    const c = new Circuit(sim, 'loop');
    const top = c.node('battery +');
    const far = c.node('line end');
    c.battery('battery', top, c.gnd, 15, 1);
    c.resistor('line', top, far, 200);
    const ring = new Circuit(sim, 'ringing');
    const rl = ring.node('line');
    const set = createTelephoneSet(sim, { name: 'set', talk: { circuit: c, a: far, b: c.gnd }, ring: { circuit: ring, a: rl, b: ring.gnd }, magneto: true });
    return { sim, c, ring, rl, set };
  }

  it('the hook closes the talking circuit when the receiver is lifted', () => {
    const { set, sim } = bench();
    expect(set.current).toBe(0);
    set.hook.lift();
    expect(set.offHook).toBe(true);
    const i = set.current;
    expect(i).toBeCloseTo(15 / (1 + 200 + SOLID_BACK_CB.ohms + 70), 4);
    sim.runFor(ms(500));
    expect(set.hook.receiver.at()).toBe(1);
    set.hook.hang();
    expect(set.current).toBe(0);
  });

  it('a finger on the hook opens the talking circuit with the receiver still up: a hook flash', () => {
    const { set, sim } = bench();
    const presses: boolean[] = [];
    const lifts: boolean[] = [];
    set.hook.pressed.on((d) => presses.push(d));
    set.hook.changed.on((off) => lifts.push(off));
    set.hook.lift();
    sim.runFor(ms(500));
    const i = set.current;
    expect(i).toBeGreaterThan(0);
    set.hook.press(true);
    expect(set.current).toBe(0); // the contacts are open …
    expect(set.offHook).toBe(true); // … but the receiver is still off the hook
    expect(set.hook.up).toBe(false);
    sim.runFor(ms(100));
    expect(set.hook.hook.at()).toBe(0); // the hook is down
    expect(set.hook.receiver.at()).toBe(1); // the receiver at the ear
    set.hook.press(false);
    expect(set.current).toBeCloseTo(i, 9);
    expect(set.hook.up).toBe(true);
    expect(presses).toEqual([true, false]);
    expect(lifts).toEqual([true]); // no hanging up in a flash
    // a finger on the hook as the receiver comes off keeps the line open until it lets go
    set.hook.hang();
    set.hook.press(true);
    set.hook.lift();
    expect(set.current).toBe(0);
    set.hook.press(false);
    expect(set.current).toBeCloseTo(i, 9);
  });

  it('the ringing machine rings a bell in bursts: 20 cycles a second, 2 s on and 4 s off', () => {
    const sim = new Sim();
    const ring = new Circuit(sim, 'ringing');
    const bus = ring.node('ringing machine');
    const machine = new RingingMachine(sim, ring, bus);
    const loop = new Circuit(sim, 'loop');
    const set = createTelephoneSet(sim, { name: 'called', talk: { circuit: loop, a: loop.node('line'), b: loop.gnd }, ring: { circuit: ring, a: bus, b: ring.gnd } });
    const strikes: number[] = [];
    set.ringer!.struck.on(() => strikes.push(sim.now));
    const bursts: [number, boolean][] = [];
    machine.ringing.on((c) => bursts.push([c.t / 1e6, c.value]));
    machine.start();
    expect(machine.active).toBe(true);
    sim.runFor(sec(11));
    machine.stop();
    sim.runFor(sec(2));
    expect(bursts).toEqual([
      [0, true],
      [2, false],
      [6, true],
      [8, false],
    ]);
    // the bell rings only in the bursts, the clapper thrown at the current's reversals
    expect(strikes.length).toBeGreaterThan(0);
    expect(strikes.every((t) => t < sec(2.05) || (t >= sec(6) && t < sec(8.05)))).toBe(true);
    const first = strikes.filter((t) => t < sec(2.05)).length;
    expect(first).toBeGreaterThan(MACHINE_RINGING.hz); // more than one strike a cycle on average
    expect(first).toBeLessThanOrEqual(MACHINE_RINGING.hz * 2 * 2 + 2); // at most two a cycle
    expect(machine.active).toBe(false);
    expect(machine.emfAt()).toBe(0);
  });

  it('the transmitter is a resistance that follows the voice: pressed in, more current', () => {
    const { set } = bench();
    const t = set.transmitter;
    expect(t.ohmsAt(0)).toBe(SOLID_BACK_CB.ohms);
    expect(t.ohmsAt(0.9)).toBeLessThan(SOLID_BACK_CB.ohms * 0.75);
    expect(t.ohmsAt(-0.9)).toBeGreaterThan(SOLID_BACK_CB.ohms * 1.6);
    set.hook.lift();
    const i0 = set.current;
    t.ohms = t.ohmsAt(0.9);
    t.commit();
    expect(set.current).toBeGreaterThan(i0);
    t.rest();
    expect(set.current).toBeCloseTo(i0, 9);
  });

  it('a voice at the mouthpiece becomes the same shape of current and comes back out of a receiver', () => {
    const { set } = bench();
    set.hook.lift();
    const { words } = planWords('Mister Watson, come here.');
    const voice: number[] = [];
    for (const w of words) voice.push(...renderWord(w.text, VOICES.man, { dur: w.dur }), ...new Array(Math.round((w.pause / 1e6) * VOICE_RATE)).fill(0));
    const V = 15;
    const rest = 1 + 200 + 70;
    const current: number[] = [];
    const ear: number[] = [];
    for (const p of voice) {
      const i = V / (rest + set.transmitter.step(p));
      current.push(i);
      ear.push(set.receiver.step(i));
    }
    // the current follows the (band-limited) voice, and so does the sound at the ear
    const dc = current.reduce((s, x) => s + x, 0) / current.length;
    const ac = current.map((x) => x - dc);
    expect(rms(ac)).toBeGreaterThan(1e-4);
    expect(Math.abs(bestCorrelation(voice, ac, 40).r)).toBeGreaterThan(0.5);
    expect(Math.abs(bestCorrelation(voice, ear, 60).r)).toBeGreaterThan(0.4);
  });

  it('the crank rings the bell at the other end: the clapper trills at twice the current’s frequency', () => {
    const sim = new Sim();
    const ring = new Circuit(sim, 'ringing');
    const a = ring.node('your end');
    const b = ring.node('far end');
    ring.resistor('line', a, b, 300);
    const dummy = new Circuit(sim, 'talk');
    const you = createTelephoneSet(sim, { name: 'you', talk: { circuit: dummy, a: dummy.node('x'), b: dummy.gnd }, ring: { circuit: ring, a, b: ring.gnd }, magneto: true });
    const friend = createTelephoneSet(sim, { name: 'friend', talk: { circuit: dummy, a: dummy.node('y'), b: dummy.gnd }, ring: { circuit: ring, a: b, b: ring.gnd } });
    you.generator!.turn(true);
    sim.runFor(sec(2));
    you.generator!.turn(false);
    const strikes = friend.ringer!.strikes;
    const hz = you.generator!.hz;
    expect(hz).toBeGreaterThan(15);
    expect(hz).toBeLessThan(18);
    // about two strikes a cycle for two seconds
    expect(strikes).toBeGreaterThan(2 * hz * 2 * 0.85);
    expect(strikes).toBeLessThan(2 * hz * 2 * 1.1);
    // your own bell is cut out while you turn the crank
    expect(you.ringer!.strikes).toBe(0);
    sim.runFor(sec(1));
    expect(friend.ringer!.strikes).toBe(strikes);
  });
});

describe('line noise', () => {
  const rmsNoise = (miles: number, kind: keyof typeof LINE_KINDS) => {
    const sim = new Sim({ seed: 3 });
    const n = new LineNoise(sim.rng, { miles, kind: LINE_KINDS[kind] });
    const xs: number[] = [];
    for (let i = 0; i < VOICE_RATE * 6; i++) xs.push(n.next(i));
    return rms(xs);
  };

  it('grows with the miles of wire', () => {
    const a = rmsNoise(2, 'iron-earth');
    const b = rmsNoise(20, 'iron-earth');
    const c = rmsNoise(60, 'iron-earth');
    expect(b).toBeGreaterThan(a * 5);
    expect(c).toBeGreaterThan(b * 2);
  });

  it('is far less on a metallic circuit than with the earth for a return', () => {
    expect(rmsNoise(20, 'iron-pair')).toBeLessThan(rmsNoise(20, 'iron-earth') * 0.2);
  });
});

describe('the microphone path', () => {
  it('resamples 48 kHz to 8 kHz and keeps a voice-band tone', () => {
    const rs = new Resampler(48000, VOICE_RATE);
    const hz = 440;
    const out: number[] = [];
    for (let k = 0; k < 48; k++) {
      const block = new Float32Array(1000);
      for (let i = 0; i < 1000; i++) block[i] = Math.sin((2 * Math.PI * hz * (k * 1000 + i)) / 48000);
      out.push(...rs.push(block));
    }
    expect(Math.abs(out.length - 8000)).toBeLessThan(3);
    let zc = 0;
    for (let i = 1; i < out.length; i++) if (out[i - 1] < 0 !== out[i] < 0) zc++;
    expect(zc / 2).toBeGreaterThan(hz * 0.98);
    expect(zc / 2).toBeLessThan(hz * 1.02);
    expect(rms(out.slice(400))).toBeGreaterThan(0.68);
  });
});

describe('a talker', () => {
  it('says words in time and reports each when it ends', () => {
    const sim = new Sim();
    const t = new Talker(sim, 'you', VOICES.man);
    const done: string[] = [];
    let finished = false;
    t.say('Hello, are you there?', { onWord: (e) => done.push(e.word.text), onDone: () => (finished = true) });
    // run a "model" block by block: ask for every sample, judge words after each block
    let n = sampleAt(sim.now);
    sim.every(ms(10), () => {
      const end = sampleAt(sim.now);
      for (; n < end; n++) {
        t.pressure(n);
        const w = t.voicing(n);
        if (w) addHeard(w, 'friend', 1e-3, 1e-5);
      }
      for (const e of t.finished()) t.deliver(e);
    });
    sim.runFor(sec(3));
    expect(done).toEqual(['Hello,', 'are', 'you', 'there?']);
    expect(finished).toBe(true);
    expect(t.busy).toBe(false);
  });
});
