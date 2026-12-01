/**
 * The Reading: history-of-computing.md rendered as the app's home. Every
 * bench: link opens its Bench; the back button returns to the same paragraph;
 * your place is remembered between visits. Owned by the lead.
 */
import { replaceQuietly, type Route } from '../app/router';
import { readingMarkdown } from '../spec/data';
import { station } from '../stations/catalog';
import { isBuilt } from '../stations/load';
import { learnProgress } from '../app/state';
import { h, mdBlock } from '../ui/dom';

const PLACE_KEY = 'bench.reading.anchor';

function savedPlace(): string | null {
  try {
    return localStorage.getItem(PLACE_KEY);
  } catch {
    return null;
  }
}

function savePlace(id: string): void {
  try {
    localStorage.setItem(PLACE_KEY, id);
  } catch {
    /* ignore */
  }
}

export function mountReading(container: HTMLElement, route: Extract<Route, { name: 'read' }>): { dispose(): void } {
  const article = h('article', { class: 'reading' });
  article.innerHTML = mdBlock(readingMarkdown);

  // ids on every block, so a place can be kept and linked
  let n = 0;
  const blocks = Array.from(article.querySelectorAll<HTMLElement>('h1, h2, h3, p, ul, ol'));
  for (const b of blocks) if (!b.id) b.id = `p-${++n}`;

  // chapter headings get stable slugs too
  const toc: { id: string; text: string }[] = [];
  for (const h2 of Array.from(article.querySelectorAll<HTMLElement>('h2'))) {
    toc.push({ id: h2.id, text: h2.textContent ?? '' });
  }

  // bench links
  for (const a of Array.from(article.querySelectorAll<HTMLAnchorElement>('a[href^="bench:"]'))) {
    const target = a.getAttribute('href')!.slice('bench:'.length);
    const [id, version] = target.split('@');
    a.setAttribute('href', `#/bench/${target}`);
    a.classList.add('bench-link');
    if (version) a.classList.add('version-link');
    const s = station(id);
    if (s && !version) a.title = `${s.code} · ${s.title} (${s.when})`;
    if (!isBuilt(id)) a.classList.add('unbuilt');
    if (learnProgress.done(id) && !version) a.classList.add('done');
    a.addEventListener('click', () => {
      // keep this paragraph in history so Back returns here
      const p = a.closest('p, li, h2, h3') as HTMLElement | null;
      if (p?.id) replaceQuietly({ name: 'read', anchor: p.id });
    });
  }
  // ▶ rows
  for (const p of Array.from(article.querySelectorAll('p'))) {
    if ((p.textContent ?? '').trim().startsWith('▶')) p.classList.add('bench-row');
  }

  const nav = h(
    'nav',
    { class: 'reading-toc' },
    h('div', { class: 'toc-title' }, 'Chapters'),
    h(
      'ol',
      null,
      toc.map((t) => h('li', null, h('a', { href: `#/read/${t.id}`, 'data-id': t.id }, t.text.replace(/^\d+\.\s*/, '')))),
    ),
  );

  const wrap = h('div', { class: 'reading-wrap' }, nav, article);
  container.append(wrap);

  // restore the place: the route's anchor, else the saved one
  const anchor = route.anchor ?? savedPlace();
  if (anchor) {
    const el = article.querySelector<HTMLElement>('#' + CSS.escape(anchor));
    if (el) requestAnimationFrame(() => el.scrollIntoView({ block: route.anchor ? 'center' : 'start' }));
  }

  // remember the topmost visible block while reading
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const top = container.getBoundingClientRect().top + 80;
      let best: HTMLElement | null = null;
      for (const b of blocks) {
        const r = b.getBoundingClientRect();
        if (r.bottom > top) {
          best = b;
          break;
        }
      }
      if (best) {
        savePlace(best.id);
        for (const a of Array.from(nav.querySelectorAll('a'))) a.classList.remove('here');
        const chapter = [...toc].reverse().find((t) => {
          const el = article.querySelector('#' + CSS.escape(t.id));
          return el && el.getBoundingClientRect().top <= top + 40;
        });
        if (chapter) nav.querySelector(`a[data-id="${chapter.id}"]`)?.classList.add('here');
      }
    });
  };
  container.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  return {
    dispose() {
      container.removeEventListener('scroll', onScroll);
      wrap.remove();
    },
  };
}
