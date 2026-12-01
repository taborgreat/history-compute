/**
 * C3's bench: the machine room of the Census Office, Washington, 1890.
 *
 *   centre   the tabulator: an oak desk with the press (the pin box over the hard-rubber
 *            bed of mercury cups), the card stack and the pile, and behind it the cabinet
 *            of 40 dial counters; the bell on top; the battery under the desk
 *   right    the sorting box: 24 compartments whose lids fly open
 *   left     the punch clerk at the pantograph punch, its keyboard and the card in the die
 *   front    (v3) the 1906 wiring panel, lifted out to wire
 *
 * The tabulator is a scale model (0.45) with its clerk to the same scale; the
 * cards, the punch and the wiring panel are shown full size. Everything is
 * posed from the model at sim.now.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { buildBatteryView } from '../../parts/battery';
import { defineMaterial, FLOW, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { buildPlugboardView } from '../../parts/plugboard/view';
import { CardDeck } from '../../parts/punched-card';
import { buildPunchView, CardView, DeckView, positionOnCard } from '../../parts/punched-card/view';
import { h } from '../../ui/dom';
import { answerAt, CENSUS_CARD, CITIES, posKey, QUESTIONS } from './card';
import { COMPARTMENTS, COUNTERS, HOLLERITH_PANEL } from './machine';
import type { C3Model } from './model';
import './c3.css';

defineMaterial('c3-oak', { color: 0x8a5d34, metalness: 0, roughness: 0.62 });
defineMaterial('c3-oak-dark', { color: 0x5e3d22, metalness: 0, roughness: 0.6 });
defineMaterial('c3-rubber', { color: 0x1c1b1a, metalness: 0.05, roughness: 0.55 });
defineMaterial('c3-nickel', { color: 0xc9ccd0, metalness: 0.9, roughness: 0.25 });
defineMaterial('c3-dial-hand', { color: 0x141414, metalness: 0.4, roughness: 0.4 });

type V3 = [number, number, number];
/** The tabulator's scale. */
const T = 0.45;
const AT_TAB: V3 = [0.02, 0, -0.22];
const AT_BOX: V3 = [0.56, 0, -0.16];
const AT_PUNCH: V3 = [-0.74, 0, -0.12];
const AT_PANEL: V3 = [0.33, 0.0, 0.25];
/** The press bed's centre on the desk (in the tabulator's real-size frame). */
const BED: V3 = [0, 0.82, 0.12];
const DIAL_R = 0.05;
const dialX = (i: number) => -0.5625 + (i % 10) * 0.125;
const dialY = (i: number) => 1.62 - Math.floor(i / 10) * 0.22;
const CAB_Z = -0.21;

export function buildC3View(ctx: ViewContext, model: C3Model): StationView {
  const { stage, hud, people, sim, audio, clock } = ctx;
  const tab = model.tab;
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
  // the tabulator desk (built at full size, scaled to T)
  // ======================================================================================
  const tg = new THREE.Group();
  tg.name = 'tabulator';
  tg.position.set(...AT_TAB);
  tg.scale.setScalar(T);
  stage.root.add(tg);
  box(1.32, 0.04, 0.66, 'c3-oak', [0, 0.76, 0], tg);
  for (const x of [-0.5, 0.5]) box(0.3, 0.74, 0.6, 'c3-oak-dark', [x, 0.37, 0], tg);
  // the counter cabinet behind
  const cab = new THREE.Group();
  cab.name = 'counters';
  tg.add(cab);
  box(1.32, 0.98, 0.12, 'c3-oak-dark', [0, 1.27, -0.27], cab);
  const face = stage.surface({ width: 1.3, height: 0.96, pxPerMetre: 1000, name: 'the counter faces' });
  face.mesh.position.set(0, 1.27, CAB_Z + 0.0005);
  cab.add(face.mesh);
  // the hands: units (long) and hundreds (short) on every dial
  const handGeoU = new THREE.BoxGeometry(0.004, DIAL_R * 0.86, 0.002).translate(0, DIAL_R * 0.36, 0);
  const handGeoH = new THREE.BoxGeometry(0.007, DIAL_R * 0.52, 0.002).translate(0, DIAL_R * 0.2, 0);
  const handMat = mat('c3-dial-hand');
  const lit = new THREE.MeshBasicMaterial({ color: FLOW.mark, toneMapped: false });
  const hands: { u: THREE.Mesh; h: THREE.Mesh; boss: THREE.Mesh }[] = [];
  for (let i = 0; i < COUNTERS; i++) {
    const u = new THREE.Mesh(handGeoU, handMat);
    const hh = new THREE.Mesh(handGeoH, handMat);
    const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.006, 10).rotateX(Math.PI / 2), mat('c3-nickel'));
    for (const m of [u, hh, boss]) m.position.set(dialX(i), dialY(i), CAB_Z + 0.004);
    hh.position.z += 0.001;
    u.position.z += 0.003;
    cab.add(u, hh, boss);
    hands.push({ u, h: hh, boss });
  }
  stage.tagPart(cab, 'dial-counter', () => Object.fromEntries(tab.counters.filter((c) => c.label).slice(0, 14).map((c) => [`${c.index + 1}. ${c.label}`, c.count])), {
    name: 'Dial counters (40)',
    rule: 'Each counter is an electromagnet and a dial of 100 divisions. Each time a circuit is closed through its magnet, the armature is pulled and moves the long hand on one division; each time the long hand goes round, the short hand moves one. So it counts to 9,999. The clerk reads the dials, writes the totals down and turns the hands back to zero.',
  });
  // the bell on top
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat('c3-nickel'));
  bell.position.set(0.58, 1.76, -0.27);
  bell.name = 'bell';
  tg.add(bell);
  stage.tagPart(bell, 'bell', () => ({ 'times it rang': tab.bells }), { name: 'Bell', rule: 'Rings each time the handle reaches the bottom of its stroke and the card has been read, so the clerk knows the press has done its work without looking up.' });
  // the press: a hard-rubber bed with a mercury cup under every place, and the pin box over it
  const press = new THREE.Group();
  press.name = 'press';
  press.position.set(...BED);
  tg.add(press);
  const [cardL, cardW] = [CENSUS_CARD.lengthMm / 1000, CENSUS_CARD.widthMm / 1000];
  box(cardL + 0.05, 0.04, cardW + 0.05, 'c3-rubber', [0, -0.02, 0], press, 'bed');
  const cupGeo = new THREE.CylinderGeometry(0.0024, 0.0024, 0.002, 10);
  const cupMat = mat('mercury');
  const cupLit = new THREE.MeshBasicMaterial({ color: FLOW.current, toneMapped: false });
  const cups = new THREE.InstancedMesh(cupGeo, cupMat, CENSUS_CARD.rows * CENSUS_CARD.cols);
  const litCups = new THREE.InstancedMesh(cupGeo, cupLit, CENSUS_CARD.rows * CENSUS_CARD.cols);
  litCups.count = 0;
  litCups.frustumCulled = false;
  const cupAt = new Map<string, THREE.Vector3>();
  {
    const m4 = new THREE.Matrix4();
    let k = 0;
    for (let r = 0; r < CENSUS_CARD.rows; r++)
      for (let c = 0; c < CENSUS_CARD.cols; c++) {
        const p = positionOnCard(CENSUS_CARD, r, c);
        const v = new THREE.Vector3(p.x, 0.0005, -p.y);
        cupAt.set(posKey([r, c]), v);
        m4.makeTranslation(v.x, v.y, v.z);
        cups.setMatrixAt(k++, m4);
      }
  }
  press.add(cups, litCups);
  stage.tagPart(cups, 'mercury-cups', () => ({ 'circuits closed now': tab.pressed ? litCups.count : 0 }), {
    name: 'Mercury cups',
    rule: 'Under every place on the card, a small cup partly filled with mercury, sunk in the hard-rubber bed and wired to the switchboard. Where the card has a hole, the pin above goes through and dips into the mercury: the circuit from the battery through the pin, the mercury and the wire to its counter is closed. Where there is card, the pin is pushed back into the pin box and nothing flows.',
  });
  const cardView = new CardView(null, { format: CENSUS_CARD, name: 'the card in the press' });
  cardView.object.rotation.x = -Math.PI / 2;
  cardView.object.position.y = 0.0012;
  press.add(cardView.object);
  // the pin box, hinged at the back of the bed
  const hinge = new THREE.Group();
  hinge.position.set(0, 0.012, -cardW / 2 - 0.03);
  press.add(hinge);
  const pinBox = new THREE.Group();
  pinBox.name = 'pin box';
  hinge.add(pinBox);
  const lid = box(cardL + 0.04, 0.035, cardW + 0.04, 'brass-dark', [0, 0.026, cardW / 2 + 0.03], pinBox);
  lid.userData.casing = true;
  const pinGeo = new THREE.CylinderGeometry(0.0011, 0.0011, 0.014, 6);
  const pins = new THREE.InstancedMesh(pinGeo, mat('steel'), CENSUS_CARD.rows * CENSUS_CARD.cols);
  pins.frustumCulled = false;
  pinBox.add(pins);
  // the handle, out to the clerk's right
  const handle = new THREE.Group();
  handle.name = 'handle';
  pinBox.add(handle);
  const lever = box(0.18, 0.012, 0.012, 'iron-dark', [cardL / 2 + 0.1, 0.03, cardW / 2 + 0.05], handle);
  void lever;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 8), mat('bakelite'));
  knob.position.set(cardL / 2 + 0.19, 0.03, cardW / 2 + 0.05);
  handle.add(knob);
  stage.tagPart(press, 'card-reader', () => ({ 'card in the press': tab.card?.label || (tab.card ? `#${tab.card.id}` : '—'), pins: tab.pressed ? 'down in the mercury' : 'up', 'cards pressed': model.pressed }));
  stage.interact(handle, { cursor: 'pointer', onClick: () => model.one() });
  stage.interact(press, { cursor: 'pointer', onClick: () => model.one() });
  // the stack and the pile
  const stackDeck = new CardDeck();
  const stackView = new DeckView(stackDeck, CENSUS_CARD, { name: 'stack', maxHeight: 0.12 });
  stackView.object.position.set(-0.36, 0.78, 0.12);
  tg.add(stackView.object);
  stage.interact(stackView.object, { cursor: 'pointer', onClick: () => (model.running ? model.stop() : model.run()) });
  stage.tagPart(stackView.object, 'punched-card', () => ({ 'cards waiting': model.stack.length, job: model.job }));
  const pileDeck = new CardDeck();
  const pileView = new DeckView(pileDeck, CENSUS_CARD, { name: 'pile', topIndex: () => pileDeck.length - 1, maxHeight: 0.12 });
  pileView.object.position.set(0.36, 0.78, 0.14);
  tg.add(pileView.object);
  // the automatic feed (v2, v3): a hopper over the press, the stacker in front
  const feed = new THREE.Group();
  feed.name = 'feed';
  tg.add(feed);
  box(0.26, 0.2, 0.16, 'iron', [0, 1.02, 0.05], feed);
  box(0.06, 0.12, 0.06, 'iron-dark', [0.17, 0.92, 0.05], feed);
  feed.visible = model.version !== 'v1';
  // the battery under the desk
  const battery = tab.battery ? buildBatteryView(stage, tab.battery, { name: 'battery', maxWidth: 0.6, maxDepth: 0.3, title: 'the battery' }) : null;
  if (battery) {
    battery.object.position.set(0.0, 0.0, 0.05);
    battery.object.scale.setScalar(1 / T);
    tg.add(battery.object);
  }
  // the relays of the combinations, on a shelf under the desk (Inside)
  const relayShelf = new THREE.Group();
  relayShelf.name = 'relays';
  tg.add(relayShelf);
  box(0.62, 0.02, 0.2, 'c3-oak-dark', [0, 0.36, 0.05], relayShelf);
  const relayMeshes: { arm: THREE.Mesh; relay: (typeof tab.relays)[number] }[] = [];
  const buildRelays = () => {
    for (const c of [...relayShelf.children].slice(1)) relayShelf.remove(c);
    relayMeshes.length = 0;
    tab.relays.slice(0, 24).forEach((r, i) => {
      const x = -0.28 + (i % 12) * 0.05;
      const z = 0.0 + Math.floor(i / 12) * 0.09;
      const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.04, 12), mat('copper-coil'));
      coil.position.set(x, 0.39, z);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 0.006), mat('iron'));
      arm.position.set(x, 0.414, z);
      relayShelf.add(coil, arm);
      relayMeshes.push({ arm, relay: r });
    });
  };
  buildRelays();
  stage.tagPart(relayShelf, 'relay', () => ({ relays: tab.relays.length, 'pulled now': tab.relays.filter((r) => r.operated.value).length }));

  // ======================================================================================
  // the sorting box
  // ======================================================================================
  const bg = new THREE.Group();
  bg.name = 'sorting-box';
  bg.position.set(...AT_BOX);
  bg.scale.setScalar(T);
  stage.root.add(bg);
  const shell = new THREE.Group();
  shell.userData.casing = true;
  bg.add(shell);
  box(0.8, 0.78, 0.5, 'c3-oak', [0, 0.39, 0], shell);
  const COLS = 8;
  const cw = 0.092;
  const cd = 0.15;
  const lids: { pivot: THREE.Group; stack: THREE.Mesh; tex: THREE.CanvasTexture; canvas: HTMLCanvasElement; key: string }[] = [];
  for (let k = 0; k < COMPARTMENTS; k++) {
    const cx = -((COLS - 1) / 2) * cw + (k % COLS) * cw;
    const zBack = -0.225 + Math.floor(k / COLS) * cd;
    const pivot = new THREE.Group();
    pivot.position.set(cx, 0.79, zBack);
    bg.add(pivot);
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 150;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(cw - 0.006, 0.012, cd - 0.006), [mat('c3-oak-dark'), mat('c3-oak-dark'), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }), mat('c3-oak-dark'), mat('c3-oak-dark'), mat('c3-oak-dark')]);
    lidMesh.position.set(0, 0.006, cd / 2);
    lidMesh.castShadow = true;
    pivot.add(lidMesh);
    const stack = box(cw - 0.02, 1, cd - 0.03, 'card-stack', [cx, 0.62, zBack + cd / 2], bg);
    stack.visible = false;
    lids.push({ pivot, stack, tex, canvas, key: '' });
  }
  stage.tagPart(bg, 'sorting-box', () => Object.fromEntries(tab.lids.filter((l) => l.label || l.cards.length).map((l) => [`${l.index + 1}. ${l.label || '(no wire)'}`, `${l.cards.length} cards${l.isOpen ? ', lid open' : ''}`])), {
    name: 'Sorting box',
    rule: 'Twenty-four compartments, each closed by a lid held shut by a latch. Each latch has an electromagnet wired to the cup for an answer, the same way as a counter; when a card closes that circuit, the latch lets go and a spring throws the lid open. The clerk drops the card into the open compartment and shuts the lid with the same movement. The machine chose the compartment; a hand put the card in.',
  });
  stage.interact(bg, { cursor: 'pointer', onClick: () => model.one() });

  // ======================================================================================
  // the pantograph punch
  // ======================================================================================
  const pg = new THREE.Group();
  pg.name = 'card-punch';
  pg.position.set(...AT_PUNCH);
  stage.root.add(pg);
  // a low table at the model's scale
  const ptab = new THREE.Group();
  ptab.scale.setScalar(T);
  pg.add(ptab);
  box(0.9, 0.035, 0.62, 'c3-oak', [0, 0.72, 0], ptab);
  for (const x of [-0.41, 0.41]) for (const z of [-0.27, 0.27]) box(0.035, 0.7, 0.035, 'c3-oak-dark', [x, 0.35, z], ptab);
  const topY = 0.74 * T;
  // the punch (the punched-card part) and the keyboard: the template, twice the card's size
  const pv = buildPunchView(stage, model.punch, CENSUS_CARD, { name: 'pantograph punch' });
  pv.object.position.set(0.1, topY, 0.02);
  pv.object.scale.setScalar(0.7);
  pg.add(pv.object);
  const kb = stage.surface({ width: cardL * 1.2, height: cardW * 1.2, pxPerMetre: 4000, name: 'the punch keyboard' });
  kb.mesh.rotation.x = -Math.PI / 2;
  kb.mesh.position.set(-0.07, topY + 0.004, 0.06);
  pg.add(kb.mesh);
  box(cardL * 1.2 + 0.012, 0.004, cardW * 1.2 + 0.012, 'c3-oak-dark', [-0.07, topY + 0.002, 0.06], pg);
  const stylus = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0008, 0.04, 8), mat('steel'));
  pg.add(stylus);
  const armA = new THREE.Mesh(new THREE.BoxGeometry(1, 0.003, 0.004), mat('brass'));
  pg.add(armA);
  stage.tagPart(kb.mesh, 'pantograph', () => ({ 'cards punched': model.punch.cards, 'holes': model.punch.holes }), {
    name: 'Pantograph punch keyboard',
    rule: 'A template with a labelled hole for every answer, larger than the card. The clerk moves a stylus over the template and presses it into the hole for the answer; a pantograph linkage carries the movement, smaller, to a punch over the card, which cuts the hole in its place. About 500 cards a day for a census clerk.',
  });
  const drawKeyboard = () => {
    const { ctx: c, canvas } = kb;
    c.fillStyle = '#e9dfc4';
    c.fillRect(0, 0, canvas.width, canvas.height);
    const sx = canvas.width / CENSUS_CARD.lengthMm;
    const sy = canvas.height / CENSUS_CARD.widthMm;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let r = 0; r < CENSUS_CARD.rows; r++)
      for (let col = 0; col < CENSUS_CARD.cols; col++) {
        const p = CENSUS_CARD.holeAt(r, col);
        const a = answerAt(model.job, [r, col]);
        c.beginPath();
        c.arc(p.x * sx, p.y * sy, 2.0 * sx, 0, Math.PI * 2);
        c.fillStyle = a ? '#3b2f22' : 'rgba(60,45,30,0.25)';
        c.fill();
        if (a) {
          c.fillStyle = '#efe6cf';
          c.font = `600 ${Math.round(1.6 * sx)}px Arial, sans-serif`;
          c.fillText(a.a.code.slice(0, 3), p.x * sx, p.y * sy);
        }
      }
    kb.update();
  };
  drawKeyboard();
  let kbJob = model.job;

  // ======================================================================================
  // the 1906 wiring panel (v3)
  // ======================================================================================
  const panelView =
    model.version === 'v3'
      ? buildPlugboardView(stage, HOLLERITH_PANEL, {
          name: 'wiring-panel',
          pitch: 0.0085,
          panel: () => tab.board.panel,
          editable: () => !model.running && model.phase === 'idle',
          live: () => (tab.pressed ? tab.board.last : null),
          describe: (hb) => {
            const m = /^hole\.(\d+)$/.exec(hb.id);
            if (!m) return hb.group.hint ?? null;
            const i = Number(m[1]) - 1;
            const a = answerAt('census', [Math.floor(i / 24), i % 24]) ?? answerAt('telegrams', [Math.floor(i / 24), i % 24]);
            return a ? `${a.q.label}: ${a.a.label}` : 'not used on this card';
          },
          onWire: (added) => audio.play(added ? 'click' : 'clack', { volume: 0.35 }),
        })
      : null;
  if (panelView) {
    panelView.object.position.set(...AT_PANEL);
    stage.root.add(panelView.object);
    stage.tagPart(panelView.object, 'plugboard', () => ({ board: tab.board.panel?.name ?? 'none', wires: tab.board.panel?.wires.length ?? 0 }));
  }

  // ======================================================================================
  // people
  // ======================================================================================
  const FIG = 5.7 * T;
  const clerk = people.figure({ name: 'the tabulating clerk', role: 'seated clerk', position: [AT_TAB[0] + 0.03, 0, AT_TAB[2] + 0.32], scale: FIG }) as PersonFigureExt;
  clerk.setSeated(true, 'chair');
  clerk.face(Math.PI, 0);
  const knobWorld = new THREE.Vector3();
  clerk.reach(() => (model.feed === 'hand' && model.phase !== 'idle' ? knob.getWorldPosition(knobWorld) : null), 'right');
  const puncher = people.figure({ name: 'the punch clerk', role: 'seated clerk', position: [AT_PUNCH[0] - 0.02, 0, AT_PUNCH[2] + 0.25], scale: FIG }) as PersonFigureExt;
  puncher.setSeated(true, 'chair');
  puncher.face(Math.PI, 0);
  const stylusWorld = new THREE.Vector3();
  puncher.reach(() => (!model.punch.idle ? stylus.getWorldPosition(stylusWorld) : null), 'right');
  let clerkDoing = '';
  let punchDoing = '';
  const journeys = new Set<number>();

  // ======================================================================================
  // the HUD, keys, views, labels
  // ======================================================================================
  const hudPanel = hud.panel({ title: 'Hollerith’s tabulator', corner: 'br', className: 'c3-hud' });
  const setJob = hud.readout(hudPanel, 'Job', '');
  const setSort = hud.readout(hudPanel, 'The box sorts by', '');
  const setStack = hud.readout(hudPanel, 'Cards', '');
  const setTrain = hud.readout(hudPanel, 'Mail trains', '');
  const row = (...els: HTMLElement[]) => hudPanel.append(h('div', { class: 'c3-row' }, ...els));
  const btn = (label: string, fn: () => void, title: string, primary = false) => h('button', { class: 'btn small' + (primary ? ' primary' : ''), title, onclick: fn }, label) as HTMLButtonElement;
  const bRun = btn('Run the stack', () => (model.running ? model.stop() : model.run()), 'Work through every card on the stack (R)', true);
  const bOne = btn('One card', () => model.one(), 'Set one card in the press, pull the handle, drop it in its compartment (space)');
  const bFeed = btn('Feed by hand', () => model.setFeed(model.feed === 'hand' ? 'auto' : 'hand'), 'The automatic feed, or a clerk at the press (needed for the sorting box)');
  row(bRun, bOne, ...(model.version === 'v1' ? [] : [bFeed]));
  hudPanel.append(h('div', { class: 'c3-hint' }, 'Space: one card. R: run the stack. The Code lens sets what each counter counts and what the box sorts by.'));
  stage.keys.on(' ', { down: (e) => !e.repeat && model.one() });
  stage.keys.on('r', { down: () => (model.running ? model.stop() : model.run()) });

  const W = (x: number, y: number, z: number): V3 => [AT_TAB[0] + x, y, AT_TAB[2] + z];
  stage.addView('The machine room', { position: [0.66, 1.2, 1.32], target: [-0.05, 0.2, -0.1] });
  stage.addView('The press', { position: W(0.03, 0.74, 0.2), target: W(0.0, BED[1] * T, BED[2] * T - 0.01) });
  stage.addView('The counters', { position: W(0.0, 0.98, 0.66), target: W(0.0, 1.25 * T, -0.27 * T) });
  stage.addView('The sorting box', { position: [AT_BOX[0] + 0.05, 0.75, AT_BOX[2] + 0.5], target: [AT_BOX[0], 0.33, AT_BOX[2]] });
  stage.addView('The pantograph punch', { position: [AT_PUNCH[0] + 0.05, 0.62, AT_PUNCH[2] + 0.38], target: [AT_PUNCH[0], 0.33, AT_PUNCH[2] + 0.04] });
  if (panelView) stage.addView('The wiring panel (1906)', { position: [AT_PANEL[0], 0.5, AT_PANEL[2] + 0.22], target: [AT_PANEL[0], 0, AT_PANEL[2]] });
  stage.setView('The machine room', false);

  const lab = (obj: THREE.Object3D, text: string, offset: V3) => stage.label(obj, text, { inside: true, offset });
  lab(tg, 'pin box', [0, 1.05, 0.3]);
  lab(tg, 'mercury cups', [-0.2, 0.86, 0.3]);
  lab(tg, '40 dial counters', [0, 1.84, -0.27]);
  lab(tg, 'relays for combinations', [0.2, 0.47, 0.2]);
  lab(bg, 'lid magnets', [0, 0.95, 0.2]);

  stage.onMode((md) => {
    inside = md === 'inside';
    battery?.setInside(inside);
    panelView?.setInside(inside);
    litCups.visible = inside;
  });

  // ======================================================================================
  // the counter faces
  // ======================================================================================
  let faceKey = '';
  const drawFaces = () => {
    const key = tab.counters.map((c) => c.label).join('|');
    if (key === faceKey) return;
    faceKey = key;
    const { ctx: c, canvas } = face;
    const ppm = canvas.width / 1.3;
    c.fillStyle = '#3a2716';
    c.fillRect(0, 0, canvas.width, canvas.height);
    const X = (x: number) => (x + 0.65) * ppm;
    const Y = (y: number) => (1.27 + 0.48 - y) * ppm;
    for (let i = 0; i < COUNTERS; i++) {
      const cx = X(dialX(i));
      const cy = Y(dialY(i));
      const r = DIAL_R * ppm;
      c.beginPath();
      c.arc(cx, cy, r * 1.12, 0, Math.PI * 2);
      c.fillStyle = '#b08b4f';
      c.fill();
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.fillStyle = '#f4eedf';
      c.fill();
      c.strokeStyle = '#1b1b1b';
      for (let t = 0; t < 100; t++) {
        const a = (t / 100) * Math.PI * 2;
        const l = t % 10 === 0 ? 0.16 : t % 5 === 0 ? 0.1 : 0.06;
        c.lineWidth = t % 10 === 0 ? 1.6 : 0.8;
        c.beginPath();
        c.moveTo(cx + Math.sin(a) * r * 0.96, cy - Math.cos(a) * r * 0.96);
        c.lineTo(cx + Math.sin(a) * r * (0.96 - l), cy - Math.cos(a) * r * (0.96 - l));
        c.stroke();
      }
      c.fillStyle = '#1b1b1b';
      c.font = `${Math.round(r * 0.2)}px Georgia, serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      for (let t = 0; t < 10; t++) {
        const a = (t / 10) * Math.PI * 2;
        c.fillText(String(t * 10), cx + Math.sin(a) * r * 0.66, cy - Math.cos(a) * r * 0.66);
      }
      // the label plate under the dial
      c.fillStyle = '#d9c9a0';
      c.fillRect(cx - r * 1.15, cy + r * 1.22, r * 2.3, r * 0.5);
      c.fillStyle = '#2a1d10';
      c.font = `600 ${Math.round(r * 0.24)}px Georgia, serif`;
      const label = tab.counters[i].label || '—';
      c.fillText(`${i + 1}. ${label}`.slice(0, 26), cx, cy + r * 1.47, r * 2.25);
    }
    face.update();
  };

  // ======================================================================================
  // every frame
  // ======================================================================================
  const m4 = new THREE.Matrix4();
  const tmp = new THREE.Vector3();
  const lidKey = (k: number) => `${tab.lids[k].label}:${tab.lids[k].cards.length}`;
  let bells = tab.bells;
  let steps = 0;
  let hudAt = 0;
  let relayCount = tab.relays.length;
  const stepsNow = () => tab.counters.reduce((s, c) => s + c.steps, 0);
  return {
    frame(dt) {
      const quiet = clock.speed > 3;
      drawFaces();
      if (model.job !== kbJob) {
        kbJob = model.job;
        drawKeyboard();
      }
      if (tab.relays.length !== relayCount) {
        relayCount = tab.relays.length;
        buildRelays();
      }
      // the hands
      tab.counters.forEach((c, i) => {
        hands[i].u.rotation.z = -((c.units.at() % 100) / 100) * Math.PI * 2;
        hands[i].h.rotation.z = -((c.hundreds.at() % 100) / 100) * Math.PI * 2;
        const hot = inside && tab.pressed && tab.steppedNow.includes(i);
        hands[i].boss.material = hot ? lit : mat('c3-nickel');
      });
      // the press: the pin box comes down; pins over holes go through into the mercury
      const down = tab.pins.at();
      hinge.rotation.x = -0.75 * (1 - down);
      cardView.setCard(tab.card);
      cardView.update();
      let k = 0;
      let litN = 0;
      const card = tab.card;
      for (let r = 0; r < CENSUS_CARD.rows; r++)
        for (let col = 0; col < CENSUS_CARD.cols; col++) {
          const v = cupAt.get(posKey([r, col]))!;
          const hole = !card || card.has(r, col);
          const through = hole && down > 0.9;
          // in the pin box's frame: the box's underside is at y = 0.0085 when shut
          m4.makeTranslation(v.x, (through ? 0.004 : 0.0155) - 0.0, v.z + CENSUS_CARD.widthMm / 2000 + 0.03);
          pins.setMatrixAt(k++, m4);
          if (inside && through && tab.pressed) {
            tmp.copy(v);
            m4.makeTranslation(tmp.x, tmp.y + 0.0012, tmp.z);
            litCups.setMatrixAt(litN++, m4);
          }
        }
      pins.instanceMatrix.needsUpdate = true;
      litCups.count = litN;
      litCups.instanceMatrix.needsUpdate = true;
      // the stack and the pile
      if (stackDeck.length !== model.stack.length || stackDeck.cards[0] !== model.stack[0]) {
        stackDeck.cards.length = 0;
        stackDeck.cards.push(...model.stack);
        stackDeck.touch();
      }
      stackView.update();
      if (pileDeck.length !== model.done.length) {
        pileDeck.cards.length = 0;
        pileDeck.cards.push(...model.done);
        pileDeck.touch();
      }
      pileView.update();
      if (model.feed === 'auto') {
        stackView.object.position.set(0, 1.13, 0.05);
        pileView.object.position.set(0, 0.78, 0.33);
      } else {
        stackView.object.position.set(-0.36, 0.78, 0.12);
        pileView.object.position.set(0.36, 0.78, 0.14);
      }
      // the lids
      tab.lids.forEach((l, i) => {
        const L = lids[i];
        L.pivot.rotation.x = -1.95 * l.open.at();
        const n = l.cards.length;
        L.stack.visible = n > 0;
        const hgt = Math.max(0.002, n * 0.0006);
        L.stack.scale.y = hgt;
        L.stack.position.y = 0.5 + hgt / 2;
        const key = lidKey(i);
        if (key !== L.key) {
          L.key = key;
          const c = L.canvas.getContext('2d')!;
          c.fillStyle = '#6a4626';
          c.fillRect(0, 0, L.canvas.width, L.canvas.height);
          c.fillStyle = '#f0e2c0';
          c.textAlign = 'center';
          c.font = '600 34px Georgia, serif';
          c.fillText(String(i + 1), 48, 44);
          c.font = '15px Georgia, serif';
          const words = (l.label || '').split(' ');
          words.slice(0, 3).forEach((w, j) => c.fillText(w.slice(0, 10), 48, 78 + j * 18));
          if (n) {
            c.font = '600 16px Georgia, serif';
            c.fillText(`${n}`, 48, 140);
          }
          L.tex.needsUpdate = true;
        }
      });
      // relays (Inside)
      for (const r of relayMeshes) r.arm.rotation.z = r.relay.armature.at() * 0.25;
      relayShelf.visible = inside && model.version !== 'v3';
      // the feed
      feed.visible = model.feed === 'auto';
      // the pantograph: stylus over the template follows the punch's aim
      const ar = model.punch.aimRow.at();
      const ac = model.punch.aimCol.at();
      const pc = positionOnCard(CENSUS_CARD, ar, ac);
      const sx = -0.07 + pc.x * 1.2;
      const sz = 0.06 - pc.y * 1.2;
      const press = model.punch.head.at();
      stylus.position.set(sx, topY + 0.026 - 0.016 * press, sz);
      const px = pv.object.position.x + pc.x * 0.7;
      const pz = pv.object.position.z - pc.y * 0.7;
      const ax = new THREE.Vector3(sx, topY + 0.045, sz);
      const bx = new THREE.Vector3(px, topY + 0.06, pz);
      armA.position.copy(ax).lerp(bx, 0.5);
      armA.scale.x = ax.distanceTo(bx);
      armA.rotation.y = -Math.atan2(bx.z - ax.z, bx.x - ax.x);
      pv.update();
      battery?.update();
      battery?.step(Math.min(dt, 0.05));
      panelView?.update(dt);
      // people
      const working = model.phase !== 'idle';
      const want = working ? (model.feed === 'hand' ? 'press' : 'look') : 'idle';
      if (want !== clerkDoing) {
        clerkDoing = want;
        if (want === 'press') clerk.do('press', { drive: () => tab.pins.at() });
        else clerk.do(want as 'look' | 'idle');
      }
      const pw = model.punch.idle ? 'idle' : 'press';
      if (pw !== punchDoing) {
        punchDoing = pw;
        if (pw === 'press') puncher.do('press', { drive: () => model.punch.head.at() });
        else puncher.do('idle');
      }
      for (const d of model.departures) {
        if (journeys.has(d.at) || !d.cards.some((c) => model.records.get(c.id)?.telegram?.mine)) continue;
        journeys.add(d.at);
        people.journey({ from: 'Washington', to: d.city.name, km: d.city.km, by: 'train', departsAt: d.at, arrivesAt: d.arrives, position: [-0.9, 0, 0.42] });
      }
      // sounds
      if (!quiet) {
        if (tab.bells > bells) audio.play('bell', { volume: 0.18 });
        const s = stepsNow();
        if (s > steps) audio.play('tick', { volume: 0.1 });
        steps = s;
      } else steps = stepsNow();
      bells = tab.bells;
      // the HUD
      const now = performance.now();
      if (now - hudAt > 150) {
        hudAt = now;
        setJob(model.job === 'census' ? `the census (${model.people.length} people)` : 'telegram cards');
        const q = model.sortBy ? QUESTIONS[model.job].find((x) => x.id === model.sortBy) : null;
        setSort(q ? `${q.label}${model.feed === 'auto' ? ' (hand feeding only)' : ''}` : '— (no lids wired)');
        setStack(`${model.stack.length} waiting · ${model.pressed} pressed · ${tab.lids.reduce((s, l) => s + l.cards.length, 0)} in the box`);
        const tod = sim.timeOfDay() ?? 0;
        const next = CITIES.map((c) => c.train).filter((t) => t > tod).sort((a, b) => a - b)[0];
        setTrain(model.job === 'telegrams' ? (next !== undefined ? `next at ${Math.floor(next) > 12 ? Math.floor(next) - 12 : Math.floor(next)}:${String(Math.round((next % 1) * 60)).padStart(2, '0')}` : 'gone for today') + (model.departures.length ? ` · ${model.departures.length} gone` : '') : '—');
        bRun.textContent = model.running ? 'Stop' : 'Run the stack';
        bOne.disabled = model.running || model.phase !== 'idle' || !model.stack.length;
        bFeed.textContent = model.feed === 'hand' ? 'Use the automatic feed' : 'Feed by hand';
      }
    },
    dispose() {
      for (const o of offs) o();
      cardView.dispose();
      stackView.dispose();
      pileView.dispose();
      pv.dispose();
      battery?.dispose();
      panelView?.dispose();
      clerk.dispose();
      puncher.dispose();
      for (const L of lids) L.tex.dispose();
      lit.dispose();
      cupLit.dispose();
      handGeoU.dispose();
      handGeoH.dispose();
      pinGeo.dispose();
      cupGeo.dispose();
    },
  };
}
