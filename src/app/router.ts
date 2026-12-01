/**
 * Hash routes (static hosting friendly):
 *   #/read            the Reading (restores your place)
 *   #/read/p-42       the Reading at a paragraph
 *   #/map             the Map;  #/map?part=relay traces a carried part
 *   #/bench/a2        a Bench;  #/bench/a2@v3 with a version selected
 *   #/learn           Learn mode: the next unfinished Bench
 * The Reading writes bench links as bench:a2@v3; they become #/bench/a2@v3.
 */
import { Emitter, type Unsub } from '../core/emitter';

export type Route =
  | { name: 'read'; anchor: string | null }
  | { name: 'map'; part: string | null }
  | { name: 'bench'; id: string; version: string | null }
  | { name: 'learn' };

export function parseHash(hash: string): Route {
  const h = hash.replace(/^#/, '');
  const [path, query] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  const q = new URLSearchParams(query ?? '');
  switch (parts[0]) {
    case 'bench': {
      const [id, version] = (parts[1] ?? '').split('@');
      if (id) return { name: 'bench', id: id.toLowerCase(), version: version ?? null };
      break;
    }
    case 'map':
      return { name: 'map', part: q.get('part') };
    case 'learn':
      return { name: 'learn' };
    case 'read':
      return { name: 'read', anchor: parts[1] ?? null };
  }
  return { name: 'read', anchor: null };
}

export function href(r: Route): string {
  switch (r.name) {
    case 'bench':
      return `#/bench/${r.id}${r.version ? '@' + r.version : ''}`;
    case 'map':
      return `#/map${r.part ? '?part=' + encodeURIComponent(r.part) : ''}`;
    case 'learn':
      return '#/learn';
    case 'read':
      return `#/read${r.anchor ? '/' + r.anchor : ''}`;
  }
}

/** 'bench:a2@v3' → '#/bench/a2@v3' */
export function benchHref(link: string): string {
  return '#/bench/' + link.replace(/^bench:/, '');
}

const routeE = new Emitter<Route>();
window.addEventListener('hashchange', () => routeE.emit(currentRoute()));

export function currentRoute(): Route {
  return parseHash(location.hash);
}

export function go(r: Route | string, opts: { replace?: boolean } = {}): void {
  const target = typeof r === 'string' ? r : href(r);
  if (opts.replace) {
    history.replaceState(null, '', target);
    routeE.emit(currentRoute());
  } else if (location.hash === target) {
    routeE.emit(currentRoute());
  } else {
    location.hash = target;
  }
}

/** Change the URL without re-routing (keeping your place in the Reading). */
export function replaceQuietly(r: Route): void {
  history.replaceState(null, '', href(r));
}

export function onRoute(fn: (r: Route) => void): Unsub {
  return routeE.on(fn);
}
