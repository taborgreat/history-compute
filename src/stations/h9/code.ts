/**
 * H9's Code lens: the pages' HTML on the server's disk, editable live. Each
 * change is written to the cube's disk a moment after you stop typing, so
 * the next GET for the page gets it (nothing caches it). Beside it: the page
 * as a line-mode browser lays it out, and the last request and answer as
 * the raw text they were, CR and LF shown.
 */
import type { ViewContext } from '../../contracts/station';
import { lineModeText, parseHtml } from '../../systems/unix/net';
import { codeEditor, section, segmented } from '../../ui/controls';
import { h } from '../../ui/dom';
import type { H9Model } from './model';
import { FRIEND_PATH, YOUR_PATH, YOUR_URL } from './pages';
import './h9.css';

const PAGES = [
  { id: YOUR_PATH, label: 'Your page: you.html' },
  { id: FRIEND_PATH, label: 'Your friend’s: friend.html' },
  { id: '/Welcome.html', label: 'The first page: Welcome.html' },
];

const crlf = (s: string) => s.replace(/\r/g, '␍').replace(/\n/g, '␊\n');

export function mountCode(el: HTMLElement, _ctx: ViewContext, model: H9Model): { update(): void; dispose(): void } {
  let path = YOUR_PATH;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** The page as it was on the disk when the editor last took it (to follow changes made there by others). */
  let onDisk = model.page(path);
  const status = h('div', { class: 'h9-status' }, '');
  const preview = h('pre', { class: 'h9-pre mono' }, '');
  const raw = h('pre', { class: 'h9-pre mono' }, '');
  const showPreview = (html: string) => {
    preview.textContent = lineModeText(parseHtml(html), 64).join('\n');
  };
  const ed = codeEditor({
    value: model.page(path),
    rows: 18,
    onChange: (text) => {
      showPreview(text);
      status.textContent = 'Typing…';
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        model.editPage(path, text);
        onDisk = text;
        status.textContent = `Saved on info.cern.ch as ${path}: the next GET for it gets this.`;
      }, 400);
    },
  });
  const pick = segmented({
    label: 'Page',
    value: path,
    options: PAGES.map((p) => ({ value: p.id, label: p.label })),
    onChange: (v) => {
      path = v;
      onDisk = model.page(path);
      ed.set(onDisk);
      showPreview(ed.value);
      status.textContent = '';
    },
  });
  const btn = (label: string, fn: () => void) => {
    const b = h('button', { class: 'btn', type: 'button' }, label) as HTMLButtonElement;
    b.addEventListener('click', fn);
    return b;
  };
  el.append(
    h(
      'div',
      { class: 'h9-code' },
      section(
        'The HTML, on the server’s disk',
        h('p', { class: 'h9-hint' }, 'Tags in angle brackets say what each part is: <TITLE>, <H1>, <P> for a new paragraph, <A HREF="friend.html">words</A> for a link. The browser decides how it looks.'),
        pick.el,
        ed.el,
        h('div', { class: 'h9-row' }, btn('Give your friend the address', () => model.open(YOUR_URL)), btn('Your friend: Reload', () => model.reload())),
        status,
      ),
      h('div', { class: 'h9-cols' }, section('As a line-mode browser lays it out', preview), section('The last request and answer, as raw text', raw)),
    ),
  );
  showPreview(ed.value);
  let lastFetches = -1;
  let lastLen = -1;
  return {
    update() {
      // the page changed on the disk (you, publishing by the HUD's button): show it
      const now = model.page(path);
      if (now !== onDisk && !timer) {
        onDisk = now;
        ed.set(now);
        showPreview(now);
        status.textContent = `${path} changed on the server's disk.`;
      }
      const f = model.fetches[model.fetches.length - 1];
      if (!f) return;
      if (model.fetches.length === lastFetches && f.response.length === lastLen) return;
      lastFetches = model.fetches.length;
      lastLen = f.response.length;
      const head = f.response.length > 900 ? `${f.response.slice(0, 900)}…` : f.response;
      raw.textContent = `${crlf(f.request)}\n— the answer —\n${crlf(head)}`;
    },
    dispose() {
      if (timer) clearTimeout(timer);
    },
  };
}
