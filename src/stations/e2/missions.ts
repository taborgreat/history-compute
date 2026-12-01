/**
 * E2's mission (spec: "Keep a message safe through a power cut. Only core
 * survives. The wall: small and costly; there's nowhere to keep thousands of
 * messages."). Goals are read from the memories' state only.
 *
 * Honest about the drum: it is magnetic too and keeps its bits with the power
 * off; but it was the backing store, a turn away from every word. Of the
 * fast working stores, only core survives.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, sec } from '../../core/time';
import { codeOf, messageUnits } from '../e1/common';
import type { E2Model } from './model';
import { WORDS } from './model';

export const POWER_MESSAGE = 'MEET AT THE STATION AT NOON';

type Ctx = MissionContext<E2Model>;

function codes(c: Ctx): number[] {
  return messageUnits(c.message?.text ?? POWER_MESSAGE).map(codeOf).slice(0, WORDS);
}

/** The message is in the core, word for word. */
function inCore(c: Ctx): boolean {
  const want = codes(c);
  return want.length > 0 && want.every((v, i) => c.model.core.peek(i) === v);
}

function longCut(c: Ctx): boolean {
  return c.model.cuts.some((k) => k.back !== null && k.back - k.at >= sec(1));
}

export const powerCutMission: MissionDef<E2Model> = {
  id: 'power-cut',
  version: 'v4',
  brief: 'Write the message into the core memory, cut the power for at least a second, and read it back when the power returns. The other three memories hold the same words: watch what each keeps. Of the fast working stores, only core survives.',
  setup(thread) {
    thread.setPlaces({ you: 'Cambridge, Massachusetts', friend: 'Cambridge, Massachusetts' });
    thread.write(POWER_MESSAGE);
  },
  goals: [
    { text: 'The message is in the core, one letter to a word', done: inCore },
    { text: 'The power goes off for at least a second, and comes back', done: longCut },
    { text: 'Every letter is still in the core when the power returns', done: (c) => longCut(c) && inCore(c) && c.model.powered },
  ],
  wall: {
    text(c) {
      const m = c.model;
      const cut = [...m.cuts].reverse().find((k) => k.back !== null);
      const n = codes(c).length;
      const kept = (k: 'delay-line' | 'williams' | 'drum' | 'core') => cut?.kept[k] ?? m.intact(k);
      const off = cut && cut.back !== null ? formatDuration(cut.back - cut.at) : 'a while';
      return (
        `The power was off for ${off}. The mercury tank lost every pulse within one trip, ${(m.delayLine.delay / 1000).toFixed(2)} ms, ` +
        `and kept ${kept('delay-line')} of its 32 words; the Williams tube’s charge leaked away in about a fifth of a second (${kept('williams')} kept). ` +
        `The drum kept ${kept('drum')} (it is magnetic too), but every word is up to ${(m.drum.spec.revolutionUs / 1000).toFixed(0)} ms away round the drum. ` +
        `The core kept ${kept('core')} of 32, and gives back any word in ${m.core.spec.cycleUs} µs: your ${n} letters are safe. ` +
        `But this stack is 4,096 rings threaded by hand onto their wires, at about a dollar a bit in 1953: 256 words. Small and costly: there is nowhere to keep thousands of messages.`
      );
    },
    hit: (c) => longCut(c) && inCore(c),
  },
  next: 'e4',
};

export const missions = [powerCutMission];
