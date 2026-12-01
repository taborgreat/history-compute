/**
 * The Map (spec 1.1, 1.2): a tree of machines growing from a notch on a bone
 * at the bottom to now at the top. Branch M is the roots; the branches rise
 * side by side through the years and join at Z, the 1986 lab; DNS, the Web
 * and Now sit above it. Click any machine to stand at its Bench.
 *
 * The side panel follows a carried part (spec 1.3) from where it was born,
 * through every Bench it shows up at again, to the 1986 lab (Part 6:
 * "From the Map, you can follow any part from where it was born to the 1986
 * lab"). #/map?part=relay opens with that part traced.
 *
 * Geometry lives in layout.ts (headless, tested); this file draws it as SVG.
 */
import './map.css';
import { replaceQuietly, type Route } from '../app/router';
import { appMode, learnProgress, thread } from '../app/state';
import type { PartSpec } from '../contracts/part';
import { PARTS } from '../parts/registry';
import { BRANCH_NAMES, learnOrder, STATIONS, stationLabel } from '../stations/catalog';
import { isBuilt } from '../stations/load';
import { h, clear, md, rafThrottle } from '../ui/dom';
import { buildLayout, GEO, LINE_NAMES, partsAt, shortName, traceOf, type Line, type MapLayout, type MapNode, type Trace } from './layout';

/** The last Bench opened from the Map ("you were here"). */
const HERE_KEY = 'bench.map.here';
/** Where you were looking, so Back returns to the same place. */
const VIEW_KEY = 'bench.map.view';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ZOOM_MIN = 0.35;
const ZOOM_MAX = 2.5;

let layoutCache: MapLayout | null = null;
const layout = () => (layoutCache ??= buildLayout());

type SChild = Node | string | null | undefined | false;
function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number | null | undefined> = {}, ...children: SChild[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, String(v));
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeLocal(key: string, v: string): void {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* blocked storage: fine */
  }
}
interface SavedView {
  zoom: number;
  cx: number;
  cy: number;
  part: string | null;
}
function readView(): SavedView | null {
  try {
    const raw = sessionStorage.getItem(VIEW_KEY);
    return raw ? (JSON.parse(raw) as SavedView) : null;
  } catch {
    return null;
  }
}
function writeView(v: SavedView): void {
  try {
    sessionStorage.setItem(VIEW_KEY, JSON.stringify(v));
  } catch {
    /* fine */
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Break a branch name into lines of about `max` characters. */
function wrap(text: string, max: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const w of text.split(/\s+/)) {
    if (cur && (cur + ' ' + w).length > max) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? cur + ' ' + w : w;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Your message's journey so far: the stations in its trail (spec 1.5), oldest first. */
function messageTrail(): string[] {
  const out: string[] = [];
  const msgs = [...thread.messages].sort((a, b) => a.createdAt - b.createdAt);
  for (const m of msgs) for (const t of m.trail) if (out[out.length - 1] !== t.station) out.push(t.station);
  return out;
}

export function mountMap(container: HTMLElement, route: Extract<Route, { name: 'map' }>): { dispose(): void } {
  const L = layout();
  const hereId = readLocal(HERE_KEY);
  const here = hereId && L.byId.has(hereId) ? hereId : null;
  const learnNext = appMode.get() === 'learn' ? (learnOrder.find((id) => !learnProgress.done(id)) ?? null) : null;
  const carried = PARTS.filter((p) => p.carried);
  let selected: PartSpec | null = carried.find((p) => p.id === route.part) ?? null;
  let trace: Trace | null = null;
  let zoom = 1;
  const offs: Array<() => void> = [];
  const listen = <K extends keyof HTMLElementEventMap>(t: EventTarget, type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
    t.addEventListener(type, fn as EventListener, opts);
    offs.push(() => t.removeEventListener(type, fn as EventListener, opts));
  };

  // ---- the SVG ----------------------------------------------------------------------------
  const svg = s('svg', {
    class: 'mp-svg',
    viewBox: `0 0 ${L.width} ${L.height}`,
    width: L.width,
    height: L.height,
    role: 'group',
    'aria-label': 'The Map: every machine on one tree, from a notch on a bone at the bottom to now at the top',
  });
  const defs = s('defs');
  const gBack = s('g', { class: 'mp-back' });
  const gStems = s('g', { class: 'mp-stems' });
  const gEdges = s('g', { class: 'mp-edges' });
  const gTrace = s('g', { class: 'mp-trace' });
  const gNodes = s('g', { class: 'mp-nodes' });
  const gBadges = s('g', { class: 'mp-badges' });
  svg.append(defs, gBack, gStems, gEdges, gTrace, gNodes, gBadges);

  const x0 = GEO.gutter;
  const x1 = L.width - GEO.padRight;
  const { groundY, z: zRow, n: nRow } = L.rows;

  // the soil under the ground line, and the rules across the tree
  gBack.append(s('rect', { class: 'mp-soil', x: 0, y: groundY, width: L.width, height: L.height - groundY }));
  for (const t of L.ticks) {
    if (t.rule) gBack.append(s('line', { class: 'mp-rule' + (t.major ? ' major' : ''), x1: x0, x2: x1, y1: t.y, y2: t.y }));
    gBack.append(s('text', { class: 'mp-tick' + (t.major ? ' major' : ''), x: x0 - 8, y: t.y === groundY ? t.y - 5 : t.y + 3.5, 'text-anchor': 'end' }, t.label));
  }
  gBack.append(s('line', { class: 'mp-ground', x1: 0, x2: L.width, y1: groundY, y2: groundY }));
  const caption = (x: number, y: number, text: string, cls = '') => s('text', { class: 'mp-caption ' + cls, x, y, 'text-anchor': 'middle' }, text);
  const rootsX = x0 + 8.4 * GEO.colW;
  gBack.append(
    s('rect', { class: 'mp-caption-bg', x: rootsX - 52, y: groundY - 8, width: 104, height: 16, rx: 3 }),
    caption(rootsX, groundY + 4, 'THE ROOTS', 'strong'),
    caption(rootsX, groundY + 44, 'Marks by hand:'),
    caption(rootsX, groundY + 58, 'people as the computers'),
  );
  const m1 = L.byId.get('m1');
  if (m1) gBack.append(s('text', { class: 'mp-caption', x: m1.x + m1.w / 2 + 12, y: m1.y + 4 }, 'a notch on a bone'));
  const zNode = L.byId.get('z');
  if (zNode) {
    gBack.append(s('text', { class: 'mp-caption', x: x0 + 12, y: zRow - 8 }, 'every branch joins here'));
  }
  const nNode = L.byId.get('n');
  if (nNode) gBack.append(s('text', { class: 'mp-caption', x: x0 + 12, y: nRow - 8 }, 'the stack today: shown, not simulated'));

  // the branches: a faint limb for each column, and its name where it starts
  for (const c of L.columns) {
    gStems.append(s('line', { class: 'mp-stem', 'data-line': c.line, x1: c.x, x2: c.x, y1: c.y1, y2: c.y2 }));
    const lines = wrap(c.name.toUpperCase(), 15).slice(0, 2);
    const t = s('text', { class: 'mp-base', x: c.x, y: c.y1 + GEO.nodeH / 2 + 13, 'text-anchor': 'middle' });
    lines.forEach((ln, i) => t.append(s('tspan', { x: c.x, dy: i ? 10.5 : 0 }, ln)));
    gStems.append(t);
  }

  // edges: the Leads-to lines, curved; joins between the two big lines carry both colours
  const edgeEls: { from: string; to: string; el: SVGPathElement }[] = [];
  L.edges.forEach((e, i) => {
    const a = L.byId.get(e.from)!;
    const b = L.byId.get(e.to)!;
    const attrs: Record<string, string | number> = { class: 'mp-edge' + (e.cross ? ' cross' : ''), d: e.d, 'data-line': a.line };
    if (e.cross) {
      const id = `mpg-${i}`;
      defs.append(
        s(
          'linearGradient',
          { id, gradientUnits: 'userSpaceOnUse', x1: e.p0[0], y1: e.p0[1], x2: e.p1[0], y2: e.p1[1] },
          s('stop', { offset: 0, class: `mp-stop-${a.line}` }),
          s('stop', { offset: 1, class: `mp-stop-${b.line}` }),
        ),
      );
      attrs.stroke = `url(#${id})`;
    }
    const el = s('path', attrs);
    gEdges.append(el);
    edgeEls.push({ from: e.from, to: e.to, el });
  });

  // nodes
  const nodeEls = new Map<string, SVGAElement>();
  const nameEls: { el: SVGTextElement; max: number }[] = [];
  // in story order, so Tab walks the tree the way the Reading does
  for (const n of [...L.nodes].sort((p, q) => p.meta.order - q.meta.order)) {
    const built = isBuilt(n.id);
    const done = learnProgress.done(n.id);
    const big = n.w > GEO.nodeW;
    const left = n.x - n.w / 2;
    const topY = n.y - n.h / 2;
    const cls = ['mp-node', built ? 'built' : 'unbuilt', done && 'done', n.id === here && 'here', n.id === learnNext && 'learn-next', big && 'big']
      .filter(Boolean)
      .join(' ');
    const a = s('a', {
      class: cls,
      href: `#/bench/${n.id}`,
      'data-id': n.id,
      'data-line': n.line,
      'aria-label': `${n.meta.code} · ${n.meta.title}${n.meta.when ? ', ' + n.meta.when : ''}.${built ? '' : ' Not built yet.'}${done ? ' Done in Learn mode.' : ''}`,
    });
    a.append(
      s('rect', { class: 'mp-ring', x: left - 4, y: topY - 4, width: n.w + 8, height: n.h + 8, rx: 9 }),
      s('rect', { class: 'mp-box', x: left, y: topY, width: n.w, height: n.h, rx: 6 }),
      s('rect', { class: 'mp-bar', x: left + 0.5, y: topY + 0.5, width: 4, height: n.h - 1, rx: 2 }),
    );
    if (big) {
      a.append(
        s('text', { class: 'mp-bigname', x: n.x, y: topY + n.h / 2 - 1, 'text-anchor': 'middle' }, `${n.meta.code} · ${shortName(n.meta)}`),
        s('text', { class: 'mp-bigsub', x: n.x, y: topY + n.h / 2 + 13, 'text-anchor': 'middle' }, `${n.yearText} · ${n.meta.when}`),
      );
    } else {
      const name = s('text', { class: 'mp-name', x: left + 10, y: topY + 27.5 }, n.label);
      a.append(
        s('text', { class: 'mp-code', x: left + 10, y: topY + 13 }, n.meta.code),
        s('text', { class: 'mp-year', x: left + n.w - 6, y: topY + 13, 'text-anchor': 'end' }, n.yearText),
        name,
      );
      nameEls.push({ el: name, max: n.w - 16 });
    }
    if (done) {
      const cx = left + n.w - 1;
      const cy = topY + 1;
      a.append(s('g', { class: 'mp-done' }, s('circle', { cx, cy, r: 6.5 }), s('path', { d: `M${cx - 3} ${cy}l2.2 2.3 3.8-4.4` })));
    }
    gNodes.append(a);
    nodeEls.set(n.id, a);
  }

  // neighbours, for lighting up a node's lines on hover
  const adj = new Map<string, { nodes: Set<string>; edges: SVGPathElement[] }>();
  for (const n of L.nodes) adj.set(n.id, { nodes: new Set([n.id]), edges: [] });
  for (const e of edgeEls) {
    adj.get(e.from)!.nodes.add(e.to);
    adj.get(e.to)!.nodes.add(e.from);
    adj.get(e.from)!.edges.push(e.el);
    adj.get(e.to)!.edges.push(e.el);
  }

  // ---- the page -----------------------------------------------------------------------------
  const scroll = h('div', { class: 'map-scroll', tabindex: '-1' }, svg);
  const card = h('div', { class: 'map-card', role: 'tooltip' });
  card.hidden = true;
  scroll.append(card);
  const headCells = L.columns.map((c) =>
    h('div', { class: 'map-head', 'data-line': c.line, title: `Branch ${c.branch}: ${c.name}` }, h('span', { class: 'mh-letter' }, c.branch), h('span', { class: 'mh-name' }, c.short)),
  );
  const headsInner = h('div', { class: 'map-heads-inner' }, headCells);
  const heads = h('div', { class: 'map-heads', 'aria-hidden': 'true' }, headsInner);
  const zoomLabel = h('button', { class: 'mt-btn mt-zoom', title: 'Back to 100%' }, '100%');
  const tools = h(
    'div',
    { class: 'map-tools' },
    h('button', { class: 'mt-btn', title: 'Zoom out (or Ctrl + scroll)', 'aria-label': 'Zoom out', onclick: () => setZoom(zoom / 1.25) }, '−'),
    zoomLabel,
    h('button', { class: 'mt-btn', title: 'Zoom in (or Ctrl + scroll)', 'aria-label': 'Zoom in', onclick: () => setZoom(zoom * 1.25) }, '+'),
    h('button', { class: 'mt-btn', title: 'Fit the whole width', onclick: () => setZoom(fitZoom()) }, 'Fit'),
    h('span', { class: 'mt-sep' }),
    h('button', { class: 'mt-btn', title: 'Up to now', onclick: () => scroll.scrollTo({ top: 0, behavior: smooth() }) }, '↑ Now'),
    h('button', { class: 'mt-btn', title: 'Down to the roots', onclick: () => scroll.scrollTo({ top: scroll.scrollHeight, behavior: smooth() }) }, '↓ Roots'),
  );
  zoomLabel.addEventListener('click', () => setZoom(1));
  const view = h('div', { class: 'map-view' }, scroll, heads, tools);

  const aside = buildAside();
  const page = h('div', { class: 'map-page' }, aside.el, view);
  container.append(page);

  // squeeze names that run long (measured, so it holds for any font)
  for (const { el, max } of nameEls) {
    let len = el.getComputedTextLength();
    if (len <= max) continue;
    if (len > max * 1.16) {
      const full = el.textContent ?? '';
      let cut = full.length;
      while (cut > 4 && len > max * 1.1) {
        cut--;
        el.textContent = full.slice(0, cut).trimEnd() + '…';
        len = el.getComputedTextLength();
      }
    }
    if (len > max) {
      el.setAttribute('textLength', String(max));
      el.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    }
  }

  // ---- zoom and scroll ------------------------------------------------------------------------
  const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const smooth = (): ScrollBehavior => (reduceMotion() ? 'auto' : 'smooth');
  const fitZoom = () => clamp(scroll.clientWidth / L.width, ZOOM_MIN, ZOOM_MAX);
  /** Left margin that centres the drawing when it is narrower than the view. */
  let ml = 0;
  /** Map x to content pixels. */
  const px = (x: number) => ml + x * zoom;
  const renderHeads = () => {
    headsInner.style.transform = `translateX(${ml + GEO.gutter * zoom - scroll.scrollLeft}px)`;
    heads.style.right = `${scroll.offsetWidth - scroll.clientWidth}px`;
    for (const c of headCells) c.style.width = `${GEO.colW * zoom}px`;
  };
  const setZoom = (z: number, ax?: number, ay?: number) => {
    z = clamp(z, ZOOM_MIN, ZOOM_MAX);
    const vx = ax ?? scroll.clientWidth / 2;
    const vy = ay ?? scroll.clientHeight / 2;
    const cx = (scroll.scrollLeft + vx - ml) / zoom;
    const cy = (scroll.scrollTop + vy) / zoom;
    zoom = z;
    svg.setAttribute('width', String(Math.round(L.width * zoom)));
    svg.setAttribute('height', String(Math.round(L.height * zoom)));
    ml = Math.max(0, Math.floor((scroll.clientWidth - L.width * zoom) / 2));
    svg.style.marginLeft = `${ml}px`;
    scroll.scrollLeft = ml + cx * zoom - vx;
    scroll.scrollTop = cy * zoom - vy;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    page.classList.toggle('zoomed-out', zoom < 0.7);
    hideCard();
    renderHeads();
  };
  /** Scroll so map point (x, y) is in the middle of the view. */
  const lookAt = (x: number, y: number, behavior: ScrollBehavior = 'auto') =>
    scroll.scrollTo({ left: px(x) - scroll.clientWidth / 2, top: y * zoom - scroll.clientHeight / 2, behavior });
  const centerOn = (n: MapNode, behavior: ScrollBehavior = 'auto') => lookAt(n.x, n.y, behavior);
  const flash = (id: string) => {
    const el = nodeEls.get(id);
    if (!el) return;
    el.classList.remove('flash');
    void el.getBoundingClientRect();
    el.classList.add('flash');
    window.setTimeout(() => el.classList.remove('flash'), 1600);
  };
  const extent = (ids: string[]) => {
    const ns = ids.map((id) => L.byId.get(id)!).filter(Boolean);
    return {
      minY: Math.min(...ns.map((n) => n.y - n.h / 2)),
      maxY: Math.max(...ns.map((n) => n.y + n.h / 2)),
      minX: Math.min(...ns.map((n) => n.x - n.w / 2)),
      maxX: Math.max(...ns.map((n) => n.x + n.w / 2)),
    };
  };
  /** The whole path if it fits; else its start (the bottom), clear of the tool bar. */
  const showExtent = (ids: string[]) => {
    if (!ids.length) return;
    const e = extent(ids);
    const h = (e.maxY - e.minY) * zoom;
    const top = h <= scroll.clientHeight - 120 ? ((e.minY + e.maxY) / 2) * zoom - scroll.clientHeight / 2 + 10 : e.maxY * zoom - scroll.clientHeight + 96;
    // wider than the view (a phone): start where the part was born
    const midX = (e.maxX - e.minX) * zoom > scroll.clientWidth - 40 ? L.byId.get(ids[0])!.x : (e.minX + e.maxX) / 2;
    scroll.scrollTo({ left: px(midX) - scroll.clientWidth / 2, top, behavior: 'auto' });
  };
  /** Zoom out until the whole of the traced path is in view. */
  const fitPath = () => {
    if (!trace?.stops.length) return;
    const e = extent(trace.stops.map((x) => x.id));
    setZoom(Math.min((scroll.clientHeight - 120) / (e.maxY - e.minY + 40), (scroll.clientWidth - 40) / (e.maxX - e.minX + 80), 1.2));
    lookAt((e.minX + e.maxX) / 2, (e.minY + e.maxY) / 2 - 24 / zoom);
  };

  listen(scroll, 'scroll', rafThrottle(renderHeads), { passive: true });
  listen(window, 'resize', rafThrottle(() => setZoom(zoom)));
  listen(
    scroll,
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = scroll.getBoundingClientRect();
      setZoom(zoom * Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top);
    },
    { passive: false },
  );

  // ---- the hover card ---------------------------------------------------------------------------
  let cardFor: string | null = null;
  let cardPinned = false;
  let lastPointer = '';
  let lit: Element[] = [];

  const light = (id: string | null) => {
    for (const el of lit) el.classList.remove('lit');
    lit = [];
    const on = !!id && !(trace && !trace.everywhere);
    svg.classList.toggle('hovering', on);
    if (!on || !id) return;
    const a = adj.get(id)!;
    for (const nid of a.nodes) lit.push(nodeEls.get(nid)!);
    lit.push(...a.edges);
    for (const el of lit) el.classList.add('lit');
  };

  const cardContent = (n: MapNode, pinned: boolean): Node[] => {
    const m = n.meta;
    const built = isBuilt(n.id);
    const done = learnProgress.done(n.id);
    const out: Node[] = [];
    out.push(
      h('div', { class: 'mc-head' }, h('span', { class: 'mc-code' }, m.code), h('span', { class: 'mc-title' }, m.title)),
      h('div', { class: 'mc-when' }, [m.when, BRANCH_NAMES[m.branch]].filter(Boolean).join(' · ')),
      h(
        'div',
        { class: 'mc-tags' },
        h('span', { class: 'mc-tag ' + (built ? 'built' : 'unbuilt') }, built ? 'A working Bench' : 'Not built yet'),
        done ? h('span', { class: 'mc-tag done' }, '✓ Done in Learn') : null,
        n.id === here ? h('span', { class: 'mc-tag here' }, 'You were here') : null,
      ),
    );
    if (m.five) {
      const dl = h('dl', { class: 'mc-five' });
      for (const [k, label] of [
        ['input', 'Input'],
        ['computing', 'Computing'],
        ['medium', 'Medium'],
        ['storage', 'Storage'],
        ['output', 'Output'],
      ] as const)
        dl.append(h('dt', null, label), md('dd', m.five[k]));
      out.push(dl);
    } else if (m.whatItIs) {
      out.push(md('p', m.whatItIs.split(/(?<=\.)\s/)[0] ?? m.whatItIs, { class: 'mc-what' }));
    }
    if (m.versions.length) {
      out.push(
        h(
          'div',
          { class: 'mc-versions' },
          h('span', { class: 'mc-label' }, 'Versions'),
          h(
            'ul',
            null,
            m.versions.map((v) => h('li', null, h('span', { class: 'mc-v' }, v.id), ' ', v.title)),
          ),
        ),
      );
    }
    const p = partsAt(n.id, PARTS);
    if (p.born.length || p.again.length) {
      out.push(
        h(
          'div',
          { class: 'mc-parts' },
          p.born.length ? h('div', null, h('span', { class: 'mc-label' }, 'Born here'), ' ', p.born.map((x) => x.name).join(', ')) : null,
          p.again.length ? h('div', null, h('span', { class: 'mc-label' }, 'Carried in'), ' ', p.again.map((x) => x.name).join(', ')) : null,
        ),
      );
    }
    out.push(
      pinned
        ? h('a', { class: 'btn primary small mc-open', href: `#/bench/${n.id}`, onclick: () => writeLocal(HERE_KEY, n.id) }, 'Open the Bench ▸')
        : h('div', { class: 'mc-foot' }, built ? 'Click to open the Bench' : 'Click to open its Bench and story'),
    );
    return out;
  };

  const positionCard = (n: MapNode) => {
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    const vx = scroll.scrollLeft;
    const vy = scroll.scrollTop;
    const vw = scroll.clientWidth;
    const vh = scroll.clientHeight;
    let x = px(n.x + n.w / 2) + 12;
    if (x + cw > vx + vw - 8) x = px(n.x - n.w / 2) - 12 - cw;
    x = clamp(x, vx + 8, Math.max(vx + 8, vx + vw - cw - 8));
    const y = clamp((n.y - n.h / 2) * zoom - 6, vy + 46, Math.max(vy + 46, vy + vh - ch - 8));
    card.style.left = `${Math.round(x)}px`;
    card.style.top = `${Math.round(y)}px`;
  };

  const showCard = (n: MapNode, pinned = false) => {
    cardFor = n.id;
    cardPinned = pinned;
    clear(card);
    card.append(...cardContent(n, pinned));
    card.classList.toggle('pinned', pinned);
    card.hidden = false;
    positionCard(n);
    light(n.id);
  };
  const hideCard = () => {
    card.hidden = true;
    cardFor = null;
    cardPinned = false;
    light(null);
  };

  for (const n of L.nodes) {
    const el = nodeEls.get(n.id)!;
    listen(el, 'pointerdown', (e) => {
      lastPointer = e.pointerType;
    });
    listen(el, 'pointerenter', (e) => {
      if (e.pointerType === 'touch' || cardPinned) return;
      showCard(n);
    });
    listen(el, 'pointerleave', (e) => {
      if (e.pointerType === 'touch' || cardPinned) return;
      if (cardFor === n.id) hideCard();
    });
    listen(el, 'focus', () => {
      if (lastPointer) return;
      showCard(n);
    });
    listen(el, 'blur', () => {
      if (!cardPinned && cardFor === n.id) hideCard();
    });
    listen(el, 'click', (e) => {
      const touch = lastPointer === 'touch';
      lastPointer = '';
      if (touch && !(cardFor === n.id && cardPinned)) {
        // first tap shows what it is; the card's button (or a second tap) opens it
        e.preventDefault();
        showCard(n, true);
        return;
      }
      writeLocal(HERE_KEY, n.id);
    });
  }
  listen(scroll, 'click', (e) => {
    const t = e.target as Element;
    if (!t.closest('.mp-node') && !t.closest('.map-card')) hideCard();
  });
  listen(document, 'keydown', (e) => {
    if (e.key !== 'Escape') return;
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
    if (!card.hidden) hideCard();
    else if (selected) select(null);
  });

  // ---- the part trace ------------------------------------------------------------------------------
  const drawTrace = () => {
    clear(gTrace);
    clear(gBadges);
    for (const el of nodeEls.values()) el.classList.remove('on-path', 'path-born', 'path-end');
    for (const e of edgeEls) e.el.classList.remove('on-path');
    trace = selected ? traceOf(selected, L, selected.id === 'message' ? messageTrail() : []) : null;
    svg.classList.toggle('tracing', !!trace && !trace.everywhere);
    svg.classList.toggle('tracing-all', !!trace?.everywhere);
    hideCard();
    if (!trace) return;
    const animate = !reduceMotion();
    trace.legs.forEach((leg, i) => {
      const p = s('path', { class: 'mp-leg' + (leg.onward ? ' onward' : ''), d: leg.d });
      gTrace.append(p);
      if (animate) {
        if (leg.onward) p.style.animation = `mp-fade .5s ease-out ${0.25 + i * 0.32}s both`;
        else {
          const len = Math.ceil(p.getTotalLength());
          p.style.strokeDasharray = `${len}`;
          p.style.strokeDashoffset = `${len}`;
          p.style.animation = `mp-draw .55s ease-in-out ${0.1 + i * 0.32}s forwards`;
        }
      }
      for (const e of edgeEls) if (e.from === leg.from && e.to === leg.to) e.el.classList.add('on-path');
    });
    for (const st of trace.stops) {
      const n = L.byId.get(st.id)!;
      const el = nodeEls.get(st.id)!;
      el.classList.add('on-path');
      if (st.role === 'born') el.classList.add('path-born');
      if (st.role === 'end') el.classList.add('path-end');
      const bx = n.x - n.w / 2 + 1;
      const by = n.y - n.h / 2 + 1;
      gBadges.append(
        s('g', { class: 'mp-badge ' + st.role }, s('circle', { cx: bx, cy: by, r: 9 }), s('text', { x: bx, y: by + 3.6, 'text-anchor': 'middle' }, String(st.n))),
      );
    }
  };

  const select = (p: PartSpec | null, opts: { scroll?: boolean } = {}) => {
    selected = p;
    replaceQuietly({ name: 'map', part: p?.id ?? null });
    drawTrace();
    aside.render();
    if (p && opts.scroll !== false && trace) {
      if (trace.everywhere && trace.stops.length < 2) scroll.scrollTo({ top: scroll.scrollHeight, behavior: 'auto' });
      else showExtent(trace.stops.map((x) => x.id));
    }
  };

  // ---- the side panel -----------------------------------------------------------------------------
  function buildAside() {
    const el = h('aside', { class: 'map-aside' });
    const builtCount = STATIONS.filter((x) => isBuilt(x.id)).length;
    const doneCount = learnOrder.filter((id) => learnProgress.done(id)).length;
    const jump = (id: string) => {
      const n = L.byId.get(id);
      if (!n) return;
      centerOn(n, smooth());
      flash(id);
    };

    const intro = h(
      'div',
      { class: 'ma-intro' },
      h('h1', { class: 'ma-title' }, 'The Map'),
      h('p', null, 'Every machine on one tree, from a notch on a bone at the bottom to now at the top. Time runs upward. Click any machine to stand at its Bench.'),
      h(
        'p',
        { class: 'ma-stats' },
        `${builtCount} of ${STATIONS.length} Benches built`,
        doneCount ? ` · ${doneCount} done in Learn` : '',
      ),
      here
        ? h(
            'p',
            { class: 'ma-here' },
            'You were last at ',
            h(
              'a',
              {
                class: 'ma-link',
                href: `#/bench/${here}`,
                title: 'Show it on the Map',
                onclick: (e: Event) => {
                  e.preventDefault();
                  jump(here);
                },
              },
              stationLabel(here),
            ),
            '.',
          )
        : null,
      learnNext
        ? h('p', { class: 'ma-here' }, 'Learn mode: next is ', h('a', { class: 'ma-link', href: `#/bench/${learnNext}` }, stationLabel(learnNext)), '.')
        : null,
    );

    const list = h('ul', { class: 'ma-parts', role: 'list' });
    /** On a phone the parts are a row of chips, so the path goes below the row instead. */
    const below = h('div', { class: 'ma-detail-below' });
    const partsBox = h(
      'section',
      { class: 'ma-section' },
      h('h2', { class: 'ma-h' }, 'Follow a carried part'),
      h('p', { class: 'ma-sub' }, 'A part built at one Bench is the same object when it shows up later. Pick one to see its path to the 1986 lab.'),
      list,
      below,
    );

    /** The selected part's path, opened under its button. */
    const detailFor = (part: PartSpec, t: Trace): HTMLElement => {
      const box = h('div', { class: 'ma-detail', 'aria-live': 'polite' });
      if (t.everywhere) {
        box.append(
          h('p', { class: 'ma-sub' }, 'The message is at every Bench: it is the one shared state, and every machine is only a different way of carrying it.'),
          t.stops.length > 1
            ? h('p', { class: 'ma-sub' }, 'Here is your own message’s trail so far, Bench by Bench.')
            : h('p', { class: 'ma-sub' }, 'Your message has not been carried anywhere yet. Open a Bench and send it, and its trail will show here.'),
        );
      }
      const ol = h('ol', { class: 'ma-stops' });
      for (const st of t.stops) {
        const n = L.byId.get(st.id)!;
        const note = st.role === 'born' ? (t.everywhere ? 'written' : 'born here') : st.role === 'end' ? 'carried on into the lab' : '';
        ol.append(
          h(
            'li',
            { class: 'ma-stop ' + st.role },
            h('span', { class: 'ma-stop-n' }, String(st.n)),
            h(
              'button',
              { class: 'ma-stop-go', title: 'Show it on the Map', onclick: () => jump(st.id) },
              h('span', { class: 'ma-stop-code' }, n.meta.code),
              ' ',
              h('span', { class: 'ma-stop-name' }, n.label),
              h('span', { class: 'ma-stop-year' }, n.yearText),
            ),
            h('a', { class: 'ma-stop-open', href: `#/bench/${st.id}`, title: `Open ${stationLabel(st.id)}`, onclick: () => writeLocal(HERE_KEY, st.id) }, '▸'),
            note ? h('span', { class: 'ma-stop-note' }, note) : null,
          ),
        );
      }
      if (t.stops.length) box.append(ol);
      box.append(
        h('p', { class: 'ma-rule' }, part.rule),
        h(
          'div',
          { class: 'ma-actions' },
          t.stops.length > 1 ? h('button', { class: 'btn small ma-btn', onclick: () => fitPath() }, 'See the whole path') : null,
          h('button', { class: 'btn small ma-btn', onclick: () => select(null) }, 'Clear'),
        ),
      );
      return box;
    };

    const render = () => {
      clear(list);
      clear(below);
      if (selected && trace) below.append(detailFor(selected, trace));
      for (const p of carried) {
        const on = selected?.id === p.id;
        const count = p.id === 'message' ? 'everywhere' : `${p.bornAt.toUpperCase()} → ${p.showsUpAt.length + 1}`;
        list.append(
          h(
            'li',
            { class: on ? 'on' : '' },
            h(
              'button',
              { class: 'ma-part' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false', 'aria-expanded': on ? 'true' : 'false', onclick: () => select(on ? null : p) },
              h('span', { class: 'ma-part-name' }, p.name),
              h('span', { class: 'ma-part-count' }, count),
            ),
            on && trace ? detailFor(p, trace) : null,
          ),
        );
      }
    };

    const lineRow = (line: Line, branches: string) =>
      h('li', null, s('svg', { class: 'ml-swatch', width: 26, height: 10, viewBox: '0 0 26 10' }, s('line', { class: 'ml-line', 'data-line': line, x1: 1, x2: 25, y1: 5, y2: 5 })), h('span', null, `${LINE_NAMES[line]} `, h('span', { class: 'ml-dim' }, branches)));
    const nodeSwatch = (cls: string) =>
      s(
        'svg',
        { class: 'ml-swatch node ' + cls, width: 26, height: 16, viewBox: '0 0 26 16' },
        s('rect', { class: 'ml-box', x: 1, y: 1, width: 24, height: 14, rx: 3.5 }),
        s('rect', { class: 'ml-bar', x: 1.5, y: 1.5, width: 3, height: 13, rx: 1.5 }),
      );
    const legend = h(
      'details',
      { class: 'ma-section ma-legend' },
      h('summary', { class: 'ma-h' }, 'Key'),
      h(
        'ul',
        { class: 'ml-list' },
        h('li', null, nodeSwatch('built'), h('span', null, 'A working Bench')),
        h('li', null, nodeSwatch('unbuilt'), h('span', null, 'Not built yet: its Bench shows the story')),
        h(
          'li',
          null,
          s('svg', { class: 'ml-swatch', width: 26, height: 16, viewBox: '0 0 26 16' }, s('g', { class: 'mp-done' }, s('circle', { cx: 13, cy: 8, r: 6.5 }), s('path', { d: 'M10 8l2.2 2.3 3.8-4.4' }))),
          h('span', null, 'Done in Learn mode'),
        ),
        h('li', null, s('svg', { class: 'ml-swatch', width: 26, height: 16, viewBox: '0 0 26 16' }, s('rect', { class: 'ml-ring', x: 2, y: 2, width: 22, height: 12, rx: 4 })), h('span', null, 'You were here (the last Bench you opened from the Map)')),
        learnNext
          ? h('li', null, s('svg', { class: 'ml-swatch', width: 26, height: 16, viewBox: '0 0 26 16' }, s('rect', { class: 'ml-ring next', x: 2, y: 2, width: 22, height: 12, rx: 4 })), h('span', null, 'Next in Learn mode'))
          : null,
        lineRow('calculation', 'C D E J F'),
        lineRow('messages', 'A B H'),
        lineRow('meeting', 'I G'),
        lineRow('roots', 'M'),
        h('li', null, s('svg', { class: 'ml-swatch', width: 26, height: 12, viewBox: '0 0 26 12' }, s('path', { class: 'ml-edge', d: 'M1 11C10 11 16 1 25 1' })), h('span', null, 'Leads to (from the spec’s Leads-to lines)')),
        h('li', null, s('svg', { class: 'ml-swatch', width: 26, height: 12, viewBox: '0 0 26 12' }, s('line', { class: 'ml-leg', x1: 1, x2: 25, y1: 6, y2: 6 })), h('span', null, 'A carried part’s path')),
        h('li', null, s('svg', { class: 'ml-swatch', width: 26, height: 12, viewBox: '0 0 26 12' }, s('line', { class: 'ml-leg onward', x1: 1, x2: 25, y1: 6, y2: 6 })), h('span', null, '…carried on into the 1986 lab')),
      ),
      h('p', { class: 'ma-sub' }, 'The years run on a stretched scale: the ancient span is pressed into the roots, and 1930–1980 is spread out where the machines are thickest.'),
    );
    if (window.matchMedia?.('(min-width: 761px)').matches) legend.open = true;

    el.append(intro, partsBox, legend);
    return { el, render };
  }

  // ---- start --------------------------------------------------------------------------------------
  drawTrace();
  aside.render();
  const saved = readView();
  if (saved && saved.part === (selected?.id ?? null) && Number.isFinite(saved.zoom)) {
    setZoom(saved.zoom);
    lookAt(saved.cx, saved.cy);
  } else {
    setZoom(clamp(fitZoom(), 0.85, 1.3));
    const t = trace as Trace | null; // set by drawTrace() above
    if (t && !(t.everywhere && t.stops.length < 2)) showExtent(t.stops.map((x) => x.id));
    else if (here && !selected) centerOn(L.byId.get(here)!);
    else lookAt(L.trunkX, L.height);
  }
  renderHeads();

  return {
    dispose() {
      writeView({
        zoom,
        cx: (scroll.scrollLeft + scroll.clientWidth / 2 - ml) / zoom,
        cy: (scroll.scrollTop + scroll.clientHeight / 2) / zoom,
        part: selected?.id ?? null,
      });
      for (const off of offs) off();
      page.remove();
    },
  };
}
