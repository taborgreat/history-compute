/** The relay's rule, headless: thresholds, the coil's time constant, contacts in other circuits, differential and polar windings. */
import { describe, expect, it } from 'vitest';
import { Circuit } from '../../core/circuit';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { createBattery } from '../battery/model';
import { createKey } from '../key/model';
import { createRelay, TELEGRAPH_RELAY } from './model';

/** A battery, a key, a series resistance and a relay coil, all in one loop. */
function rig(volts: number, seriesOhms: number) {
  const sim = new Sim();
  const line = new Circuit(sim, 'line');
  const top = line.node('battery +');
  const keyed = line.node('key');
  const far = line.node('far end');
  line.battery('battery', top, line.gnd, volts, 0.01);
  const key = createKey(sim);
  key.contact(line, top, keyed, 'NO');
  line.resistor('line', keyed, far, seriesOhms);
  const relay = createRelay(sim, { name: 'relay', ...TELEGRAPH_RELAY, windings: [{ circuit: line, a: far, b: line.gnd }] });
  // a separate local circuit, worked by the relay's contacts
  const local = new Circuit(sim, 'local');
  const lp = local.node('local +');
  const lq = local.node('after contact');
  const localBattery = createBattery(local, lp, local.gnd, { cells: 1, cell: 'grove' });
  const front = relay.contact(local, lp, lq, 'NO');
  const lamp = local.resistor('load', lq, local.gnd, 4);
  return { sim, line, local, key, relay, front, lamp, localBattery };
}

describe('relay', () => {
  it('pulls in above its pull-in current and closes a separate circuit', () => {
    const r = rig(12, 750); // about 13 mA through 750 + 150 Ω
    expect(r.relay.operated.value).toBe(false);
    expect(r.lamp.current).toBe(0);
    r.key.press(true);
    r.sim.runFor(ms(50));
    expect(r.relay.operated.value).toBe(true);
    expect(r.front.closed).toBe(true);
    expect(r.lamp.current).toBeGreaterThan(0.4); // the local battery's own current, not the line's
    expect(r.relay.coils[0].current).toBeCloseTo(12 / 900, 3);
    expect(r.line.components).not.toContain(r.front); // two circuits: the contact is not in the coil's circuit
    r.key.press(false);
    r.sim.runFor(ms(50));
    expect(r.relay.operated.value).toBe(false);
    expect(r.lamp.current).toBe(0);
  });

  it('does not pull in below its pull-in current', () => {
    const r = rig(12, 2500); // 4.5 mA, below 6 mA
    r.key.press(true);
    r.sim.runFor(ms(200));
    expect(r.relay.operated.value).toBe(false);
  });

  it('takes longer to pull in when the current only just exceeds pull-in (the coil current rises with τ = L/R)', () => {
    const time = (ohms: number) => {
      const r = rig(12, ohms);
      r.key.press(true);
      const t0 = r.sim.now;
      r.sim.runUntilTrue(() => r.relay.operated.value, { maxTime: ms(500) });
      return r.sim.now - t0;
    };
    const strong = time(250); // 30 mA
    const weak = time(1700); // 6.9 mA
    expect(strong).toBeGreaterThan(TELEGRAPH_RELAY.travel!);
    expect(weak).toBeGreaterThan(strong * 1.5);
    // τ ln(I/(I−P)) + travel
    const i = 12 / (1700 + 150 + 0.01);
    expect(weak).toBeCloseTo(ms(2) * Math.log(i / (i - 0.006)) + ms(2), -1);
  });

  it('misses a pulse too short for the coil current to reach pull-in', () => {
    const r = rig(12, 1700);
    r.key.press(true);
    r.sim.runFor(ms(1));
    r.key.press(false);
    r.sim.runFor(ms(50));
    expect(r.relay.magnet.pulls).toBe(0);
  });

  it('a differential relay ignores equal and opposite windings and answers to their difference', () => {
    const sim = new Sim();
    const c = new Circuit(sim, 'duplex');
    const top = c.node('+');
    const j = c.node('junction');
    const l = c.node('line');
    const art = c.node('artificial line');
    const bat = c.battery('battery', top, c.gnd, 20, 0.01);
    const sw = c.switch('key', top, j, false);
    const relay = createRelay(sim, {
      name: 'differential',
      ...TELEGRAPH_RELAY,
      windings: [
        { circuit: c, a: j, b: l, ohms: 100 },
        { circuit: c, a: j, b: art, ohms: 100, sense: -1 },
      ],
    });
    const lineR = c.resistor('line', l, c.gnd, 800);
    const artR = c.resistor('artificial line', art, c.gnd, 800);
    sw.set(true);
    sim.runFor(ms(30));
    expect(relay.coils[0].current).toBeGreaterThan(0.01);
    expect(Math.abs(relay.drive())).toBeLessThan(1e-9);
    expect(relay.operated.value).toBe(false);
    artR.setOhms(2000); // unbalanced: the windings no longer cancel
    sim.runFor(ms(30));
    expect(relay.operated.value).toBe(true);
    void bat;
    void lineR;
  });

  it('a polar relay follows the direction of the current and stays put with none', () => {
    const sim = new Sim();
    const c = new Circuit(sim, 'polar');
    const top = c.node('+');
    const bat = c.battery('battery', top, c.gnd, 10, 0.01);
    const relay = createRelay(sim, { name: 'polar', ...TELEGRAPH_RELAY, kind: 'polar', windings: [{ circuit: c, a: top, b: c.gnd, ohms: 1000 }] });
    sim.runFor(ms(30));
    expect(relay.side).toBe('front'); // + current: mark
    bat.setVolts(0);
    sim.runFor(ms(30));
    expect(relay.side).toBe('front'); // no current: stays
    bat.setVolts(-10);
    sim.runFor(ms(30));
    expect(relay.side).toBe('back'); // − current: space
  });

  it('a slow-release (slugged) relay holds through a 60 ms break that drops a plain one, yet pulls in as fast', () => {
    const sim = new Sim();
    const c = new Circuit(sim, 'loop');
    const top = c.node('+');
    const k = c.node('after the dial contact');
    const mid = c.node('between the coils');
    c.battery('battery', top, c.gnd, 24, 0.01);
    const dial = c.switch('dial contact', top, k, false);
    // the two coils in series: the same current through both
    const plain = createRelay(sim, { name: 'plain', ...TELEGRAPH_RELAY, windings: [{ circuit: c, a: k, b: mid }] });
    const slugged = createRelay(sim, { name: 'slugged', ...TELEGRAPH_RELAY, tauRelease: ms(100), windings: [{ circuit: c, a: mid, b: c.gnd }] });
    expect(slugged.magnet.tau).toBe(TELEGRAPH_RELAY.tau);
    expect(slugged.magnet.tauRelease).toBe(ms(100));
    expect(plain.magnet.tauRelease).toBe(plain.magnet.tau);
    const drops = { plain: 0, slugged: 0 };
    plain.operated.on((ch) => !ch.value && drops.plain++);
    slugged.operated.on((ch) => !ch.value && drops.slugged++);
    // pull in: the slug does not slow the pull growing
    dial.set(true);
    const t0 = sim.now;
    let tPlain = -1;
    let tSlug = -1;
    plain.operated.on((ch) => ch.value && tPlain < 0 && (tPlain = sim.now - t0));
    slugged.operated.on((ch) => ch.value && tSlug < 0 && (tSlug = sim.now - t0));
    sim.runFor(ms(50));
    expect(tPlain).toBeGreaterThan(0);
    expect(tSlug).toBeCloseTo(tPlain, 0);
    // a dial break of 60 ms
    dial.set(false);
    sim.runFor(ms(60));
    expect(plain.operated.value).toBe(false);
    expect(slugged.operated.value).toBe(true);
    dial.set(true);
    sim.runFor(ms(40));
    expect(drops.plain).toBe(1);
    expect(drops.slugged).toBe(0);
    expect(slugged.magnet.pulls).toBe(1);
    // hanging up: a long break, and the slugged relay does let go, τ_release · ln(I / drop-out) later (plus its flight back)
    dial.set(false);
    const t1 = sim.now;
    sim.runUntilTrue(() => !slugged.operated.value, { maxTime: t1 + ms(1000) });
    const held = sim.now - t1;
    const i = 24 / 300.01;
    const want = ms(100) * Math.log(i / TELEGRAPH_RELAY.dropOut!) + TELEGRAPH_RELAY.travelBack!;
    expect(held).toBeGreaterThan(want - ms(1));
    expect(held).toBeLessThan(want + ms(1));
  });

  it('without tauRelease nothing changes: setSpec on tau still moves the release with it', () => {
    const r = rig(12, 750);
    r.relay.magnet.setSpec({ tau: ms(7) });
    expect(r.relay.magnet.tauRelease).toBe(ms(7));
    r.relay.magnet.setSpec({ tauRelease: ms(30) });
    r.relay.magnet.setSpec({ tau: ms(3) });
    expect(r.relay.magnet.tauRelease).toBe(ms(30));
  });

  it('a back (NC) contact opens when the relay pulls in: the NOT of Shannon', () => {
    const r = rig(12, 750);
    const c2 = new Circuit(r.sim, 'other');
    const p = c2.node('+');
    const q = c2.node('q');
    c2.battery('b', p, c2.gnd, 6, 0.01);
    const back = r.relay.contact(c2, p, q, 'NC');
    const load = c2.resistor('load', q, c2.gnd, 10);
    expect(back.closed).toBe(true);
    expect(load.current).toBeGreaterThan(0.5);
    r.key.press(true);
    r.sim.runFor(ms(50));
    expect(back.closed).toBe(false);
    expect(load.current).toBe(0);
  });
});
