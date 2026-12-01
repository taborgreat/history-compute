/**
 * B1's Done-when list, headless:
 *  - Speaking into the mic shows the current wave and plays back at the far end
 *    (the browser's microphone can't run here: a synthetic voice at 48 kHz goes
 *    through the same resampler and into the same mouthpiece the mic feeds)
 *  - A longer line adds visible and audible noise
 * plus: the adapter round-trips text; auto-carry tells the whole message and
 * picks up mid-message; nothing holds it when your friend is out; the mission
 * completes and its wall has numbers; the speaking rate is realistic; the
 * per-sample loop agrees with the circuit solver.
 */
import { describe, expect, it, vi } from 'vitest';

// whole telephone calls are simulated sample by sample: allow them time when the machine is busy
vi.setConfig({ testTimeout: 30_000 });
import { minutes, ms, sec } from '../../core/time';
import { bestCorrelation, Resampler, rms } from '../../parts/telephone/dsp';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { spokenWords } from './common';
import station from './index';
import { NEWS } from './missions';
import type { TelephoneLineModel } from './model';

function bench(params: Record<string, unknown> = {}, message = NEWS) {
  const b = mountHeadless(station, { message, params });
  return { ...b, m: b.model as TelephoneLineModel };
}

/** Ring until your friend answers and greets you; returns when they have said hello. */
function getFriendOnTheLine(b: ReturnType<typeof bench>) {
  b.m.lift();
  b.m.crank(true);
  b.sim.runFor(sec(2));
  b.m.crank(false);
  const ok = b.sim.runUntilTrue(() => b.m.friendState === 'on the line' && !b.m.talkerFriend.busy, { maxTime: b.sim.now + sec(20) });
  expect(ok).toBe(true);
}

/** A vowel-like voice at 48 kHz: a 120 Hz buzz shaped like an "ah", rising and falling as syllables. */
function syntheticVoice48k(seconds: number): Float32Array {
  const sr = 48000;
  const n = Math.round(seconds * sr);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const f0 = 120 * (1 + 0.05 * Math.sin(2 * Math.PI * 0.7 * t));
    let x = 0;
    for (let k = 1; k <= 25; k++) {
      const f = f0 * k;
      // formants near 730 and 1090 Hz (Peterson and Barney's "ah")
      const g = 1 / (1 + ((f - 730) / 120) ** 2) + 0.6 / (1 + ((f - 1090) / 140) ** 2) + 0.05;
      x += g * Math.sin(2 * Math.PI * f * t + k);
    }
    const syl = 0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * t - Math.PI / 2);
    out[i] = 0.05 * x * syl;
  }
  return out;
}

/** Feed a 48 kHz signal to the model as a microphone would: 128 frames every 2.67 ms, through the resampler. */
function speakIntoMic(b: ReturnType<typeof bench>, voice48: Float32Array): number[] {
  const rs = new Resampler(48000);
  const fed: number[] = [];
  const t0 = b.sim.now;
  for (let k = 0; k * 128 < voice48.length; k++) {
    const chunk = voice48.subarray(k * 128, (k + 1) * 128);
    b.sim.at(t0 + Math.round(((k * 128) / 48000) * 1e6), () => {
      const s = rs.push(chunk);
      fed.push(...s);
      b.m.pushMic(s);
    });
  }
  return fed;
}

describe('B1 · speaking into the mic shows the current wave and plays back at the far end', () => {
  it('a voice at the mouthpiece becomes a current wave on the line and comes out of the far earpiece', () => {
    const b = bench();
    getFriendOnTheLine(b);
    const lineTrack = b.wire.tracks.find((t) => t.def.id === 'line')!;
    const earAt = b.m.earpiece.written;
    const tStart = b.sim.now;
    const fed = speakIntoMic(b, syntheticVoice48k(1.5));
    b.sim.runFor(sec(1.6));
    // the current wave on the Wire lens: a steady current, rising and falling
    const pts = lineTrack.samples.filter((s) => s.t > tStart + ms(200) && s.t < tStart + ms(1400)).map((s) => s.v);
    expect(pts.length).toBeGreaterThan(1500); // about 2,000 points a second
    const mean = pts.reduce((s, x) => s + x, 0) / pts.length;
    expect(mean).toBeGreaterThan(20); // tens of mA flow through the loop
    const sd = Math.sqrt(pts.reduce((s, x) => s + (x - mean) ** 2, 0) / pts.length);
    expect(sd).toBeGreaterThan(0.2); // the voice swings it by tenths of a mA and more
    // the wave on the line has the voice's shape (compare at the display rate)
    const fedAt2k: number[] = [];
    for (let i = 0; i + 4 <= fed.length; i += 4) fedAt2k.push((fed[i] + fed[i + 1] + fed[i + 2] + fed[i + 3]) / 4);
    const lineAc = lineTrack.samples.filter((s) => s.t >= tStart).map((s) => s.v - mean);
    expect(Math.abs(bestCorrelation(fedAt2k.slice(200, 2600), lineAc.slice(200, 2600), 30).r)).toBeGreaterThan(0.5);
    // and the far earpiece plays the same waveform back
    const { samples } = b.m.earpiece.read(earAt);
    const ear = Array.from(samples);
    expect(rms(ear.slice(2000, 11000))).toBeGreaterThan(0.1);
    expect(Math.abs(bestCorrelation(fed.slice(2000, 11000), ear.slice(2000, 11000), 80).r)).toBeGreaterThan(0.5);
    b.dispose();
  });

  it('with your friend’s receiver on the hook the voice moves the diaphragm but no current flows', () => {
    const b = bench();
    b.m.lift();
    const tStart = b.sim.now;
    speakIntoMic(b, syntheticVoice48k(0.8));
    b.sim.runFor(sec(1));
    const mouth = b.wire.tracks.find((t) => t.def.id === 'mouth')!.samples.filter((s) => s.t > tStart);
    const line = b.wire.tracks.find((t) => t.def.id === 'line')!.samples.filter((s) => s.t > tStart);
    expect(Math.max(...mouth.map((s) => Math.abs(s.v)))).toBeGreaterThan(0.5); // the sound is there
    expect(line.filter((s) => Math.abs(s.v) > 1e-6)).toEqual([]); // the current is not
    expect(b.m.lineCurrent.value).toBe(0);
    expect(b.m.loopClosed).toBe(false);
    b.dispose();
  });
});

describe('B1 · a longer line adds visible and audible noise', () => {
  /** Both receivers off, nobody talking: the line's noise on the Wire lens (mA) and at the far earpiece. */
  function quietLine(miles: number, line = 'iron-earth') {
    const b = bench({ miles, line });
    getFriendOnTheLine(b);
    const t0 = b.sim.now + ms(300);
    const earAt = b.m.earpiece.written;
    b.sim.runFor(sec(3));
    const pts = b.wire.tracks.find((t) => t.def.id === 'line')!.samples.filter((s) => s.t > t0).map((s) => s.v);
    const mean = pts.reduce((s, x) => s + x, 0) / pts.length;
    const visible = Math.sqrt(pts.reduce((s, x) => s + (x - mean) ** 2, 0) / pts.length);
    const ear = Array.from(b.m.earpiece.read(earAt).samples).slice(2400);
    const audible = rms(ear);
    b.dispose();
    return { visible, audible, mean };
  }

  it('the trace gets rougher and the earpiece hisses louder as the miles add up', () => {
    const short = quietLine(1);
    const long = quietLine(20);
    expect(long.visible).toBeGreaterThan(short.visible * 4);
    expect(long.audible).toBeGreaterThan(short.audible * 4);
    // the long line also carries less steady current: more resistance
    expect(long.mean).toBeLessThan(short.mean);
  });

  it('the voice stands far above the noise on a short line, and is lost in it on a long one', () => {
    const snrAt = (miles: number) => {
      const b = bench({ miles });
      getFriendOnTheLine(b);
      b.m.sayMessage();
      b.sim.runUntilTrue(() => b.courier.allSent && !b.m.talkerYou.busy, { maxTime: b.sim.now + minutes(1) });
      const said = b.m.heardWords.filter((w) => w.wentOut && w.snrDb !== null);
      const snr = said.reduce((s, w) => s + (w.snrDb ?? 0), 0) / said.length;
      const lost = said.filter((w) => w.caught === false).length;
      b.dispose();
      return { snr, lost };
    };
    const near = snrAt(2);
    const far = snrAt(40);
    expect(near.snr).toBeGreaterThan(far.snr + 15);
    expect(near.snr).toBeGreaterThan(15);
    expect(far.lost).toBeGreaterThan(near.lost);
  });

  it('a metallic circuit is quieter than one wire and the earth', () => {
    const earth = quietLine(10, 'iron-earth');
    const pair = quietLine(10, 'iron-pair');
    expect(pair.visible).toBeLessThan(earth.visible * 0.3);
  });
});

describe('B1 · the message, the adapter and auto-carry', () => {
  it('the voice carries the words as said: decode(encode(text)) is the text', () => {
    const b = bench();
    const a = b.model.adapter;
    for (const t of [NEWS, 'Meet me at noon.', '  Two  spaces,\nand a line.', 'Café at 7?']) expect(a.decode(a.encode(t))).toBe(t);
    expect(a.does.hold).toBe('none');
    expect(a.does.encode).toBe('machine');
    expect(a.does.understand).toBe('person');
    expect(a.encode('Hello there.').filter((u) => u.kind === 'char').map((u) => u.code)).toEqual(['∿∿', '∿']);
  });

  it('auto-carry makes the whole call: rings, waits for an answer, tells the news, hears the reply, hangs up', () => {
    const b = bench();
    b.model.adapter.carry!();
    b.sim.runToIdle();
    expect(b.message.sent).toBe(Array.from(NEWS).length);
    expect(b.message.received).toBe(NEWS);
    expect(b.m.stats.answered).toBe(1);
    expect(b.m.stats.rings).toBeGreaterThan(0);
    expect(b.m.you.offHook).toBe(false);
    expect(b.m.friend.offHook).toBe(false);
    const steps = new Set(b.message.trail.filter((t) => t.station === 'b1').map((t) => t.step));
    for (const s of ['send', 'encode', 'carry', 'deliver', 'decode', 'understand', 'reply'] as const) expect(steps.has(s), s).toBe(true);
    expect(steps.has('hold')).toBe(false);
    expect(b.message.trail.find((t) => t.step === 'reply')!.by).toBe('person');
  });

  it('picks up mid-message from where another machine stopped', () => {
    const thread = new ThreadStore(null);
    const msg = thread.write(NEWS);
    thread.mutate(() => {
      msg.sent = 13; // "I got the job" went by some other machine
      msg.received = 'I GOT THE JOB';
    });
    const b = mountHeadless(station, { thread });
    expect(b.courier.peek()).toBe(' ');
    b.model.adapter.carry!({ maxChars: 15 });
    b.sim.runToIdle();
    expect(msg.sent).toBe(28);
    expect(msg.received).toBe('I GOT THE JOB at the bank! I');
  });

  it('the speaker talks at a realistic rate', () => {
    const b = bench();
    b.model.adapter.carry!();
    b.sim.runToIdle();
    const s = b.m.stats;
    const wpm = s.messageWords / ((s.messageEndedAt! - s.messageStartedAt!) / 60e6);
    expect(s.messageWords).toBe(spokenWords(NEWS).length);
    expect(wpm).toBeGreaterThan(120);
    expect(wpm).toBeLessThan(200);
  });

  it('nothing holds it: with your friend out, the bell rings in an empty room and no word goes out', () => {
    const b = bench({ friendHome: false });
    b.model.adapter.carry!();
    b.sim.runToIdle();
    expect(b.m.stats.ringsWhileOut).toBeGreaterThanOrEqual(5);
    expect(b.m.friend.ringer!.strikes).toBeGreaterThan(100);
    expect(b.message.sent).toBe(0);
    expect(b.message.received).toBe('');
    // say it anyway: the words go nowhere
    b.m.sayMessage();
    b.sim.runToIdle();
    expect(b.m.stats.wordsIntoDeadLine).toBe(spokenWords(NEWS).length);
    expect(b.message.sent).toBe(0);
  });

  it('the line current computed sample by sample is the circuit solver’s', () => {
    const b = bench({ miles: 7, cells: 14 });
    getFriendOnTheLine(b);
    b.sim.runFor(ms(500));
    const solved = b.m.you.current;
    expect(solved).toBeGreaterThan(0.01);
    // the block's average includes a little noise; the steady current is the solver's to a few parts in a thousand
    expect(Math.abs(b.m.lineCurrent.value - solved) / solved).toBeLessThan(0.01);
    expect(b.m.workingCurrent()).toBeCloseTo(solved, 4);
  });
});

describe('B1 · the mission', () => {
  it('tell the news, then find there is nowhere for a message to wait', () => {
    const b = bench();
    const run = b.mission('news');
    expect(run.check()).toBe(false);
    b.model.adapter.carry!();
    b.sim.runToIdle();
    run.check();
    expect(run.state.goals.slice(0, 2)).toEqual([true, true]);
    expect(b.m.friendState).toBe('out');
    for (let i = 0; i < 3; i++) {
      b.m.crank(true);
      b.sim.runFor(sec(2));
      b.m.crank(false);
      b.sim.runFor(sec(3));
    }
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/You said 2\d words in \d+\.\d seconds/);
    expect(wall).toMatch(/You rang 3 times/);
    expect(wall).toMatch(/nowhere|Nothing on the line can hold/);
  });
});
