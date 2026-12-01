import type { MissionContext, MissionDef } from '../../contracts/mission';
import { parseHtml, parseUrl, urlText } from '../../systems/unix/net';
import { shownText, type H9Model } from './model';
import { FRIEND_URL, YOUR_PATH, YOUR_URL } from './pages';

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** The message as a browser would show it. */
const wanted = (c: MissionContext<H9Model>) => squash(c.message?.text ?? '');

export const missions: MissionDef<H9Model>[] = [
  {
    id: 'publish-message',
    brief:
      'Publish your message as a page: in the Code lens, write it into your page (you.html), with a link to your friend’s page, friend.html. Then have your friend fetch it by its URL, http://info.cern.ch/you.html (press “Give your friend the address”, or type it at their browser yourself).',
    setup: (thread) => {
      thread.setPlaces({ you: 'CERN, Geneva', friend: 'anywhere on the Internet' });
    },
    goals: [
      { text: 'Your page holds your message', done: (c) => !!wanted(c) && shownText(c.model.page(YOUR_PATH)).includes(wanted(c)) },
      {
        text: 'Your page links to your friend’s page',
        done: (c) => {
          const base = parseUrl(YOUR_URL);
          return parseHtml(c.model.page(YOUR_PATH)).links.some((l) => {
            const u = parseUrl(l.href, base);
            return !!u && urlText(u, false) === FRIEND_URL;
          });
        },
      },
      { text: 'Your friend fetches it by its URL and reads your message', done: (c) => c.model.seen.some((s) => s.url === YOUR_URL && squash(s.text).includes(wanted(c))) },
    ],
    wall: {
      text: (c) => {
        const f = c.model.fetches;
        const looks = f.filter((x) => x.looked).length;
        const bytes = f.reduce((a, x) => a + x.request.length + x.response.length, 0);
        return `You never sent your message. You put it up once, at ${YOUR_URL}, and your friend came and read it: ${f.length} request${f.length === 1 ? '' : 's'} by ${c.model.version === 'v1' ? 'HTTP/0.9' : 'HTTP/1.0'}, ${looks} name lookup${looks === 1 ? '' : 's'}, ${bytes} bytes of plain text each way over TCP. Anyone else who knows the address can read it too, from anywhere on the Internet, at any time, without your doing anything more. That is where this history reaches the present: the same lines of text, ending in carriage return and line feed, still fetch every page today.`;
      },
    },
    next: 'n',
  },
];
