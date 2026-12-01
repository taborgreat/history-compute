/** The Strowger switch and its relay sets, headless: real pulses, real relays, the shaft counting. */
import { describe, expect, it } from 'vitest';
import { Circuit } from '../../core/circuit';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { createDial, STANDARD_DIAL } from '../dial/model';
import { ConnectorRelaySet, EXCHANGE_VOLTS, GroupSelectorRelaySet } from './circuits';
import { StrowgerSwitch } from './model';

/** A bare switch whose three magnets hang on three push buttons (as at La Porte). */
function bareSwitch() {
  const sim = new Sim();
  const c = new Circuit(sim, 'magnets');
  const bat = c.node('battery');
  c.battery('battery', bat, c.gnd, EXCHANGE_VOLTS, 0.05);
  const v = c.node('v');
  const r = c.node('r');
  const z = c.node('z');
  const sw = new StrowgerSwitch(sim, { vertical: { circuit: c, a: v, b: c.gnd }, rotary: { circuit: c, a: r, b: c.gnd }, release: { circuit: c, a: z, b: c.gnd } });
  const keys = { v: c.switch('tens key', bat, v), r: c.switch('units key', bat, r), z: c.switch('release key', bat, z) };
  const press = (k: 'v' | 'r' | 'z', times = 1) => {
    for (let i = 0; i < times; i++) {
      keys[k].set(true);
      sim.runFor(ms(80));
      keys[k].set(false);
      sim.runFor(ms(120));
    }
  };
  return { sim, sw, press };
}

/** A caller's loop: battery feed through a line relay, the line, the hook and the dial's impulse springs. */
function exchangeWithConnector(test: (l: number, c: number) => 'idle' | 'busy' = () => 'idle') {
  const sim = new Sim();
  const loop = new Circuit(sim, 'loop');
  const feed = loop.node('feed');
  loop.battery('exchange battery', feed, loop.gnd, EXCHANGE_VOLTS, 0.05);
  const tip = loop.node('tip at the exchange');
  const ring = loop.node('ring at the exchange');
  const set = loop.node('at the telephone');
  const set2 = loop.node('after the dial');
  const hook = loop.switch('hook', tip, set, false);
  const springs = loop.switch('dial impulse springs', set, set2, true);
  loop.resistor('line and telephone', set2, ring, 160);
  const connector = new ConnectorRelaySet(sim, { name: 'connector', loop: { circuit: loop, feed, tip, ring }, test });
  const dial = createDial(sim);
  dial.contact.on((ch) => springs.set(ch.value));
  return { sim, loop, hook, springs, connector, dial };
}

describe('the two-motion switch: pulses step it up and around', () => {
  it('each stroke of the vertical magnet lifts the shaft a level; each of the rotary turns the wipers a contact', () => {
    const { sim, sw, press } = bareSwitch();
    press('v', 4);
    expect(sw.level).toBe(4);
    expect(sw.verticalOffNormal.operated).toBe(true);
    expect(sw.wipers()).toBeNull(); // still clear of the bank
    press('r', 7);
    expect(sw.wipers()).toEqual({ level: 4, contact: 7 });
    expect(sw.rotaryOffNormal.operated).toBe(true);
    // once in the bank the shaft cannot rise
    press('v', 1);
    expect(sw.level).toBe(4);
    void sim;
  });

  it('the release magnet sends it home: round to the normal angle, then down, and the springs fall back', () => {
    const { sim, sw, press } = bareSwitch();
    press('v', 3);
    press('r', 2);
    press('z', 1);
    sim.runFor(ms(300));
    expect(sw.normal).toBe(true);
    expect(sw.verticalOffNormal.operated).toBe(false);
    expect(sw.rotaryOffNormal.operated).toBe(false);
    expect(sw.releases).toBe(1);
  });

  it('stops at the top level and at the last step', () => {
    const { sw, press } = bareSwitch();
    press('v', 12);
    expect(sw.level).toBe(10);
    press('r', 14);
    expect(sw.position).toBe(11); // the 11th step
    expect(sw.eleventhStepSprings.operated).toBe(true);
    expect(sw.wipers()).toBeNull();
  });

  it('a press too short for the magnet to pull in is lost', () => {
    const { sim, sw } = bareSwitch();
    const c = sw.vertical.coil.circuit;
    const key = c.components.find((x) => x.name === 'tens key') as import('../../core/circuit').Switch;
    key.set(true);
    sim.runFor(ms(1));
    key.set(false);
    sim.runFor(ms(100));
    expect(sw.level).toBe(0);
  });
});

describe('the connector: a dialled number steps the wipers to that line', () => {
  it('dialling 47 lifts the shaft to level 4 and turns the wipers to contact 7, then switches through', () => {
    const x = exchangeWithConnector();
    x.hook.set(true);
    x.sim.runFor(ms(200));
    expect(x.connector.A.side).toBe('front');
    expect(x.connector.B.side).toBe('front');
    x.dial.dialNumber('47');
    x.sim.runFor(sec(6));
    expect(x.connector.sw.wipers()).toEqual({ level: 4, contact: 7 });
    expect(x.connector.line).toBe('47');
    expect(x.connector.through.value).toBe(true);
    expect(x.connector.busyTone.value).toBe(false);
  });

  it('every digit, 0 as ten pulses', () => {
    for (const num of ['11', '90', '05', '00', '38']) {
      const x = exchangeWithConnector();
      x.hook.set(true);
      x.sim.runFor(ms(200));
      x.dial.dialNumber(num);
      x.sim.runFor(sec(8));
      expect(x.connector.line, num).toBe(num);
    }
  });

  it('T pulls in once and locks (no chatter), and the line turning busy under its own call does not bring in BY', () => {
    let busy = false;
    const x = exchangeWithConnector(() => (busy ? 'busy' : 'idle'));
    x.hook.set(true);
    x.sim.runFor(ms(200));
    x.dial.dialNumber('47');
    x.sim.runFor(sec(6));
    expect(x.connector.T.magnet.pulls).toBe(1);
    busy = true; // the called line is now in use: by this very call
    x.connector.retest();
    x.sim.runFor(sec(2));
    expect(x.connector.through.value).toBe(true);
    expect(x.connector.BY.magnet.pulls).toBe(0);
  });

  it('a busy line gives busy tone instead', () => {
    const x = exchangeWithConnector((l, c) => (l === 2 && c === 3 ? 'busy' : 'idle'));
    x.hook.set(true);
    x.sim.runFor(ms(200));
    x.dial.dialNumber('23');
    x.sim.runFor(sec(6));
    expect(x.connector.busyTone.value).toBe(true);
    expect(x.connector.through.value).toBe(false);
  });

  it('hanging up releases the switch: B falls back, the release magnet sends the shaft home', () => {
    const x = exchangeWithConnector();
    x.hook.set(true);
    x.sim.runFor(ms(200));
    x.dial.dialNumber('47');
    x.sim.runFor(sec(6));
    x.hook.set(false);
    x.sim.runFor(sec(1));
    expect(x.connector.B.side).toBe('back');
    expect(x.connector.T.side).toBe('back');
    expect(x.connector.sw.normal).toBe(true);
  });

  it('B holds through the breaks of the dial, and C through the makes, and C falls back in the pause between digits', () => {
    const x = exchangeWithConnector();
    x.hook.set(true);
    x.sim.runFor(ms(200));
    let bDropped = 0;
    x.connector.B.operated.on((c) => !c.value && bDropped++);
    const cDrops: number[] = [];
    x.connector.C.operated.on((c) => !c.value && cDrops.push(c.t));
    let lastMake = 0;
    x.dial.pulse.on((p) => (lastMake = p.t1));
    x.dial.dialNumber('8');
    x.sim.runFor(sec(3));
    expect(bDropped).toBe(0);
    expect(cDrops.length).toBe(1); // once, after the whole train
    expect(x.connector.sw.level).toBe(8);
    // C lets go about 0.15 s after the line is made for the last time: longer than any make, shorter than any dialled pause
    const holdOver = cDrops[0] - lastMake;
    expect(holdOver).toBeGreaterThan(ms(100));
    expect(holdOver).toBeLessThan(ms(220));
  });

  it('a too-short pause between digits merges them: 2 and 3 tapped together step the shaft to level 5', () => {
    const x = exchangeWithConnector();
    x.hook.set(true);
    x.sim.runFor(ms(200));
    // tapping the hook: each tap a break of 60 ms, makes of 50 ms; between the digits only 60 ms
    const tap = (n: number) => {
      for (let i = 0; i < n; i++) {
        x.hook.set(false);
        x.sim.runFor(ms(60));
        x.hook.set(true);
        x.sim.runFor(ms(50));
      }
    };
    tap(2);
    x.sim.runFor(ms(10));
    tap(3);
    x.sim.runFor(sec(1));
    expect(x.connector.sw.level).toBe(5);
    expect(x.connector.sw.position).toBe(0);
    // with a proper pause they are two digits
    const y = exchangeWithConnector();
    y.hook.set(true);
    y.sim.runFor(ms(200));
    const tapY = (n: number) => {
      for (let i = 0; i < n; i++) {
        y.hook.set(false);
        y.sim.runFor(ms(60));
        y.hook.set(true);
        y.sim.runFor(ms(50));
      }
    };
    tapY(2);
    y.sim.runFor(ms(500));
    tapY(3);
    y.sim.runFor(sec(1));
    expect(y.connector.sw.wipers()).toEqual({ level: 2, contact: 3 });
  });

  it('the dial cannot run two digits together: its lost motion and the hand guarantee the pause', () => {
    const x = exchangeWithConnector();
    x.hook.set(true);
    x.sim.runFor(ms(200));
    x.dial.dialNumber('23', { pauseUs: 0 });
    x.sim.runFor(sec(5));
    expect(x.connector.line).toBe('23');
    expect(STANDARD_DIAL.lostSteps).toBeGreaterThan(0);
  });
});

describe('the group selector: one digit picks a level, then it hunts for a free trunk', () => {
  function rig(freeTrunks: number[]) {
    const sim = new Sim();
    const loop = new Circuit(sim, 'loop');
    const feed = loop.node('feed');
    loop.battery('exchange battery', feed, loop.gnd, EXCHANGE_VOLTS, 0.05);
    const tip = loop.node('tip');
    const ring = loop.node('ring');
    const set = loop.node('set');
    const set2 = loop.node('set2');
    const hook = loop.switch('hook', tip, set, false);
    const springs = loop.switch('dial', set, set2, true);
    loop.resistor('line and telephone', set2, ring, 160);
    const gs = new GroupSelectorRelaySet(sim, { name: 'first selector', loop: { circuit: loop, feed, tip, ring }, free: (_l, c) => freeTrunks.includes(c) });
    const dial = createDial(sim);
    dial.contact.on((ch) => springs.set(ch.value));
    return { sim, hook, gs, dial };
  }

  it('dialling 2 lifts it to level 2; it then rotates past the busy trunks and stops on the first free one', () => {
    const x = rig([3, 5]);
    x.hook.set(true);
    x.sim.runFor(ms(200));
    const tested: number[] = [];
    x.gs.tested.on((t) => tested.push(t.contact));
    x.dial.dialNumber('2');
    x.sim.runFor(sec(2));
    expect(x.gs.sw.level).toBe(2);
    expect(x.gs.sw.position).toBe(3);
    expect(x.gs.through.value).toBe(true);
    expect(tested).toEqual([1, 2, 3]);
  });

  it('hunts at about 30 steps a second', () => {
    const x = rig([9]);
    x.hook.set(true);
    x.sim.runFor(ms(200));
    const times: number[] = [];
    x.gs.sw.stepped.on((s) => s.motion === 'rotary' && times.push(s.t));
    x.dial.dialNumber('1');
    x.sim.runFor(sec(3));
    expect(times.length).toBe(9);
    const per = (times[8] - times[0]) / 8;
    expect(1e6 / per).toBeGreaterThan(25);
    expect(1e6 / per).toBeLessThan(45);
  });

  it('with every trunk busy the wipers reach the 11th step and the caller hears busy', () => {
    const x = rig([]);
    x.hook.set(true);
    x.sim.runFor(ms(200));
    x.dial.dialNumber('4');
    x.sim.runFor(sec(3));
    expect(x.gs.sw.position).toBe(11);
    expect(x.gs.allBusy.value).toBe(true);
    expect(x.gs.through.value).toBe(false);
  });
});
