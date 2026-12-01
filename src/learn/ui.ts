/**
 * Learn mode on a Bench (spec 1.6, 2.6): what's on the bench and what each
 * part does (the intro tour), then the mission, then the wall that pushed the
 * next invention, then the next Bench. Overview never locks anything, and
 * every Bench, built or not, has a way on, so Learn walks M1 to N end to end.
 *
 * The shell calls mountMissionHost() each time it builds a session in Learn
 * mode (on arrival, on a version switch, on reset). Owned by the Map/Learn
 * package; the MissionHostDeps / MissionHost interface is the lead's.
 */
import './learn.css';
import { learnProgress } from '../app/state';
import type { Stage } from '../bench/stage';
import type { StationDef, StationModel, TourStop } from '../contracts/station';
import { learnOrder, station, stationLabel, type StationMeta } from '../stations/catalog';
import { h, clear, md } from '../ui/dom';
import type { MissionRun } from './engine';
import { capitalise, firstSentence, leadsNotes, learnPosition, nextInLearn } from './text';

export interface MissionHostDeps {
  /** Where the mission card goes (top right of the stage). */
  box: HTMLElement;
  /** The stage area, for full-screen overlays (the wall). */
  overlayHost: HTMLElement;
  stage: Stage;
  meta: StationMeta;
  def: StationDef<StationModel> | null;
  run: MissionRun | null;
  /** The version the Bench is on (tour stops can be limited to versions). */
  version: string | null;
  /** Mark this Bench done and go to the next one in Learn order. */
  onNext(): void;
}

export interface MissionHost {
  /** Call after the run's goals change. */
  update(): void;
  dispose(): void;
}

/** Stations whose intro has been seen (it doesn't replay on every visit; the ? button replays it). */
const SEEN_KEY = 'bench.learn.seen';
/** The card folded away, so it doesn't hide the machine. */
const FOLD_KEY = 'bench.learn.folded';
/** A tour in progress survives the shell rebuilding the session (reset, version switch). */
const tourStep = new Map<string, number>();

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeJSON(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* blocked storage: fine for this session */
  }
}
const seen = (id: string) => readJSON<string[]>(SEEN_KEY, []).includes(id);
const markSeen = (id: string) => {
  const list = readJSON<string[]>(SEEN_KEY, []);
  if (!list.includes(id)) writeJSON(SEEN_KEY, [...list, id]);
};

export function mountMissionHost(d: MissionHostDeps): MissionHost {
  const { meta, stage } = d;
  const pos = learnPosition(meta.id);
  const nextId = nextInLearn(meta.id, d.run?.def.next);
  const stops: TourStop[] = (d.def?.tour ?? []).filter((s) => !s.versions || (d.version !== null && s.versions.includes(d.version)));
  const hasIntro = !!d.def && (stops.length > 0 || !!meta.onTheBench);
  const startView = stage.currentView;

  let phase: 'intro' | 'mission' = hasIntro && (tourStep.has(meta.id) || !seen(meta.id)) ? 'intro' : 'mission';
  let step = Math.min(tourStep.get(meta.id) ?? 0, Math.max(0, stops.length - 1));
  let folded = readJSON<boolean>(FOLD_KEY, false);
  let movedCamera = false;
  /** At the end of the line (N), once it is done. */
  let finished = !nextId && learnProgress.done(meta.id);
  let wallShown = false;
  let wallEl: HTMLElement | null = null;
  let disposed = false;

  const root = h('div', { class: 'lm' });
  d.box.append(root);

  const goNext = () => {
    closeWall();
    if (!nextId) {
      // the end of the line (N): mark it done and say so
      d.onNext();
      finished = true;
      render();
      return;
    }
    d.onNext();
  };
  // A station whose versions each have a mission (A2's quadruplex, M7, M8) walks
  // them in order: finishing one offers the next improvement before the next Bench.
  const versionIds = meta.versions.map((v) => v.id);
  const curIdx = d.version ? versionIds.indexOf(d.version) : -1;
  const laterMission = (d.def?.missions ?? [])
    .filter((m) => m.version && versionIds.indexOf(m.version) > curIdx)
    .sort((a, b) => versionIds.indexOf(a.version!) - versionIds.indexOf(b.version!))[0];
  const improvement = laterMission ? meta.versions.find((v) => v.id === laterMission.version) ?? null : null;
  const advance = () => {
    if (!improvement) return goNext();
    closeWall();
    location.hash = `#/bench/${meta.id}@${improvement.id}`;
  };
  const nextLabel = () =>
    improvement ? `Next improvement: ${improvement.id} · ${improvement.title} ▸` : nextId ? `Next: ${stationLabel(nextId)} ▸` : 'Finish the walk ✓';

  // ---- pieces shared by the cards ----------------------------------------------------------------------------
  const doneCount = () => learnOrder.filter((id) => learnProgress.done(id)).length;
  const header = (title: string) => {
    const pct = pos.n ? (pos.n / pos.of) * 100 : 0;
    return [
      h(
        'div',
        { class: 'lm-head' },
        h('span', { class: 'lm-kicker' }, pos.n ? `Learn · Bench ${pos.n} of ${pos.of}` : 'Learn · a dev bench'),
        phase === 'mission' && hasIntro
          ? h('button', { class: 'lm-icon', title: 'What’s on this bench (the tour again)', 'aria-label': 'Show the tour again', onclick: replayIntro }, '?')
          : null,
        h('button', { class: 'lm-icon', title: 'Fold the card away (Learn remembers)', 'aria-label': 'Fold the card away', onclick: () => setFolded(true) }, '–'),
      ),
      h(
        'div',
        { class: 'lm-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(pos.of), 'aria-valuenow': String(pos.n), title: `${doneCount()} of ${pos.of} Benches done` },
        h('div', { class: 'lm-bar-fill', style: `width: ${pct.toFixed(1)}%` }),
      ),
      h('div', { class: 'lm-title' }, title),
    ];
  };

  // ---- the intro: what's on the bench, and what each part does ------------------------------------------------
  const showStop = () => {
    const s = stops[step];
    if (!s) return;
    if (s.view && stage.viewNames.includes(s.view)) {
      stage.setView(s.view);
      movedCamera = true;
    }
    if (s.target) stage.glow([s.target], 3600);
  };
  const endIntro = () => {
    phase = 'mission';
    tourStep.delete(meta.id);
    markSeen(meta.id);
    if (movedCamera && stage.viewNames.includes(startView)) stage.setView(startView);
    movedCamera = false;
    render();
  };
  function replayIntro() {
    phase = 'intro';
    step = 0;
    tourStep.set(meta.id, 0);
    setFolded(false);
    if (stops.length) showStop();
  }
  const go = (to: number) => {
    step = Math.max(0, Math.min(stops.length - 1, to));
    tourStep.set(meta.id, step);
    showStop();
    render();
  };

  const introCard = () => {
    if (!stops.length) {
      return h(
        'div',
        { class: 'lm-card' },
        ...header('On this bench'),
        md('p', capitalise(meta.onTheBench.replace(/\.?\s*$/, '.')), { class: 'lm-text' }),
        h('p', { class: 'lm-hint' }, 'Switch to Inside and click any part to see its rule. Then the mission.'),
        h('div', { class: 'lm-actions' }, h('button', { class: 'btn primary', onclick: endIntro }, 'Start the mission ▸')),
      );
    }
    const s = stops[step];
    const last = step === stops.length - 1;
    return h(
      'div',
      { class: 'lm-card' },
      ...header(`On this bench · ${step + 1} of ${stops.length}`),
      md('p', s.text, { class: 'lm-text' }),
      h(
        'div',
        { class: 'lm-dots', 'aria-hidden': 'true' },
        stops.map((_, i) => h('span', { class: 'lm-dot' + (i === step ? ' on' : i < step ? ' past' : '') })),
      ),
      h(
        'div',
        { class: 'lm-actions' },
        h('button', { class: 'btn', disabled: step === 0, onclick: () => go(step - 1) }, '◂ Back'),
        last ? h('button', { class: 'btn primary', onclick: endIntro }, 'Start the mission ▸') : h('button', { class: 'btn primary', onclick: () => go(step + 1) }, 'Next ▸'),
        last ? null : h('button', { class: 'lm-skip', onclick: endIntro }, 'Skip the tour'),
      ),
    );
  };

  // ---- the mission ------------------------------------------------------------------------------------------
  const missionCard = () => {
    const run = d.run;
    const briefText = run?.def.brief ?? meta.mission?.brief ?? '';
    const card = h('div', { class: 'lm-card' });

    if (finished) {
      card.append(
        ...header('The end of the line'),
        h('p', { class: 'lm-text' }, 'You have walked the whole tree, from a notch on a bone to the stack today.'),
        h('div', { class: 'lm-actions' }, h('a', { class: 'btn primary', href: '#/map' }, 'Open the Map'), h('a', { class: 'btn', href: '#/read' }, 'Back to the Reading')),
      );
      return card;
    }

    if (!d.def) {
      // not built yet: the spec's mission and wall, and a way on
      card.append(...header(meta.mission ? 'The mission · not built yet' : `${meta.code} · not built yet`));
      if (briefText) card.append(md('p', briefText, { class: 'lm-brief' }));
      if (meta.mission?.wall) card.append(h('p', { class: 'lm-wall-inline' }, h('b', null, 'The wall: '), md('span', meta.mission.wall)));
      card.append(
        h('p', { class: 'lm-hint' }, 'This machine isn’t built yet, so its mission can’t be played. The Then lens below has its story.'),
        h('div', { class: 'lm-actions' }, h('button', { class: 'btn primary', onclick: goNext }, nextId ? `Skip to ${stationLabel(nextId)} ▸` : 'Finish the walk ✓')),
      );
      return card;
    }

    if (!run) {
      // built, but no mission for this version
      const other = d.def.missions?.find((m) => m.version);
      card.append(...header('The mission'));
      if (briefText) card.append(md('p', briefText, { class: 'lm-brief' }));
      if (other?.version) {
        card.append(
          h('p', { class: 'lm-hint' }, 'This mission is played on ', h('code', null, other.version), '.'),
          h(
            'div',
            { class: 'lm-actions' },
            h('a', { class: 'btn primary', href: `#/bench/${meta.id}@${other.version}` }, `Switch to ${other.version} ▸`),
            h('button', { class: 'lm-skip', onclick: goNext }, 'Skip this Bench'),
          ),
        );
      } else {
        card.append(
          h(
            'p',
            { class: 'lm-hint' },
            d.def.sideStation
              ? 'Nothing to finish on this Bench: it is here to be looked at. Look around, then go on.'
              : 'This Bench has no mission yet. Look around, then go on.',
          ),
          h('div', { class: 'lm-actions' }, h('button', { class: 'btn primary', onclick: advance }, nextLabel())),
        );
      }
      return card;
    }

    const st = run.state;
    const doneGoals = st.goals.filter(Boolean).length;
    card.append(
      ...header('The mission'),
      md('p', briefText, { class: 'lm-brief' }),
      h(
        'ul',
        { class: 'lm-goals' },
        run.def.goals.map((g, i) =>
          h(
            'li',
            { class: 'lm-goal' + (st.goals[i] ? ' done' : '') },
            h('span', { class: 'lm-check', 'aria-hidden': 'true' }, st.goals[i] ? '✓' : ''),
            h('span', { class: 'lm-goal-text' }, g.text, h('span', { class: 'sr-only' }, st.goals[i] ? ' (done)' : '')),
          ),
        ),
      ),
    );
    if (st.complete) {
      card.append(
        h('p', { class: 'lm-done' }, 'Mission done.'),
        h(
          'div',
          { class: 'lm-actions' },
          h('button', { class: 'btn primary', onclick: advance }, nextLabel()),
          st.wallHit ? h('button', { class: 'lm-skip', onclick: () => showWall(true) }, 'The wall again') : null,
        ),
      );
    } else {
      const before = learnProgress.done(meta.id);
      card.append(
        h(
          'div',
          { class: 'lm-actions' },
          h('span', { class: 'lm-count' }, `${doneGoals} of ${st.goals.length} done`),
          st.wallHit ? h('button', { class: 'lm-skip', onclick: () => showWall(true) }, 'The wall') : null,
          before ? h('button', { class: 'lm-skip', title: 'You finished this Bench before', onclick: goNext }, 'Done before: go on ▸') : null,
        ),
      );
    }
    return card;
  };

  // ---- folded: a small pill that keeps the machine clear ---------------------------------------------------------
  const pill = () => {
    let state = '';
    if (phase === 'intro') state = stops.length ? `tour ${step + 1} of ${stops.length}` : 'on this bench';
    else if (d.run) state = d.run.state.complete ? 'done ✓' : `${d.run.state.goals.filter(Boolean).length} of ${d.run.state.goals.length}`;
    else state = d.def ? 'look around' : 'not built yet';
    return h(
      'button',
      { class: 'lm-pill' + (d.run?.state.complete ? ' complete' : ''), title: 'Show the mission card', 'aria-expanded': 'false', onclick: () => setFolded(false) },
      h('span', { class: 'lm-pill-kicker' }, phase === 'intro' ? 'Learn' : 'Mission'),
      h('span', { class: 'lm-pill-state' }, state),
      h('span', { class: 'lm-pill-chev', 'aria-hidden': 'true' }, '▾'),
    );
  };

  const setFolded = (v: boolean) => {
    folded = v;
    writeJSON(FOLD_KEY, v);
    render();
  };

  function render() {
    if (disposed) return;
    clear(root);
    root.classList.toggle('folded', folded);
    root.append(folded ? pill() : phase === 'intro' ? introCard() : missionCard());
  }

  // ---- the wall ----------------------------------------------------------------------------------------------
  const onWallKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeWall();
  };
  function closeWall() {
    wallEl?.remove();
    wallEl = null;
    document.removeEventListener('keydown', onWallKey);
  }
  function showWall(again = false) {
    const run = d.run;
    if (!run || (wallEl && !again)) return;
    closeWall();
    wallShown = true;
    const text = run.wallText(meta.mission?.wall ?? '');
    const notes = leadsNotes(meta);
    const next = h('button', { class: 'btn primary', onclick: advance }, nextLabel());
    const list = h('ul', { class: 'lm-next-list' });
    for (const it of notes.items) {
      const s = station(it.id);
      if (!s) continue;
      list.append(
        h(
          'li',
          { class: 'lm-next-item' },
          h('a', { href: `#/bench/${s.id}`, class: 'lm-next-link' }, `${s.code} · ${s.name}`),
          s.when ? h('span', { class: 'lm-next-when' }, ` (${s.when})`) : null,
          it.note ? h('span', { class: 'lm-next-note' }, ` — ${it.note}`) : null,
          s.whatItIs ? md('div', firstSentence(s.whatItIs), { class: 'lm-next-what' }) : null,
        ),
      );
    }
    const titleId = `lm-wall-${meta.id}`;
    const wallCard = h(
      'div',
      { class: 'lm-wall-card', tabindex: '-1' },
        h('div', { class: 'lm-wall-kicker', id: titleId }, run.state.complete ? 'Mission done · and the wall' : 'The wall'),
        md('p', text, { class: 'lm-wall-text' }),
        notes.items.length || notes.why
          ? h(
              'div',
              { class: 'lm-wall-next' },
              h('div', { class: 'lm-wall-h' }, 'What people did about it'),
              notes.why ? md('p', notes.why, { class: 'lm-why' }) : null,
              notes.items.length ? list : null,
            )
          : null,
        h('div', { class: 'lm-wall-actions' }, h('button', { class: 'btn', onclick: closeWall }, 'Stay here'), next),
    );
    wallEl = h('div', { class: 'lm-wall', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId }, wallCard);
    wallEl.addEventListener('click', (e) => {
      if (e.target === wallEl) closeWall();
    });
    d.overlayHost.append(wallEl);
    document.addEventListener('keydown', onWallKey);
    // focus the card, not a button: someone keying the machine with the space bar mustn't press Next by accident
    wallCard.focus({ preventScroll: true });
  }

  // ---- start ----------------------------------------------------------------------------------------------------
  if (phase === 'intro' && stops.length) showStop();
  render();
  if (d.run?.state.wallHit) showWall();

  return {
    update() {
      render();
      if (d.run?.state.wallHit && !wallShown) showWall();
    },
    dispose() {
      disposed = true;
      closeWall();
      root.remove();
    },
  };
}
