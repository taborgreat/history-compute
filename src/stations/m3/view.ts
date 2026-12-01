/**
 * M3's bench. In front, at real size, the exemplar and the copy side by side
 * (a papyrus roll each in v1; parchment pages in v2), the pen writing the copy
 * letter by letter and the ink beside it. Behind, the people at their own
 * small desks: the scribe, the corrector, the courier waiting to go; and the
 * library shelf that grows only as fast as hands copy.
 *
 * Inside: the slips no one has caught yet are marked in red on the copy, and
 * the corrector's finger moves along the exemplar as he checks.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import type { JourneyView, PersonAction } from '../../contracts/view';
import { formatDuration, formatTimeOfDay, sec } from '../../core/time';
import { mat } from '../../parts/materials';
import type { DoOptions, PersonFigureExt } from '../../parts/people';
import { buildPenView, buildSheetView } from '../../parts/writing';
import type { CopyModel } from './model';
import './m3.css';

type V3 = [number, number, number];

function desk(w: number, top: number, d: number, sloped: boolean): THREE.Group {
  const g = new THREE.Group();
  g.name = 'desk';
  const m = mat('walnut');
  const board = new THREE.Mesh(new THREE.BoxGeometry(w, 0.006, d), m);
  board.position.y = top;
  if (sloped) board.rotation.x = 0.28;
  board.castShadow = true;
  g.add(board);
  for (const [x, z] of [
    [-w / 2 + 0.006, -d / 2 + 0.006],
    [w / 2 - 0.006, -d / 2 + 0.006],
    [-w / 2 + 0.006, d / 2 - 0.006],
    [w / 2 - 0.006, d / 2 - 0.006],
  ]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.008, top, 0.008), m);
    leg.position.set(x, top / 2, z);
    g.add(leg);
  }
  const page = new THREE.Mesh(new THREE.BoxGeometry(w * 0.55, 0.002, d * 0.6), mat('parchment'));
  page.position.set(0, top + 0.006, 0);
  if (sloped) page.rotation.x = 0.28;
  g.add(page);
  return g;
}

/** The library: a cupboard of books (v2) or pigeonholes of rolls (v1), at the figures' scale. */
function libraryShelf(rolls: boolean): { group: THREE.Group; slots: THREE.Vector3[]; item: () => THREE.Mesh } {
  const group = new THREE.Group();
  group.name = 'library';
  const wood = mat('walnut');
  const W = 0.34;
  const H = 0.34;
  const D = 0.09;
  const back = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.008), wood);
  back.position.set(0, H / 2, -D / 2);
  group.add(back);
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.01, H, D), wood);
    side.position.set((sx * W) / 2, H / 2, 0);
    group.add(side);
  }
  const rows = rolls ? 4 : 3;
  const slots: THREE.Vector3[] = [];
  for (let r = 0; r <= rows; r++) {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(W, 0.008, D), wood);
    shelf.position.set(0, (r * H) / rows, 0);
    group.add(shelf);
  }
  for (let r = 0; r < rows; r++) {
    const y = (r * H) / rows + 0.006;
    const n = rolls ? 7 : 11;
    for (let k = 0; k < n; k++) slots.push(new THREE.Vector3(-W / 2 + 0.024 + (k * (W - 0.04)) / (n - 1), y, 0.004));
    if (rolls)
      for (let k = 1; k < 7; k++) {
        const div = new THREE.Mesh(new THREE.BoxGeometry(0.004, H / rows, D), wood);
        div.position.set(-W / 2 + (k * W) / 7, y + H / rows / 2, 0);
        group.add(div);
      }
  }
  const colours = ['#7a2e22', '#4f3a26', '#5a4632', '#6b2a2a', '#3e4a3a', '#6a5232'];
  let k = 0;
  const item = () => {
    k++;
    if (rolls) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.075, 12).rotateX(Math.PI / 2), mat('papyrus'));
      m.position.y = 0.011;
      return m;
    }
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.075, 0.06), new THREE.MeshStandardMaterial({ color: colours[k % colours.length], roughness: 0.7 }));
    m.position.y = 0.0375;
    return m;
  };
  return { group, slots, item };
}

export function buildCopyView(ctx: ViewContext, model: CopyModel): StationView {
  const { stage, hud, people, sim, audio } = ctx;
  const v1 = model.version === 'v1';
  const root = new THREE.Group();
  root.name = 'm3';
  stage.root.add(root);

  // ---- the exemplar and the copy, at real size --------------------------------------------------------------------
  const EX_AT: V3 = v1 ? [-0.27, 0, 0.17] : [-0.15, 0, 0.13];
  const COPY_AT: V3 = v1 ? [0.27, 0, 0.17] : [0.15, 0, 0.13];
  const font = v1 ? '"Times New Roman", Times, serif' : '"Palatino Linotype", Georgia, serif';
  const exView = buildSheetView(stage, model.exemplarSheet, { name: 'exemplar', capitals: v1, font, rubric: v1 ? undefined : 'Incipit prologus' });
  exView.object.position.set(...EX_AT);
  exView.object.rotation.y = v1 ? 0 : 0.05;
  root.add(exView.object);
  const copyView = buildSheetView(stage, model.sheet, { name: 'copy', capitals: v1, font, rubric: v1 ? undefined : 'Incipit prologus' });
  copyView.object.position.set(...COPY_AT);
  copyView.object.rotation.y = v1 ? 0 : -0.05;
  root.add(copyView.object);
  stage.interact(copyView.object, { cursor: 'pointer', onDown: () => model.hold(true), onUp: () => model.hold(false) });
  const exLabel = stage.label(exView.object, 'the exemplar', { offset: [0, 0.01, -model.sheet.height / 2 - 0.02], className: 'writing-tag' });
  const copyLabel = stage.label(copyView.object, 'your copy', { offset: [0, 0.01, -model.sheet.height / 2 - 0.02], className: 'writing-tag' });

  const penView = buildPenView(stage, model.pen, { name: 'pen' });
  root.add(penView.object);
  const POT_AT: V3 = v1 ? [0.56, 0, 0.06] : [0.34, 0, 0.02];
  penView.pot.position.set(...POT_AT);
  root.add(penView.pot);

  // ---- the people, at their own desks ------------------------------------------------------------------------------------
  const scribeAt: V3 = [0.02, 0, -0.3];
  const scribeDesk = desk(0.11, 0.108, 0.07, !v1);
  scribeDesk.position.set(scribeAt[0], 0, scribeAt[2] + 0.085);
  root.add(scribeDesk);
  const scribe = people.figure({ name: v1 ? 'the copyist' : 'the monk', role: v1 ? 'seated' : 'seated monk', color: v1 ? '#7b4a36' : '#3f3326', position: scribeAt }) as PersonFigureExt;
  scribe.setSeated(true);
  const corrector = people.figure({ name: 'the corrector', role: v1 ? 'clerk' : 'monk', color: v1 ? '#5f4b6e' : '#4a3b2e', position: [-0.24, 0, -0.27] }) as PersonFigureExt;
  const courierHome: V3 = [0.42, 0, -0.24];
  const courierFig = people.figure({ name: 'the courier', role: 'courier', position: courierHome }) as PersonFigureExt;
  stage.interact(courierFig.object, { cursor: 'pointer', onClick: () => model.send() });
  const doing = new Map<PersonFigureExt, string>();
  /** Start an action once (it loops until another starts); with options, the hand follows the model. */
  const act = (f: PersonFigureExt, a: PersonAction, opts?: DoOptions) => {
    const key = a + (opts ? '*' : '');
    if (doing.get(f) === key) return;
    doing.set(f, key);
    f.do(a, opts);
  };
  // the scribe's hand where the model's pen is along the line, and the nib on the page exactly when the pen's is
  const pen: DoOptions = { drive: () => model.pen.along, down: () => model.pen.nib.at() };

  // ---- the library ---------------------------------------------------------------------------------------------------------
  const shelf = libraryShelf(v1);
  shelf.group.position.set(-0.62, 0, -0.34);
  shelf.group.rotation.y = 0.35;
  root.add(shelf.group);
  stage.label(shelf.group, 'the library', { offset: [0, 0.38, 0], className: 'writing-tag' });
  const shown: THREE.Mesh[] = [];
  const syncShelf = () => {
    const n = Math.min(shelf.slots.length, model.library().volumes);
    while (shown.length < n) {
      const m = shelf.item();
      const s = shelf.slots[shown.length];
      m.position.x = s.x;
      m.position.z = s.z;
      m.position.y += s.y;
      m.rotation.y = v1 ? 0 : (shown.length % 3) * 0.03;
      shelf.group.add(m);
      shown.push(m);
    }
  };
  syncShelf();

  let journey: JourneyView | null = null;
  let shownJourney: number | null = null;

  // ---- cameras ---------------------------------------------------------------------------------------------------------------
  stage.addView('The desk', { position: [0, 0.55, 0.66], target: [0, 0.03, -0.02] });
  stage.addView('The copy', { position: [COPY_AT[0], 0.34, COPY_AT[2] + 0.13], target: [COPY_AT[0], 0, COPY_AT[2] - 0.01] });
  stage.addView('The exemplar', { position: [EX_AT[0], 0.34, EX_AT[2] + 0.13], target: [EX_AT[0], 0, EX_AT[2] - 0.01] });
  stage.addView(v1 ? 'The shop' : 'The scriptorium', { position: [-0.1, 0.36, 0.42], target: [-0.18, 0.12, -0.3] });
  stage.addView('The library', { position: [-0.42, 0.3, 0.12], target: [-0.62, 0.17, -0.34] });
  stage.addView('The road', { position: [0.55, 0.42, 0.95], target: [0.55, 0.0, 0.43] });
  stage.setView('The desk', false);

  // ---- HUD ---------------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: v1 ? 'The copyist’s shop, Rome' : 'The scriptorium, Reichenau', corner: 'tr', className: 'm3-hud' });
  const lineEl = document.createElement('div');
  lineEl.className = 'm3-line';
  panel.append(lineEl);
  const setCopied = hud.readout(panel, 'Copied', '');
  const setPage = hud.readout(panel, 'Copy time per page', '');
  const setSlips = hud.readout(panel, 'Slips', '');
  const setCourier = hud.readout(panel, 'Courier', '');
  const setLibrary = hud.readout(panel, 'Library', '');
  const hint = document.createElement('div');
  hint.className = 'm3-hint';
  panel.append(hint);
  const btns = document.createElement('div');
  btns.className = 'm3-buttons';
  panel.append(btns);
  const mainBtn = hud.button(
    btns,
    '',
    () => {
      const ph = model.phase;
      if (ph === 'copying') model.writeOne();
      else if (ph === 'copied' || ph === 'corrected') {
        if (ph === 'copied' && model.found === null) model.check();
        else model.send();
      } else if (ph === 'checked') {
        if (model.found && model.found.length) model.correct();
        else model.send();
      }
    },
    { primary: true },
  );
  const sendBtn = hud.button(btns, 'Send it as it is', () => model.send(), { title: 'Fold, seal and give it to the courier without checking' });
  const allBtn = hud.button(btns, 'Let them do it all', () => model.doAll(), { title: 'The scribe copies, the corrector checks, the courier goes' });

  stage.keys.on(' ', { down: (e) => !e.repeat && model.hold(true), up: () => model.hold(false) });

  const onMode = (m: string) => {
    copyView.setInside(m === 'inside');
    exView.setInside(m === 'inside');
  };
  stage.onMode(onMode);
  onMode(stage.mode);

  // ---- sounds: a scratch for each letter at real speed -------------------------------------------------------------------------
  let rate = 1;
  let lastScratch = 0;
  const offs: (() => void)[] = [];
  offs.push(
    model.writing.on((c) => {
      const now = performance.now();
      if (!c.value || rate > 3 || now - lastScratch < 80) return;
      lastScratch = now;
      audio.noise(0.05, { volume: 0.025 });
    }),
  );

  // ---- every frame ------------------------------------------------------------------------------------------------------------------
  let lastSim = sim.now;
  let hudAt = 0;
  let courierStage: 'home' | 'leaving' | 'away' = 'home';
  return {
    frame(dt) {
      const simDt = Math.max(0, sim.now - lastSim) / 1e6;
      lastSim = sim.now;
      rate = dt > 0 ? simDt / dt : 1;
      model.refresh();
      const ph = model.phase;
      exView.setCursor(ph === 'checking' ? Math.min(model.exemplar.length - 1, model.checkAt) : ph === 'copying' ? model.at : null);
      exView.update();
      copyView.update();
      syncShelf();

      // the pen at the letter being written, back at the ink otherwise
      if (ph === 'copying' || ph === 'correcting') {
        const spot = copyView.letterSpot(model.sheet.glyphs.length);
        penView.object.position.set(COPY_AT[0] + spot.x, COPY_AT[1] + spot.y, COPY_AT[2] + spot.z);
        penView.object.rotation.y = v1 ? 0 : -0.05;
      } else {
        penView.object.position.set(POT_AT[0], POT_AT[1] + (v1 ? 0.046 : 0.066), POT_AT[2]);
      }
      penView.update();

      // the people
      const copying = ph === 'copying' && (model.writing.value || sim.now - model.sheet.glyphs[model.sheet.glyphs.length - 1]?.at < sec(10));
      if (copying) act(scribe, 'write', pen);
      else act(scribe, ph === 'folding' ? 'press' : 'idle');
      act(corrector, ph === 'checking' ? 'read' : ph === 'correcting' ? 'write' : 'idle');
      if (model.journey && courierStage === 'home') {
        courierStage = 'leaving';
        act(courierFig, 'carry');
        courierFig.walkTo(1.2, -0.1, sec(6));
      }
      if (courierStage === 'leaving' && !courierFig.walking) {
        courierStage = 'away';
        courierFig.setVisible(false);
      }
      if (!model.journey) act(courierFig, ph === 'ready' || ph === 'folding' ? 'hand-over' : 'idle');
      if (model.journey && shownJourney !== model.journey.departsAt) {
        shownJourney = model.journey.departsAt;
        journey?.dispose();
        journey = people.journey({ ...model.journey, by: 'foot', position: [0.55, 0, 0.43] });
      }

      // the HUD
      const wall = performance.now();
      if (wall - hudAt > 100) {
        hudAt = wall;
        const ex = model.exemplar;
        const at = model.at;
        const L = model.lines.findIndex((l, i) => at >= l.start && (i + 1 >= model.lines.length || at < model.lines[i + 1].start));
        const line = model.lines[Math.max(0, L)];
        if (line && ph === 'copying') {
          const k = at - line.start;
          const done = document.createElement('span');
          done.className = 'done';
          done.textContent = line.text.slice(0, k);
          const now = document.createElement('span');
          now.className = 'now';
          now.textContent = line.text.charAt(k) === ' ' ? '␣' : line.text.charAt(k);
          lineEl.replaceChildren(done, now, document.createTextNode(line.text.slice(k + 1)));
        } else lineEl.textContent = ph === 'copying' ? '' : model.copyText().slice(-60);
        const s = model.stats();
        setCopied(`${at} of ${ex.length} letters · line ${Math.max(1, L + 1)} of ${model.lines.length}`);
        setPage(`${formatDuration(s.perPage)} (${formatDuration(s.perLine)} a line)`);
        const sl = s.slips;
        setSlips(
          ph === 'checking'
            ? `the corrector is comparing: letter ${model.checkAt} of ${ex.length}`
            : model.found
              ? `${model.found.length} found${sl.open ? `, ${sl.open} not yet put right` : model.found.length ? ', all put right' : ''}`
              : sl.made
                ? `${sl.made} made, none found yet`
                : 'none seen',
        );
        const j = model.journey;
        const leaves = model.courierLeavesAt;
        setCourier(
          j
            ? model.deliveredAt !== null
              ? `delivered at ${model.route.to}${model.readAtFarEnd !== null ? ' and read' : ''}`
              : `on the road to ${model.route.to}: ${formatDuration(Math.max(0, j.arrivesAt - sim.now))}`
            : ph === 'left without it'
              ? 'left without it!'
              : leaves !== null
                ? `leaves at ${formatTimeOfDay(sim.timeOfDay(leaves) ?? 0)} (${formatDuration(Math.max(0, leaves - sim.now))})`
                : ph === 'ready'
                  ? 'setting out'
                  : 'waiting for the letter',
        );
        const lib = model.library();
        setLibrary(`${lib.volumes} volumes · the next in ${Math.ceil((1 - lib.next) * lib.daysPerVolume)} days`);
        mainBtn.style.display = ph === 'copying' || ph === 'copied' || ph === 'checked' || ph === 'corrected' ? '' : 'none';
        mainBtn.textContent =
          ph === 'copying'
            ? 'Write a letter (space)'
            : ph === 'copied'
              ? 'Have the corrector check it'
              : ph === 'checked'
                ? model.found && model.found.length
                  ? `Put the ${model.found.length} slip${model.found.length > 1 ? 's' : ''} right`
                  : 'Fold, seal and give it to the courier'
                : 'Fold, seal and give it to the courier';
        sendBtn.style.display = ph === 'copied' ? '' : 'none';
        allBtn.style.display = ph === 'copying' || ph === 'copied' ? '' : 'none';
        hint.textContent =
          ph === 'copying'
            ? 'Hold the space bar, or press on your copy: the pen writes one letter at a time, at the scribe’s pace.'
            : ph === 'copied'
              ? 'Copied. Check it letter by letter against the exemplar, or send it as it is.'
              : ph === 'checking'
                ? 'The corrector’s finger moves along both pages (see it in Inside).'
                : ph === 'checked'
                  ? model.found && model.found.length
                    ? 'Open Inside to see the slips in red.'
                    : 'Not a slip: it matches the exemplar letter for letter.'
                  : ph === 'correcting'
                    ? 'Scraping, rewriting, writing the missing words in the margin…'
                    : ph === 'on the road'
                      ? 'Run the clock at 1 h/s or 1 day/s while the courier walks.'
                      : ph === 'left without it'
                        ? 'The courier would not wait. Start again (⟲).'
                        : '';
      }
    },
    dispose() {
      for (const off of offs) off();
      journey?.dispose();
      exView.dispose();
      copyView.dispose();
      penView.dispose();
      exLabel.dispose();
      copyLabel.dispose();
    },
  };
}
