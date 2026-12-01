/**
 * The app shell: one header for every page, and the router swapping the page
 * below it. Owned by the lead.
 */
import { h, clear } from '../ui/dom';
import { messageChip } from '../thread/ui';
import { mountReading } from '../reading/reading';
import { appMode, learnProgress, thread } from './state';
import { currentRoute, go, onRoute, type Route } from './router';
import { learnOrder } from '../stations/catalog';
import { audio } from '../bench/audio';

export interface Page {
  dispose(): void;
}

export interface Header {
  el: HTMLElement;
  /** Put page-specific content (a Bench's title and versions) in the middle of the header. */
  setCenter(node: Node | null): void;
  setActive(name: Route['name']): void;
}

function buildHeader(): Header {
  const center = h('div', { class: 'hdr-center' });
  const links = {
    read: h('a', { href: '#/read', class: 'hdr-link' }, 'Reading'),
    map: h('a', { href: '#/map', class: 'hdr-link' }, 'Map'),
  };
  const overviewBtn = h('button', { class: 'seg', title: 'Overview: wander freely; nothing is locked' }, 'Overview');
  const learnBtn = h('button', { class: 'seg', title: 'Learn: one Bench at a time, in order, with a mission at each' }, 'Learn');
  const modeBtn = h('div', { class: 'seg-group hdr-modes', role: 'group', 'aria-label': 'Mode' }, overviewBtn, learnBtn);
  const renderMode = () => {
    const m = appMode.get();
    overviewBtn.classList.toggle('on', m === 'overview');
    learnBtn.classList.toggle('on', m === 'learn');
  };
  overviewBtn.addEventListener('click', () => appMode.set('overview'));
  learnBtn.addEventListener('click', () => {
    if (appMode.get() === 'learn') return;
    appMode.set('learn');
    // on a Bench, learn right here; elsewhere go to the next unfinished Bench
    if (!location.hash.startsWith('#/bench/')) go({ name: 'learn' });
  });
  appMode.on(renderMode);
  renderMode();
  const soundBtn = h('button', { class: 'hdr-sound', type: 'button' });
  const renderSound = () => {
    soundBtn.textContent = audio.muted ? '🔇' : '🔊';
    soundBtn.title = audio.muted ? 'Sound is off: turn it on' : 'Sound is on: turn it off';
    soundBtn.setAttribute('aria-pressed', String(!audio.muted));
  };
  soundBtn.addEventListener('click', () => {
    audio.setMuted(!audio.muted);
    renderSound();
    if (!audio.muted) audio.play('click');
  });
  renderSound();
  const chip = messageChip(thread);
  const el = h(
    'header',
    { class: 'app-header' },
    h(
      'a',
      { href: '#/read', class: 'brand', title: 'The Bench: a playable history of how computing was made' },
      h('span', { class: 'brand-mark' }, '⌁'),
      h('span', { class: 'brand-text' }, 'The Bench'),
    ),
    h('nav', { class: 'hdr-nav' }, links.read, links.map),
    center,
    h('div', { class: 'hdr-right' }, modeBtn, soundBtn, chip.el),
  );
  return {
    el,
    setCenter(node) {
      clear(center);
      if (node) center.append(node);
    },
    setActive(name) {
      links.read.classList.toggle('active', name === 'read');
      links.map.classList.toggle('active', name === 'map');
    },
  };
}

export function startApp(root: HTMLElement): void {
  const header = buildHeader();
  const main = h('main', { class: 'app-main' });
  root.append(header.el, main);
  let page: Page | null = null;
  let token = 0;

  const show = async (route: Route) => {
    const my = ++token;
    page?.dispose();
    page = null;
    clear(main);
    header.setCenter(null);
    header.setActive(route.name);
    main.dataset.page = route.name;
    main.scrollTop = 0;
    if (route.name === 'learn') {
      const next = learnOrder.find((id) => !learnProgress.done(id)) ?? learnOrder[0];
      appMode.set('learn');
      go({ name: 'bench', id: next, version: null }, { replace: true });
      return;
    }
    try {
      let p: Page;
      if (route.name === 'read') p = mountReading(main, route);
      else if (route.name === 'map') {
        const { mountMap } = await import('../map/map');
        if (my !== token) return;
        p = mountMap(main, route);
      } else {
        const { mountBench } = await import('../bench/shell');
        if (my !== token) return;
        p = await mountBench(main, route, { header, thread });
      }
      if (my !== token) {
        p.dispose();
        return;
      }
      page = p;
    } catch (err) {
      console.error(err);
      main.append(h('div', { class: 'page-error' }, h('h2', null, 'Something broke opening this page.'), h('pre', null, String((err as Error)?.stack ?? err))));
    }
  };

  onRoute(show);
  show(currentRoute());
}
