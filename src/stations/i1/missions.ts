/**
 * I1's mission (spec: "Fix a word in the middle of your message without
 * retyping. In v1 you can't. The wall: text only, one font."). On the VT100
 * the message is already on the screen in the editor, with one word wrong in
 * the middle; you move the cursor to it with the arrow keys, fix it, and send
 * it. Goals are read from state only: the editor's text and counts, the
 * message as your friend's terminal received it.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import type { I1Model } from './model';

export const FIX_MESSAGE = 'Meet me at the library at noon on Friday. Bring your notes from Tuesday.';
/** What you typed: one word wrong, in the middle. */
export const FIX_DRAFT = 'Meet me at the libary at noon on Friday. Bring your notes from Tuesday.';

type Ctx = MissionContext<I1Model>;

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

function editorText(c: Ctx): string {
  return String(c.model.state()['editor text'] ?? '');
}

function fixed(c: Ctx): boolean {
  const want = norm(c.message?.text ?? FIX_MESSAGE);
  return norm(editorText(c)) === want || norm(c.message?.received ?? '') === want;
}

function typed(c: Ctx): number {
  return c.model.stats().editor?.typed ?? 0;
}

/** Characters from the mistake to the end: what fixing it on paper means typing again. */
function afterMistake(): number {
  let i = 0;
  while (i < FIX_DRAFT.length && FIX_DRAFT[i] === FIX_MESSAGE[i]) i++;
  return FIX_MESSAGE.length - i;
}

export const fixWordMission: MissionDef<I1Model> = {
  id: 'fix-a-word',
  version: 'v3',
  brief:
    'Your message to your friend is on the VT100’s screen, in the host’s editor, but you typed “libary” in the middle of it. ' +
    'Fix it without typing the rest again: press ← (or ↑) to bring the cursor back to the word, type the missing r, and press PF1 (or ESC, then S) to send it. ' +
    'Watch the Wire lens: each key goes down the line as an escape sequence, and the host answers with escape sequences that rewrite only the part of the line that changed. ' +
    'On a VT05 (v1) the host can only take a line at a time: there you would rub out everything after the mistake and type it again.',
  setup(thread) {
    thread.setPlaces({ you: 'the terminal room', friend: 'the lab down the corridor' });
    thread.write(FIX_MESSAGE);
  },
  start(c) {
    c.sim.clockStart = 10 + 40 / 60;
    c.model.openDraft(FIX_DRAFT);
  },
  goals: [
    { text: 'Fix “libary” to “library”, in the middle of the message', done: fixed },
    { text: 'Without typing the rest again: a few letters at most', done: (c) => fixed(c) && typed(c) <= 6 },
    {
      text: 'Send it (PF1, or ESC then S): it appears on your friend’s screen',
      done: (c) => norm(c.message?.received ?? '') === norm(c.message?.text ?? FIX_MESSAGE),
    },
  ],
  wall: {
    text(c) {
      const s = c.model.stats();
      const e = s.editor;
      const moves = e?.moves ?? s.arrows;
      const letters = e?.typed ?? s.letters;
      const seqs = e?.sequencesOut ?? s.sequences;
      const bytes = e?.bytesOut ?? s.bytesToScreen;
      const lineMs = (bytes * 10 * 1000) / 9600;
      return (
        `You fixed it with ${moves} cursor key${moves === 1 ? '' : 's'} and ${letters} letter${letters === 1 ? '' : 's'}, instead of rubbing out and typing again the ${afterMistake()} characters after the mistake, as on paper or on a VT05. ` +
        `Each key went to the host as one to three bytes at 9600 baud, about a millisecond a byte; the host's editor answered with ${seqs} escape sequences in ${bytes} bytes (${lineMs < 1000 ? `${Math.round(lineMs)} ms` : `${(lineMs / 1000).toFixed(1)} s`} on the line), rewriting only what had changed. ` +
        `But look closely at the screen: every letter is the same grid of 8 × 10 dots from one character ROM. The screen memory holds 1,920 character codes, not dots: one typeface at one size (twice as wide or twice as tall is as big as it gets), four kinds of highlighting, no pictures. ` +
        `Text only, one font: drawing anything else needs a screen where every dot is a bit in memory.`
      );
    },
  },
  next: 'z',
};

export const missions = [fixWordMission];
