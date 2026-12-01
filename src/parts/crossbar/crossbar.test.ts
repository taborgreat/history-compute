/** The crossbar switch, headless: select, then hold, then the select magnet lets go and the crosspoint stays. */
import { describe, expect, it } from 'vitest';
import { Circuit, type Switch } from '../../core/circuit';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { createCrossbar } from './model';

function rig() {
  const sim = new Sim();
  const c = new Circuit(sim, 'control');
  const bat = c.node('battery');
  c.battery('battery', bat, c.gnd, 48, 0.05);
  const selKeys: Switch[] = [];
  const holdKeys: Switch[] = [];
  const xb = createCrossbar(sim, {
    select: (r) => {
      const n = c.node(`select ${r}`);
      selKeys.push(c.switch(`marker: select ${r}`, n, c.gnd, false));
      return { circuit: c, a: bat, b: n };
    },
    hold: (col) => {
      const n = c.node(`hold ${col}`);
      holdKeys.push(c.switch(`marker: hold ${col}`, n, c.gnd, false));
      return { circuit: c, a: bat, b: n };
    },
  });
  // a talking circuit: one contact pair of every crosspoint
  const talk = new Circuit(sim, 'talk');
  const contacts: Switch[][] = Array.from({ length: 10 }, (_, r) => Array.from({ length: 10 }, (_, col) => xb.crosspointContact(r, col, talk, talk.node(), talk.node())));
  const connect = (row: number, col: number) => {
    selKeys[row].set(true);
    sim.runFor(ms(30));
    holdKeys[col].set(true);
    sim.runFor(ms(30));
    selKeys[row].set(false);
    sim.runFor(ms(30));
  };
  return { sim, xb, selKeys, holdKeys, contacts, connect };
}

describe('the crossbar switch', () => {
  it('select, then hold, closes one crosspoint; the select magnet lets go and it stays closed', () => {
    const x = rig();
    x.connect(3, 7);
    expect(x.xb.closed(3, 7)).toBe(true);
    expect(x.contacts[3][7].closed).toBe(true);
    expect(x.xb.select[3].magnet.side).toBe('back');
    expect(x.xb.closedCount).toBe(1);
    // every other finger of row 3 went back: no other crosspoint in the row
    expect(x.xb.inRow(3)).toEqual([7]);
  });

  it('releasing the hold magnet opens it', () => {
    const x = rig();
    x.connect(3, 7);
    x.holdKeys[7].set(false);
    x.sim.runFor(ms(40));
    expect(x.xb.closed(3, 7)).toBe(false);
    expect(x.contacts[3][7].closed).toBe(false);
  });

  it('a hold magnet with no row selected catches nothing', () => {
    const x = rig();
    x.holdKeys[2].set(true);
    x.sim.runFor(ms(40));
    expect(x.xb.closedCount).toBe(0);
  });

  it('a vertical already holding a connection takes no second one', () => {
    const x = rig();
    x.connect(1, 4);
    x.selKeys[6].set(true);
    x.sim.runFor(ms(40));
    expect(x.xb.closed(6, 4)).toBe(false);
    expect(x.xb.heldRow(4)).toBe(1);
  });

  it('two connections in one row join two verticals; ten rows carry ten at once', () => {
    const x = rig();
    // one row, two verticals: select once, both hold magnets
    x.selKeys[0].set(true);
    x.sim.runFor(ms(30));
    x.holdKeys[0].set(true);
    x.holdKeys[5].set(true);
    x.sim.runFor(ms(30));
    x.selKeys[0].set(false);
    x.sim.runFor(ms(30));
    expect(x.xb.inRow(0)).toEqual([0, 5]);
    const y = rig();
    for (let k = 0; k < 10; k++) y.connect(k, k);
    expect(y.xb.closedCount).toBe(10);
  });

  it('five bars rock both ways: rows 2k and 2k+1 share bar k, and the bar is level again when its magnet lets go', () => {
    const x = rig();
    expect(x.xb.barOf(4)).toEqual({ bar: 2, dir: 1 });
    expect(x.xb.barOf(5)).toEqual({ bar: 2, dir: -1 });
    x.selKeys[5].set(true);
    x.sim.runFor(ms(40));
    expect(x.xb.tilt(2)).toBeCloseTo(-1);
    x.selKeys[5].set(false);
    x.sim.runFor(ms(60));
    expect(x.xb.tilt(2)).toBeCloseTo(0);
  });
});
