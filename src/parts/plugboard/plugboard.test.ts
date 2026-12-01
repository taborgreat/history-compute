import { describe, expect, it } from 'vitest';
import { partSpec } from '../registry';
import { ControlPanel, PanelLayout, Plugboard, PULSE } from './index';

const layout = () =>
  new PanelLayout('test', [
    { id: 'reading', label: 'READING', kind: 'exit', count: 10, at: [0, 0] },
    { id: 'cycles', label: 'CARD CYCLES', kind: 'exit', count: 4, at: [12, 0] },
    { id: 'entry', label: 'COUNTER ENTRY', kind: 'entry', count: 8, at: [0, 2], spans: [{ from: 1, to: 4, label: '4A' }, { from: 5, to: 8, label: '4B' }] },
    { id: 'plus', label: 'PLUS', kind: 'entry', count: 4, at: [10, 2], common: 2, spans: [{ from: 1, to: 2, label: '4A' }, { from: 3, to: 4, label: '4B' }] },
    { id: 'print', label: 'PRINT ENTRY', kind: 'entry', count: 10, at: [0, 4], perRow: 5 },
  ]);

describe('plugboard: the layout', () => {
  it('lays hubs out in rows, wraps a long group, and names them as the panel does', () => {
    const l = layout();
    expect(l.list).toHaveLength(36);
    expect(l.hub('print.7')).toMatchObject({ x: 1, y: 5 });
    expect(l.hubName('reading.3')).toBe('READING 3');
    expect(l.hubName('entry.6')).toBe('COUNTER ENTRY 4B 2');
    expect(l.hubName('plus.3')).toBe('PLUS 4B');
    expect(l.width).toBe(16);
    expect(l.height).toBe(6);
  });

  it('is in the parts registry, born with the 1906 wiring panel at C3', () => {
    expect(partSpec('plugboard')?.bornAt).toBe('c3');
    expect(partSpec('plugboard')?.showsUpAt).toEqual(expect.arrayContaining(['c4', 'd7']));
  });
});

describe('plugboard: the wires', () => {
  it('an impulse goes where the wires lead it, and nowhere else', () => {
    const l = layout();
    const board = new Plugboard(l);
    const p = new ControlPanel(l, 'job');
    expect(p.field('reading', 3, 'entry', 1, 4)).toHaveLength(4);
    board.insert(p);
    const r = board.route([
      ['reading.3', 0b001],
      ['reading.4', 0b010],
      ['reading.9', 0b100],
    ]);
    expect(r.at('entry.1')).toBe(0b001);
    expect(r.at('entry.2')).toBe(0b010);
    expect(r.at('entry.3')).toBe(0);
    expect(r.at('entry.5')).toBe(0);
    expect([...r.wires()].length).toBe(2);
  });

  it('common hubs are one conductor inside the machine', () => {
    const l = layout();
    const board = new Plugboard(l);
    const p = new ControlPanel(l, 'job');
    p.connect('cycles.1', 'plus.1');
    board.insert(p);
    const r = board.route([['cycles.1', PULSE]]);
    expect(r.live('plus.2')).toBe(true); // plus.1 and plus.2 are 4A's two common hubs
    expect(r.live('plus.3')).toBe(false);
    expect(board.reaches('cycles.1').sort()).toEqual(['plus.1', 'plus.2']);
  });

  it('two exits wired together feed each other (a back circuit): the impulses are ORed', () => {
    const l = layout();
    const board = new Plugboard(l);
    const p = new ControlPanel(l, 'job');
    p.connect('reading.1', 'print.1');
    p.connect('reading.2', 'print.1');
    board.insert(p);
    const r = board.route([
      ['reading.1', 0b0001],
      ['reading.2', 0b1000],
    ]);
    expect(r.at('print.1')).toBe(0b1001);
    expect(r.at('reading.1')).toBe(0b1001);
  });

  it('the board is removable: take it out and the machine is not wired at all; put another in and it does another job', () => {
    const l = layout();
    const board = new Plugboard(l);
    const a = new ControlPanel(l, 'A');
    a.connect('reading.1', 'print.1');
    const b = new ControlPanel(l, 'B');
    b.connect('reading.1', 'print.9');
    board.insert(a);
    expect(board.route([['reading.1', 1]]).at('print.1')).toBe(1);
    expect(board.insert(b)).toBe(a);
    let r = board.route([['reading.1', 1]]);
    expect(r.at('print.1')).toBe(0);
    expect(r.at('print.9')).toBe(1);
    board.remove();
    r = board.route([['reading.1', 1]]);
    expect(r.at('print.9')).toBe(0);
    // rewiring the board in the machine takes effect at once
    board.insert(a);
    a.disconnect(a.wires[0].id);
    expect(board.route([['reading.1', 1]]).at('print.1')).toBe(0);
    expect(a.laid).toBe(1);
    expect(a.pulled).toBe(1);
  });

  it('refuses a wire from a hub to itself, to an unknown hub, or one already there; saves and loads', () => {
    const l = layout();
    const p = new ControlPanel(l, 'job', 'a test');
    expect(p.connect('reading.1', 'reading.1')).toBeNull();
    expect(p.connect('reading.1', 'nowhere.1')).toBeNull();
    expect(p.connect('reading.1', 'print.2')).not.toBeNull();
    expect(p.connect('print.2', 'reading.1')).toBeNull();
    const q = ControlPanel.fromJSON(l, p.toJSON());
    expect(q.wires.map((w) => [w.a, w.b])).toEqual([['reading.1', 'print.2']]);
    expect(q.job).toBe('a test');
    expect(() => new Plugboard(layout()).insert(q)).toThrow();
  });
});
