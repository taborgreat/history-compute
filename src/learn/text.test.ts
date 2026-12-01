/** Learn mode's text helpers: the Next button and the wall's "what people did about it". */
import { describe, expect, it } from 'vitest';
import { learnOrder, station } from '../stations/catalog';
import { capitalise, firstSentence, leadsNotes, learnPosition, nextInLearn } from './text';

describe('the Learn order', () => {
  it('walks M1 to N, one Bench after another, like the shell', () => {
    expect(learnOrder[0]).toBe('m1');
    expect(learnOrder[learnOrder.length - 1]).toBe('n');
    for (let i = 0; i + 1 < learnOrder.length; i++) expect(nextInLearn(learnOrder[i])).toBe(learnOrder[i + 1]);
    expect(nextInLearn('n')).toBeUndefined();
    // a dev bench outside the order starts you at the beginning
    expect(nextInLearn('_test', 'm1')).toBe('m1');
  });

  it('counts Benches from 1', () => {
    expect(learnPosition('m1')).toEqual({ n: 1, of: learnOrder.length });
    expect(learnPosition('_test').n).toBe(0);
  });
});

describe('what people did about the wall', () => {
  it('splits the stations from the sentence after them', () => {
    const n = leadsNotes(station('a2')!);
    expect(n.items.map((i) => i.id)).toEqual(['a3', 'b1', 'd2']);
    expect(n.why).toMatch(/^One message at a time per wire/);
  });

  it('keeps a station’s note in brackets', () => {
    const n = leadsNotes(station('b3')!);
    expect(n.items.find((i) => i.id === 'd2')?.note).toBe('Shannon studied exactly these relay circuits');
    expect(n.items.find((i) => i.id === 'b4')?.note).toBeNull();
  });

  it('turns a line with no stations into the reason alone', () => {
    const n = leadsNotes(station('b4')!);
    expect(n.items).toEqual([]);
    expect(n.why).toMatch(/stored control/);
  });

  it('resolves a branch named by its letter to its first station', () => {
    expect(leadsNotes(station('e2')!).items.map((i) => i.id)).toEqual(['f1', 'g1', 'j1']);
  });
});

describe('text', () => {
  it('takes the first sentence, short', () => {
    expect(firstSentence('One. Two.')).toBe('One.');
    expect(firstSentence('a b c d e f g h', 9)).toBe('a b c d…');
  });
  it('capitalises', () => {
    expect(capitalise('key, battery')).toBe('Key, battery');
  });
});
