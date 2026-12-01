/** The plugboard's `canConnect`: a machine that refuses some wires (ENIAC's program hubs take no digit cable). */
import { describe, expect, it } from 'vitest';
import { ControlPanel, PanelLayout, type HubGroupDef } from './index';

const GROUPS: HubGroupDef[] = [
  { id: 'prog-out', label: 'PROGRAM OUT', kind: 'exit', count: 4, at: [0, 0] },
  { id: 'prog-in', label: 'PROGRAM IN', kind: 'entry', count: 4, at: [6, 0] },
  { id: 'digit-out', label: 'DIGIT OUT', kind: 'exit', count: 2, at: [0, 2] },
  { id: 'digit-in', label: 'DIGIT IN', kind: 'entry', count: 2, at: [6, 2] },
];
const isDigit = (id: string) => id.startsWith('digit');
const REASON = 'a digit terminal takes only a digit cable';

describe('plugboard: canConnect', () => {
  it('without it, a wire may join any two hubs, as before', () => {
    const l = new PanelLayout('any', GROUPS);
    expect(l.refusal('prog-out.1', 'digit-in.1')).toBeNull();
    expect(l.canConnect('prog-out.1', 'digit-in.1')).toBe(true);
    const p = new ControlPanel(l, 'job');
    expect(p.connect('prog-out.1', 'digit-in.1')).not.toBeNull();
  });

  it('a machine that refuses a wire: connect, load, field and clone leave it out, and the reason is given', () => {
    const l = new PanelLayout('eniac-like', GROUPS, { canConnect: (a, b) => isDigit(a.id) === isDigit(b.id) || REASON });
    expect(l.refusal('prog-out.1', 'prog-in.2')).toBeNull();
    expect(l.refusal('digit-out.1', 'digit-in.2')).toBeNull();
    expect(l.refusal('prog-out.1', 'digit-in.1')).toBe(REASON);
    expect(l.refusal('digit-in.1', 'prog-out.1')).toBe(REASON);
    expect(l.canConnect('prog-out.1', 'digit-in.1')).toBe(false);
    const p = new ControlPanel(l, 'job');
    expect(p.connect('prog-out.1', 'digit-in.1')).toBeNull();
    expect(p.connect('prog-out.1', 'prog-in.1')).not.toBeNull();
    expect(p.wires).toHaveLength(1);
    expect(p.laid).toBe(1);
    // a field across the two kinds lays nothing
    expect(p.field('prog-out', 1, 'digit-in', 1, 2)).toHaveLength(0);
    p.load([
      ['prog-out.2', 'prog-in.2'],
      ['digit-out.1', 'prog-in.3'],
      ['digit-out.1', 'digit-in.1'],
    ]);
    expect(p.wires.map((w) => `${w.a}-${w.b}`)).toEqual(['prog-out.2-prog-in.2', 'digit-out.1-digit-in.1']);
    expect(p.clone().wires).toHaveLength(2);
  });

  it('false refuses with a plain reason', () => {
    const l = new PanelLayout('strict', GROUPS, { canConnect: (a, b) => a.kind !== b.kind });
    expect(l.refusal('prog-out.1', 'digit-out.1')).toMatch(/PROGRAM OUT 1 and DIGIT OUT 1 can’t be wired together/);
    expect(l.refusal('prog-out.1', 'prog-in.1')).toBeNull();
    // unknown hubs are left to connect (which refuses them as before)
    expect(l.refusal('nowhere.1', 'prog-in.1')).toBeNull();
  });
});
