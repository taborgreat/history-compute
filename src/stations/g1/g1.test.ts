/**
 * G1's Done-when list, headless:
 *  - Clicking a track selects it by beam timing, shown in slow motion
 * plus the radar line, the flight plan by teletype, auto-carry and the mission.
 */
import { describe, expect, it } from 'vitest';
import { ms, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import station from './index';
import { DISPLAY_CYCLE, LINE_BPS, SUBFRAME, type DisplayItem, type G1Model } from './model';
import { toFace } from './geo';

type B = ReturnType<typeof mountHeadless<G1Model>>;

function runUntil(b: B, pred: () => boolean, limit: number, step = ms(5)): boolean {
  const end = b.sim.now + limit;
  while (b.sim.now < end) {
    if (pred()) return true;
    b.sim.runFor(step);
  }
  return pred();
}

describe('G1: SAGE and the light gun', () => {
  it('clicking a track selects it by the beam’s timing: the gun fires when the beam draws the bright spot under it', () => {
    const b = mountHeadless(station, {});
    const m = b.model;
    b.sim.runFor(sec(3));
    const t = m.tracks[0];
    const p = toFace(t);
    // "clicking" puts the gun there and pulls the trigger
    m.aimGun(p.x, p.y);
    m.pullTrigger();
    const pulled = b.sim.now;
    expect(m.picks[0].firedAt).toBeNull();
    // nothing happens until the beam comes round to a bright spot under the gun
    expect(runUntil(b, () => m.picks[0].firedAt !== null, DISPLAY_CYCLE * 2, 50)).toBe(true);
    const pk = m.picks[0];
    const it = pk.item as DisplayItem;
    expect(it.bright).toBe(true);
    expect(it.track).toBe(t.number);
    // the pulse came while that very message was being drawn: 1 µs after its flash
    expect(m.gun.lastHit!.flashT).toBe(m.display.start + it.at - (it.cycle === m.display.cycle ? 0 : DISPLAY_CYCLE * (m.display.cycle - it.cycle)));
    expect(pk.firedAt! - m.gun.lastHit!.flashT).toBe(1);
    expect(pk.firedAt! - pulled).toBeGreaterThan(0);
    expect(pk.firedAt! - pulled).toBeLessThanOrEqual(DISPLAY_CYCLE);
    // the program reads the entry at its next subframe, and the digital display answers about that track
    runUntil(b, () => pk.processedAt !== null, SUBFRAME + ms(100));
    b.sim.runFor(ms(50));
    expect(m.dd.lines[0]).toMatch(new RegExp(`^TRACK ${t.number}`));
  });

  it('timing, not where you clicked: of several bright spots under a wide gun, the first one drawn after the trigger is picked', () => {
    const b = mountHeadless(station, {});
    const m = b.model;
    b.sim.runFor(sec(3));
    m.gun.aperture = 2; // a gun that sees the whole face
    const aim = toFace(m.tracks[1]);
    m.aimGun(aim.x, aim.y);
    // pull just after the radar data begins: the next bright spot is the first fresh blip in the drawing order
    const startNext = m.display.start + DISPLAY_CYCLE;
    runUntil(b, () => b.sim.now >= startNext, DISPLAY_CYCLE, 10);
    m.pullTrigger();
    const firstBright = m.display.items.filter((i) => i.bright).sort((x, y) => x.at - y.at)[0];
    runUntil(b, () => m.picks[0].firedAt !== null, DISPLAY_CYCLE, 50);
    expect(m.picks[0].item?.n).toBe(firstBright.n);
    // which is not the spot nearest the gun: track 2's own locator is drawn later
    expect(m.picks[0].item?.track).not.toBe(m.tracks[1].number);
  });

  it('a gun held where nothing bright is drawn never fires: the coastline is too dim for its photocell', () => {
    const b = mountHeadless(station, {});
    const m = b.model;
    b.sim.runFor(sec(3));
    const coast = m.display.items.find((i) => i.kind === 'map')!;
    m.aimGun(coast.pts[0].x, coast.pts[0].y);
    m.pullTrigger();
    b.sim.runFor(DISPLAY_CYCLE * 2 + ms(100));
    expect(m.picks[0].firedAt).toBeNull();
    expect(m.gun.armed).toBe(false);
    b.sim.runFor(ms(50));
    expect(m.dd.lines.join(' ')).toMatch(/NO TARGET/);
  });

  it('shown in slow motion: the beam draws the picture one message at a time through the 2.5 s cycle, and the Paper sheet follows it', () => {
    const b = mountHeadless(station, {});
    const m = b.model;
    b.sim.runFor(sec(3));
    const cycle = m.display.cycle;
    const bright = m.display.items.filter((i) => i.bright).length;
    const seen: number[] = [];
    // step through the cycle a millisecond at a time, as the slowest clock would
    while (m.display.cycle === cycle) {
      const c = m.display.current;
      if (c && seen[seen.length - 1] !== c.n) seen.push(c.n);
      b.sim.runFor(ms(1));
    }
    expect(seen.length).toBeGreaterThan(30);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBe(seen[i - 1] + 1);
    // each bright message is a row on the desk-check sheet
    const rows = b.paper.rows.filter((r) => r.cells.cycle === String(cycle));
    expect(rows.length).toBe(bright);
    expect(bright).toBeGreaterThan(5);
  });

  it('radar reports reach the direction center over the telephone line at 1,300 bits a second', () => {
    const b = mountHeadless(station, {});
    b.sim.runFor(sec(13));
    const tr = b.wire.tracks.find((t) => t.def.id === 'radar')!;
    const bits = tr.marks.filter((mk) => mk.layer === 0);
    expect(bits.length).toBeGreaterThan(24 * 4);
    expect(bits[1].t0 - bits[0].t0).toBeCloseTo(1e6 / LINE_BPS, 3);
    expect(b.model.radarLine.sent).toBeGreaterThan(3);
  });

  it('the message rides as a flight plan’s remarks: it arrives by teletype, and auto-carry designates your aircraft and reads it', () => {
    const b = mountHeadless(station, { message: 'Meet me at noon.' });
    const a = b.model.adapter;
    expect(a.decode(a.encode('Meet me at noon.'))).toBe('MEET ME AT NOON.');
    a.carry!();
    expect(runUntil(b, () => b.message.received.length > 0, sec(120), ms(50))).toBe(true);
    expect(b.message.sent).toBe(Array.from('Meet me at noon.').length);
    expect(b.message.received).toBe('MEET ME AT NOON.');
    const steps = b.message.trail.filter((e) => e.station === 'g1').map((e) => e.step);
    for (const s of ['encode', 'send', 'carry', 'hold', 'route', 'deliver', 'decode', 'understand']) expect(steps).toContain(s);
    expect(b.model.dd.lines.join(' ')).toMatch(/REMARKS MEET ME AT NOON\./);
  });

  it('auto-carry picks up mid-message', () => {
    const b = mountHeadless(station, { message: 'WHAT HATH GOD WROUGHT' });
    b.courier.advance(5);
    b.model.adapter.carry!({ maxChars: 4 });
    runUntil(b, () => b.message.received.length > 0, sec(120), ms(50));
    expect(b.message.sent).toBe(9);
    expect(b.message.received).toBe('HATH');
  });

  it('the mission: the flight plan comes in, the gun picks your aircraft, your message is on the digital display', () => {
    const b = mountHeadless(station, { mission: 'pick-the-track', message: 'Meet me at noon.' });
    const run = b.mission();
    const m = b.model;
    runUntil(b, () => m.plan.status === 'filed', sec(30), ms(50));
    run.check();
    expect(run.state.goals[0]).toBe(true);
    const f = m.friend()!;
    const p = m.newestBlip(f)!;
    m.aimGun(p.x, p.y);
    m.pullTrigger();
    runUntil(b, () => m.picks[0].processedAt !== null, sec(10), ms(20));
    b.sim.runFor(ms(100));
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/The gun waited/);
    expect(wall).toMatch(/2\.5 s/);
  });
});
