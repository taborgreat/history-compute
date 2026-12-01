/** The switchboard's rule, headless: lamps on lift, cut-off, supervisory lamps, ringing, disconnect. */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { createTelephoneSet } from '../telephone/model';
import { createSwitchboard } from './model';

function exchange() {
  const sim = new Sim();
  const board = createSwitchboard(sim, {
    lines: [
      { number: '12', label: 'you', ohms: 120 },
      { number: '15', label: 'your friend', ohms: 160 },
      { number: '13', label: 'the grocer', ohms: 300 },
    ],
    pairs: 2,
  });
  const phones = board.lines.map((l) => createTelephoneSet(sim, { name: l.label, talk: { circuit: l.loop, ...l.subscriber }, ring: { circuit: board.ringing, ...l.bell } }));
  const settle = () => sim.runFor(ms(50));
  return { sim, board, phones, settle };
}

describe('the manual switchboard', () => {
  it('lifting a receiver lights that line’s lamp, and hanging up puts it out', () => {
    const { board, phones, settle } = exchange();
    expect(board.lineLampLit(0)).toBe(false);
    phones[0].hook.lift();
    settle();
    expect(board.lines[0].lineRelay.operated.value).toBe(true);
    expect(board.lineLampLit(0)).toBe(true);
    expect(board.lineLampLit(1)).toBe(false);
    phones[0].hook.hang();
    settle();
    expect(board.lineLampLit(0)).toBe(false);
  });

  it('the answering plug puts the line lamp out (cut-off relay) and the cord takes the loop', () => {
    const { board, phones, settle } = exchange();
    phones[0].hook.lift();
    settle();
    const before = board.loopCurrent(0);
    board.plug(0, 'answer', 0);
    settle();
    expect(board.lines[0].cutOff.operated.value).toBe(true);
    expect(board.lineLampLit(0)).toBe(false);
    // the loop is now fed through the cord's supervisory relay, which pulls in: its lamp is dark
    expect(board.pairs[0].answer.supervisory.operated.value).toBe(true);
    expect(board.supervisoryLit(0, 'answer')).toBe(false);
    expect(board.loopCurrent(0)).toBeGreaterThan(0.03);
    expect(board.loopCurrent(0)).not.toBeCloseTo(before, 6);
  });

  it('a calling plug in an idle line lights its supervisory lamp until that receiver is lifted', () => {
    const { board, phones, settle } = exchange();
    board.plug(0, 'call', 1);
    settle();
    expect(board.supervisoryLit(0, 'call')).toBe(true);
    phones[1].hook.lift();
    settle();
    expect(board.supervisoryLit(0, 'call')).toBe(false);
    expect(board.lineLampLit(1)).toBe(false); // the cut-off relay keeps the line lamp out
  });

  it('the ringing key rings the called bell while held, cutting the calling side off the cord', () => {
    const { board, phones, sim, settle } = exchange();
    board.plug(0, 'call', 1);
    settle();
    board.setRinging(0, true);
    expect(board.connected(0, 1)).toBe(false);
    sim.runFor(sec(1.5));
    board.setRinging(0, false);
    const strikes = phones[1].ringer!.strikes;
    expect(strikes).toBeGreaterThan(30);
    expect(phones[0].ringer!.strikes).toBe(0);
    sim.runFor(sec(1));
    expect(phones[1].ringer!.strikes).toBe(strikes);
  });

  it('two lines are connected only with both plugs of one cord in their jacks', () => {
    const { board, settle } = exchange();
    expect(board.connected(0, 1)).toBe(false);
    board.plug(0, 'answer', 0);
    expect(board.connected(0, 1)).toBe(false);
    board.plug(0, 'call', 1);
    settle();
    expect(board.connected(0, 1)).toBe(true);
    expect(board.connected(0, 2)).toBe(false);
    // a jack holds one plug
    expect(board.plug(1, 'answer', 1)).toBe(false);
    board.plug(0, 'call', null);
    expect(board.connected(0, 1)).toBe(false);
  });

  it('both supervisory lamps light when both have hung up', () => {
    const { board, phones, settle } = exchange();
    phones[0].hook.lift();
    phones[1].hook.lift();
    board.plug(0, 'answer', 0);
    board.plug(0, 'call', 1);
    settle();
    expect(board.supervisoryLit(0, 'answer')).toBe(false);
    expect(board.supervisoryLit(0, 'call')).toBe(false);
    phones[0].hook.hang();
    settle();
    expect(board.supervisoryLit(0, 'answer')).toBe(true);
    expect(board.supervisoryLit(0, 'call')).toBe(false);
    phones[1].hook.hang();
    settle();
    expect(board.supervisoryLit(0, 'call')).toBe(true);
    board.plug(0, 'answer', null);
    board.plug(0, 'call', null);
    settle();
    expect(board.supervisoryLit(0, 'answer')).toBe(false);
    expect(board.lines[0].cutOff.operated.value).toBe(false);
  });
});
