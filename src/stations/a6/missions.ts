/**
 * A6's missions (spec: "Send a message with lowercase and punctuation between
 * two different makers' machines. In v1 the lowercase can't be sent. The
 * wall: One shared code is only as good as what it includes."). One for each
 * version; goals are read from the message and the model only.
 */
import { decodeAscii, encodeAscii, type AsciiVersion } from '../../codes';
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { AsciiModel } from './model';

/** Small letters, digits, punctuation, and one letter no 1960s code had. */
export const MESSAGE = "Meet me at the café at 5:30, Track 4. Don't be late!";

type Ctx = MissionContext<AsciiModel>;

/** What the far printer can print of a text in a version (what the code keeps). */
export function arrives(text: string, year: AsciiVersion): string {
  return decodeAscii(encodeAscii(text, { version: year, lowercase: 'fold' }), { version: year });
}

/** Every character matches, or was caught by the parity check (U+FFFD). */
function matchesOrCaught(got: string, want: string): boolean {
  const g = Array.from(got);
  const w = Array.from(want);
  if (g.length !== w.length) return false;
  return g.every((c, i) => c === w[i] || c === '�');
}

const lower = (s: string) => Array.from(s).filter((c) => /[a-z]/.test(c)).length;

function sendTime(c: Ctx): string {
  const log = c.model.log;
  if (log.length < 2) return '';
  return formatDuration(log[log.length - 1].t - log[0].t);
}

export const capitals1963: MissionDef<AsciiModel> = {
  id: 'capitals-1963',
  version: 'v1',
  brief: 'Send your friend a message, with small letters and punctuation, from your terminal to a printer made by another firm. Both are built to the new American Standard Code of 1963.',
  setup(thread) {
    thread.setPlaces({ you: 'New York', friend: 'Chicago' });
    thread.write(MESSAGE);
  },
  goals: [
    { text: 'Your message goes down the line, seven bits and a parity bit a character', done: (c) => c.courier.allSent && (c.message?.sent ?? 0) > 0 },
    {
      text: 'The other maker’s printer prints every character it is sent',
      done: (c) => matchesOrCaught(c.message?.received ?? '', arrives(c.message?.text ?? '', 1963)) && c.courier.allSent,
    },
    {
      text: 'Look at what arrived: the small letters could not be sent',
      done: (c) => {
        const m = c.message;
        return !!m && c.courier.allSent && lower(m.text) > 0 && lower(m.received) === 0 && m.received.length > 0;
      },
    },
  ],
  wall: {
    text(c) {
      const m = c.message;
      const text = m?.text ?? '';
      const n = Array.from(arrives(text, 1963)).length;
      const t = sendTime(c);
      return (
        `You sent ${n} characters${t ? ` in ${t}` : ''}, eleven units each at ${c.model.config.baud} baud, and a printer built by another firm printed every one, because both ends shared one table. ` +
        `But ${lower(text)} of your letters were small ones, and the 1963 code had no place for them: columns 6 and 7 were left unassigned, so your keyboard sent capitals. ` +
        `That October the international committee put the small letters in columns 6 and 7, each one bit (b6) from its capital; the American standard took them in 1967. ` +
        `One shared code is only as good as what it includes.`
      );
    },
  },
  next: 'a7',
};

export const lowercase1967: MissionDef<AsciiModel> = {
  id: 'lowercase-1967',
  version: 'v2',
  brief: 'Send the same message on the 1967 code, with its small letters, from your terminal to the other maker’s printer. Then let a burst of noise flip a bit, and see whether the far end notices.',
  setup(thread) {
    thread.setPlaces({ you: 'New York', friend: 'Chicago' });
    thread.write(MESSAGE);
  },
  goals: [
    { text: 'Your message goes down the line', done: (c) => c.courier.allSent && (c.message?.sent ?? 0) > 0 },
    {
      text: 'Its small letters, digits and punctuation arrive as you typed them',
      done: (c) => c.courier.allSent && lower(c.message?.received ?? '') > 0 && matchesOrCaught(c.message?.received ?? '', arrives(c.message?.text ?? '', 1967)),
    },
    { text: 'A bit flipped on the line is caught by the parity check', done: (c) => c.model.caught > 0 },
  ],
  wall: {
    text(c) {
      const m = c.message;
      const text = m?.text ?? '';
      const lost = Array.from(text).filter((ch) => ch.charCodeAt(0) > 127).join(' ');
      return (
        `The small letters arrived: ${lower(m?.received ?? '')} of them, each one bit away from its capital, and the parity bit caught ${c.model.caught} character${c.model.caught === 1 ? '' : 's'} spoiled on the line. ` +
        `${lost ? `But ${lost} arrived without ${lost.length > 1 ? 'their accents' : 'its accent'}: 128 places hold the English alphabet twice, the digits, some punctuation and the controls, and nothing else. A 1967 printer could only overstrike: e, backspace, an apostrophe. ` : ''}` +
        `And the cheap terminal that spread ASCII everywhere, Teletype's Model 33, still printed capitals only. One shared code is only as good as what it includes.`
      );
    },
  },
  next: 'a7',
};

export const missions = [capitals1963, lowercase1967];
