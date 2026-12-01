/**
 * The Bench shell (spec 2.4): one shell for every machine. It builds the sim,
 * the recorders and the courier, mounts the station's model and view on the
 * stage, runs the clock, and shows the six lenses, the five things and the
 * version switcher. Owned by the lead.
 *
 * Layout:  header: title · when · versions
 *          five-things strip
 *          stage (Use | Inside, camera views, HUD, mission card, part card)
 *          dock: Wire · Code · Paper · Then · Message
 *          time bar
 */
import type { Header } from '../app/app';
import { replaceQuietly, type Route } from '../app/router';
import { appMode, learnProgress } from '../app/state';
import type { MissionContext } from '../contracts/mission';
import type { ModelContext, StationDef, StationModel, StationView, ViewContext } from '../contracts/station';
import type { Courier } from '../contracts/thread';
import { reportOnce } from '../core/emitter';
import { PaperRecorder } from '../core/paper';
import { Sim } from '../core/sim';
import { WireRecorder } from '../core/wire';
import { MissionRun } from '../learn/engine';
import { mountMissionHost, type MissionHost } from '../learn/ui';
import { createPeople } from '../parts/people';
import { partSpec } from '../parts/registry';
import { learnOrder, station, stationLabel, type StationMeta } from '../stations/catalog';
import { loadStation } from '../stations/load';
import type { ThreadStore } from '../thread/store';
import { messagePanel } from '../thread/ui';
import { h, clear, md } from '../ui/dom';
import { audio } from './audio';
import { createHud } from './hud';
import { mountPaperLens } from './lenses/paper';
import { mountThenLens } from './lenses/then';
import { mountWireLens, type LensHandle } from './lenses/wire';
import { Stage } from './stage';
import { createTimebar } from './timebar';

const MAX_EVENTS_PER_FRAME = 60_000;

type DockTab = 'wire' | 'code' | 'paper' | 'then' | 'message';

interface Session {
  sim: Sim;
  wire: WireRecorder;
  paper: PaperRecorder;
  courier: Courier;
  model: StationModel | null;
  view: StationView | null;
  people: ReturnType<typeof createPeople>;
  hud: ReturnType<typeof createHud>;
  mission: MissionRun | null;
  version: string | null;
  disposeCode?: () => void;
}

export async function mountBench(
  container: HTMLElement,
  route: Extract<Route, { name: 'bench' }>,
  deps: { header: Header; thread: ThreadStore },
): Promise<{ dispose(): void }> {
  const meta = station(route.id);
  if (!meta) {
    const el = h('div', { class: 'page-error' }, h('h2', null, `There is no Bench called “${route.id}”.`), h('a', { href: '#/map' }, 'Open the Map'));
    container.append(el);
    return { dispose: () => el.remove() };
  }
  const def = await loadStation(route.id);
  const { thread } = deps;
  // the Map's "you were here": the last Bench opened, from anywhere
  if (!meta.id.startsWith('_')) {
    try {
      localStorage.setItem('bench.map.here', meta.id);
    } catch {
      /* blocked storage */
    }
  }

  // ---- layout ----------------------------------------------------------------
  const stageEl = h('div', { class: 'stage-host' });
  const toolbar = h('div', { class: 'stage-toolbar' });
  const missionBox = h('div', { class: 'mission-host' });
  const partCardBox = h('div', { class: 'partcard-host' });
  const overlay = h('div', { class: 'stage-overlay' }, toolbar, missionBox, partCardBox);
  const stageArea = h('div', { class: 'stage-area' }, stageEl, overlay);
  const five = fiveStrip(meta, route.version);
  const dockTabs = h('div', { class: 'dock-tabs', role: 'tablist' });
  const dockBody = h('div', { class: 'dock-body' });
  const dock = h('section', { class: 'dock' }, dockTabs, dockBody);
  const timebarHost = h('div', { class: 'timebar-host' });
  const bench = h('div', { class: 'bench' + (def ? '' : ' unbuilt') }, five.el, h('div', { class: 'bench-main' }, stageArea, dock), timebarHost);
  container.append(bench);

  const stage = new Stage(stageEl);
  stage.root.name = 'station-root';

  // ---- header: title and versions -------------------------------------------------
  const versionBar = h('div', { class: 'version-bar' });
  deps.header.setCenter(
    h(
      'div',
      { class: 'bench-title' },
      h('span', { class: 'bench-code' }, meta.code),
      h('span', { class: 'bench-name', title: meta.title }, meta.name),
      h('span', { class: 'bench-when' }, meta.when),
      versionBar,
    ),
  );

  // ---- Use / Inside ------------------------------------------------------------------
  const useBtn = h('button', { class: 'seg on', title: 'Use it the way people did' }, 'Use');
  const insideBtn = h('button', { class: 'seg', title: 'Open it up: see the parts move. Click a part for its rule.' }, 'Inside');
  const viewsSel = h('select', { class: 'views-select', title: 'Camera views' }) as HTMLSelectElement;
  toolbar.append(h('div', { class: 'seg-group lens-modes' }, useBtn, insideBtn), viewsSel);
  const setMode = (m: 'use' | 'inside') => {
    stage.setMode(m);
    useBtn.classList.toggle('on', m === 'use');
    insideBtn.classList.toggle('on', m === 'inside');
  };
  useBtn.addEventListener('click', () => setMode('use'));
  insideBtn.addEventListener('click', () => setMode('inside'));
  viewsSel.addEventListener('change', () => stage.setView(viewsSel.value));
  const refreshViews = () => {
    clear(viewsSel);
    for (const n of stage.viewNames) viewsSel.append(h('option', { value: n }, n));
    viewsSel.value = stage.currentView;
    viewsSel.style.display = stage.viewNames.length > 1 ? '' : 'none';
  };

  // ---- the part card (Inside lens) ------------------------------------------------------
  let partCard: { el: HTMLElement; update(): void } | null = null;
  stage.partClicked.on((pc) => {
    partCardBox.innerHTML = '';
    // a station's own card (info) wins over the library's general rule, keeping where the part was born
    const lib = partSpec(pc.partId);
    const spec = pc.info ? { id: pc.partId, name: pc.info.name, rule: pc.info.rule, bornAt: lib?.bornAt ?? meta.id, showsUpAt: lib?.showsUpAt ?? [], carried: lib?.carried ?? false } : lib;
    const stateBox = h('dl', { class: 'part-state' });
    const update = () => {
      if (!pc.state) return;
      clear(stateBox);
      for (const [k, v] of Object.entries(pc.state())) stateBox.append(h('dt', null, k), h('dd', null, String(v)));
    };
    const el = h(
      'div',
      { class: 'part-card' },
      h('button', { class: 'close', title: 'Close', onclick: () => ((partCardBox.innerHTML = ''), (partCard = null)) }, '×'),
      h('div', { class: 'part-name' }, spec?.name ?? pc.partId),
      spec
        ? h(
            'div',
            { class: 'part-born' },
            spec.bornAt === meta.id ? 'Born here' : h('span', null, 'Born at ', h('a', { href: `#/bench/${spec.bornAt}` }, stationLabel(spec.bornAt))),
            spec.carried ? h('span', { class: 'carried-tag' }, 'carried part') : null,
          )
        : null,
      spec ? h('p', { class: 'part-rule' }, spec.rule) : null,
      stateBox,
      spec?.showsUpAt.length
        ? h('div', { class: 'part-again' }, 'Shows up again at ', spec.showsUpAt.map((s, i) => [i ? ', ' : '', h('a', { href: `#/bench/${s}` }, s.toUpperCase())]))
        : null,
    );
    partCardBox.append(el);
    partCard = { el, update };
    update();
  });

  // ---- sessions: one per version (and per reset) ------------------------------------------
  let session: Session | null = null;
  let running = true;
  // speeds can differ by version (E2: a core cycle wants 1/100,000×, a drum 1/1,000×)
  const speedsFor = (v: string | null) => {
    const base = def?.speeds;
    const ov = v ? base?.versions?.[v] : undefined;
    return { presets: ov?.presets ?? base?.presets ?? [0.001, 0.01, 0.1, 1, 10, 100], initial: ov?.initial ?? base?.initial ?? 1 };
  };
  let presets = speedsFor(route.version).presets;
  let speedVersion: string | null | undefined = undefined;
  let speed = def?.speeds?.initial ?? 1;
  // what views may read of the time controls (B1 plays the far earpiece only at real speed)
  const clock = {
    get running() {
      return running;
    },
    get speed() {
      return speed;
    },
    // a view may change them for the person (a "watch it slowly" button); the time bar follows
    setSpeed(s: number) {
      if (!(s > 0)) return;
      speed = s;
      if (!presets.includes(s)) presets = [...presets, s].sort((a, b) => a - b);
      timebar.render();
    },
    setRunning(r: boolean) {
      running = r;
      timebar.render();
    },
  };
  let lens: LensHandle | null = null;
  let codeUpdate: (() => void) | null = null;
  let tab: DockTab = 'then';

  const versions = meta.versions;
  const pickVersion = (v: string | null) => (versions.length ? (v && versions.some((x) => x.id === v) ? v : versions[0].id) : null);

  const missionFor = (v: string | null) => {
    if (!def?.missions?.length) return null;
    return def.missions.find((m) => m.version === v) ?? def.missions.find((m) => !m.version) ?? null;
  };

  const build = (version: string | null, opts: { fromSwitch?: boolean } = {}) => {
    teardown();
    const sim = new Sim({ seed: 1 });
    const wire = new WireRecorder(sim);
    const paper = new PaperRecorder(sim);
    const learn = appMode.get() === 'learn';
    const mdef = learn ? missionFor(version) : null;
    if (mdef?.setup) mdef.setup(thread);
    const courier = thread.courier(meta.id, version, () => sim.now);
    const hudRoot = stage.hud;
    clear(hudRoot);
    const hud = createHud(hudRoot);
    const people = createPeople(stage, sim);
    const ctx: ModelContext = { sim, version, courier, wire, paper, params: {} };
    let model: StationModel | null = null;
    let view: StationView | null = null;
    if (def) {
      model = def.model(ctx);
      const vctx: ViewContext = { ...ctx, stage, audio, people, hud, clock };
      view = def.view?.(vctx, model) ?? null;
      stage.applyCasings();
    } else {
      showUnbuilt(hud, meta);
    }
    session = { sim, wire, paper, courier, model, view, people, hud, mission: null, version };
    if (mdef && model) {
      const mctx = (): MissionContext => ({ thread, courier, message: thread.current, sim, model: model! });
      session.mission = new MissionRun(mdef, mctx);
      mdef.start?.(mctx());
    }
    renderMission();
    refreshViews();
    if (opts.fromSwitch && version && def?.versions?.[version]?.glow) stage.glow(def.versions[version].glow!);
    renderVersions();
    five.set(version);
    // a new version may bring its own speeds; a reset keeps the speed you chose
    if (version !== speedVersion) {
      const sp = speedsFor(version);
      presets = sp.presets;
      speed = sp.initial;
      speedVersion = version;
      timebar.render();
    }
    showTab(tab, true);
  };

  const teardown = () => {
    if (!session) return;
    lens?.dispose();
    lens = null;
    session.disposeCode?.();
    session.view?.dispose?.();
    session.model?.dispose?.();
    session.people.dispose();
    session.hud.dispose();
    // whatever the station added to the stage, and every handler it registered
    stage.resetSession();
    session = null;
  };

  // ---- version switcher -----------------------------------------------------------------------
  const renderVersions = () => {
    clear(versionBar);
    if (!versions.length) return;
    for (const v of versions) {
      const b = h('button', { class: 'ver' + (session?.version === v.id ? ' on' : ''), title: v.title }, v.id);
      b.addEventListener('click', () => {
        if (session?.version === v.id) return;
        replaceQuietly({ name: 'bench', id: meta.id, version: v.id });
        build(v.id, { fromSwitch: true });
      });
      versionBar.append(b);
    }
  };

  // ---- dock -----------------------------------------------------------------------------------------
  const tabs: { id: DockTab; label: string; title: string }[] = [
    { id: 'wire', label: 'Wire', title: 'Everything on the medium, live' },
    { id: 'code', label: 'Code', title: 'How it is programmed or set up' },
    { id: 'paper', label: 'Paper', title: 'A desk-check sheet: one row per step' },
    { id: 'then', label: 'Then', title: 'Year, place, people, what it replaced, sources' },
    { id: 'message', label: 'Message', title: 'The one message, and where it is now' },
  ];
  for (const t of tabs) {
    const b = h('button', { class: 'dock-tab', role: 'tab', 'data-tab': t.id, title: t.title }, t.label);
    b.addEventListener('click', () => showTab(t.id));
    dockTabs.append(b);
  }
  const collapseBtn = h('button', { class: 'dock-collapse', title: 'Hide or show the lens panel' }, '▾');
  collapseBtn.addEventListener('click', () => {
    bench.classList.toggle('dock-collapsed');
    collapseBtn.textContent = bench.classList.contains('dock-collapsed') ? '▴' : '▾';
  });
  dockTabs.append(collapseBtn);

  const showTab = (t: DockTab, force = false) => {
    if (!session) return;
    if (t === tab && !force && lens) return;
    tab = t;
    for (const b of Array.from(dockTabs.querySelectorAll<HTMLElement>('.dock-tab'))) b.classList.toggle('on', b.dataset.tab === t);
    lens?.dispose();
    session.disposeCode?.();
    session.disposeCode = undefined;
    clear(dockBody);
    const s = session;
    if (t === 'wire') lens = mountWireLens(dockBody, s.wire, s.sim);
    else if (t === 'paper')
      lens = mountPaperLens(dockBody, s.paper, {
        pause: () => setRunning(false),
        stepToRow: () => {
          const before = s.paper.rows.length;
          for (let i = 0; i < 100_000 && s.paper.rows.length === before; i++) if (!s.sim.step()) break;
          return s.paper.rows.length > before;
        },
      });
    else if (t === 'then') lens = mountThenLens(dockBody, meta, def, s.version);
    else if (t === 'message') {
      const p = messagePanel(thread, { does: () => s.model?.adapter.does, code: () => s.model?.adapter.code });
      dockBody.append(p.el);
      lens = { update() {}, dispose: p.dispose };
    } else {
      // code
      const box = h('div', { class: 'code-lens' });
      dockBody.append(box);
      if (def?.code && s.model) {
        const kind = typeof def.code.kind === 'function' ? def.code.kind(s.version) : def.code.kind;
        box.append(h('div', { class: 'code-kind' }, kind === 'program' ? 'Program' : 'Not programmable: how it is set up'));
        const vctx: ViewContext = { sim: s.sim, version: s.version, courier: s.courier, wire: s.wire, paper: s.paper, params: {}, stage, audio, people: s.people, hud: s.hud, clock };
        const d = def.code.mount(box, vctx, s.model);
        // a dispose function, or { update, dispose } updated every frame while the tab is open
        if (typeof d === 'function') s.disposeCode = d;
        else if (d) {
          s.disposeCode = d.dispose;
          codeUpdate = d.update ?? null;
        }
      } else if (def) box.append(h('p', { class: 'dim' }, 'This machine is not programmable, and has nothing to set up.'));
      else box.append(h('p', { class: 'dim' }, 'This Bench is not built yet.'));
      lens = {
        update: () => codeUpdate?.(),
        dispose: () => {
          codeUpdate = null;
          box.remove();
        },
      };
    }
  };

  // ---- time bar -----------------------------------------------------------------------------------------
  const setRunning = (r: boolean) => {
    running = r;
    timebar.render();
  };
  const timebar = createTimebar(timebarHost, {
    sim: () => session?.sim ?? null,
    running: () => running,
    setRunning,
    speed: () => speed,
    setSpeed: (s) => {
      speed = s;
      timebar.render();
    },
    presets: () => presets,
    step: () => {
      setRunning(false);
      session?.sim.step();
    },
    skip: () => {
      const s = session?.sim;
      const t = s?.peek();
      if (s && t !== null && t !== undefined) s.runUntil(t);
    },
    reset: () => build(session?.version ?? null),
  });

  // ---- missions (Learn mode): the UI lives in src/learn/ui.ts ------------------------------------------------
  let missionHost: MissionHost | null = null;
  const renderMission = () => {
    missionHost?.dispose();
    missionHost = null;
    const learn = appMode.get() === 'learn';
    bench.classList.toggle('learning', learn);
    if (!learn) return;
    const idx = learnOrder.indexOf(meta.id);
    missionHost = mountMissionHost({
      box: missionBox,
      overlayHost: stageArea,
      stage,
      meta,
      def,
      run: session?.mission ?? null,
      version: session?.version ?? null,
      onNext: () => {
        learnProgress.complete(meta.id);
        const following = learnOrder[idx + 1] ?? session?.mission?.def.next;
        if (following) location.hash = `#/bench/${following}`;
      },
    });
  };
  const offMode = appMode.on(() => build(session?.version ?? null));

  // ---- frame loop -------------------------------------------------------------------------------------------
  let raf = 0;
  let last = performance.now();
  let lastMissionCheck = 0;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.25, Math.max(0, (now - last) / 1000)); // cap: no huge jump after a hidden tab
    last = now;
    const s = session;
    if (!s) return;
    if (running) {
      const r = s.sim.runUntil(s.sim.now + dt * 1e6 * speed, MAX_EVENTS_PER_FRAME);
      timebar.setBehind(!r.reached);
    }
    try {
      s.view?.frame?.(dt);
    } catch (err) {
      reportOnce(err);
    }
    stage.frameTick(dt, s.sim.now);
    timebar.update();
    // the tour and stations move the camera too: keep the views menu honest
    if (viewsSel.value !== stage.currentView && stage.viewNames.includes(stage.currentView)) viewsSel.value = stage.currentView;
    lens?.update();
    partCard?.update();
    if (s.mission && now - lastMissionCheck > 120) {
      lastMissionCheck = now;
      if (s.mission.check()) missionHost?.update();
    }
  };

  // In Learn mode with no version in the link, open at the version the mission runs on.
  const learnVersion = appMode.get() === 'learn' ? (def?.missions?.find((m) => m.version)?.version ?? null) : null;
  build(pickVersion(route.version ?? learnVersion));
  tab = def ? 'wire' : 'then';
  showTab(tab, true);
  raf = requestAnimationFrame(loop);

  // focus: typing in the dock should not reach the stage
  const onFocusIn = (e: FocusEvent) => {
    const t = e.target as HTMLElement;
    stage.setFocused(!(t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable));
  };
  document.addEventListener('focusin', onFocusIn);

  return {
    dispose() {
      cancelAnimationFrame(raf);
      offMode();
      document.removeEventListener('focusin', onFocusIn);
      teardown();
      stage.dispose();
      five.dispose();
      bench.remove();
    },
  };
}

function fiveStrip(meta: StationMeta, _version: string | null) {
  const el = h('div', { class: 'five-strip' });
  const labels: [keyof NonNullable<StationMeta['five']>, string, string][] = [
    ['input', 'Input', 'How does a person put something in?'],
    ['computing', 'Computing', 'What does the work, and how?'],
    ['medium', 'Medium', 'What travels, and how?'],
    ['storage', 'Storage', 'Where does it remember?'],
    ['output', 'Output', 'What comes out?'],
  ];
  const set = (_v: string | null) => {
    clear(el);
    const f = meta.five;
    if (!f) {
      el.style.display = 'none';
      return;
    }
    for (const [k, label, q] of labels) el.append(h('div', { class: 'five-cell', title: q }, h('span', { class: 'five-label' }, label), md('span', f[k], { class: 'five-value' })));
  };
  set(_version);
  return { el, set, dispose: () => el.remove() };
}

function showUnbuilt(hud: ReturnType<typeof createHud>, meta: StationMeta): void {
  const p = hud.panel({ corner: 'tl', className: 'unbuilt-card' });
  p.append(
    h('div', { class: 'hud-title' }, 'On this Bench, once it is built'),
    md('p', meta.onTheBench || meta.whatItIs),
    h('p', { class: 'dim' }, 'The machine is not built yet. The Then lens below has its story, and the Map shows where it sits.'),
  );
}
