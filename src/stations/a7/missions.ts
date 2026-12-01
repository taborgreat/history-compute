/**
 * A7's mission (spec: "Write your message offline onto tape, then send it at
 * full speed when the line connects. The wall: ten characters a second,
 * capitals only, and a roll of paper you can't edit."). Goals are read from
 * state only: the tape's rows, the message, the model's counts.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, minutes } from '../../core/time';
import { codesFor } from './desk';
import type { A7Model } from './model';

/** The message for the mission: mixed case on purpose. */
export const OFFLINE_MESSAGE = 'Meet me at the computer center at four. Bring the punched tapes.';

type Ctx = MissionContext<A7Model>;

/** The seven-bit codes the message goes out as on a Model 33. */
function messageCodes(c: Ctx): number[] {
  const text = c.message?.text ?? '';
  const out: number[] = [];
  for (const ch of text) out.push(...codesFor(c.model.tty, ch));
  return out;
}

/** Does some tape on the bench (in the punch, torn off, or in the reader) hold the whole message, blanks and rub-outs aside? */
export function tapeHoldsMessage(c: Ctx): boolean {
  const want = messageCodes(c);
  if (!want.length) return false;
  const tty = c.model.tty;
  const tapes = [tty.tape, tty.reader?.tape ?? null, ...tty.tapes].filter((t) => !!t);
  for (const t of tapes) {
    const codes = t!.codes().map((b) => b & 0x7f).filter((x) => x !== 0x00 && x !== 0x7f);
    for (let i = 0; i + want.length <= codes.length; i++) {
      let ok = true;
      for (let k = 0; k < want.length && ok; k++) if (codes[i + k] !== want[k]) ok = false;
      if (ok) return true;
    }
  }
  return false;
}

export const offlineTapeMission: MissionDef<A7Model> = {
  id: 'offline-tape',
  version: 'v2',
  brief:
    'It is 9:58. At 10:00 the computer center puts your Model 33’s line through, and line time is scarce. Write your message offline first: ' +
    'turn the line switch (right of the keys) to LOCAL, press the punch’s ON button, and type it: it prints on your roll and punches into tape. ' +
    'Press REL. to tear the tape off, and click the reader’s lid to thread it in. When the computer comes on the line, switch to LINE and push the reader’s lever to START.',
  setup(thread) {
    thread.setPlaces({ you: 'the terminal room', friend: 'the computer center' });
    thread.write(OFFLINE_MESSAGE);
  },
  start(c) {
    c.sim.clockStart = 9 + 58 / 60;
    c.model.connectAt(minutes(2));
  },
  goals: [
    {
      text: 'Punch the whole message onto tape while off the line (LOCAL, punch ON)',
      done: (c) => tapeHoldsMessage(c) && c.model.stats().punchedOffline >= messageCodes(c).length,
    },
    {
      text: 'When the line comes up, send it: the computer gets the whole message',
      done: (c) => {
        if (!c.courier.allSent || !c.model.lineUp || !c.message) return false;
        const a = c.model.adapter;
        const want = a.decode(a.encode(c.message.text)).replace(/\s+/g, ' ').trim();
        return c.message.received.replace(/\s+/g, ' ').includes(want);
      },
    },
    {
      text: 'From the tape, at the machine’s full speed',
      done: (c) => {
        const s = c.model.stats();
        return c.courier.allSent && s.fromTape > 0 && s.fromTape >= 0.9 * (s.fromTape + s.typedLive) && (s.cps ?? 0) >= 9.5;
      },
    },
  ],
  wall: {
    text(c) {
      const s = c.model.stats();
      const n = Array.from(c.message?.text ?? '').length;
      const went = s.lineTime !== null ? formatDuration(s.lineTime) : 'a few seconds';
      const cps = s.cps !== null ? s.cps.toFixed(1) : '10';
      const punch = s.punchTime !== null ? ` Punching it by hand took ${formatDuration(s.punchTime)}, about ${(s.punchedOffline / Math.max(1, s.punchTime / 1e6)).toFixed(1)} characters a second.` : '';
      const caps = s.folded ? `${s.folded} small letters went as capitals` : 'it went in capitals';
      const none = s.unsendable ? `, and ${[...new Set(s.unsendable)].join(' ')} had no key at all` : '';
      const rub = s.rubouts ? ` You rubbed out ${s.rubouts} on the tape, but the roll still shows every slip.` : ' Nothing on it can be changed.';
      return (
        `Your ${n}-character message went from the tape in ${went}: ${cps} characters a second, and no faster. ` +
        `The reader sends only as fast as the line takes it: 110 baud, eleven units a character, ten characters a second.${punch} ` +
        `The Model 33 has no small letters: ${caps}${none}. ` +
        `And the roll in front of you keeps every character exactly where it struck.${rub} ` +
        `Ten characters a second, capitals only, and paper you can't edit: still, it was cheap, and every computer of the 1960s could talk to it.`
      );
    },
  },
  next: 'g3',
};

export const missions = [offlineTapeMission];
