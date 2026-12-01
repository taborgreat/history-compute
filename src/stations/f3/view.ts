/**
 * F3 on the bench: a computing centre of about 1960 as a scale model (about
 * 1:6, so the people figurines stand at its scale), left to right:
 *
 *   front left   the keypunch (IBM 026) where you sit, the card in it drawn full
 *                size beside it, and your desk with your deck
 *   middle       the window and its in-tray
 *   back         the 704: its card reader (the punched-card part's), the CPU
 *                frame, the operator's console (lamps driven by the real AC,
 *                MQ and index registers), core storage and tape drives
 *   right        the 1401 with its 1403 (the line-printer part, born here),
 *                and the pigeonholes; a clock on the back wall
 *
 * People: you, the 704 operator, the 1401 clerk, walking where the model says.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { sec } from '../../core/time';
import { defineMaterial, FLOW, glowMaterial, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { CardView, DeckView, buildReaderView } from '../../parts/punched-card/view';
import { IBM_80, PunchedCard, CardDeck } from '../../parts/punched-card';
import { buildLinePrinterView } from '../../parts/line-printer/view';
import { buildKeyboardView, InputClock } from '../../parts/keyboard/view';
import '../../parts/keyboard/keypunch-view';
import { decrOf, octal12 } from '../../systems/cpu/machines/ibm704';
import type { Place } from './center';
import { clock, fmtH, YOU, type F3Model, type YouAt } from './model';
import './f3.css';

defineMaterial('f3-ibm-grey', { color: 0xb8bec2, metalness: 0.15, roughness: 0.5 });
defineMaterial('f3-ibm-blue', { color: 0x4d6577, metalness: 0.2, roughness: 0.45 });
defineMaterial('f3-ibm-dark', { color: 0x2c3136, metalness: 0.3, roughness: 0.5 });
defineMaterial('f3-ibm-cream', { color: 0xdcd6c6, metalness: 0.05, roughness: 0.55 });
defineMaterial('f3-floor', { color: 0x8f8a80, metalness: 0, roughness: 0.9 });
defineMaterial('f3-wall', { color: 0xc9c3b4, metalness: 0, roughness: 0.95 });
defineMaterial('f3-wood', { color: 0x8a6440, metalness: 0, roughness: 0.7 });

const S = 1 / 6; // the room's scale

/** Where the people stand at each place (x, z on the table). */
const SPOT: Record<Place | YouAt, [number, number]> = {
  window: [-0.16, 0.0],
  reader: [-0.22, -0.2],
  console: [0.1, -0.1],
  tapes: [0.45, -0.22],
  '1401': [0.62, -0.05],
  pigeonholes: [0.8, 0.28],
  desk: [-0.5, 0.42],
  keypunch: [-0.78, 0.42],
};

function box(w: number, h: number, d: number, m: string, x = 0, y = 0, z = 0): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(m));
  b.position.set(x, y + h / 2, z);
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
}

export function buildF3View(ctx: ViewContext, model: F3Model): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const { center } = model;
  const root = new THREE.Group();
  root.name = 'f3';
  stage.root.add(root);

  // ---- the room: a floor and the back wall with the clock ------------------------------------------------
  const floor = box(2.5, 0.004, 1.3, 'f3-floor', 0, 0, -0.02);
  floor.receiveShadow = true;
  floor.castShadow = false;
  root.add(floor);
  const wall = box(2.5, 0.42, 0.02, 'f3-wall', 0, 0, -0.66);
  root.add(wall);
  const clockFace = stage.surface({ width: 0.1, height: 0.1, pxPerMetre: 2400, name: 'f3-clock' });
  clockFace.mesh.position.set(-0.55, 0.3, -0.645);
  root.add(clockFace.mesh);
  stage.label(clockFace.mesh, 'the clock', { offset: [0, 0.07, 0], className: 'f3-tag dim', inside: true });

  // ---- the keypunch and your desk -------------------------------------------------------------------------------
  const kp = new THREE.Group();
  kp.name = 'f3-keypunch';
  kp.position.set(-0.78, 0, 0.3);
  root.add(kp);
  kp.add(box(0.19, 0.12, 0.11, 'f3-ibm-grey', 0, 0, 0));
  kp.add(box(0.19, 0.012, 0.13, 'f3-ibm-cream', 0, 0.12, 0.005)); // the desk top
  kp.add(box(0.13, 0.05, 0.05, 'f3-ibm-grey', 0, 0.132, -0.03)); // the punch unit
  kp.add(box(0.03, 0.04, 0.04, 'f3-ibm-cream', -0.06, 0.182, -0.03)); // the card hopper
  kp.add(box(0.03, 0.02, 0.04, 'f3-ibm-cream', 0.065, 0.182, -0.03)); // the stacker
  // the 026's combination keyboard, FORTRAN keytops (the keyboard part), at the room's scale on its own base
  const kbView = buildKeyboardView(stage, model.keypunch.keyboard, {
    name: 'f3-keypunch-keyboard',
    // a key clicked while you punch a card works the 026 (REL puts the card back in your deck); otherwise it only goes down
    onPress: (id, down) => (typing && down && id === 'rel' ? releaseTyped() : typing ? model.keypunch.pressKey(id, down, 'you') : model.keypunch.keyboard.press(id, down, 'hand')),
  });
  kbView.object.scale.setScalar(S);
  kbView.object.position.set(0, 0.132, 0.04);
  kp.add(kbView.object);
  // its housing, in the keyboard's own space: a grey panel just under the keytops, sloping up to the back as the banks rise
  {
    const l = model.keypunch.keyboard.layout;
    const slope = Math.atan(l.rowRise / l.rowDepth);
    const T = 0.01;
    const zc = -0.02;
    const yTop = 0.008 - (zc * l.rowRise) / l.rowDepth;
    const housing = new THREE.Mesh(new THREE.BoxGeometry(kbView.size.width + 0.016, T, 0.1 / Math.cos(slope)), mat('f3-ibm-grey'));
    housing.rotation.x = slope;
    housing.position.set(0, yTop - T / 2 / Math.cos(slope), zc);
    housing.castShadow = housing.receiveShadow = true;
    kbView.object.add(housing);
  }
  stage.label(kp, 'keypunch (IBM 026)', { offset: [0, 0.24, 0], className: 'f3-tag' });
  stage.tagPart(kp, 'card-punch', () => ({ 'cards punched': model.keypunch.cards, 'columns keyed': model.keypunch.strokes, 'at the keyboard': model.keypunch.typist ?? 'nobody', column: model.keypunch.column + 1 }), {
    name: 'Keypunch (IBM 026)',
    rule: 'Each key punches its character’s holes into one column of the card (the card code: a zone punch 12, 11 or 0 and a digit punch), and the card moves on a column. Blank columns at the start of a FORTRAN line are skipped by the program card on the drum. A hole cannot be taken back: a mistake means feeding a blank card and punching the line again.',
  });
  // the card in the punch station, drawn full size on a stand beside it
  const blank = new PunchedCard(IBM_80, '');
  const cardView = new CardView(blank, { format: IBM_80, name: 'the card in the keypunch' });
  cardView.object.position.set(-0.98, 0.075, 0.47);
  cardView.object.rotation.x = -0.55;
  root.add(cardView.object);
  stage.label(cardView.object, 'the card in the punch station (full size)', { offset: [0, 0.06, 0], className: 'f3-tag dim' });
  // your desk and your deck (a real deck, shrunk to the room's scale)
  const desk = new THREE.Group();
  desk.position.set(-0.5, 0, 0.32);
  root.add(desk);
  desk.add(box(0.2, 0.012, 0.1, 'f3-wood', 0, 0.115, 0));
  for (const [x, z] of [
    [-0.09, -0.04],
    [0.09, -0.04],
    [-0.09, 0.04],
    [0.09, 0.04],
  ])
    desk.add(box(0.008, 0.115, 0.008, 'f3-wood', x, 0, z));
  const deckModel = new CardDeck({ cards: [] });
  const deckView = new DeckView(deckModel, IBM_80, { name: 'f3-deck', maxHeight: 0.4 });
  deckView.object.scale.setScalar(S);
  deckView.object.position.set(0.02, 0.128, 0);
  desk.add(deckView.object);
  stage.tagPart(deckView.object, 'punched-card', () => ({ cards: model.deck.length, 'program cards': model.programCards, 'name cards': model.deck.length - model.programCards, where: model.deckAt }));
  const printout = box(0.05, 0.004, 0.035, 'paper', -0.06, 0.128, 0.01);
  printout.visible = false;
  desk.add(printout);
  stage.interact(deckView.object, { cursor: 'pointer', onClick: () => handIn() });

  // ---- the window and the in-tray ---------------------------------------------------------------------------------
  const win = new THREE.Group();
  win.name = 'f3-window';
  win.position.set(-0.16, 0, 0.1);
  root.add(win);
  win.add(box(0.36, 0.13, 0.04, 'f3-ibm-cream', 0, 0, 0)); // the counter
  win.add(box(0.012, 0.14, 0.012, 'f3-wood', -0.174, 0.13, -0.012)); // posts of the hatch
  win.add(box(0.012, 0.14, 0.012, 'f3-wood', 0.174, 0.13, -0.012));
  win.add(box(0.36, 0.022, 0.016, 'f3-wood', 0, 0.27, -0.012)); // the sign board
  const tray = box(0.06, 0.012, 0.035, 'f3-ibm-dark', 0.08, 0.13, 0.004);
  win.add(tray);
  const trayDecks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.031, 0.006, 0.014), mat('card'), 24);
  trayDecks.frustumCulled = false;
  trayDecks.count = 0;
  win.add(trayDecks);
  stage.label(win, 'the window: hand your deck in here', { offset: [0, 0.31, 0], className: 'f3-tag' });

  // ---- the 704 --------------------------------------------------------------------------------------------------------
  const m704 = new THREE.Group();
  m704.name = 'f3-704';
  m704.position.set(0.12, 0, -0.42);
  root.add(m704);
  // the 711 card reader, with the real reader inside it
  const readerBox = new THREE.Group();
  readerBox.position.set(-0.42, 0, 0.1);
  m704.add(readerBox);
  const readerCase = box(0.17, 0.11, 0.1, 'f3-ibm-grey', 0, 0, 0);
  readerCase.userData.casing = true;
  readerBox.add(readerCase);
  const reader = buildReaderView(stage, center.reader.reader, IBM_80, { name: 'f3-reader', look: 'brushes' });
  reader.object.scale.setScalar(S);
  reader.object.position.set(0, 0.111, 0);
  readerBox.add(reader.object);
  const hopperDecks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.031, 0.006, 0.014), mat('card'), 30);
  hopperDecks.frustumCulled = false;
  hopperDecks.count = 0;
  hopperDecks.position.set(-0.05, 0.111, -0.02);
  readerBox.add(hopperDecks);
  stage.label(readerBox, 'card reader (711): 250 cards a minute', { offset: [0, 0.17, 0], className: 'f3-tag dim', inside: true });
  // the CPU frame, core storage, tape drives
  const cpuFrame = box(0.26, 0.31, 0.12, 'f3-ibm-blue', -0.12, 0, -0.06);
  cpuFrame.userData.casing = true;
  m704.add(cpuFrame);
  const coreFrame = box(0.14, 0.31, 0.12, 'f3-ibm-blue', 0.1, 0, -0.06);
  coreFrame.userData.casing = true;
  m704.add(coreFrame);
  stage.label(coreFrame, 'core storage: 8,192 words of 36 bits', { offset: [0, 0.36, 0], className: 'f3-tag dim', inside: true });
  for (let i = 0; i < 3; i++) {
    const tape = new THREE.Group();
    tape.position.set(0.25 + i * 0.13, 0, -0.06);
    m704.add(tape);
    tape.add(box(0.12, 0.3, 0.1, 'f3-ibm-grey', 0, 0, 0));
    for (const y of [0.22, 0.12]) {
      const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.008, 24), mat('f3-ibm-dark'));
      reel.rotation.x = Math.PI / 2;
      reel.position.set(0, y, 0.052);
      reel.name = `reel-${i}-${y}`;
      tape.add(reel);
    }
  }
  stage.label(m704, 'IBM 704 · scale model, 1:6', { offset: [0, 0.4, 0], className: 'f3-tag' });
  // core: Inside, a plane of dots for the words of the object program
  const coreDots = stage.surface({ width: 0.11, height: 0.11, pxPerMetre: 2400, name: 'f3-core', crisp: true, emissive: true });
  coreDots.mesh.position.set(0.1, 0.17, 0.005);
  coreDots.mesh.visible = false;
  m704.add(coreDots.mesh);
  stage.label(coreDots.mesh, 'the object program in core: a dot a word; the one being obeyed lit', { offset: [0, 0.075, 0], className: 'f3-tag dim', inside: true });
  // the console: lamps for the AC, MQ, index registers and the instruction location counter
  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(-0.05, 0, 0.16);
  m704.add(consoleGroup);
  consoleGroup.add(box(0.22, 0.1, 0.07, 'f3-ibm-grey', 0, 0, 0));
  const lamps = stage.surface({ width: 0.2, height: 0.085, pxPerMetre: 3200, name: 'f3-console', emissive: true });
  lamps.mesh.position.set(0, 0.145, -0.02);
  lamps.mesh.rotation.x = -0.35;
  consoleGroup.add(lamps.mesh);
  consoleGroup.add(box(0.2, 0.05, 0.01, 'f3-ibm-grey', 0, 0.1, -0.035));
  stage.label(consoleGroup, 'the console: AC, MQ, index registers, location counter', { offset: [0, 0.22, 0.02], className: 'f3-tag dim', inside: true });
  stage.tagPart(consoleGroup, 'ibm-704', () => ({
    AC: octal12(center.cpu.acWord),
    MQ: octal12(center.cpu.mqWord),
    'index A B C': center.cpu.ir.map((x) => x.toString(8)).join(' '),
    'next instruction': center.cpu.ilc.toString(8),
    'orders obeyed': center.runner.count,
    job: center.running ? `JOB ${center.running.id} (${center.running.owner})` : 'none',
  }), {
    name: 'IBM 704 (1954)',
    rule: 'A stored-program computer of 36-bit words: fetch the instruction at the location counter (one 12 µs cycle), then do it (one more cycle for most orders, 6 for a floating add, 17 to 20 for multiply and divide). Numbers are a sign and a magnitude; floating point has an 8-bit characteristic and a 27-bit fraction. Index registers are SUBTRACTED from an address. The console lamps show the accumulator, the MQ, the index registers and the location counter.',
  });
  const jobTag = stage.label(m704, '', { offset: [-0.32, 0.36, 0.1], className: 'f3-tag phase' });

  // ---- the 1401 and its 1403 ---------------------------------------------------------------------------------------
  const m1401 = new THREE.Group();
  m1401.name = 'f3-1401';
  m1401.position.set(0.72, 0, -0.32);
  root.add(m1401);
  m1401.add(box(0.2, 0.17, 0.12, 'f3-ibm-blue', -0.12, 0, -0.04));
  const lpTape = box(0.11, 0.28, 0.1, 'f3-ibm-grey', 0.14, 0, -0.06);
  m1401.add(lpTape);
  stage.label(m1401, 'IBM 1401 and its 1403: the output tape, printed', { offset: [-0.05, 0.36, 0], className: 'f3-tag dim' });
  const lp = buildLinePrinterView(stage, center.printer, { scale: S * 0.95, name: 'line-printer', paperLines: 36 });
  lp.object.position.set(0.66, 0, -0.02);
  lp.object.rotation.y = -0.35;
  root.add(lp.object);
  stage.label(lp.object, '1403 printer: 600 lines a minute', { offset: [0, 0.27, 0], className: 'f3-tag dim', inside: true });

  // ---- the pigeonholes ---------------------------------------------------------------------------------------------
  const holes = new THREE.Group();
  holes.name = 'f3-pigeonholes';
  holes.position.set(0.92, 0, 0.3);
  holes.rotation.y = -Math.PI / 2;
  root.add(holes);
  holes.add(box(0.3, 0.012, 0.07, 'f3-wood', 0, 0, 0));
  const cols = 6;
  const rows = 4;
  for (let c = 0; c <= cols; c++) holes.add(box(0.006, 0.2, 0.07, 'f3-wood', -0.15 + (c * 0.3) / cols, 0.012, 0));
  for (let r = 0; r <= rows; r++) holes.add(box(0.3, 0.006, 0.07, 'f3-wood', 0, 0.012 + (r * 0.2) / rows, 0));
  holes.add(box(0.3, 0.212, 0.006, 'f3-wood', 0, 0, -0.035));
  const slotPaper = new THREE.InstancedMesh(new THREE.BoxGeometry(0.038, 0.012, 0.05), mat('paper'), cols * rows);
  slotPaper.frustumCulled = false;
  slotPaper.count = 0;
  holes.add(slotPaper);
  const myHole = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.014, 0.052), glowMaterial(FLOW.mark, 0));
  myHole.position.set(-0.15 + 0.5 * (0.3 / cols), 0.012 + 0.5 * (0.2 / rows) - 0.016, 0);
  myHole.visible = false;
  holes.add(myHole);
  stage.label(holes, 'pigeonholes: printouts come back here', { offset: [0, 0.27, 0], className: 'f3-tag' });
  stage.interact(holes, { cursor: 'pointer', onClick: () => model.collect() });

  // ---- people ---------------------------------------------------------------------------------------------------
  const you = people.figure({ name: 'you', role: 'clerk', position: [SPOT.desk[0], 0, SPOT.desk[1] + 0.05] }) as PersonFigureExt;
  you.face(Math.PI, 0);
  const operator = people.figure({ name: 'the 704 operator', role: 'operator', position: [SPOT.console[0], 0, SPOT.console[1]] }) as PersonFigureExt;
  operator.face(Math.PI, 0);
  const clerk = people.figure({ name: 'the 1401 clerk', role: 'clerk', color: '#6b5a8a', position: [SPOT['1401'][0], 0, SPOT['1401'][1]] }) as PersonFigureExt;
  clerk.face(Math.PI, 0);
  const seen = { you: -1, operator: -1, clerk: -1 };
  const follow = (fig: PersonFigureExt, key: 'you' | 'operator' | 'clerk', mv: { at: Place | YouAt; t0: number; t1: number }) => {
    if (mv.t0 === seen[key]) return;
    seen[key] = mv.t0;
    const [x, z] = SPOT[mv.at];
    const dz = key === 'you' && mv.at === 'desk' ? 0.05 : key === 'you' && mv.at === 'keypunch' ? 0.03 : 0;
    fig.setSeated(false);
    fig.walkTo(x, z + dz, Math.max(sec(1), mv.t1 - mv.t0));
  };

  // ---- camera views ------------------------------------------------------------------------------------------------
  stage.addView('The machine room', { position: [0.0, 1.2, 1.36], target: [0.02, 0.06, -0.1] });
  stage.addView('The keypunch', { position: [-0.92, 0.3, 0.76], target: [-0.93, 0.08, 0.42] });
  stage.addView('The 026’s keyboard', { position: [-0.78, 0.172, 0.392], target: [-0.78, 0.136, 0.338], minDistance: 0.03 });
  stage.addView('The 704', { position: [0.36, 0.34, 0.22], target: [0.08, 0.15, -0.4] });
  stage.addView('The 1403', { position: [0.5, 0.34, 0.42], target: [0.68, 0.12, -0.02] });
  stage.setView('The machine room', false);

  // ---- the HUD -----------------------------------------------------------------------------------------------------
  const p = hud.panel({ title: 'Your deck · Monday 13 June 1960', corner: 'tr', className: 'f3-hud' });
  const statusEl = document.createElement('div');
  statusEl.className = 'f3-status';
  p.append(statusEl);
  const rIn = hud.readout(p, 'handed in', '—');
  const rBack = hud.readout(p, 'back', '—');
  const rTurn = hud.readout(p, 'turnaround', '—');
  const rCost = hud.readout(p, '704 time', '—');
  const handIn = () => {
    if (!model.handIn()) hud.toast(model.deckAt === 'centre' ? 'Your deck is already in the centre.' : 'Finish at the keypunch first.');
  };
  const btnRow = document.createElement('div');
  btnRow.className = 'f3-btns';
  p.append(btnRow);
  const bHand = hud.button(btnRow, 'Hand in the deck', handIn, { primary: true, title: 'Walk the deck to the window and put it in the in-tray' });
  const bCollect = hud.button(btnRow, 'Collect the printout', () => model.collect() || hud.toast('Nothing in your pigeonhole yet.'), { title: 'Your pigeonhole: the printout and your deck' });
  const sub = document.createElement('div');
  sub.className = 'hud-title f3-sub';
  sub.textContent = 'The centre';
  p.append(sub);
  const rQueue = hud.readout(p, 'in-tray · hopper', '');
  const r704 = hud.readout(p, 'the 704', '');
  const rTape = hud.readout(p, 'output tape', '');
  // the keypunch panel: punch a card again by hand
  const k = hud.panel({ title: 'At the keypunch', corner: 'tl', className: 'f3-hud f3-kp' });
  const rCard = hud.readout(k, 'card', '');
  const kpLine = document.createElement('div');
  kpLine.className = 'f3-kp-line mono';
  k.append(kpLine);
  const kpRow = document.createElement('div');
  kpRow.className = 'f3-btns';
  k.append(kpRow);
  const kpNum = document.createElement('input');
  kpNum.type = 'number';
  kpNum.min = '1';
  kpNum.value = '5';
  kpNum.className = 'ctl-number mono f3-kp-num';
  kpNum.title = 'Which card of the deck to punch again';
  kpRow.append(kpNum);
  let typing: { index: number } | null = null;
  const bPunch = hud.button(kpRow, 'Punch this card again', () => {
    if (model.deckAt !== 'desk') return hud.toast('Your deck is not at your desk.');
    const i = Math.max(1, Math.min(model.deck.length, Number(kpNum.value) || 1)) - 1;
    typing = { index: i };
    model.keypunch.feed('you');
    model.deckAt = 'keypunch';
    model.you = { at: 'keypunch', from: model.you.at, t0: sim.now, t1: sim.now + sec(10) };
    hud.toast(`Type card ${i + 1} on your keyboard; Enter releases it into the deck in its place.`, 4200);
  }, { title: 'Feed a blank card and type the line yourself, a key a column (Enter releases it)' });
  const inputClock = new InputClock(sim);
  /** REL (your Enter, or the key itself): the card you punched goes out to the stacker and back into your deck in its place. */
  const releaseTyped = (t: number = sim.now) => {
    if (!typing) return;
    const idx = typing.index;
    typing = null;
    sim.at(t, () => {
      const card = model.keypunch.release('you');
      if (card) {
        model.deck[idx] = card;
        model.deckAt = 'desk';
        model.you = { at: 'desk', from: 'keypunch', t0: sim.now, t1: sim.now + sec(10) };
        model.changed.emit();
      }
    });
  };
  stage.keys.on('*', {
    down: (e) => {
      if (!typing) return;
      const key = e.key;
      const t = inputClock.now(e.timeStamp || performance.now());
      if (key === 'Enter') return void releaseTyped(t);
      if (key === 'Backspace') return void sim.at(t, () => model.keypunch.backspace());
      if (key.length === 1) sim.at(t, () => model.keypunch.key(key, 'you'));
    },
  });
  model.keypunch.keyed.on(() => audio.play('punch', { volume: 0.35 }));

  // ---- Inside: a marker on your deck's path --------------------------------------------------------------------------
  const marker = new THREE.Mesh(new THREE.SphereGeometry(0.014, 14, 10), glowMaterial(FLOW.signal, 1.6));
  marker.visible = false;
  root.add(marker);
  let insideOn = false;
  stage.onMode((m) => {
    insideOn = m === 'inside';
    reader.setInside(insideOn);
    lp.setInside(insideOn);
    kbView.setInside(insideOn);
    coreDots.mesh.visible = insideOn;
  });

  // ---- drawing --------------------------------------------------------------------------------------------------------
  let lampKey = '';
  const drawLamps = () => {
    const cpu = center.cpu;
    const key = `${cpu.acWord}:${cpu.mqWord}:${cpu.ir.join(',')}:${cpu.ilc}:${center.running?.id ?? 0}`;
    if (key === lampKey) return;
    lampKey = key;
    const { ctx: g, canvas } = lamps;
    g.fillStyle = '#1d2226';
    g.fillRect(0, 0, canvas.width, canvas.height);
    const rowsDef: [string, number, number][] = [
      ['AC', cpu.acWord, 36],
      ['MQ', cpu.mqWord, 36],
      ['A', cpu.ir[0], 15],
      ['B', cpu.ir[1], 15],
      ['C', cpu.ir[2], 15],
      ['ILC', cpu.ilc, 15],
    ];
    const rh = canvas.height / rowsDef.length;
    g.font = `${Math.floor(rh * 0.5)}px Arial`;
    g.textBaseline = 'middle';
    rowsDef.forEach(([name, v, bits], r) => {
      const y = (r + 0.5) * rh;
      g.fillStyle = '#c9c3b4';
      g.fillText(name, canvas.width * 0.012, y);
      const x0 = canvas.width * 0.09;
      const w = (canvas.width * 0.9) / 36;
      for (let b = 0; b < bits; b++) {
        const on = Math.floor(v / 2 ** (bits - 1 - b)) % 2 === 1;
        g.beginPath();
        g.arc(x0 + (b + 36 - bits) * w + w / 2, y, Math.min(w, rh) * 0.32, 0, Math.PI * 2);
        g.fillStyle = on ? '#ffe9a8' : '#3d3a33';
        g.fill();
      }
    });
    lamps.update();
  };
  let coreKey = -1;
  const drawCore = () => {
    if (!insideOn) return;
    const v = center.cpu.core.version;
    if (v === coreKey) return;
    coreKey = v;
    const { ctx: g, canvas } = coreDots;
    g.fillStyle = '#061008';
    g.fillRect(0, 0, canvas.width, canvas.height);
    // the first 256 words of the object program, from location 100 (octal): a dot a word
    const n = 16;
    const cell = canvas.width / n;
    for (let w = 0; w < n * n; w++) {
      const word = center.cpu.core.read(0o100 + w);
      const x = (w % n) * cell + cell / 2;
      const y = Math.floor(w / n) * cell + cell / 2;
      g.beginPath();
      g.arc(x, y, cell * 0.32, 0, Math.PI * 2);
      g.fillStyle = w === center.cpu.ilc - 0o100 && center.running?.mine ? '#ffb347' : word ? `rgba(126, 224, 129, ${0.45 + (decrOf(word) % 4) * 0.12})` : 'rgba(126, 224, 129, 0.08)';
      g.fill();
    }
    coreDots.update();
  };
  let clockKey = '';
  const drawClock = () => {
    const h = sim.timeOfDay() ?? 9;
    const key = h.toFixed(3);
    if (key === clockKey) return;
    clockKey = key;
    const { ctx: g, canvas } = clockFace;
    const W = canvas.width;
    g.clearRect(0, 0, W, W);
    g.fillStyle = '#f4efe2';
    g.beginPath();
    g.arc(W / 2, W / 2, W * 0.48, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#2a2520';
    g.lineWidth = W * 0.03;
    g.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.beginPath();
      g.moveTo(W / 2 + Math.sin(a) * W * 0.38, W / 2 - Math.cos(a) * W * 0.38);
      g.lineTo(W / 2 + Math.sin(a) * W * 0.44, W / 2 - Math.cos(a) * W * 0.44);
      g.stroke();
    }
    const hand = (frac: number, len: number, width: number) => {
      const a = frac * Math.PI * 2;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(W / 2, W / 2);
      g.lineTo(W / 2 + Math.sin(a) * len, W / 2 - Math.cos(a) * len);
      g.stroke();
    };
    hand((h % 12) / 12, W * 0.24, W * 0.045);
    hand((h % 1) / 1, W * 0.36, W * 0.025);
    clockFace.update();
  };

  const placeDecks = (mesh: THREE.InstancedMesh, n: number, spread: number) => {
    const m = new THREE.Matrix4();
    mesh.count = Math.min(n, mesh.instanceMatrix.count);
    for (let i = 0; i < mesh.count; i++) {
      m.makeTranslation(((i % 2) - 0.5) * spread, 0.006 + Math.floor(i / 2) * 0.007, 0);
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  let lastDeckLen = -1;
  return {
    frame() {
      inputClock.frame();
      drawLamps();
      drawCore();
      drawClock();
      reader.update();
      lp.update();
      kbView.update();
      // your deck on your desk (or not)
      if (model.deck.length !== lastDeckLen || deckModel.length !== (model.deckAt === 'desk' || model.deckAt === 'keypunch' ? model.deck.length : 0)) {
        lastDeckLen = model.deck.length;
        deckModel.clear();
        if (model.deckAt === 'desk' || model.deckAt === 'keypunch') deckModel.addAll([...model.deck]);
      }
      deckView.update();
      printout.visible = !!model.collected && model.deckAt === 'desk';
      // the card in the keypunch
      // the card in the punch, or (when nobody is punching) the deck's card chosen in the keypunch panel
      const chosen = model.deck[Math.max(0, Math.min(model.deck.length, Number(kpNum.value) || 1) - 1)];
      cardView.setCard(model.keypunch.card ?? (model.deckAt === 'desk' && chosen ? chosen : blank));
      cardView.update();
      // the in-tray and the hopper
      placeDecks(trayDecks, center.inTray.length, 0.034);
      placeDecks(hopperDecks, center.hopper.length, 0.034);
      // the pigeonholes
      let k2 = 0;
      const m = new THREE.Matrix4();
      const owners = [...center.pigeonholes.entries()].filter(([, v]) => v.length);
      owners.forEach(([owner], i) => {
        if (owner === YOU) return;
        const slot = 1 + (i % (cols * rows - 1));
        m.makeTranslation(-0.15 + ((slot % cols) + 0.5) * (0.3 / cols), 0.012 + (Math.floor(slot / cols) + 0.5) * (0.2 / rows) - 0.017, 0.004);
        slotPaper.setMatrixAt(k2++, m);
      });
      slotPaper.count = k2;
      slotPaper.instanceMatrix.needsUpdate = true;
      const mine = center.pigeonholes.get(YOU)?.length ?? 0;
      myHole.visible = mine > 0;
      (myHole.material as THREE.MeshStandardMaterial).emissiveIntensity = mine ? 0.6 + 0.4 * Math.sin(performance.now() / 300) : 0;
      // people
      follow(you, 'you', model.you);
      follow(operator, 'operator', center.operator);
      follow(clerk, 'clerk', center.clerk);
      if (!you.walking) {
        if (model.you.at === 'keypunch' || model.keypunch.typist === 'you') {
          you.setSeated(true, 'chair');
          you.face(Math.PI);
          you.do('type', { drive: () => (model.keypunch.strokes % 2) * 1 });
        } else if (model.you.at === 'desk') {
          you.setSeated(true, 'chair');
          you.face(Math.PI);
          you.do(model.collected ? 'read' : 'idle');
        } else you.do('idle');
      }
      if (!operator.walking) operator.do(center.running ? 'look' : 'idle');
      if (!clerk.walking) clerk.do(center.printing ? 'look' : 'idle');
      // your job's place, Inside
      const job = model.current;
      if (insideOn && job) {
        marker.visible = true;
        const at: Record<string, [number, number, number]> = {
          'in-tray': [-0.08, 0.17, 0.1],
          hopper: [-0.35, 0.15, -0.32],
          setup: [-0.35, 0.15, -0.32],
          reading: [-0.3, 0.14, -0.32],
          compiling: [0.0, 0.36, -0.44],
          running: [0.0, 0.36, -0.44],
          'on-tape': [0.37, 0.34, -0.44],
          printing: [0.66, 0.2, -0.02],
          filed: [0.92, 0.2, 0.3],
        };
        marker.position.set(...(at[job.status] ?? [0, 0, 0]));
      } else marker.visible = false;
      // the HUD
      if (statusEl.textContent !== model.status()) statusEl.textContent = model.status();
      const last = model.runs[model.runs.length - 1];
      rIn(last ? `${clock(sim, last.handedIn)} (JOB ${last.id})` : '—');
      rBack(last?.filed !== undefined ? clock(sim, last.filed) : last ? '…' : '—');
      rTurn(last?.filed !== undefined ? fmtH(model.turnaround(last)) : last ? fmtH(sim.now - last.handedIn) + ' so far' : '—');
      rCost(last?.ended !== undefined ? `${Math.round(last.machineUs / 6e7)} min · $${model.cost(last).toFixed(2)}` : '—');
      bHand.disabled = model.deckAt !== 'desk';
      bCollect.disabled = !mine;
      bPunch.disabled = model.deckAt !== 'desk';
      rQueue(`${center.inTray.length} · ${center.hopper.length} decks`);
      r704(center.running ? `JOB ${center.running.id} ${center.running.mine ? '(yours)' : center.running.owner}: ${center.running.status}` : 'idle');
      rTape(`${center.tape.length} job${center.tape.length === 1 ? '' : 's'}; to the 1401 at ${center.nextTapeChange !== null ? clock(sim, center.nextTapeChange) : '—'}`);
      rCard(typing ? `card ${typing.index + 1}, column ${model.keypunch.column + 1}` : `${model.deck.length} cards in your deck`);
      kpLine.textContent = typing ? model.keypunch.text.padEnd(Math.min(80, model.keypunch.column), ' ') + '▌' : model.cardText(Math.max(0, Math.min(model.deck.length, Number(kpNum.value) || 1) - 1)).slice(0, 72).trimEnd();
      jobTag.set(center.running ? `JOB ${center.running.id} · ${center.running.owner} · ${center.running.status}${center.running.mine && center.running.status === 'running' ? ` · ${center.runner.count.toLocaleString('en-US')} orders` : ''}` : 'the 704 waits for the next deck');
      jobTag.setVisible(true);
    },
    dispose() {
      cardView.dispose();
      deckView.dispose();
      reader.dispose();
      lp.dispose();
      kbView.dispose();
    },
  };
}
