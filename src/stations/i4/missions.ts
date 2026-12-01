/**
 * I4's missions (spec: "Write and print a formatted letter. The wall:
 * Expensive, and almost never sold."). On the Alto (v1): type the letter,
 * set its heading big and centred, print it on EARS over the Ethernet. On the
 * Star (v2): the same, the Star's way: LARGER and CENTER keys, then MOVE the
 * letter's icon onto the printer. Goals are read from the model only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import { STAR } from './common';
import type { I4Model } from './model';

type Ctx = MissionContext<I4Model>;

/** The last page printed, if it holds the whole letter's message as typed and a 24-point heading, centred. */
function formattedPage(c: Ctx) {
  const m = c.model;
  const page = m.printing.pages[m.printing.pages.length - 1];
  if (!page) return null;
  const job = m.printing.jobs.find((j) => j.n === page.job);
  const heading = job?.lines.find((l) => l.message.every((x) => x < 0) && l.size === 24);
  const messageChars = page.chars.filter((ch) => ch.message >= 0).length;
  return { page, job, heading: !!heading, messageChars };
}

const headingSet = (c: Ctx) => {
  const h = c.model.doc.para('heading');
  return h.looks.size === 24 && h.looks.align === 'centre';
};

const printedWhole = (c: Ctx) => {
  const f = formattedPage(c);
  return !!f && f.heading && c.model.doc.complete && f.messageChars >= c.model.doc.matched() && c.model.doc.matched() > 0;
};

function wallNumbers(c: Ctx): string {
  const m = c.model;
  const s = m.stats();
  const job = s.lastJob;
  const page = m.printing.pages[m.printing.pages.length - 1];
  const parts: string[] = [];
  parts.push(`Your letter took ${s.blts.toLocaleString('en-US')} BITBLTs (${s.wordsWritten.toLocaleString('en-US')} words of memory written${s.moves ? `, ${s.moves} of them moving a ${m.version === 'v1' ? 'window' : 'icon'}` : ''}).`);
  if (job) {
    const took = job.receivedAt !== null ? formatDuration(job.receivedAt - job.submittedAt) : '';
    parts.push(
      `Its file was ${job.bytes.toLocaleString('en-US')} bytes${job.fontBytes ? ` (${job.fontBytes.toLocaleString('en-US')} of them the fonts’ pictures at ${m.printing.spec.dpi} dots an inch, which EARS needed sent with every document)` : ''}, sent in ${job.packets} packets, each acknowledged${took ? `, in ${took}` : ''} on the ${m.version === 'v1' ? '2.94 Mbit/s Ether' : '10 Mbit/s Ethernet'}.`,
    );
  }
  if (page) parts.push(`${m.printing.spec.name === 'EARS' ? 'EARS' : 'The printer'} printed it at ${page.dpi} dots an inch.`);
  return parts.join(' ');
}

export const altoLetter: MissionDef<I4Model> = {
  id: 'alto-letter',
  version: 'v1',
  brief: 'On the Alto, write your friend a letter and print it. Type your message into the letter (click in its body first), set the heading in 24-point type and centred, then press Print the letter in the Hardcopy window: it goes over the Ethernet to EARS. Drag the windows by their title bars and watch the bits move.',
  setup: (thread) => thread.setPlaces({ you: 'Palo Alto', friend: 'Palo Alto' }),
  goals: [
    { text: 'Type your whole message into the letter', done: (c) => c.model.doc.complete },
    { text: 'Set the heading in 24-point type, centred', done: headingSet },
    { text: 'Print the formatted letter on EARS', done: printedWhole },
    { text: 'Your friend fetches it from the printer and reads it', done: (c) => c.model.friend.state === 'read' && printedWhole(c) },
  ],
  wall: {
    text: (c) =>
      `${wallNumbers(c)} ` +
      'The Alto did all of it on one desk: a page of its own on the screen, in the fonts it would print in, sent over a network, printed at a page a second. But it was a research machine. About sixty of the first were built, then about fifteen hundred more after 1975, at about $12,000 each to build, mostly for Xerox’s own people; in 1978 Xerox gave fifty to three universities. It was never sold: Butler Lampson reckoned that, had it been for sale in 1974, it would have cost $40,000. The ideas went out with the people: into the Star (v2), Xerox’s product, and to the workstations (I5) and the Macintosh.',
  },
  next: 'i5',
};

export const starLetter: MissionDef<I4Model> = {
  id: 'star-letter',
  version: 'v2',
  brief: 'On the Star, write the letter and print it the Star’s way. Click in the letter’s body and type your message; click the heading and press LARGER/SMALLER and CENTER; then select the Letter icon, press MOVE, and point at the Printer icon.',
  setup: (thread) => thread.setPlaces({ you: 'El Segundo', friend: 'El Segundo' }),
  goals: [
    { text: 'Type your whole message into the letter', done: (c) => c.model.doc.complete },
    { text: 'Make the heading larger and centred (LARGER/SMALLER, CENTER)', done: headingSet },
    { text: 'MOVE the letter’s icon onto the printer: it prints', done: printedWhole },
    { text: 'Your friend fetches it from the printer and reads it', done: (c) => c.model.friend.state === 'read' && printedWhole(c) },
  ],
  wall: {
    text: (c) =>
      `${wallNumbers(c)} ` +
      `The Star made the Alto’s ideas a product for offices: a desktop, icons, documents as they print, a two-button mouse and keys for MOVE and COPY. It cost $${STAR.price.toLocaleString('en-US')} a workstation with its basic software, before the file and print servers an office also needed on its Ethernet. In 1984 Xerox cut the price of a Star model from $15,055 to $9,995 (the Wall Street Journal, 15 February 1984). The ideas went on into Sun’s Unix workstations (I5) and Apple’s Macintosh (I6).`,
  },
  next: 'i5',
};

export const missions = [altoLetter, starLetter];
