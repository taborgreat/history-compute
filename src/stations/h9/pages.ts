/**
 * The pages on the black cube's server, and two small pictures (v2), all
 * the bench's own. The server's first page opens with a short quotation of
 * the first line of the first Web page (info.cern.ch, 1991), with its
 * author named; nothing else is CERN's.
 */
import { Bitmap } from '../../parts/glyphs';
import { escapeHtml } from '../../systems/unix/net';
import { encodeXbm } from './xbm';

export const DOCROOT = '/usr/local/www';
export const HOST = 'info.cern.ch';
export const YOUR_PATH = '/you.html';
export const FRIEND_PATH = '/friend.html';
export const YOUR_URL = `http://${HOST}${YOUR_PATH}`;
export const FRIEND_URL = `http://${HOST}${FRIEND_PATH}`;

export function welcomePage(): string {
  return `<TITLE>The World Wide Web</TITLE>
<H1>World Wide Web</H1>
"The WorldWideWeb (W3) is a wide-area hypermedia information
retrieval initiative aiming to give universal access to a large
universe of documents." So began the first page on this name,
info.cern.ch, in 1991 (Tim Berners-Lee).
<P>
This server is the bench's own. Its pages:
<UL>
<LI><A HREF="you.html">Your page</A>
<LI><A HREF="friend.html">Your friend's page</A>
</UL>
<ADDRESS>A black cube at CERN, Geneva</ADDRESS>
`;
}

export function friendPage(images: boolean): string {
  return `<TITLE>Your friend's page</TITLE>
<H1>Your friend</H1>
${images ? '<IMG SRC="friend.xbm" ALT="[a picture of your friend]">\n' : ''}<P>
I read my mail every evening, and now I have a page of my own:
anyone who knows its address can read it, any time, from anywhere.
<P>
Put up a page with your message on it, link it to this one, and
tell me its address.
<P>
Back to <A HREF="Welcome.html">the server's first page</A>.
`;
}

/** Your page as it starts: nothing on it yet. */
export function emptyPage(): string {
  return `<TITLE>Your page</TITLE>
<H1>Your page</H1>
<P>
(Write your message here, and a link to your friend's page.)
`;
}

/** Your page with your message on it, and the link (what auto-carry writes). */
export function messagePage(message: string, images: boolean): string {
  return `<TITLE>A message</TITLE>
<H1>A message for my friend</H1>
${images ? '<IMG SRC="letter.xbm" ALT="[a letter]">\n' : ''}<P>
${escapeHtml(message)}
<P>
For <A HREF="friend.html">my friend</A>.
`;
}

// ---- the pictures --------------------------------------------------------------------------------------------------------------------

function line(b: Bitmap, x0: number, y0: number, x1: number, y1: number, w = 1): void {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= n; i++) {
    const x = Math.round(x0 + ((x1 - x0) * i) / n);
    const y = Math.round(y0 + ((y1 - y0) * i) / n);
    b.fillRect(x, y, w, w, 1);
  }
}

function frame(b: Bitmap, x: number, y: number, w: number, h: number, t = 1): void {
  b.fillRect(x, y, w, t, 1);
  b.fillRect(x, y + h - t, w, t, 1);
  b.fillRect(x, y, t, h, 1);
  b.fillRect(x + w - t, y, t, h, 1);
}

/** An envelope with a stamp: 72 × 44 dots. */
export function letterPicture(): Bitmap {
  const b = new Bitmap(72, 44);
  frame(b, 0, 2, 72, 42, 2);
  // the flap
  line(b, 1, 3, 36, 26, 2);
  line(b, 70, 3, 36, 26, 2);
  // the stamp: a frame of dots and a sun
  frame(b, 54, 7, 13, 15, 1);
  for (let x = 55; x < 66; x += 2) b.set(x, 7, 0);
  for (let y = 9; y < 21; y++) for (let x = 56; x < 65; x++) if ((x - 60) ** 2 + (y - 14) ** 2 <= 9) b.set(x, y, 1);
  // the address, in scribbles
  for (const [y, w] of [
    [31, 26],
    [35, 20],
    [39, 24],
  ] as const)
    for (let x = 26; x < 26 + w; x++) if ((x * 7 + y) % 5 !== 0) b.set(x, y, 1);
  return b;
}

/** A portrait in silhouette, in a frame: 56 × 64 dots. */
export function friendPicture(): Bitmap {
  const b = new Bitmap(56, 64);
  frame(b, 0, 0, 56, 64, 2);
  // a light background of dots
  for (let y = 3; y < 61; y++) for (let x = 3; x < 53; x++) if ((x + y) % 4 === 0 && y % 2 === 0) b.set(x, y, 1);
  const disc = (cx: number, cy: number, rx: number, ry: number) => {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) b.set(x, y, 1);
  };
  disc(28, 24, 10, 12); // the head
  disc(28, 58, 21, 16); // the shoulders
  b.fillRect(24, 34, 9, 8, 1); // the neck
  // clip the shoulders to the frame
  b.fillRect(2, 62, 52, 2, 1);
  return b;
}

export const LETTER_XBM = () => encodeXbm(letterPicture(), 'letter');
export const FRIEND_XBM = () => encodeXbm(friendPicture(), 'friend');
