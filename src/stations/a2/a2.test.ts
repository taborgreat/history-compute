/**
 * A2's Done-when list, headless:
 *  - keyed letters are decoded correctly at 5 to 25 words per minute
 *  - a line too long for a direct signal works again when a relay is added
 *  - the relay's Inside view shows two separate circuits, one switching the other
 *    (headless: the relay's coil and its contact are in different circuits, and
 *    the local battery's current flows only when the line current pulls it in)
 * plus: the adapter round-trips text through the real code; auto-carry picks up
 * mid-message; the missions complete; the quadruplex carries four at once.
 */
import { describe, expect, it } from 'vitest';
import { encodeMorse, morseTiming, type MorseVariant } from '../../codes';
import { days, minutes, ms, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import type { QuadModel, SimplexModel } from './model';
import { TELEGRAM } from './missions';
import { asReceived } from './quad';

const PANGRAM = 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG 1844';

function simplex(version: 'v1' | 'v2', message: string, params: Record<string, unknown> = {}) {
  const b = mountHeadless(station, { version, message, params });
  return { ...b, m: b.model as SimplexModel };
}

/** Key `text` by hand through model.press, every stretch off by up to ±jitter (uniform), from the sim's seeded rng. */
function keyByHand(b: ReturnType<typeof simplex>, text: string, wpm: number, variant: MorseVariant, jitter: number) {
  let t = b.sim.now + ms(200);
  for (const s of morseTiming(text, wpm, variant)) {
    const us = s.us * (1 + (b.sim.rng.next() * 2 - 1) * jitter);
    if (s.down) {
      b.sim.at(t, () => b.m.press(true));
      b.sim.at(t + us, () => b.m.press(false));
    }
    t += us;
  }
}

describe('A2 · keyed letters are decoded correctly at 5 to 25 words per minute', () => {
  for (const variant of ['american', 'international'] as MorseVariant[]) {
    for (const wpm of [5, 10, 15, 20, 25]) {
      it(`${variant} at ${wpm} wpm, through key, line, relay, sounder and the clerk's ear`, () => {
        const b = simplex('v2', PANGRAM, { wpm, variant });
        b.model.adapter.carry!();
        b.sim.runToIdle();
        expect(b.message.received).toBe(asReceived(PANGRAM, variant));
        expect(b.message.sent).toBe(Array.from(PANGRAM).length);
      });
    }
  }

  it('keyed by a human hand, a little uneven (±8% International, ±5% American), at 5 to 25 wpm', () => {
    for (const [variant, jitter] of [
      ['international', 0.08],
      ['american', 0.05],
    ] as [MorseVariant, number][]) {
      for (const wpm of [5, 12, 18, 25]) {
        const b = simplex('v2', PANGRAM, { wpm, variant });
        keyByHand(b, PANGRAM, wpm, variant, jitter);
        b.sim.runToIdle();
        expect(b.message.received, `${variant} ${wpm} wpm`).toBe(asReceived(PANGRAM, variant));
      }
    }
  });

  it('v1: the register embosses the strip and the clerk reads it by eye', () => {
    const b = simplex('v1', 'WHAT HATH GOD WROUGHT');
    expect(b.m.net.office).toBeNull(); // 1844: the register is in the line
    b.model.adapter.carry!();
    b.sim.runToIdle();
    expect(b.message.received).toBe('WHAT HATH GOD WROUGHT');
    const reg = b.m.net.instrument as import('../../parts/register/model').Register;
    // one embossed mark for every dot and dash: 48 in American Morse
    const marks = encodeMorse('WHAT HATH GOD WROUGHT', { variant: 'american' }).reduce((n, u) => n + Array.from(u.code).filter((c) => c !== ' ' && c !== '/').length, 0);
    expect(marks).toBe(48);
    expect(reg.marks.length).toBe(marks);
    expect(reg.marks.every((k) => k.to !== null && k.to > k.from)).toBe(true);
    expect(b.message.trail.some((t) => t.step === 'hold' && t.by === 'machine' && t.who === 'the register')).toBe(true);
  });
});

describe('A2 · a line too long for a direct signal works again when a relay is added', () => {
  it('40 miles on six cells: silent with the sounder in the line, clear with the relay', () => {
    const direct = simplex('v2', 'SOS', { relay: false, cells: 6, miles: 40 });
    direct.model.adapter.carry!();
    direct.sim.runToIdle();
    expect(direct.m.net.instrument.magnet.pulls).toBe(0);
    expect(direct.message.received).toBe('');
    expect(direct.m.desk.phase).toBe('nothing came');

    const relayed = simplex('v2', 'SOS', { relay: true, cells: 6, miles: 40 });
    relayed.model.adapter.carry!();
    relayed.sim.runToIdle();
    expect(relayed.message.received).toBe('SOS');
  });

  it('the same model, the relay cut in from the Code lens: the next telegram gets through', () => {
    const b = simplex('v2', 'SOS', { relay: false });
    b.m.press(true);
    b.sim.runFor(ms(100));
    const iDirect = b.m.lineCurrent.value;
    expect(iDirect).toBeGreaterThan(0.01); // about 15 mA reaches Baltimore …
    expect(iDirect).toBeLessThan(0.07); // … but the 20 Ω main-line sounder needs 70 mA to pull in
    expect(b.m.net.instrument.magnet.side).toBe('back');
    b.m.press(false);
    b.m.configure({ relay: true });
    b.m.press(true);
    b.sim.runFor(ms(100));
    expect(b.m.net.office!.relay.operated.value).toBe(true);
    expect(b.m.net.instrument.magnet.side).toBe('front');
    b.m.press(false);
  });

  it('a short line works direct; a long one needs the relay; a very long one needs repeaters', () => {
    const works = (p: Record<string, unknown>) => {
      const b = simplex('v2', 'EE', p);
      b.model.adapter.carry!();
      b.sim.runToIdle();
      return b.message.received === 'EE';
    };
    expect(works({ relay: false, miles: 5, cells: 6 })).toBe(true);
    expect(works({ relay: false, miles: 40, cells: 6 })).toBe(false);
    expect(works({ relay: true, miles: 40, cells: 6 })).toBe(true);
    expect(works({ relay: true, miles: 300, cells: 6 })).toBe(false);
    expect(works({ relay: true, miles: 300, cells: 6, repeaters: 3 })).toBe(true);
    // or enough battery: Prescott's fifty cups work a relay at hundreds of miles
    expect(works({ relay: true, miles: 300, cells: 50 })).toBe(true);
  });

  it('v1: the 1844 register needs its eighty cups; with a relay a few cells do', () => {
    const works = (p: Record<string, unknown>) => {
      const b = simplex('v1', 'EE', p);
      b.model.adapter.carry!();
      b.sim.runToIdle();
      return b.message.received === 'EE';
    };
    expect(works({ cells: 80 })).toBe(true);
    expect(works({ cells: 20 })).toBe(false);
    expect(works({ cells: 6, relay: true })).toBe(true);
  });
});

describe("A2 · the relay's two separate circuits, one switching the other", () => {
  it('the coil is in the line circuit, the contact in the local circuit, each with its own battery', () => {
    const b = simplex('v2', 'E');
    const office = b.m.net.office!;
    const line = b.m.net.sections[0].circuit;
    expect(office.relay.coils[0].circuit).toBe(line);
    expect(office.contact.circuit).toBe(office.circuit);
    expect(office.circuit).not.toBe(line);
    expect(b.m.net.instrument.coil.circuit).toBe(office.circuit);
    expect(office.battery.circuit).toBe(office.circuit);
    // no component of one circuit is in the other
    for (const c of line.components) expect(office.circuit.components).not.toContain(c);

    b.m.press(true);
    b.sim.runFor(ms(60));
    const lineMa = office.relay.coils[0].current * 1000;
    const localMa = office.battery.current * 1000;
    expect(lineMa).toBeGreaterThan(6);
    expect(lineMa).toBeLessThan(20); // a weak current in the line …
    expect(localMa).toBeGreaterThan(300); // … switches a strong one from the local battery
    expect(b.m.net.instrument.magnet.side).toBe('front');
    b.m.press(false);
    b.sim.runFor(ms(60));
    expect(office.battery.current).toBeLessThan(1e-6); // only the solver's tiny leak
  });
});

describe('A2 · the message', () => {
  it('the adapter round-trips text through the real code, capitals only', () => {
    const b = simplex('v2', 'x');
    const a = b.model.adapter;
    expect(a.code).toBe('Morse (American)');
    expect(a.decode(a.encode('What hath God wrought'))).toBe('WHAT HATH GOD WROUGHT');
    expect(a.encode('SOS').map((u) => u.code)).toEqual(['...', '. .', '...']);
    expect(a.does.encode).toBe('person');
    expect(a.does.decode).toBe('person');
    expect(a.does.send).toBe('machine');
    expect(a.does.carry).toBe('machine');
    expect(a.does.deliver).toBe('person');
    b.m.configure({ variant: 'international' });
    expect(a.code).toBe('Morse (International)');
    expect(a.encode('SOS').map((u) => u.code)).toEqual(['...', '---', '...']);
  });

  it('a whole telegram: sent, copied by ear, and delivered by the messenger boy, every step on the trail', () => {
    const b = simplex('v2', 'What hath God wrought');
    const msg = b.message;
    b.model.adapter.carry!();
    b.sim.runToIdle();
    expect(msg.received).toBe('WHAT HATH GOD WROUGHT');
    expect(b.m.desk.phase).toBe('delivered');
    const who = (step: string) => msg.trail.find((t) => t.step === step && t.station === 'a2');
    expect(who('encode')?.by).toBe('person');
    expect(who('encode')?.form).toContain('.--');
    expect(who('send')?.by).toBe('machine');
    expect(who('carry')?.who).toContain('relay');
    expect(who('decode')?.form).toBe('WHAT HATH GOD WROUGHT');
    expect(who('deliver')?.who).toBe('a messenger boy');
    expect(who('understand')?.by).toBe('person');
    expect(msg.step).toBe('understand');
    // the boy walked 1.2 km at 5 km/h
    expect(b.m.desk.boyArrives! - b.m.desk.boyDeparts!).toBeCloseTo(minutes(14.4), -3);
  });

  it('auto-carry picks up mid-message on a second visit, and the far end receives one message', () => {
    const thread = new ThreadStore(null);
    const first = mountHeadless(station, { version: 'v2', thread, message: 'Meet me at noon at the depot' });
    const msg = first.message;
    first.model.adapter.carry!({ maxChars: 10 }); // 'Meet me at' — the last letter ends a word
    first.sim.runToIdle();
    expect(msg.sent).toBeGreaterThanOrEqual(10);
    expect(msg.received).toBe('MEET ME AT');
    expect(msg.trail.some((t) => t.step === 'deliver')).toBe(false);

    const second = mountHeadless(station, { version: 'v2', thread });
    second.model.adapter.carry!();
    second.sim.runToIdle();
    expect(msg.sent).toBe(Array.from(msg.text).length);
    expect(msg.received).toBe('MEET ME AT NOON AT THE DEPOT');
    expect(msg.trail.some((t) => t.step === 'deliver')).toBe(true);
  });

  it('picks up in the middle of a word too', () => {
    const thread = new ThreadStore(null);
    const first = mountHeadless(station, { version: 'v2', thread, message: 'NOON AT THE DEPOT' });
    first.model.adapter.carry!({ maxChars: 6 }); // 'NOON A'
    first.sim.runToIdle();
    const second = mountHeadless(station, { version: 'v2', thread });
    second.model.adapter.carry!();
    second.sim.runToIdle();
    expect(first.message.received).toBe('NOON AT THE DEPOT');
  });

  it('trying the key before the telegram is line chatter, not part of it', () => {
    const b = simplex('v2', 'SOS');
    keyByHand(b, 'EEE', 15, 'american', 0);
    b.sim.runFor(sec(5));
    expect(b.message.received).toBe('');
    expect(b.m.desk.chatter).toContain('EEE');
    b.model.adapter.carry!();
    b.sim.runToIdle();
    expect(b.message.received).toBe('SOS');
  });

  it('the Paper lens gets one row per key event', () => {
    const b = simplex('v2', 'SOS');
    b.model.adapter.carry!();
    b.sim.runToIdle();
    const presses = morseTiming('SOS', 15, 'american').filter((s) => s.down).length;
    expect(b.paper.rows.length).toBe(presses * 2);
    const down = b.paper.rows.find((r) => r.cells.key === 'down')!;
    expect(down.cells.relay).toBe('pulled');
    expect(down.cells.inst).toBe('down');
    expect(Number(down.cells.line)).toBeGreaterThan(10);
  });

  it('the Wire lens marks dots and dashes, letters and words under the sounder', () => {
    const b = simplex('v2', 'SOS SOS');
    b.model.adapter.carry!();
    b.sim.runToIdle();
    const t = b.wire.tracks.find((x) => x.def.id === 'sounder')!;
    expect(t.marks.filter((m) => m.layer === 1).map((m) => m.text).join('')).toBe('SOSSOS');
    expect(t.marks.filter((m) => m.layer === 2).map((m) => m.text)).toContain('SOS');
    expect(t.marks.filter((m) => m.layer === 0).length).toBe(16); // S ... and O . . in American: 8 marks a word
  });
});

describe('A2 · v3 Edison’s quadruplex: four telegrams on one wire', () => {
  it('all four sides carry their telegrams at once, each copied correctly at the far end', () => {
    const b = mountHeadless(station, { version: 'v3', message: 'What hath God wrought' });
    const q = b.model as QuadModel;
    q.adapter.carry!();
    b.sim.runToIdle();
    expect(b.message.received).toBe('WHAT HATH GOD WROUGHT');
    for (const ch of q.channels.slice(1)) expect(ch.clerk.copy.trim(), ch.label).toBe(asReceived(ch.traffic!.text, 'american'));
    // they really overlapped in time
    const spans = q.channels.map((c) => [c.sender.startedAt!, c.sender.finishedAt!]);
    expect(Math.max(...spans.map((s) => s[0]))).toBeLessThan(Math.min(...spans.map((s) => s[1])));
  });

  it('all four sides decode correctly at 5 to 25 wpm in both codes, kicks and all', () => {
    for (const variant of ['american', 'international'] as MorseVariant[]) {
      for (const wpm of [5, 15, 25]) {
        const b = mountHeadless(station, { version: 'v3', message: 'What hath God wrought', params: { wpm, variant } });
        const q = b.model as QuadModel;
        q.adapter.carry!();
        b.sim.runToIdle();
        expect(b.message.received, `${variant} ${wpm}`).toBe('WHAT HATH GOD WROUGHT');
        for (const ch of q.channels.slice(1)) expect(ch.clerk.copy.trim(), `${variant} ${wpm} ${ch.label}`).toBe(asReceived(ch.traffic!.text, variant));
        expect(q.kicks.W + q.kicks.B).toBeGreaterThan(10); // the kicks happened, and none reached a sounder
      }
    }
  });

  it('polarity and strength are independent: the polar relay follows the pole changer, the neutral relay the transmitter', () => {
    const b = mountHeadless(station, { version: 'v3', message: 'x' });
    const q = b.model as QuadModel;
    const W = q.ends.W;
    const B = q.ends.B;
    const settle = () => b.sim.runFor(ms(80));
    settle();
    expect(B.polarRelay.side).toBe('back');
    expect(B.neutralRelay.operated.value).toBe(false);
    W.keys.polar.press(true);
    settle();
    expect(B.polarRelay.side).toBe('front');
    expect(B.neutralRelay.operated.value).toBe(false);
    W.keys.neutral.press(true);
    settle();
    expect(B.polarRelay.side).toBe('front');
    expect(B.neutralRelay.operated.value).toBe(true);
    W.keys.polar.press(false);
    settle();
    expect(B.polarRelay.side).toBe('back');
    expect(B.neutralRelay.operated.value).toBe(true);
    // Washington's own relays never moved: the duplex balance
    expect(W.polarRelay.magnet.pulls).toBe(0);
    expect(W.neutralRelay.magnet.pulls).toBe(0);
  });

  it('a reversal under strong current kicks the neutral relay, and the repeating sounder rides over it', () => {
    const b = mountHeadless(station, { version: 'v3', message: 'x' });
    const q = b.model as QuadModel;
    const W = q.ends.W;
    const B = q.ends.B;
    W.keys.neutral.press(true);
    b.sim.runFor(ms(100));
    expect(B.sounders.neutral.down.value).toBe(true);
    const before = B.sounders.neutral.magnet.pulls;
    W.keys.polar.press(true);
    b.sim.runFor(ms(100));
    W.keys.polar.press(false);
    b.sim.runFor(ms(100));
    expect(q.kicks.B).toBeGreaterThanOrEqual(1);
    expect(B.sounders.neutral.down.value).toBe(true);
    expect(B.sounders.neutral.magnet.pulls).toBe(before); // never let go
  });

  it('with the artificial line out of balance, your own sending reaches your own relays', () => {
    const b = mountHeadless(station, { version: 'v3', message: 'x', params: { balance: 0.4 } });
    const q = b.model as QuadModel;
    q.ends.W.keys.neutral.press(true);
    b.sim.runFor(ms(100));
    expect(q.ends.W.neutralRelay.operated.value).toBe(true);
  });

  it('auto-carry works the polar side and starts the other three', () => {
    const b = mountHeadless(station, { version: 'v3', message: 'SOS' });
    const q = b.model as QuadModel;
    q.adapter.carry!({ maxChars: 3 });
    b.sim.runUntilTrue(() => b.message.received.length >= 3, { maxTime: days(1) });
    expect(b.message.received).toBe('SOS');
    expect(q.trafficStarted).toBe(true);
  });
});

describe('A2 · missions', () => {
  it('the telegram mission: 30 words keyed at 15 wpm reach your friend before the 5:00 train', () => {
    const b = mountHeadless(station, { version: 'v2' });
    const run = b.mission('telegram');
    expect(b.message.text).toBe(TELEGRAM);
    expect(TELEGRAM.trim().split(/\s+/).length).toBe(30);
    run.check();
    expect(run.state.complete).toBe(false);
    b.model.adapter.carry!();
    b.sim.runToIdle();
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/30 words in \d+ min/);
    expect(wall).toMatch(/one telegram at a time/);
    expect(b.sim.timeOfDay(b.model.desk.deliveredAt!)!).toBeLessThan(17);
  });

  it('the quadruplex mission: four senders share one wire', () => {
    const b = mountHeadless(station, { version: 'v3' });
    const run = b.mission('quadruplex');
    b.model.adapter.carry!();
    b.sim.runToIdle();
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.wallText('')).toMatch(/Four telegrams, \d+ words/);
  });
});
