/**
 * A3b's bench: the 1874 Sholes & Glidden on the table. In front, the keyboard
 * (the carried part) on its levers; in the middle, the ring of typebars under
 * the carriage (see-through in Inside); on top, the carriage with the platen
 * and the page; under the table, the treadle and its cord. A typist sits at
 * the right; a messenger boy takes the page away.
 *
 * Keys: type on your keyboard (lower case types capitals; 1 types I, 0 types
 * O), Enter works the treadle, Escape frees tangled typebars.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import type { JourneyView } from '../../contracts/view';
import { formatDuration, ms, type Time } from '../../core/time';
import { buildCarriageView, buildTypebarsView } from '../../parts/carriage/view';
import { FLOW, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { bindComputerKeys, buildKeyboardView, InputClock } from '../../parts/keyboard/view';
import { h } from '../../ui/dom';
import { DELIVER_KM, type TypewriterModel } from './model';

/** Where things stand on the machine (metres; the table top is y = 0). */
const KEYS_Z = 0.165;
const BASKET = new THREE.Vector3(0, 0.118, -0.05);
const PLATEN_R = 0.017;

export function buildTypewriterView(ctx: ViewContext, model: TypewriterModel): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const root = new THREE.Group();
  root.name = 'sholes-glidden';
  stage.root.add(root);

  // ---- the frame ------------------------------------------------------------------------------------
  const box = (w: number, hh: number, d: number, m: string, x: number, y: number, z: number, name?: string) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat(m));
    b.position.set(x, y, z);
    b.castShadow = true;
    b.receiveShadow = true;
    if (name) b.name = name;
    return b;
  };
  const frame = new THREE.Group();
  frame.name = 'frame';
  frame.add(box(0.42, 0.012, 0.37, 'enamel-black', 0, 0.006, -0.005));
  // the cast-iron case round the basket (see-through in Inside)
  const casing = new THREE.Group();
  casing.userData.casing = true;
  casing.name = 'case';
  for (const s of [-1, 1]) casing.add(box(0.012, 0.15, 0.25, 'enamel-black', s * 0.2, 0.087, -0.055));
  casing.add(box(0.388, 0.11, 0.01, 'enamel-black', 0, 0.067, 0.07)); // front, behind the keys
  casing.add(box(0.388, 0.15, 0.01, 'enamel-black', 0, 0.087, -0.178)); // back
  const deck = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.21, 40, 1), mat('enamel-black'));
  deck.rotation.x = -Math.PI / 2;
  deck.position.set(0, 0.161, -0.05);
  deck.scale.set(1, 0.62, 1);
  casing.add(deck);
  // gilt lines, as the decals on the black japan
  for (const s of [-1, 1]) casing.add(box(0.0125, 0.003, 0.25, 'brass', s * 0.2, 0.158, -0.055));
  casing.add(box(0.39, 0.003, 0.0105, 'brass', 0, 0.12, 0.07));
  frame.add(casing);
  // the posts and rails that carry the carriage
  for (const s of [-1, 1]) frame.add(box(0.014, 0.05, 0.014, 'iron-dark', s * 0.185, 0.185, -0.1));
  root.add(frame);

  // ---- the keyboard (the carried part) ------------------------------------------------------------------
  const kbView = buildKeyboardView(stage, model.keyboard, { name: 'keyboard', leverLength: 0.2 });
  kbView.object.position.set(0, 0.012, KEYS_Z - 0.03);
  root.add(kbView.object);
  const keyLevers = kbView.object.getObjectByName('key levers');
  if (keyLevers) keyLevers.userData.inside = true;

  // ---- the typebar basket --------------------------------------------------------------------------------
  const bars = buildTypebarsView(stage, model.basket, { name: 'typebars' });
  bars.object.position.copy(BASKET);
  root.add(bars.object);
  stage.interact(bars.object, {
    cursor: 'pointer',
    onClick: () => {
      if (model.clearJam()) hud.toast('You reach in and pull the typebars apart.');
    },
  });

  // ---- the carriage, platen and page ------------------------------------------------------------------------
  const carView = buildCarriageView(stage, model.carriage, { name: 'carriage', strikeFrom: 'below', platenRadius: PLATEN_R, visibleLines: 12, font: 'Georgia, "Courier New", serif' });
  carView.object.position.set(BASKET.x, BASKET.y + model.basket.spec.geometry.height + PLATEN_R, BASKET.z);
  root.add(carView.object);
  carView.pageObject.name = 'page';
  // take the page out (click it): it goes with a messenger boy
  stage.interact(carView.pageObject, {
    cursor: 'pointer',
    onClick: () => hud.toast(model.sendPage() ? 'You take the page out and hand it to a messenger boy.' : 'There is nothing of the message on this page yet.'),
  });
  // the escapement: a rack under the carriage and the dog that lets it go a tooth at a time
  const rack = new THREE.Group();
  rack.name = 'escapement rack';
  const rackBar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.004, 0.006), mat('brass'));
  rack.add(rackBar);
  for (let i = 0; i < 52; i++) {
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.0012, 0.003, 0.006), mat('brass-dark'));
    tooth.position.set(-0.13 + i * 0.00508, -0.003, 0);
    rack.add(tooth);
  }
  rack.position.set(0, -PLATEN_R * 1.9, -PLATEN_R * 2.6);
  carView.carriageObject.add(rack);
  const dog = new THREE.Group();
  dog.name = 'escapement dog';
  const dogArm = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.016, 0.003), mat('steel'));
  dogArm.position.y = 0.008;
  dog.add(dogArm);
  dog.position.set(carView.object.position.x, carView.object.position.y - PLATEN_R * 1.9 - 0.02, carView.object.position.z - PLATEN_R * 2.6);
  root.add(dog);
  stage.tagPart(rack, 'carriage', () => model.carriage.state());

  // ---- the treadle, under the table, and its cord ---------------------------------------------------------------
  const treadle = new THREE.Group();
  treadle.name = 'treadle';
  const pedal = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.016, 0.16), mat('iron-dark'));
  pedal.position.z = 0.08;
  pedal.castShadow = true;
  const grid = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.004, 0.13), mat('iron'));
  grid.position.set(0, 0.01, 0.08);
  treadle.add(pedal, grid);
  treadle.position.set(0, -0.76, 0.36);
  root.add(treadle);
  const cordMat = new THREE.MeshStandardMaterial({ color: 0x6a5a40, roughness: 0.9 });
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 1, 6), cordMat);
  root.add(cord);
  const cordTop = new THREE.Vector3(0.17, 0.02, -0.16);
  stage.interact(treadle, { cursor: 'pointer', onDown: () => model.pressTreadle() });

  // ---- labels (Inside) and camera views ------------------------------------------------------------------------
  stage.label(bars.object, 'Typebar basket: 44 bars', { offset: [0.11, 0.0, 0.05], inside: true });
  stage.label(carView.object, 'Printing point (under the platen)', { offset: [0, -PLATEN_R - 0.008, 0.06], inside: true });
  stage.label(rack, 'Escapement', { offset: [0.15, 0, 0], inside: true });
  stage.label(kbView.object, 'Key levers', { offset: [0.16, 0.02, -0.12], inside: true });
  stage.label(treadle, 'Treadle (Enter)', { offset: [0, 0.06, 0.08] });
  const pageLabel = stage.label(carView.pageObject, 'The page', { offset: [0.13, 0.03, 0], inside: true });
  void pageLabel;

  stage.addView('The typewriter', { position: [0.04, 0.44, 0.6], target: [0, 0.14, -0.02] });
  stage.addView('The keyboard', { position: [0, 0.32, 0.46], target: [0, 0.05, 0.12] });
  stage.addView('The basket and the platen', { position: [0.24, 0.27, 0.27], target: [0, 0.15, -0.05] });
  stage.addView('The page', { position: [0, 0.34, 0.2], target: [0, 0.23, -0.1] });
  stage.addView('The treadle', { position: [0.35, -0.42, 1.05], target: [0, -0.72, 0.4] });
  stage.setView('The typewriter', false);

  // ---- the typist and the messenger --------------------------------------------------------------------------
  const typist = people.figure({ name: 'the typist', role: 'seated typist', position: [0.4, 0, 0.05] }) as PersonFigureExt;
  typist.face(-Math.PI / 2, 0);
  typist.do('type', { drive: () => (model.keyboard.held().length > 0 ? 1 : 0) });
  let boy: PersonFigureExt | null = null;
  let boyWalking = false;
  let journey: JourneyView | null = null;
  let shownTrip: Time | null = null;

  // ---- sounds ----------------------------------------------------------------------------------------------------
  const offs: (() => void)[] = [];
  offs.push(model.basket.struck.on(() => audio.play('typebar')));
  offs.push(model.basket.tangled.on(() => {
    audio.play('thunk');
    hud.toast('Two typebars have tangled at the printing point. Click the basket or press Escape to free them.', 3200);
  }));
  offs.push(model.carriage.events.on((e) => {
    if (e.kind === 'bell') audio.play('bell');
    if (e.kind === 'return') audio.play('carriage', { volume: 0.8 });
    if (e.kind === 'feed') audio.play('ratchet', { volume: 0.5 });
  }));
  offs.push(model.keyboard.pressed.on((e) => e.key.kind === 'space' && audio.play('key-down', { volume: 0.6 })));

  // ---- the computer's keyboard ----------------------------------------------------------------------------------
  // each computer keystroke is one clean stroke (down, then up 60 ms later), as typists were taught,
  // at the moment it was struck (not at the last animation frame)
  const input = new InputClock(sim);
  bindComputerKeys(stage, model.keyboard, { skip: ['Enter', 'Escape'], map: { '1': 'I', '0': 'O' }, tapHold: ms(60), at: (w) => input.now(w) });
  stage.keys.on('Enter', { down: (e) => !e.repeat && model.pressTreadle() });
  stage.keys.on('Escape', { down: () => model.clearJam() && hud.toast('You pull the typebars apart.') });
  let shiftTold = false;
  stage.keys.on('Shift', {
    down: () => {
      if (shiftTold) return;
      shiftTold = true;
      hud.toast('The 1874 machine types capitals only: there is no shift. It came with the Remington No. 2 in 1878.', 3600);
    },
  });

  // ---- HUD -------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'Sholes & Glidden, 1874', corner: 'tr' });
  const setNext = hud.readout(panel, 'Next', '');
  const setCopy = hud.readout(panel, 'Copy', '');
  const setPos = hud.readout(panel, 'Line · space', '');
  const setSpeed = hud.readout(panel, 'Speed', '');
  const setBars = hud.readout(panel, 'Typebars', '');
  const setPage = hud.readout(panel, 'Page', '');
  const row1 = h('div', { class: 'hud-row' });
  const row2 = h('div', { class: 'hud-row' });
  panel.append(row1, row2);
  hud.button(row1, 'Treadle ⏎', () => model.pressTreadle(), { title: 'Line space, then carriage return (Enter)' });
  hud.button(row1, 'Free bars', () => model.clearJam() || hud.toast('No typebars are tangled.'), { title: 'Pull tangled typebars apart (Escape)' });
  hud.button(row1, 'Fresh sheet', () => model.newSheet(), { title: 'Start the copy over on a clean sheet' });
  const sendBtn = hud.button(row2, 'Send the page', () => model.sendPage() || hud.toast('There is nothing on the page to send yet.'), { primary: true, title: 'Take the page out and give it to a messenger boy' });
  const autoBtn = hud.button(row2, 'Type it for me', () => (model.typing ? model.stopTypist() : model.typeAll()), { title: 'A typist types the rest of the message at about 30 words a minute' });

  const show = (ch: string | null) => (ch === null ? 'all typed' : ch === ' ' ? 'space' : ch === '\n' ? 'return (treadle)' : ch);
  let hudAt = 0;
  // the page, as if the carriage were lifted to look (the typist could not see the line being typed)
  const pagePanel = hud.panel({ title: 'The page (carriage lifted)', corner: 'bl' });
  const pageBox = h('pre', {
    class: 'mono',
    style: 'margin:0; font-size:11px; line-height:1.35; color:#1a1712; background:#f3ecd9; padding:6px 8px; border-radius:3px; min-width:300px; max-width:430px; min-height:92px; white-space:pre; overflow:hidden;',
  });
  pagePanel.append(pageBox);
  let pageKey = '';

  // ---- Inside: the levers, flows ----------------------------------------------------------------------------------
  let inside = false;
  const glowRing = new THREE.Mesh(new THREE.RingGeometry(0.004, 0.0065, 24), new THREE.MeshBasicMaterial({ color: FLOW.signal, transparent: true, opacity: 0.9, side: THREE.DoubleSide, toneMapped: false }));
  glowRing.rotation.x = -Math.PI / 2;
  glowRing.position.set(BASKET.x, BASKET.y + model.basket.spec.geometry.height - 0.0005, BASKET.z);
  glowRing.visible = false;
  root.add(glowRing);
  const applyMode = (m: 'use' | 'inside') => {
    inside = m === 'inside';
    kbView.setInside(inside);
    bars.setInside(inside);
    carView.setInside(inside);
    if (keyLevers) keyLevers.visible = true;
  };
  stage.onMode(applyMode);
  applyMode(stage.mode);

  let lastAt = -1;
  return {
    frame() {
      const now = sim.now;
      input.frame();
      kbView.update();
      bars.update();
      carView.update();
      // the dog rocks as the carriage escapes
      const moving = model.carriage.x.moving && model.carriage.x.target > model.carriage.position();
      dog.rotation.z = moving ? -0.35 : 0;
      // the treadle and its cord
      const t = model.treadle.at();
      treadle.rotation.x = 0.12 - t * 0.22;
      const footEnd = new THREE.Vector3(0.13, 0.008, 0.02).applyMatrix4(treadle.matrixWorld);
      root.worldToLocal(footEnd);
      const mid = footEnd.clone().add(cordTop).multiplyScalar(0.5);
      cord.position.copy(mid);
      cord.scale.y = footEnd.distanceTo(cordTop);
      cord.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), cordTop.clone().sub(footEnd).normalize());
      // a glow at the printing point when a bar strikes (Inside)
      const struckNow = model.basket.bars.some((b) => model.basket.state(b, now) === 'at-platen');
      glowRing.visible = inside && struckNow;

      // the messenger
      const pg = model.page;
      if (pg.fate === 'with the messenger' && pg.departs !== null && pg.arrives !== null && shownTrip !== pg.departs) {
        shownTrip = pg.departs;
        journey?.dispose();
        journey = people.journey({ from: 'the office', to: pg.destination, km: DELIVER_KM, by: 'messenger-boy', departsAt: pg.departs, arrivesAt: pg.arrives, position: [-0.62, 0, 0.32] });
        boy?.dispose();
        boy = people.figure({ name: 'a messenger boy', role: 'boy messenger', position: [0.28, 0, 0.32] }) as PersonFigureExt;
        boy.do('hand-over');
        boyWalking = false;
      }
      if (boy && !boyWalking && pg.departs !== null && pg.arrives !== null && now >= pg.departs) {
        boyWalking = true;
        boy.do('carry');
        boy.walkTo(-0.95, 0.5, Math.min(pg.arrives - pg.departs, 6e6));
      }

      // the lifted page: the last six lines, the line being typed last
      const pageNow = `${model.carriage.strikes.length}|${model.carriage.sheet}|${model.carriage.line}`;
      if (pageNow !== pageKey) {
        pageKey = pageNow;
        const ls = model.carriage.lines();
        const rows: string[] = [];
        for (let i = Math.max(0, model.carriage.line - 5); i <= model.carriage.line; i++) rows.push(ls[i] ?? '');
        pageBox.textContent = rows.map((r) => (r.length > 58 ? '…' + r.slice(-57) : r)).join('\n');
      }

      if (now === lastAt && performance.now() - hudAt < 200) return;
      lastAt = now;
      hudAt = performance.now();
      setNext(show(model.expected()));
      const c = model.copy();
      setCopy(c.typed ? '…' + c.typed.replace(/\n/g, ' ⏎ ').slice(-26) : '—');
      setPos(`${model.carriage.line + 1} · ${model.carriage.column + 1} of ${model.carriage.spec.columns}`);
      const s = model.stats();
      setSpeed(s.wpm !== null ? `${Math.round(s.wpm)} wpm · ${s.elapsed !== null ? formatDuration(s.elapsed) : ''}` : '—');
      setBars(model.basket.isJammed ? `TANGLED: ${model.basket.jam!.a.char} + ${model.basket.jam!.b.char}` : `${s.tangles} tangle${s.tangles === 1 ? '' : 's'} · ${s.errors} wrong`);
      setPage(pg.fate === 'in the machine' ? (c.errors || c.tangles ? 'spoilt: use a fresh sheet' : 'clean so far') : pg.fate === 'with the messenger' ? 'with the messenger boy' : `delivered to ${pg.destination}`);
      sendBtn.disabled = pg.fate === 'with the messenger';
      autoBtn.textContent = model.typing ? 'Stop the typist' : 'Type it for me';
    },
    dispose() {
      for (const off of offs) off();
      kbView.dispose();
      bars.dispose();
      carView.dispose();
      journey?.dispose();
      cordMat.dispose();
      glowRing.geometry.dispose();
      (glowRing.material as THREE.Material).dispose();
    },
  };
}
