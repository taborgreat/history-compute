/**
 * J2's Done-when list, headless:
 *  - Burn, run, erase, re-burn works, and the cell view shows charge leaving under UV
 * plus: the 1702A's numbers (erased reads 00H, 32 loops of 3 ms at a word every
 * 15 ms, the dose and the lamps), the board's software-timed 110 baud, the
 * adapter's code, auto-carry from mid-message, a message too long for the chip,
 * and the mission.
 */
import { describe, expect, it } from 'vitest';
import { days, minutes, ms, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { bannerCapacity, bannerImage, bannerText } from './board';
import { CELLS, READ_THRESHOLD, WORDS } from './eprom';
import { ERASE_DOSE, eraseTime, recommendedTimer, UV_LAMPS } from './eraser';
import { NEW_BANNER } from './missions';
import { OLD_BANNER, type J2Model } from './model';
import { BURN_US, PROGRAM_SPEC } from './programmer';
import { electronsFor } from './view-cells';
import station from './index';

type B = ReturnType<typeof mountHeadless<J2Model>>;

/** Move the chip and wait until the engineer has put it down. */
function move(b: B, to: 'programmer' | 'eraser' | 'board' | 'bench') {
  const r = b.model.moveChip(to);
  expect(r.ok, r.why).toBe(true);
  b.sim.runUntilTrue(() => b.model.where === to && !b.model.engineer.busy, { maxTime: b.sim.now + minutes(1) });
  expect(b.model.where).toBe(to);
}

function runBoard(b: B, expect1: string) {
  const before = b.model.stats().banners.length;
  b.model.resetBoard();
  // until the 8008 has sent the closing CR LF and halted, and the Teletype has struck the last letter
  b.sim.runUntilTrue(() => b.model.stats().banners.length > before && b.model.board.cpu.halted, { maxTime: b.sim.now + minutes(1), maxEvents: 3_000_000 });
  b.sim.runFor(sec(0.5));
  return b.model.stats().banners[b.model.stats().banners.length - 1] === expect1;
}

describe('J2 · burn, run, erase, re-burn works, and the cell view shows charge leaving under UV', () => {
  it('runs the old banner, erases it under UV (charge leaving, bit by bit), burns a new one, runs it, and does it again', () => {
    const b = mountHeadless(station, { message: '' });
    const m = b.model;
    const chip = m.chip;
    // run: the chip on the bench holds an old banner; RESET prints it
    expect(m.where).toBe('board');
    expect(runBoard(b, OLD_BANNER)).toBe(true);
    expect(m.stats().printed).toContain(OLD_BANNER);

    // the programmer refuses a chip that is not blank where the new pattern needs 0s
    move(b, 'programmer');
    m.setBannerText('FIRST NEW BANNER');
    const refused = m.burn();
    expect(refused.ok).toBe(false);
    expect(refused.why).toMatch(/erase/i);

    // erase: the cell view shows charge leaving under UV
    move(b, 'eraser');
    const programmed = [...Array(CELLS).keys()].filter((i) => chip.bit(i) === 1);
    expect(programmed.length).toBeGreaterThan(100);
    const watch = programmed.slice(0, 40);
    const charge0 = watch.map((i) => chip.charge(i));
    const dots0 = watch.map((i) => electronsFor(chip.charge(i)));
    expect(m.erase().ok).toBe(true);
    const samples: { dose: number; ones: number; charge: number[] }[] = [];
    const stopWatch = b.sim.every(sec(15), () => samples.push({ dose: chip.dose(), ones: chip.ones(), charge: watch.map((i) => chip.charge(i)) }));
    b.sim.runUntilTrue(() => !m.eraser.on, { maxTime: b.sim.now + minutes(30) });
    stopWatch();
    // the timer ran the recommended dose for the UVS-54: 17.5 minutes, set to 18
    expect(m.eraser.lamp.id).toBe('UVS-54');
    expect(m.stats().uvMinutes).toBeCloseTo(18, 5);
    expect(chip.dose()).toBeGreaterThanOrEqual(ERASE_DOSE);
    // every watched cell's charge only ever fell, and its electrons with it
    for (let k = 0; k < watch.length; k++) {
      let last = charge0[k];
      for (const s of samples) {
        expect(s.charge[k]).toBeLessThanOrEqual(last + 1e-12);
        last = s.charge[k];
      }
      expect(electronsFor(last)).toBeLessThan(dots0[k]);
      expect(electronsFor(last)).toBe(0);
    }
    // the bits went back to 0 one by one, not all at once, and all well inside the dose (the guardband)
    const counts = samples.map((s) => s.ones);
    const firstFlip = samples.find((s) => s.ones < programmed.length)!;
    const lastFlip = samples.find((s) => s.ones === 0)!;
    expect(firstFlip.dose).toBeGreaterThan(0.3);
    expect(lastFlip.dose).toBeLessThan(1.5);
    expect(new Set(counts.filter((c) => c > 0 && c < programmed.length)).size).toBeGreaterThan(2);
    expect(chip.blank()).toBe(true);
    expect(chip.readAll().every((w) => w === 0x00)).toBe(true); // a 1702A erases to 00H, not FFH
    expect(chip.maxCharge()).toBeLessThan(0.03);
    expect(m.stats().erasedBlank).toBe(1);

    // burn: 32 loops of 256 words, a word every 15 ms; then verify
    move(b, 'programmer');
    const t0 = b.sim.now;
    expect(m.burn().ok).toBe(true);
    b.sim.runUntilTrue(() => !m.programmer.busy, { maxTime: b.sim.now + minutes(5) });
    expect(m.programmer.state).toBe('done');
    expect(m.programmer.errors).toEqual([]);
    expect(b.sim.now - t0).toBe(BURN_US); // the last word's 15 ms ends, and it reads every word back
    expect(bannerText(chip.readAll())).toBe('FIRST NEW BANNER');

    // run it
    move(b, 'board');
    expect(runBoard(b, 'FIRST NEW BANNER')).toBe(true);

    // erase and re-burn another
    move(b, 'eraser');
    m.erase();
    b.sim.runUntilTrue(() => !m.eraser.on, { maxTime: b.sim.now + minutes(30) });
    expect(chip.blank()).toBe(true);
    move(b, 'programmer');
    m.setBannerText('SECOND BANNER, BURNED AGAIN');
    expect(m.burn().ok).toBe(true);
    b.sim.runUntilTrue(() => !m.programmer.busy, { maxTime: b.sim.now + minutes(5) });
    expect(m.programmer.state).toBe('done');
    move(b, 'board');
    expect(runBoard(b, 'SECOND BANNER, BURNED AGAIN')).toBe(true);
    expect(m.stats().printed).toContain('SECOND BANNER, BURNED AGAIN');
    expect(m.stats().erasedBlank).toBe(2);
    b.dispose();
  }, 60_000);

  it('the charge builds pulse by pulse: a programmed bit reads 1 after about a third of the 32 loops', () => {
    const b = mountHeadless(station, { message: '' });
    const m = b.model;
    // a fresh chip: erase the old banner at once by the lamp, then watch one word program
    move(b, 'eraser');
    m.erase();
    b.sim.runUntilTrue(() => !m.eraser.on, { maxTime: b.sim.now + minutes(30) });
    move(b, 'programmer');
    m.setBannerText('A');
    const at = m.banner.image.findIndex((v, i) => i >= 80 && v === 0x41);
    const firstOne: number[] = [];
    m.programmer.loopDone.on(({ loop }) => {
      if (m.chip.read(at) === 0x41 && !firstOne.length) firstOne.push(loop);
    });
    const charges: number[] = [];
    m.programmer.loopDone.on(() => charges.push(m.chip.charge(at * 8)));
    const left = m.chip.charge(at * 8 + 1); // what the lamp left on a 0 bit (the guardband leaves a trace)
    expect(left).toBeLessThan(0.03);
    m.burn();
    b.sim.runUntilTrue(() => !m.programmer.busy, { maxTime: b.sim.now + minutes(5) });
    expect(firstOne[0]).toBeGreaterThanOrEqual(8);
    expect(firstOne[0]).toBeLessThanOrEqual(14);
    for (let k = 1; k < charges.length; k++) expect(charges[k]).toBeGreaterThan(charges[k - 1]);
    expect(charges[charges.length - 1]).toBeGreaterThan(0.75);
    expect(charges[charges.length - 1]).toBeLessThan(1);
    // the bits left at 0 took no charge at all
    expect(m.chip.charge(at * 8 + 1)).toBe(left);
    b.dispose();
  }, 60_000);
});

describe('J2 · the numbers', () => {
  it('the programming pulses on the Wire lens: −48 V for 3 ms, a word every 15 ms; the whole chip in about two minutes', () => {
    expect(BURN_US).toBe(32 * 256 * ms(15));
    expect(BURN_US / sec(1)).toBeCloseTo(122.9, 1);
    expect(PROGRAM_SPEC.pulseUs).toBe(ms(3));
    expect(PROGRAM_SPEC.pulseUs / PROGRAM_SPEC.periodUs).toBeCloseTo(0.2, 9);
    expect([PROGRAM_SPEC.VDD, PROGRAM_SPEC.VGG, PROGRAM_SPEC.VBB, PROGRAM_SPEC.VCC]).toEqual([-48, -35, 12, 0]);
    const b = mountHeadless(station, { message: '' });
    const m = b.model;
    move(b, 'eraser');
    m.erase();
    b.sim.runUntilTrue(() => !m.eraser.on, { maxTime: b.sim.now + minutes(30) });
    move(b, 'programmer');
    m.burn();
    b.sim.runFor(sec(1));
    const vdd = b.wire.tracks.find((t) => t.def.id === 'vdd')!;
    const lows = vdd.samples.filter((s) => s.v === -48);
    const highs = vdd.samples.filter((s, i) => i > 0 && s.v === 0);
    expect(lows.length).toBeGreaterThan(60);
    expect(highs[1].t - lows[1].t).toBeCloseTo(ms(3), 6);
    expect(lows[2].t - lows[1].t).toBeCloseTo(ms(15), 6);
    b.dispose();
  });

  it('the lamps: 6 W·s/cm² takes 17.5 minutes under the UVS-54 and 8.3 under the S-52', () => {
    const uvs54 = UV_LAMPS.find((l) => l.id === 'UVS-54')!;
    const s52 = UV_LAMPS.find((l) => l.id === 'S-52')!;
    expect(eraseTime(uvs54) / minutes(1)).toBeCloseTo(17.5, 1);
    expect(eraseTime(s52) / minutes(1)).toBeCloseTo(8.3, 1);
    expect(recommendedTimer(uvs54)).toBe(minutes(18));
    expect(READ_THRESHOLD).toBe(0.5);
    expect(WORDS * 8).toBe(CELLS);
  });

  it('the board times the Teletype’s units itself: within half a percent of 110 baud', () => {
    const b = mountHeadless(station, { message: '' });
    const m = b.model;
    const times: number[] = [];
    m.board.unitOut.on(({ t }) => times.push(t));
    m.resetBoard();
    b.sim.runFor(sec(2));
    const unit = sec(1) / 110;
    // the first character (CR): from its start unit to bit 0, bit to bit, bit 7 to the stop units; then two stop units
    const gaps = times.slice(2, 11).map((t, i) => t - times[1 + i]);
    expect(gaps.length).toBe(9);
    for (const g of gaps) expect(Math.abs(g - unit) / unit).toBeLessThan(0.005);
    expect(Math.abs(times[11] - times[10] - 2 * unit) / (2 * unit)).toBeLessThan(0.01);
    b.dispose();
  });
});

describe('J2 · the eraser and the Paper lens', () => {
  it('the drawer’s interlock: taking the chip out switches the lamp off at once, and the dose stops there', () => {
    const b = mountHeadless(station, { message: '' });
    const m = b.model;
    move(b, 'eraser');
    m.erase();
    b.sim.runFor(minutes(3));
    expect(m.eraser.on).toBe(true);
    const dose = m.chip.dose();
    m.moveChip('programmer');
    expect(m.eraser.on).toBe(false);
    b.sim.runFor(minutes(1));
    expect(m.chip.dose()).toBeCloseTo(dose, 9);
    b.dispose();
  });

  it('writes a fresh sheet for each activity: one row per half minute under the lamp, one per programming loop', () => {
    const b = mountHeadless(station, { message: '' });
    const m = b.model;
    move(b, 'eraser');
    m.erase();
    b.sim.runUntilTrue(() => !m.eraser.on, { maxTime: b.sim.now + minutes(30) });
    expect(b.paper.title).toMatch(/UV lamp/);
    // a row when the lamp goes on, one each half minute, and one when the timer switches it off at 18 minutes
    expect(b.paper.rows.length).toBe(1 + 35 + 1);
    expect(Number(b.paper.rows[b.paper.rows.length - 1].cells.dose)).toBeGreaterThan(6);
    move(b, 'programmer');
    m.burn();
    b.sim.runUntilTrue(() => !m.programmer.busy, { maxTime: b.sim.now + minutes(5) });
    expect(b.paper.title).toMatch(/Programming/);
    // the blank check, 32 loops, the verify
    expect(b.paper.rows.map((r) => r.cells.loop)).toEqual(['0', ...Array.from({ length: 32 }, (_, i) => String(i + 1)), 'verify']);
    b.dispose();
  });
});

describe('J2 · the message as the banner', () => {
  it('encodes in 7-bit ASCII as the Model 33 prints it (capitals), and round-trips', () => {
    const b = mountHeadless(station, { message: 'Meet me at noon.' });
    const a = b.model.adapter;
    const units = a.encode('Meet me at noon.');
    expect(units.map((u) => u.code).slice(0, 4)).toEqual(['0x4D', '0x45', '0x45', '0x54']);
    expect(a.decode(units)).toBe('MEET ME AT NOON.');
    expect(a.decode(a.encode(a.decode(units)))).toBe('MEET ME AT NOON.');
    expect(a.does.carry).toBe('person');
    expect(a.does.hold).toBe('machine');
    b.dispose();
  });

  it('auto-carry picks up mid-message: erase, burn, carry, RESET; the Teletype prints the next characters', () => {
    const thread = new ThreadStore(null);
    const msg = thread.write('WHAT HATH GOD WROUGHT');
    thread.courier('a2', null, () => 0).advance(5); // 'WHAT ' went out on another machine
    const b = mountHeadless(station, { thread });
    expect(b.courier.peek()).toBe('H');
    b.model.adapter.carry!({ maxChars: 6 });
    b.sim.runUntilTrue(() => msg.sent >= 11, { maxTime: b.sim.now + days(1), maxEvents: 2_000_000 });
    expect(msg.sent).toBe(11);
    b.sim.runUntilTrue(() => msg.received.length >= 6, { maxTime: b.sim.now + days(1), maxEvents: 2_000_000 });
    expect(msg.received).toBe('HATH G');
    const steps = new Set(msg.trail.filter((t) => t.station === 'j2').map((t) => t.step));
    for (const s of ['encode', 'send', 'hold', 'carry', 'deliver', 'decode', 'understand'] as const) expect(steps.has(s), s).toBe(true);
    expect(msg.trail.find((t) => t.station === 'j2' && t.step === 'carry')!.by).toBe('person');
    // the engineer erased the old banner first (UV for the full timer), then burned
    expect(b.model.stats().erasedBlank).toBe(1);
    expect(b.model.stats().uvMinutes).toBeCloseTo(18, 3);
    b.dispose();
  }, 60_000);

  it('a message too long for the chip: what fits is burned, the rest is said and stays to be carried on', () => {
    const long = 'A'.repeat(150) + ' ' + 'THE REST DOES NOT FIT ON THE CHIP';
    expect(bannerCapacity()).toBe(166);
    const img = bannerImage(long);
    expect(img.used).toBe(166);
    expect(img.overflow).toBe(long.slice(166));
    const thread = new ThreadStore(null);
    const msg = thread.write(long);
    const b = mountHeadless(station, { thread });
    expect(b.model.banner.overflow).toBe(long.slice(166));
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => msg.sent > 0, { maxTime: b.sim.now + days(1), maxEvents: 2_000_000 });
    expect(msg.sent).toBe(166);
    expect(b.model.stats().overflow).toBe(long.slice(166));
    expect(msg.trail.some((t) => t.station === 'j2' && t.step === 'send' && /did not fit/.test(t.form))).toBe(true);
    b.dispose();
  }, 60_000);
});

describe('J2 · the mission', () => {
  it('change the banner: erase, burn the new one, RESET; the wall has the minutes', () => {
    const b = mountHeadless(station, { mission: 'change-banner' });
    const run = b.mission();
    run.check();
    expect(run.state.complete).toBe(false);
    b.model.changeBanner();
    b.sim.runUntilTrue(() => b.model.stats().messagePrinted, { maxTime: b.sim.now + days(1), maxEvents: 3_000_000 });
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.state.complete).toBe(true);
    const wall = station.missions![0].wall.text!({ thread: b.thread, courier: b.courier, message: b.message, sim: b.sim, model: b.model });
    expect(wall).toMatch(/18(\.0)? minutes/);
    expect(wall).toMatch(new RegExp(`${[...NEW_BANNER].length} characters`));
    expect(b.message.received).toBe(NEW_BANNER);
    b.dispose();
  }, 60_000);
});
