/**
 * E1's mission (spec: "Store a short message in the Baby's 32 words and write
 * a program that finds one letter in it. The wall: memory is tiny and
 * fragile."). Goals are read from the store and the machine's state only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import { babyFields } from '../../systems/cpu/machines/baby';
import { SEARCH_FIRST, SEARCH_LAST, searchResult } from '../../systems/cpu/machines/baby-programs';
import type { BabyStation } from './baby-station';
import { codeOf, messageUnits } from './common';
import type { E1Model } from './model';

export const MISSION_MESSAGE = 'TEA AT TEN';
export const MISSION_LETTER = 'N';

type Ctx = MissionContext<E1Model>;

function baby(c: Ctx): BabyStation | null {
  return c.model.kind === 'baby' ? c.model : null;
}

/** The message's codes, as many as fit in lines 22–31. */
export function wantedCodes(text: string): number[] {
  return messageUnits(text).map(codeOf).slice(0, SEARCH_LAST - SEARCH_FIRST + 1);
}

function stored(c: Ctx): boolean {
  const b = baby(c);
  if (!b) return false;
  const want = wantedCodes(c.message?.text ?? MISSION_MESSAGE);
  return want.length > 0 && want.every((code, i) => b.baby.store.read(SEARCH_FIRST + i) === code);
}

const letterCode = () => codeOf(messageUnits(MISSION_LETTER)[0]);

function found(c: Ctx): boolean {
  const b = baby(c);
  if (!b || !b.baby.stopFF || b.runner.count === 0 || !stored(c)) return false;
  const { f } = babyFields(b.baby.store.read(1));
  const r = searchResult(b.baby.store.words);
  return f === 2 && r.line >= SEARCH_FIRST && r.line <= SEARCH_LAST && r.code === letterCode();
}

export const findLetterMission: MissionDef<E1Model> = {
  id: 'find-a-letter',
  version: 'v1',
  brief: `Store the message “${MISSION_MESSAGE}” in the Baby’s 32 words, one letter to a line from line 22, as five-digit teleprinter codes. Then key in a program that finds the letter ${MISSION_LETTER}: it must stop with line 1 holding LDN n, where n is the line the ${MISSION_LETTER} is on (the Code lens has the search program, and an operator who can key words in for you, bit by bit).`,
  setup(thread) {
    thread.setPlaces({ you: 'Manchester', friend: 'Manchester' });
    thread.write(MISSION_MESSAGE);
  },
  goals: [
    { text: `The message’s letters are in lines 22–31, as numbers`, done: stored },
    { text: `A program finds the ${MISSION_LETTER} and stops, pointing at its line`, done: found },
  ],
  wall: {
    text(c) {
      const b = baby(c);
      if (!b) return 'Memory is tiny and fragile.';
      const n = wantedCodes(c.message?.text ?? MISSION_MESSAGE).length;
      const r = searchResult(b.baby.store.words);
      const ran = b.runner.count - b.runFrom.cycles;
      const used = b.baby.store.words.filter((w) => w !== 0).length;
      return (
        `You stored ${n} letters as numbers in lines ${SEARCH_FIRST}–${SEARCH_FIRST + n - 1}, beside a program of 15 instructions and its constants: ` +
        `${used} of the 32 words hold something, and the rest are its working space. ` +
        `The search ran ${ran} instructions in ${formatDuration(ran * b.baby.barUs)} and stopped with line 1 pointing at line ${r.line}, changing its own instruction to step along the letters. ` +
        `A message of more than ten letters would not fit. And the store lasts only while the tube is regenerated: switch the Baby off and the charge leaks away in about a fifth of a second. ` +
        `Memory was the hardest part: next came mercury tanks, drums, and core.`
      );
    },
    hit: (c) => found(c),
  },
  next: 'e2',
};

export const missions = [findLetterMission];
