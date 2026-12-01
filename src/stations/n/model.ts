/**
 * N · Now: the stack today, shown, not simulated. Nothing here runs: the
 * model holds the layers (from the spec's own table) and the message as it
 * stands, and shows it the way today's machines hold it: Unicode, sent as
 * UTF-8 bytes. A side station: it shows the message, it does not carry it.
 *
 * Who does each step today (the adapter): every step a machine does, but
 * understanding, which is the person reading it. The message was written
 * before it got here, and the reply is the person's to send (from the
 * Message panel), so neither happens on this Bench.
 */
import { decodeUtf8, encodeUtf8, utf8Bytes, utf8Chars } from '../../codes/utf8';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { benchFor, type Layer, layers } from './rows';

export interface NowModel extends StationModel {
  readonly layers: Layer[];
  /** The message's text as it stands now. */
  messageText(): string;
  /** The message as UTF-8 bytes. */
  bytes(): number[];
  /** The Bench each layer opens (null for none). */
  benchFor(l: Layer): string | null;
}

export const NOW_DOES: Record<Step, Doer> = {
  write: 'none', // written before it came here
  encode: 'machine', // the keyboard's keys into Unicode characters, the app into UTF-8 bytes
  send: 'machine', // the operating system: a socket, TLS, TCP
  carry: 'machine', // Wi-Fi radio, Ethernet, the links between routers
  route: 'machine', // DNS turns the name into an address; routers pass it on, hop by hop
  hold: 'machine', // the server's RAM, then its disk (flash)
  deliver: 'machine', // the server pushes it to the other person's phone
  decode: 'machine', // a font draws each letter's outline into pixels, by a graphics chip and its driver
  understand: 'person', // the one step no machine does: the person reading it
  reply: 'none', // the person's to send, or a program's: not on this Bench
};

export function createNow(ctx: ModelContext): NowModel {
  const { courier, paper, wire } = ctx;
  const all = layers();
  const messageText = () => courier.message?.text ?? '';

  // the Wire lens: nothing is simulated; it shows the bytes the app hands to the socket, before TLS seals them
  wire.span = 1e6;
  const log = wire.bytes({ id: 'utf8', label: 'The message as the app hands it to the socket: UTF-8 bytes (before TLS seals them)' });
  const bytes = () => utf8Bytes(messageText());
  for (const b of bytes()) log.push(b, 'tx', 0);

  // the Paper lens: each character, its code point, its UTF-8 bytes: a desk-check of the encoding
  paper.define('The message in Unicode, as UTF-8 bytes', [
    { key: 'ch', label: 'Character', predict: false },
    { key: 'cp', label: 'Code point', hint: 'U+ and the number in hexadecimal' },
    { key: 'n', label: 'Bytes', hint: '1 up to U+007F, 2 up to U+07FF, 3 up to U+FFFF, 4 beyond' },
    { key: 'hex', label: 'UTF-8', hint: 'the bytes in hexadecimal: ASCII characters are their ASCII codes' },
  ]);
  for (const c of utf8Chars(messageText())) {
    paper.row({ ch: c.char === ' ' ? '(space)' : c.char, cp: c.label, n: c.bytes.length, hex: c.bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ') });
  }

  const adapter: StationAdapter = {
    does: NOW_DOES,
    code: 'Unicode, sent as UTF-8 bytes',
    encode: (text) => encodeUtf8(text),
    decode: (units) => decodeUtf8(units),
  };

  return {
    layers: all,
    messageText,
    bytes,
    benchFor,
    adapter,
    state: () => ({
      layers: all.length,
      'layers with a Bench': all.filter((l) => l.ancestors.length).length,
      message: messageText(),
      'UTF-8 bytes': bytes().length,
    }),
  };
}
