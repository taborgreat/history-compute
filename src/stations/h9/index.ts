/**
 * H9 · The Web (CERN 1989–1991; Mosaic 1993): a black cube at CERN serving
 * pages (info.cern.ch), your friend's machine at another site with a
 * browser, and the Internet between them with its name servers. A URL
 * names a page; DNS turns the host's name into an address; HTTP fetches the
 * page as lines of text over TCP; the browser draws it.
 *
 *   world.ts    the networks, the name servers' zones, the two machines' specs
 *   pages.ts    the server's pages and pictures; xbm.ts the picture format
 *   window.ts   the graphical browser's window (v2); browser.ts its program
 *   model.ts    the machines (src/systems/unix with its net/ part), the message, Wire and Paper
 *   view.ts     the bench; code.ts your page's HTML, editable live; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountCode } from './code';
import { missions } from './missions';
import { createWeb, type H9Model } from './model';
import { THEN } from './then';
import { buildWebView } from './view';

export default defineStation<H9Model>({
  id: 'h9',
  model: createWeb,
  view: buildWebView,
  code: { kind: 'program', mount: (el, ctx, model) => mountCode(el, ctx, model) },
  missions,
  versions: {
    v1: { glow: ['friend-terminal', 'server'] },
    v2: { glow: ['friend-screen', 'server'] },
  },
  tour: [
    { target: 'server', view: 'The server', text: 'info.cern.ch: a black cube at CERN running a Web server (httpd). Its screen shows each request as it comes and what went back, as the text it is.' },
    { target: 'internet', view: 'The bench', text: 'The Internet between: gateways and lines, and the name servers. To find info.cern.ch, your friend’s site’s name server asks a root, then the server for CH., then CERN’s (H8).' },
    { target: 'friend-terminal', view: 'Your friend’s screen', text: 'Your friend’s terminal, with the line-mode browser: the page as text, a number after each link. Type a number to follow one.', versions: ['v1'] },
    { target: 'friend-screen', view: 'Your friend’s screen', text: 'Your friend’s workstation, with a graphical browser: pictures inside the page. Click a link to follow it, or the address field to type a URL.', versions: ['v2'] },
    { text: 'Open the Code lens: your page’s HTML, saved on the server as you type. Then open the Wire lens and have your friend fetch the page: the DNS questions, then the request and the answer as raw text, every CR LF shown, inside the TCP segments.' },
  ],
  speeds: { presets: [1 / 100, 1 / 10, 1, 10], initial: 1 },
  then: THEN,
});
