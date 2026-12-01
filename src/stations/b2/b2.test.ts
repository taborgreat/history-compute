/**
 * B2's Done-when list, headless:
 *  - Two phones connect only after the operator patches them, and both can talk
 * plus the build list (lamps on lift; drag cords to connect; ring; disconnect;
 * the operator can listen in), the adapter, auto-carry from mid-message, and
 * the mission with its wall.
 */
import { describe, expect, it, vi } from 'vitest';

// whole telephone calls are simulated sample by sample: allow them time when the machine is busy
vi.setConfig({ testTimeout: 30_000 });
import { minutes, ms, sec } from '../../core/time';
import type { WordEvent } from '../../parts/telephone/talk';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { FRIEND, MISSION_TEXT, YOU } from './common';
import station from './index';
import type { ExchangeModel } from './model';

function exchange(params: Record<string, unknown> = {}, message = MISSION_TEXT) {
  const b = mountHeadless(station, { message, params: { traffic: false, ...params } });
  return { ...b, m: b.model as ExchangeModel };
}

/** Have line k say something; returns, per word, who caught it. */
function speak(b: ReturnType<typeof exchange>, k: number, text: string): { word: string; heardBy: Map<string, boolean> }[] {
  const out: { word: string; heardBy: Map<string, boolean> }[] = [];
  const off = b.m.talkers[k].said.on((e: WordEvent) => out.push({ word: e.word.text, heardBy: new Map(e.caught ?? []) }));
  b.m.talkers[k].say(text, { tag: 'test' });
  b.m.pushMic([]); // wake the clock of sound
  b.sim.runUntilTrue(() => !b.m.talkers[k].busy, { maxTime: b.sim.now + sec(20) });
  off();
  return out;
}

describe('B2 · two phones connect only after the operator patches them, and both can talk', () => {
  it('lifted receivers alone are not connected; patched with a cord, each hears the other', () => {
    const b = exchange({ operator: 'you' });
    const you = b.m.phones[YOU];
    const friend = b.m.phones[FRIEND];
    you.hook.lift();
    friend.hook.lift();
    b.sim.runFor(ms(100));
    expect(b.m.board.lineLampLit(YOU)).toBe(true);
    expect(b.m.board.lineLampLit(FRIEND)).toBe(true);
    // not patched: your words reach no one, and your friend's receiver stays quiet
    const before = speak(b, YOU, 'Hello, can you hear me?');
    expect(before.length).toBe(5);
    for (const w of before) expect(w.heardBy.has(`line:${FRIEND}`)).toBe(false);
    expect(b.m.board.connected(YOU, FRIEND)).toBe(false);

    // the operator patches them: the answering plug into 12, the calling plug into 15
    expect(b.m.plug(0, 'answer', YOU)).toBe(true);
    expect(b.m.plug(0, 'call', FRIEND)).toBe(true);
    b.sim.runFor(ms(100));
    expect(b.m.board.connected(YOU, FRIEND)).toBe(true);
    expect(b.m.board.lineLampLit(YOU)).toBe(false); // the cut-off relays put the line lamps out
    const after = speak(b, YOU, 'Hello, can you hear me?');
    for (const w of after) expect(w.heardBy.get(`line:${FRIEND}`), w.word).toBe(true);
    // and the other way
    const back = speak(b, FRIEND, 'Yes, I hear you clearly.');
    for (const w of back) expect(w.heardBy.get(`line:${YOU}`), w.word).toBe(true);
    // the operator is not on the line with her listening key normal
    for (const w of [...after, ...back]) expect(w.heardBy.has('op')).toBe(false);
  });

  it('the voice current really crosses the cord: your friend’s receiver moves only once patched', () => {
    const b = exchange({ operator: 'you' });
    b.m.phones[YOU].hook.lift();
    b.m.phones[FRIEND].hook.lift();
    b.sim.runFor(sec(1.2)); // the click of the loop closing dies away
    const level = (text: string) => {
      let peak = 0;
      b.m.talkers[YOU].say(text);
      b.m.pushMic([]);
      while (b.m.talkers[YOU].busy) {
        b.sim.runFor(ms(10));
        peak = Math.max(peak, b.m.phones[FRIEND].receiver.level);
      }
      return peak;
    };
    const unpatched = level('Are you there?');
    b.m.plug(1, 'answer', YOU);
    b.m.plug(1, 'call', FRIEND);
    b.sim.runFor(sec(1.2));
    const patched = level('Are you there?');
    expect(unpatched).toBeLessThan(1e-5);
    expect(patched).toBeGreaterThan(1e-4);
  });
});

describe('B2 · lamps, cords, ringing, listening, disconnect', () => {
  it('lamps on lift; ring; the called party answers; both hang up and both lamps light', () => {
    const b = exchange({ operator: 'you' });
    b.m.phones[YOU].hook.lift();
    b.sim.runFor(ms(50));
    expect(b.m.board.lineLampLit(YOU)).toBe(true);
    b.m.plug(2, 'answer', YOU);
    b.m.plug(2, 'call', FRIEND);
    b.sim.runFor(ms(50));
    expect(b.m.board.supervisoryLit(2, 'call')).toBe(true); // your friend is on the hook
    b.m.setRinging(2, true);
    b.sim.runFor(sec(1.5));
    b.m.setRinging(2, false);
    expect(b.m.phones[FRIEND].ringer!.strikes).toBeGreaterThan(30);
    // your friend hears it and comes
    b.sim.runUntilTrue(() => b.m.phones[FRIEND].offHook, { maxTime: b.sim.now + sec(10) });
    expect(b.m.phones[FRIEND].offHook).toBe(true);
    b.sim.runFor(ms(100));
    expect(b.m.board.supervisoryLit(2, 'call')).toBe(false);
    b.m.hang();
    b.sim.runFor(sec(3)); // your friend hears the line go dead and hangs up too
    expect(b.m.phones[FRIEND].offHook).toBe(false);
    expect(b.m.board.supervisoryLit(2, 'answer')).toBe(true);
    expect(b.m.board.supervisoryLit(2, 'call')).toBe(true);
  });

  it('with her listening key thrown the operator hears every word; restored, none', () => {
    const b = exchange({ operator: 'you' });
    b.m.phones[YOU].hook.lift();
    b.m.phones[FRIEND].hook.lift();
    b.m.plug(0, 'answer', YOU);
    b.m.plug(0, 'call', FRIEND);
    b.m.setListening(0, true);
    b.sim.runFor(ms(100));
    const heard = speak(b, YOU, 'This is a secret.');
    for (const w of heard) expect(w.heardBy.get('op'), w.word).toBe(true);
    b.m.setListening(0, false);
    const unheard = speak(b, YOU, 'This is a secret.');
    for (const w of unheard) expect(w.heardBy.has('op')).toBe(false);
  });

  it('the operator works a whole call: answers the lamp, asks the number, rings, leaves, takes the cords down', () => {
    const b = exchange();
    b.model.adapter.carry!();
    b.sim.runToIdle();
    const s = b.m.stats;
    expect(b.message.received).toBe(MISSION_TEXT);
    expect(s.requested).toBe('15');
    const answer = (s.answeredAt! - s.lampLitAt!) / 1e6;
    expect(answer).toBeGreaterThan(2);
    expect(answer).toBeLessThan(5.5);
    expect(s.connectedAt).not.toBeNull();
    expect(s.friendAnsweredAt).not.toBeNull();
    expect(s.clearedAt).not.toBeNull();
    // every cord back on the shelf, every lamp dark
    for (const p of b.m.board.pairs) expect([p.answer.jack, p.call.jack]).toEqual([null, null]);
    for (const l of b.m.board.lines) expect(b.m.board.lineLampLit(l.index)).toBe(false);
    const route = b.message.trail.find((t) => t.step === 'route');
    expect(route?.by).toBe('person');
    expect(route?.who).toBe('the operator');
    expect(b.message.trail.some((t) => t.step === 'reply' && t.by === 'person')).toBe(true);
  });
});

describe('B2 · you in the operator’s seat', () => {
  it('a caller tells you the number when you come on the line; you connect, ring, and take the cords down', () => {
    const b = exchange({ operator: 'you', traffic: true });
    const GROCER = 2;
    const MILL = 3;
    // the grocer lifts his receiver at 2 s: his lamp lights
    b.sim.runUntilTrue(() => b.m.board.lineLampLit(GROCER), { maxTime: sec(5) });
    expect(b.m.board.lineLampLit(GROCER)).toBe(true);
    // you answer: the rear plug into 13, the listening key over
    b.m.plug(0, 'answer', GROCER);
    b.m.setListening(0, true);
    // he asks for the mill, and you hear it
    let asked: string | null = null;
    const off = b.m.talkers[GROCER].said.on((e) => {
      if (e.utterance.tag === 'number' && e.caught?.get('op')) asked = e.utterance.text;
    });
    b.sim.runUntilTrue(() => asked !== null, { maxTime: b.sim.now + sec(10) });
    off();
    expect(asked).toBe('Fourteen, please.');
    // the front plug into 14, and ring
    b.m.plug(0, 'call', MILL);
    b.m.setRinging(0, true);
    b.sim.runFor(sec(1.5));
    b.m.setRinging(0, false);
    b.sim.runUntilTrue(() => b.m.phones[MILL].offHook, { maxTime: b.sim.now + sec(10) });
    b.m.setListening(0, false);
    // they talk, say goodbye and hang up: both lamps light
    b.sim.runUntilTrue(() => b.m.board.supervisoryLit(0, 'answer') && b.m.board.supervisoryLit(0, 'call'), { maxTime: b.sim.now + minutes(1) });
    expect(b.m.board.supervisoryLit(0, 'answer')).toBe(true);
    expect(b.m.board.supervisoryLit(0, 'call')).toBe(true);
    expect(b.m.subs[GROCER].state).toBe('idle');
    b.m.plug(0, 'answer', null);
    b.m.plug(0, 'call', null);
    expect(b.m.board.freePair()).toBe(0);
  });

  it('give her back her seat and she takes up the lamps already lit', () => {
    const b = exchange({ operator: 'you' });
    b.m.lift();
    b.sim.runFor(sec(3));
    expect(b.m.board.lineLampLit(YOU)).toBe(true);
    expect(b.m.stats.answeredAt).toBeNull();
    b.m.configure({ operator: 'auto' });
    b.sim.runUntilTrue(() => b.m.stats.answeredAt !== null, { maxTime: b.sim.now + sec(10) });
    expect(b.m.board.lines[YOU].plugged?.end).toBe('answer');
  });
});

describe('B2 · the adapter and auto-carry', () => {
  it('a person routes it; nothing holds it; the voice round-trips', () => {
    const b = exchange();
    const a = b.model.adapter;
    expect(a.does.route).toBe('person');
    expect(a.does.hold).toBe('none');
    for (const t of [MISSION_TEXT, 'Meet me at noon.']) expect(a.decode(a.encode(t))).toBe(t);
  });

  it('picks up mid-message, with other subscribers calling too', () => {
    const thread = new ThreadStore(null);
    const msg = thread.write(MISSION_TEXT);
    thread.mutate(() => {
      msg.sent = 9;
      msg.received = 'MEET ME A';
    });
    const b = mountHeadless(station, { thread });
    b.model.adapter.carry!({ maxChars: 16 });
    b.sim.runUntilTrue(() => msg.sent >= 25, { maxTime: minutes(3) });
    b.sim.runToIdle();
    expect(msg.sent).toBe(25);
    expect(msg.received).toBe('MEET ME At the bandstand ');
  });
});

describe('B2 · the mission', () => {
  it('reach your friend: the operator was in the middle, and heard some of it', () => {
    const b = mountHeadless(station, {});
    const m = b.model as ExchangeModel;
    const run = b.mission('privately');
    run.check();
    expect(run.state.complete).toBe(false);
    b.model.adapter.carry!();
    b.sim.runToIdle();
    run.check();
    expect(run.state.goals).toEqual([true, true, true, true]);
    expect(run.state.complete).toBe(true);
    expect(m.stats.operatorHeard.length).toBeGreaterThan(0);
    const wall = run.wallText('');
    expect(wall).toMatch(/the operator answered \d+\.\d s later/);
    expect(wall).toMatch(/she put the call through \d+\.\d s after you asked/);
    expect(wall).toMatch(/heard \d+ of your \d+ words/);
    expect(wall).toMatch(/Strowger/);
  });
});
