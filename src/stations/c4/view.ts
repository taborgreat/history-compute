/**
 * C4's bench: a mail room, about 1950.
 *
 *   back left     the IBM 082 sorter: hopper, one brush, 13 pockets
 *   back right    the IBM 402 accounting machine: card feed, reading brushes, printing carriage,
 *                 the control panel standing in its frame at the left end
 *   front left    the tray with the day's deck; the keypunch operator behind it
 *   front centre  the wiring table: a control panel taken out of the machine, full size, to wire
 *   front right   the rack of boards, and the printed delivery list
 *
 * The machines are scale models (about 3:10) so they fit the table; the board
 * on the wiring table is full size so its hubs can be wired. Everything is
 * posed from the model at sim.now.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { defineMaterial, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { buildPlugboardView } from '../../parts/plugboard/view';
import { CardDeck, IBM_80 } from '../../parts/punched-card';
import { CardView, DeckView } from '../../parts/punched-card/view';
import { h } from '../../ui/dom';
import { lineText } from './accounting';
import { STREETS } from './cards';
import { FRIEND_HOUSE, STREET_KM, type C4Model } from './model';
import { COUNTERS, PANEL_402 } from './panel';
import { POCKETS } from './sorter';
import './c4.css';

defineMaterial('c4-ibm', { color: 0x56616b, metalness: 0.3, roughness: 0.5 });
defineMaterial('c4-ibm-light', { color: 0x9aa3ab, metalness: 0.35, roughness: 0.45 });
defineMaterial('c4-ibm-dark', { color: 0x2c3237, metalness: 0.35, roughness: 0.5 });
defineMaterial('c4-key-green', { color: 0x2f8f4a, metalness: 0.1, roughness: 0.4 });
defineMaterial('c4-key-red', { color: 0xa8322a, metalness: 0.1, roughness: 0.4 });
defineMaterial('c4-oak', { color: 0x8a6440, metalness: 0, roughness: 0.7 });

type V3 = [number, number, number];
/** The machines' scale. */
const S = 0.3;
const AT_402: V3 = [0.3, 0, -0.34];
const AT_SORTER: V3 = [-0.6, 0, -0.34];
const AT_KEYPUNCH: V3 = [-1.08, 0, -0.36];
const AT_TRAY: V3 = [-1.0, 0, 0.04];
const AT_TABLE: V3 = [0.05, 0, 0.33];
const AT_RACK: V3 = [-0.56, 0, 0.3];
const AT_LIST: V3 = [0.98, 0.001, -0.28];
const CARD_T = IBM_80.thicknessMm / 1000;

export function buildC4View(ctx: ViewContext, model: C4Model): StationView {
  const { stage, hud, people, sim, audio, clock } = ctx;
  const m = model.machine;
  const offs: (() => void)[] = [];
  let inside = false;

  const box = (w: number, hh: number, d: number, material: string | THREE.Material, at: V3, parent: THREE.Object3D, name?: string) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), typeof material === 'string' ? mat(material) : material);
    b.position.set(...at);
    b.castShadow = true;
    b.receiveShadow = true;
    if (name) b.name = name;
    parent.add(b);
    return b;
  };

  // ======================================================================================
  // the IBM 402 (built at full size in its own group, scaled down)
  // ======================================================================================
  const g402 = new THREE.Group();
  g402.name = 'accounting-machine';
  g402.position.set(...AT_402);
  g402.scale.setScalar(S);
  stage.root.add(g402);
  box(1.66, 0.1, 0.74, 'c4-ibm-dark', [0, 0.05, 0], g402);
  box(1.6, 0.82, 0.5, 'c4-ibm', [0, 0.51, -0.1], g402);
  const front = new THREE.Group();
  front.userData.casing = true;
  g402.add(front);
  box(1.6, 0.82, 0.04, 'c4-ibm', [0, 0.51, 0.33], front);
  box(0.04, 0.82, 0.2, 'c4-ibm', [-0.78, 0.51, 0.23], front);
  box(0.04, 0.82, 0.2, 'c4-ibm', [0.78, 0.51, 0.23], front);
  box(1.62, 0.04, 0.74, 'c4-ibm-light', [0, 0.94, 0], g402);
  // the printing carriage on top, the platen and the form rising from it
  const carriage = new THREE.Group();
  carriage.name = 'carriage';
  g402.add(carriage);
  box(1.18, 0.2, 0.42, 'c4-ibm', [-0.12, 1.06, -0.05], carriage);
  const platen = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.1, 24).rotateZ(Math.PI / 2), mat('rubber'));
  platen.position.set(-0.12, 1.2, -0.14);
  carriage.add(platen);
  const form = stage.surface({ width: 0.62, height: 0.36, pxPerMetre: 1600, name: 'the form on the carriage' });
  form.mesh.position.set(-0.12, 1.36, -0.22);
  form.mesh.rotation.x = -0.32;
  carriage.add(form.mesh);
  // the typebars (Inside): 88 thin bars under the platen that rise to print
  const barGeo = new THREE.BoxGeometry(0.006, 0.16, 0.01);
  const bars = new THREE.InstancedMesh(barGeo, mat('steel'), 88);
  bars.frustumCulled = false;
  bars.visible = false;
  carriage.add(bars);
  const barM = new THREE.Matrix4();
  // the card feed at the right end: hopper, the reading stations, the stacker
  const feed = new THREE.Group();
  feed.name = 'card feed';
  g402.add(feed);
  box(0.3, 0.06, 0.26, 'c4-ibm-light', [0.62, 0.99, 0.12], feed);
  const hopperDeck = new DeckView(m.hopper, IBM_80, { name: '402 hopper', maxHeight: 0.04 });
  hopperDeck.object.position.set(0.62, 1.02, 0.12);
  hopperDeck.object.rotation.y = Math.PI / 2;
  feed.add(hopperDeck.object);
  const stackerDeck = new CardDeck();
  const stackerView = new DeckView(stackerDeck, IBM_80, { name: '402 stacker', topIndex: () => stackerDeck.length - 1, maxHeight: 0.05 });
  box(0.24, 0.03, 0.22, 'c4-ibm-dark', [0.62, 0.66, 0.42], feed);
  stackerView.object.position.set(0.62, 0.68, 0.42);
  stackerView.object.rotation.y = Math.PI / 2;
  feed.add(stackerView.object);
  stage.tagPart(feed, 'card-reader', () => ({ 'second reading': m.second?.label || (m.second ? `#${m.second.id}` : '—'), 'third reading': m.third?.label || (m.third ? `#${m.third.id}` : '—'), 'cards read': m.cardsRead }));
  // the cards under the second and third reading brushes (Inside)
  const secondCard = new CardView(null, { format: IBM_80, name: 'card at second reading' });
  const thirdCard = new CardView(null, { format: IBM_80, name: 'card at third reading' });
  for (const [cv, z] of [
    [secondCard, 0.02],
    [thirdCard, 0.22],
  ] as [CardView, number][]) {
    cv.object.rotation.x = -Math.PI / 2;
    cv.object.rotation.z = Math.PI / 2;
    cv.object.position.set(0.5, 0.75, z);
    cv.object.scale.setScalar(0.9);
    cv.object.visible = false;
    g402.add(cv.object);
  }
  // the counters (Inside): 16 counters' wheels behind the front cover
  const counterSurf = stage.surface({ width: 0.9, height: 0.36, pxPerMetre: 1300, name: 'the counters' });
  counterSurf.mesh.position.set(-0.25, 0.55, 0.16);
  g402.add(counterSurf.mesh);
  stage.tagPart(counterSurf.mesh, 'counter-402', () => Object.fromEntries(m.counters.filter((c) => c.adds || c.readouts).map((c) => [c.name, m.value(c.name)])), {
    name: 'Counters (16)',
    rule: 'Four counters each of 2, 4, 6 and 8 wheels. A counter adds only when its COUNTER CONTROL PLUS gets an impulse: each wheel starts turning at the first digit impulse from its entry (the card passes 9-edge first) and stops at 0-time, so it turns on by that digit; a wheel passing 9 carries one into the wheel to its left. On a total cycle its TOTAL hub makes it read out through its exit and reset to 0.',
  });
  // the start and stop keys
  const startKey = box(0.06, 0.03, 0.06, 'c4-key-green', [0.5, 0.97, 0.3], g402, 'start key');
  box(0.06, 0.03, 0.06, 'c4-key-red', [0.4, 0.97, 0.3], g402, 'stop key');
  stage.interact(startKey, { cursor: 'pointer', onClick: () => tryRun() });
  // the control panel's frame at the left end
  const frame = box(0.04, 0.5, 0.62, 'c4-ibm-dark', [-0.83, 0.55, 0.0], g402, 'panel frame');
  void frame;
  const slot = buildPlugboardView(stage, PANEL_402, { name: 'control panel (in the machine)', panel: () => m.board.panel, editable: () => false, live: () => (m.running ? m.board.last : null) });
  const X = new THREE.Vector3(0, 0, 1);
  const Y = new THREE.Vector3(-1, 0, 0);
  const Z = new THREE.Vector3(0, -1, 0);
  slot.object.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
  slot.object.position.set(-0.86, 0.55, 0);
  slot.object.scale.setScalar(1.1);
  g402.add(slot.object);
  stage.tagPart(slot.object, 'plugboard', () => ({ board: m.board.panel?.name ?? 'none', wires: m.board.panel?.wires.length ?? 0 }));
  stage.interact(slot.object, { cursor: 'pointer', onClick: () => takeOut() });
  stage.tagPart(g402, 'accounting-machine', () => ({
    board: m.board.panel?.name ?? 'none (no wiring at all)',
    running: m.running,
    cycle: m.cycle ? (m.cycle.kind === 'total' ? `total (${m.cycle.level})` : m.cycle.kind) : '—',
    'cards read': m.cardsRead,
    'lines printed': m.report.length,
  }), {
    name: 'IBM 402 accounting machine (1948)',
    rule: 'Cards pass the second reading brushes and, a cycle later, the third. Each hole gives an impulse at the hub of its column, at the moment its row passes the brush; the control panel’s wires take each impulse wherever they lead: to a counter, a comparing magnet, a typebar. When the comparing magnets find the next card differs from this one, the machine stops feeding and takes a total cycle. It does nothing the board does not tell it to.',
  });

  // ======================================================================================
  // the IBM 082 sorter
  // ======================================================================================
  const gs = new THREE.Group();
  gs.name = 'sorter';
  gs.position.set(...AT_SORTER);
  gs.scale.setScalar(S);
  stage.root.add(gs);
  for (const x of [-0.55, 0.55]) for (const z of [-0.14, 0.14]) box(0.05, 0.34, 0.05, 'c4-ibm-dark', [x, 0.17, z], gs);
  box(1.26, 0.56, 0.4, 'c4-ibm', [0, 0.62, 0], gs);
  box(1.28, 0.04, 0.42, 'c4-ibm-light', [0, 0.92, 0], gs);
  box(0.26, 0.05, 0.24, 'c4-ibm-light', [0.47, 0.97, 0], gs);
  const sorterHopper = new CardDeck();
  const sorterHopperView = new DeckView(sorterHopper, IBM_80, { name: 'sorter hopper', maxHeight: 0.05 });
  sorterHopperView.object.position.set(0.47, 1.0, 0);
  sorterHopperView.object.rotation.y = Math.PI / 2;
  gs.add(sorterHopperView.object);
  // the brush (a bar across the card path) and the column knob
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 20), mat('bakelite'));
  knob.position.set(0.18, 0.96, 0.16);
  gs.add(knob);
  const knobLabel = stage.label(knob, '', { offset: [0, 0.06, 0], className: 'c4-tag' });
  // the 13 pockets along the front
  const pocketW = 0.085;
  const pocketStacks: THREE.Mesh[] = [];
  const pocketGroup = new THREE.Group();
  pocketGroup.name = 'pockets';
  gs.add(pocketGroup);
  POCKETS.forEach((p, i) => {
    const x = -0.56 + i * pocketW;
    box(0.006, 0.16, 0.14, 'c4-ibm-dark', [x - pocketW / 2, 0.58, 0.26], pocketGroup);
    box(pocketW, 0.006, 0.14, 'c4-ibm-dark', [x, 0.5, 0.26], pocketGroup);
    const st = box(pocketW * 0.86, 1, 0.1, 'card-stack', [x, 0.5, 0.26], pocketGroup);
    st.visible = false;
    pocketStacks.push(st);
  });
  box(0.006, 0.16, 0.14, 'c4-ibm-dark', [-0.56 + 13 * pocketW - pocketW / 2, 0.58, 0.26], pocketGroup);
  const pocketStrip = stage.surface({ width: 13 * pocketW, height: 0.05, pxPerMetre: 2000, name: 'pocket labels' });
  pocketStrip.mesh.position.set(-0.56 + 6 * pocketW, 0.69, 0.335);
  gs.add(pocketStrip.mesh);
  {
    const { ctx: c, canvas } = pocketStrip;
    c.fillStyle = '#2c3237';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = '#e9e2cf';
    c.font = `600 ${Math.round(canvas.height * 0.62)}px "Helvetica Neue", Arial, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    POCKETS.forEach((p, i) => c.fillText(p, ((i + 0.5) / 13) * canvas.width, canvas.height / 2));
    pocketStrip.update();
  }
  stage.tagPart(gs, 'card-sorter', () => ({
    column: model.sorter.column,
    'zone switch': model.sorter.zone ? 'on (12, 11, 0 only)' : 'off',
    'in the hopper': model.sorter.waiting,
    ...Object.fromEntries(POCKETS.filter((p) => model.sorter.count(p)).map((p) => [`pocket ${p}`, model.sorter.count(p)])),
  }), {
    name: 'IBM 082 card sorter (1949)',
    rule: 'One brush reads one column, set on the knob. The card passes it 9-edge first; the first hole the brush finds pulls a magnet that drops the chute blades, and the card rides over them into that row’s pocket. No hole: the reject pocket. 650 cards a minute. A field of several columns is sorted a column at a time, units first, gathering the pockets in order after each pass.',
  });
  stage.interact(gs, { cursor: 'pointer', onClick: () => (model.place === 'pockets' ? model.gather() : trySort()) });

  // ======================================================================================
  // the tray, the keypunch operator's desk
  // ======================================================================================
  const tray = new THREE.Group();
  tray.name = 'tray';
  tray.position.set(...AT_TRAY);
  stage.root.add(tray);
  box(0.22, 0.035, 0.12, 'c4-oak', [0, 0.0175, 0], tray);
  const trayDeck = new CardDeck();
  const trayView = new DeckView(trayDeck, IBM_80, { name: 'the day’s deck', maxHeight: 0.08 });
  trayView.object.scale.setScalar(S * 1.6);
  trayView.object.position.set(0, 0.036, 0);
  tray.add(trayView.object);
  stage.tagPart(tray, 'punched-card', () => ({ cards: model.deck.length, 'in street order': model.sortedByStreet(), 'waiting at the keypunch': model.fresh.length }));
  stage.interact(tray, { cursor: 'pointer', onClick: () => trySort() });
  const kp = new THREE.Group();
  kp.name = 'keypunch';
  kp.position.set(...AT_KEYPUNCH);
  kp.scale.setScalar(S);
  stage.root.add(kp);
  box(0.95, 0.06, 0.62, 'c4-ibm', [0, 0.75, 0], kp);
  box(0.9, 0.7, 0.4, 'c4-ibm', [0, 0.38, -0.08], kp);
  box(0.42, 0.18, 0.3, 'c4-ibm-light', [0.1, 0.87, -0.12], kp);
  box(0.34, 0.03, 0.16, 'c4-ibm-dark', [-0.05, 0.79, 0.2], kp, 'keyboard');
  stage.tagPart(kp, 'card-punch', () => ({ 'cards punched': model.keypunch.cards, columns: model.keypunch.strokes, waiting: model.keypunch.queued }));

  // ======================================================================================
  // the wiring table and the board on it; the rack
  // ======================================================================================
  const tableG = new THREE.Group();
  tableG.name = 'wiring table';
  tableG.position.set(...AT_TABLE);
  stage.root.add(tableG);
  box(0.78, 0.01, 0.36, 'c4-oak', [0, 0.005, 0], tableG);
  const board = buildPlugboardView(stage, PANEL_402, {
    name: 'control panel',
    pitch: 0.0085,
    panel: () => model.onTable,
    editable: () => !!model.onTable,
    onWire: (added) => audio.play(added ? 'click' : 'clack', { volume: 0.35 }),
    describe: (hb) => hb.group.hint ?? null,
  });
  board.object.position.set(0, 0.01, 0);
  tableG.add(board.object);
  stage.tagPart(board.object, 'plugboard', () => ({ board: model.onTable?.name ?? 'none on the table', wires: model.onTable?.wires.length ?? 0, job: model.onTable?.job ?? '' }));
  const tableLabel = stage.label(tableG, '', { offset: [0, 0.04, -0.21], className: 'c4-tag' });

  const rack = new THREE.Group();
  rack.name = 'rack';
  rack.position.set(...AT_RACK);
  stage.root.add(rack);
  box(0.38, 0.012, 0.06, 'c4-oak', [0, 0.006, 0], rack);
  const rackBoards: { mesh: THREE.Mesh; label: ReturnType<typeof stage.label> }[] = [];
  for (let i = 0; i < 4; i++) {
    const b = box(0.085, 0.06, 0.007, 'plugboard-frame', [-0.135 + i * 0.09, 0.042, 0], rack);
    b.rotation.x = -0.1;
    const label = stage.label(b, '', { offset: [0, 0.045 + (i % 2) * 0.03, 0], className: 'c4-rack' });
    rackBoards.push({ mesh: b, label });
    stage.interact(b, {
      cursor: 'pointer',
      onClick: () => {
        const p = model.rack[i];
        if (p) model.toTable(p);
      },
    });
  }
  stage.tagPart(rack, 'plugboard', () => Object.fromEntries(model.rack.map((p, i) => [`board ${i + 1}`, `${p.name} (${p.wires.length} wires)`])));

  // ======================================================================================
  // the printed list
  // ======================================================================================
  const list = stage.surface({ width: 0.34, height: 0.52, pxPerMetre: 2600, name: 'the printed list' });
  list.mesh.rotation.x = -Math.PI / 2;
  list.mesh.position.set(...AT_LIST);
  list.mesh.name = 'printed list';
  stage.root.add(list.mesh);
  stage.tagPart(list.mesh, 'printed-list', () => ({ lines: m.report.length, totals: m.report.filter((l) => l.kind === 'total').length }), {
    name: 'The printed list',
    rule: 'One line for every cycle the LIST hub got an impulse: the typebars print whatever reached their print entries. Totals are marked * (minor), ** (intermediate), *** (major) and **** (final).',
  });

  // ======================================================================================
  // people
  // ======================================================================================
  const FIG = 1.75; // a person at the machines' scale
  const operator = people.figure({ name: 'the operator', role: 'clerk', position: [AT_TRAY[0] + 0.02, 0, AT_TRAY[2] + 0.17], scale: FIG }) as PersonFigureExt;
  operator.face(Math.PI, 0);
  const keypuncher = people.figure({ name: 'the keypunch operator', role: 'seated clerk', position: [AT_KEYPUNCH[0] - 0.02, 0, AT_KEYPUNCH[2] + 0.2], scale: FIG }) as PersonFigureExt;
  keypuncher.setSeated(true);
  keypuncher.face(Math.PI, 0);
  const STAND: Record<string, [number, number, number]> = {
    tray: [AT_TRAY[0] + 0.02, AT_TRAY[2] + 0.17, Math.PI],
    sorter: [AT_SORTER[0] + 0.12, AT_SORTER[2] + 0.28, Math.PI],
    machine: [AT_402[0] + 0.36, AT_402[2] + 0.1, -Math.PI / 2],
  };
  let opAt = 'tray';
  let opDoing = '';
  let kpDoing = '';
  let journeyShown = false;

  // ======================================================================================
  // the HUD, keys, views
  // ======================================================================================
  const panel = hud.panel({ title: 'The mail room', corner: 'br', className: 'c4-hud' });
  const setDeck = hud.readout(panel, 'The deck', '');
  const setSorter = hud.readout(panel, 'Sorter', '');
  const set402 = hud.readout(panel, '402', '');
  const setBoard = hud.readout(panel, 'Boards', '');
  const setLetter = hud.readout(panel, 'Your letter', '');
  const col = h('input', { type: 'number', min: 1, max: 80, value: '1', class: 'c4-col', title: 'The column the sorter’s brush reads' }) as HTMLInputElement;
  const row = (...els: (HTMLElement | string)[]) => panel.append(h('div', { class: 'c4-row' }, ...els));
  const btn = (label: string, fn: () => void, title: string, primary = false) => {
    const b = h('button', { class: 'btn small' + (primary ? ' primary' : ''), title, onclick: fn }, label) as HTMLButtonElement;
    return b;
  };
  const bSort = btn('Sort', () => trySort(), 'The operator takes the deck to the sorter and runs it on this column (S)');
  const bGather = btn('Gather pockets', () => model.gather(), 'Take the cards out of the pockets in order, 12 11 0 1 … 9 (G)');
  const bRun = btn('Run the 402', () => tryRun(), 'The operator loads the deck into the 402 and presses START (R)', true);
  const bOut = btn('Board out', () => takeOut(), 'Take the board out of the 402 and lay it on the wiring table, to wire it (O)');
  const bIn = btn('Board in', () => putIn(), 'Put the board on the wiring table into the 402 (I)');
  row('Column', col, bSort, bGather);
  row(bRun, bOut, bIn);

  const trySort = () => {
    const c = Math.max(1, Math.min(80, Math.round(Number(col.value) || 1)));
    if (model.place === 'pockets') {
      hud.toast('Gather the pockets first');
      return;
    }
    if (!model.sortOn(c)) hud.toast(model.busy ? 'The operator is busy' : 'The deck is not in the tray');
  };
  const tryRun = () => {
    if (!m.board.panel) {
      hud.toast('There is no board in the 402: put one in first');
      return;
    }
    if (model.place === 'pockets') {
      hud.toast('The cards are in the sorter’s pockets: gather them first');
      return;
    }
    if (!model.runList()) hud.toast(model.busy ? 'The operator is busy' : 'The deck is not in the tray');
  };
  const takeOut = () => {
    if (m.running) {
      hud.toast('Not while the 402 is running');
      return;
    }
    if (model.takeOut()) audio.play('thunk', { volume: 0.4 });
  };
  const putIn = () => {
    const p = model.onTable;
    if (!p) {
      hud.toast('No board on the wiring table');
      return;
    }
    if (m.running) {
      hud.toast('Not while the 402 is running');
      return;
    }
    model.insert(p);
    audio.play('thunk', { volume: 0.4 });
  };
  stage.keys.on('s', { down: () => trySort() });
  stage.keys.on('g', { down: () => model.gather() });
  stage.keys.on('r', { down: () => tryRun() });
  stage.keys.on('o', { down: () => takeOut() });
  stage.keys.on('i', { down: () => putIn() });

  stage.addView('The mail room', { position: [0.0, 1.05, 1.45], target: [0.0, 0.08, -0.05] });
  stage.addView('The control panel', { position: [AT_TABLE[0], 0.5, AT_TABLE[2] + 0.24], target: [AT_TABLE[0], 0.0, AT_TABLE[2] - 0.01] });
  stage.addView('The 402', { position: [AT_402[0] + 0.1, 0.48, AT_402[2] + 0.62], target: [AT_402[0], 0.18, AT_402[2]] });
  stage.addView('The panel in the 402', { position: [AT_402[0] - 0.62, 0.3, AT_402[2] + 0.1], target: [AT_402[0] - 0.26, 0.16, AT_402[2]] });
  stage.addView('The sorter', { position: [AT_SORTER[0] + 0.05, 0.4, AT_SORTER[2] + 0.55], target: [AT_SORTER[0], 0.16, AT_SORTER[2]] });
  stage.addView('The printed list', { position: [AT_LIST[0], 0.55, AT_LIST[2] + 0.12], target: [AT_LIST[0], 0, AT_LIST[2] - 0.01] });
  stage.setView('The mail room', false);

  // labels in the Inside lens
  const lab = (obj: THREE.Object3D, text: string, offset: V3) => stage.label(obj, text, { inside: true, offset });
  lab(g402, 'second reading', [0.5, 0.86, 0.02]);
  lab(g402, 'third reading', [0.5, 0.86, 0.26]);
  lab(g402, 'counters 2A … 8D', [-0.25, 0.8, 0.2]);
  lab(g402, 'typebars', [-0.12, 1.28, 0.2]);
  lab(gs, 'brush', [0.18, 1.1, 0]);

  stage.onMode((md) => {
    inside = md === 'inside';
    slot.setInside(inside);
    board.setInside(inside);
    bars.visible = inside;
    secondCard.object.visible = thirdCard.object.visible = inside;
  });

  // ======================================================================================
  // drawing the paper and the counters
  // ======================================================================================
  let formKey = '';
  const drawForm = () => {
    const key = `${m.report.length}:${model.runs.length}`;
    if (key === formKey) return;
    formKey = key;
    const lines = m.report.map(lineText);
    // the form on the carriage: the last lines, small
    {
      const { ctx: c, canvas } = form;
      c.fillStyle = '#f4f1e6';
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.strokeStyle = 'rgba(120,160,130,0.35)';
      for (let y = 0; y < canvas.height; y += 21) {
        c.fillStyle = 'rgba(170,205,180,0.28)';
        c.fillRect(0, y, canvas.width, 10.5);
      }
      c.fillStyle = '#23262b';
      c.font = '9px "Courier New", monospace';
      const last = lines.slice(-50);
      last.forEach((ln, i) => c.fillText(ln.slice(0, 96), 6, canvas.height - 6 - (last.length - 1 - i) * 10.5));
      form.update();
    }
    // the list on the table, readable
    {
      const { ctx: c, canvas } = list;
      c.fillStyle = '#f5f2e8';
      c.fillRect(0, 0, canvas.width, canvas.height);
      for (let y = 40; y < canvas.height; y += 44) {
        c.fillStyle = 'rgba(170,205,180,0.28)';
        c.fillRect(0, y, canvas.width, 22);
      }
      c.fillStyle = '#5a4a34';
      c.font = '600 22px Georgia, serif';
      c.fillText(model.runs.length ? `Delivery list · ${model.runs[model.runs.length - 1].board}` : 'Delivery list: no run yet', 16, 30);
      c.font = '13.5px "Courier New", monospace';
      const show = lines.slice(-58);
      show.forEach((ln, i) => {
        const line = m.report[m.report.length - show.length + i];
        c.fillStyle = line?.kind === 'total' ? '#8a1f12' : '#1f2226';
        c.fillText(ln.slice(0, 106), 10, 58 + i * 22);
      });
      list.update();
    }
  };
  let counterKey = '';
  const drawCounters = () => {
    const key = m.counters.map((c) => c.wheels.join('')).join('|');
    if (key === counterKey) return;
    counterKey = key;
    const { ctx: c, canvas } = counterSurf;
    c.fillStyle = '#1b1e21';
    c.fillRect(0, 0, canvas.width, canvas.height);
    const colW = canvas.width / 4;
    const rowH = canvas.height / 4;
    COUNTERS.forEach((d, i) => {
      const cx0 = (i % 4) * colW + 10;
      const cy0 = Math.floor(i / 4) * rowH + 8;
      c.fillStyle = '#9aa3ab';
      c.font = `600 ${Math.round(rowH * 0.26)}px "Helvetica Neue", Arial, sans-serif`;
      c.fillText(d.name, cx0, cy0 + rowH * 0.28);
      const wheels = m.counter(d.name)!.wheels;
      const ww = Math.min((colW - 50) / 8, rowH * 0.5);
      wheels.forEach((dig, k) => {
        const x = cx0 + 34 + k * (ww + 2);
        c.fillStyle = '#efe6cf';
        c.fillRect(x, cy0 + rowH * 0.12, ww, rowH * 0.6);
        c.fillStyle = '#1d1a16';
        c.font = `600 ${Math.round(rowH * 0.42)}px Georgia, serif`;
        c.fillText(String(dig), x + ww * 0.22, cy0 + rowH * 0.6);
      });
    });
    counterSurf.update();
  };

  // ======================================================================================
  // every frame
  // ======================================================================================
  let lastLines = 0;
  let lastSorted = model.sorter.sorted;
  let sinceSound = 0;
  let hudAt = 0;
  const pocketCount = () => POCKETS.map((p) => model.sorter.count(p));
  return {
    frame(dt) {
      sinceSound += dt;
      const quiet = clock.speed > 3;
      // decks
      if (trayDeck.length !== model.deck.length || trayDeck.cards[0] !== model.deck[0]) {
        trayDeck.cards.length = 0;
        trayDeck.cards.push(...model.deck);
        trayDeck.touch();
      }
      trayView.update();
      if (sorterHopper.length !== model.sorter.waiting) {
        sorterHopper.cards.length = 0;
        sorterHopper.cards.push(...model.sorter.waitingCards());
        sorterHopper.touch();
      }
      sorterHopperView.update();
      hopperDeck.update();
      if (stackerDeck.length !== m.stacker.length) {
        stackerDeck.cards.length = 0;
        stackerDeck.cards.push(...m.stacker);
        stackerDeck.touch();
      }
      stackerView.update();
      pocketCount().forEach((n, i) => {
        const st = pocketStacks[i];
        st.visible = n > 0;
        const hgt = Math.max(0.002, n * CARD_T * 3.3);
        st.scale.y = hgt;
        st.position.y = 0.503 + hgt / 2;
      });
      knobLabel.set(`column ${model.sorter.column}${model.sorter.zone ? ' · zone' : ''}`);
      // the cards at the brushes (Inside)
      secondCard.setCard(m.second);
      thirdCard.setCard(m.third);
      secondCard.update();
      thirdCard.update();
      // the typebars rise on a cycle that prints
      if (inside) {
        const printing = !!m.cycle && sim.now < m.cycle.t1 && m.report.length > 0 && m.report[m.report.length - 1].t >= m.cycle.t0;
        const u = m.cycle ? Math.max(0, Math.min(1, (sim.now - m.cycle.t0) / Math.max(1, m.cycle.t1 - m.cycle.t0))) : 1;
        const lift = printing ? Math.sin(u * Math.PI) * 0.06 : 0;
        for (let i = 0; i < 88; i++) {
          const v = m.report[m.report.length - 1]?.bars[i] ?? 0;
          barM.makeTranslation(-0.63 + i * 0.0118, 1.0 + (v ? lift : 0), 0.19);
          bars.setMatrixAt(i, barM);
        }
        bars.instanceMatrix.needsUpdate = true;
      }
      drawForm();
      drawCounters();
      slot.object.visible = !!m.board.panel;
      slot.update(dt);
      board.object.visible = !!model.onTable;
      board.update(dt);
      // sounds
      if (!quiet && sinceSound > 0.03) {
        if (m.report.length > lastLines) {
          audio.play('typebar', { volume: 0.25 });
          sinceSound = 0;
        } else if (model.sorter.sorted > lastSorted) {
          audio.play('tick', { volume: 0.12 });
          sinceSound = 0;
        }
      }
      lastLines = m.report.length;
      lastSorted = model.sorter.sorted;
      // the operator goes where the deck is
      const p = model.place;
      const where = p === 'tray' ? 'tray' : p === 'to the 402' || p === '402' ? 'machine' : 'sorter';
      if (where !== opAt) {
        opAt = where;
        const [x, z, yaw] = STAND[where];
        operator.walkTo(x, z, 3e6);
        operator.face(yaw, 3e6);
      }
      const act = operator.walking ? 'carry' : p === 'gathering' || p === 'to the sorter' || p === 'to the 402' ? 'press' : 'idle';
      if (act !== opDoing) {
        opDoing = act;
        operator.do(act);
      }
      const kp = model.keypunch.idle ? 'idle' : 'type';
      if (kp !== kpDoing) {
        kpDoing = kp;
        keypuncher.do(kp);
      }
      const d = model.delivery;
      if (d && !journeyShown) {
        journeyShown = true;
        people.journey({ from: 'the mail room', to: `${FRIEND_HOUSE} ${d.street.name}`, km: STREET_KM[d.street.code] ?? 1, by: 'foot', departsAt: d.departs, arrivesAt: d.arrives, position: [0.98, 0, 0.3] });
      }
      // rack labels
      rackBoards.forEach((rb, i) => {
        const pb = model.rack[i];
        rb.mesh.visible = !!pb;
        rb.label.set(pb ? pb.name : '');
        rb.label.el.style.display = pb ? '' : 'none';
      });
      // the HUD, a few times a second
      const now = performance.now();
      if (now - hudAt > 120) {
        hudAt = now;
        const n = model.deck.length;
        setDeck(p === 'tray' ? `${n} cards in the tray${model.sortedByStreet() ? ', in street order' : ''}${model.fresh.length ? ` (+${model.fresh.length} at the keypunch)` : ''}` : p === 'pockets' ? `in the sorter’s pockets (${model.sorter.inPockets})` : p);
        setSorter(`column ${model.sorter.column} · ${model.sorter.running ? `sorting, ${model.sorter.waiting} to go` : `${model.sorter.passes} pass${model.sorter.passes === 1 ? '' : 'es'}`}`);
        const run = model.runs[model.runs.length - 1];
        const checks = run && !m.running ? model.streetTotals(run) : [];
        set402(m.running ? `running: ${m.cycle?.kind === 'total' ? `total (${m.cycle.level})` : `card ${m.cardsRead}`}, ${m.report.length} lines` : run ? `last run: ${run.lines.length} lines${checks.length ? `, ${checks.filter((s) => s.got === s.want).length} of ${STREETS.length} street totals right` : ''}` : 'ready');
        setBoard(`in the 402: ${m.board.panel?.name ?? 'none'} · on the table: ${model.onTable?.name ?? '—'}`);
        const dl = model.delivery;
        setLetter(dl ? (sim.now >= dl.readAt ? `read by your friend on ${dl.street.name}` : sim.now >= dl.departs ? `out with the carrier to ${dl.street.name}` : 'printed; the carrier sets off soon') : model.letter.length ? `${model.letter.length} cards${model.keypunch.idle ? '' : ' (being punched)'}` : '—');
        tableLabel.set(model.onTable ? `wiring table: ${model.onTable.name} (drag hub to hub)` : 'wiring table: no board (O takes the 402’s out)');
        bSort.disabled = model.busy || p !== 'tray';
        bGather.disabled = model.busy || p !== 'pockets';
        bRun.disabled = model.busy || p !== 'tray' || !m.board.panel;
        bOut.disabled = m.running || !m.board.panel;
        bIn.disabled = m.running || !model.onTable;
      }
    },
    dispose() {
      for (const o of offs) o();
      slot.dispose();
      board.dispose();
      hopperDeck.dispose();
      stackerView.dispose();
      trayView.dispose();
      sorterHopperView.dispose();
      secondCard.dispose();
      thirdCard.dispose();
      operator.dispose();
      keypuncher.dispose();
      knobLabel.dispose();
      tableLabel.dispose();
      for (const rb of rackBoards) rb.label.dispose();
      barGeo.dispose();
    },
  };
}
