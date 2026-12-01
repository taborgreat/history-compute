/**
 * C1's bench: a silk weaver's workshop in Lyon.
 *
 *   right of centre: the hand loom, the Jacquard head on top, its card chain over the cylinder
 *   left:            the point paper on its board, and the card cutter at his steel plates
 *   front right:     the ribbon, cut off and laid on the table
 *
 * The loom is a tabletop model (about a third of a hand loom's size) with its
 * 16 threads spread wide; the people are figures to its scale. Everything is
 * posed from the model at sim.now.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { FLOW, defineMaterial, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { buildPunchView, cardSize, ChainView } from '../../parts/punched-card/view';
import { h } from '../../ui/dom';
import { readWoven, THREADS } from './font';
import { LOOM_CARD } from './loom';
import type { C1Model } from './model';
import './c1.css';

defineMaterial('c1-loom-wood', { color: 0x7a5232, metalness: 0, roughness: 0.75 });
defineMaterial('c1-warp', { color: 0x2b3f6b, metalness: 0, roughness: 0.6 });
defineMaterial('c1-weft', { color: 0xe9dcb8, metalness: 0, roughness: 0.7 });
defineMaterial('c1-cord', { color: 0xcdbf9a, metalness: 0, roughness: 0.9 });
defineMaterial('c1-wire', { color: 0xaeb3b8, metalness: 0.85, roughness: 0.3 });

type V3 = [number, number, number];

/** Where the loom stands, and its parts in the loom's own frame (metres). */
const LOOM_AT: V3 = [0.12, 0, -0.08];
const PITCH = 0.01; // between warp threads on the bench (spread wide to see each one)
const WARP_Y = 0.24;
const SHED = 0.034;
const Z_BACK = -0.3;
const Z_HEDDLE = -0.07;
const Z_FELL = 0.1;
const Z_BREAST = 0.27;
const PICK_LEN = 0.008;
const HEAD_Y = 0.52;
const HEAD_Z = -0.06;
const tx = (k: number) => (k - (THREADS - 1) / 2) * PITCH;
/** The head: tier t (needle row, 0 at the top) and short row c. */
const hookX = (t: number) => -0.042 + t * 0.012;
const hookZ = (c: number) => -0.013 + c * 0.026;
const needleY = (t: number) => HEAD_Y + 0.118 - t * 0.009;
const BOARD_X = 0.075; // the needle board
const PRISM_HALF = 0.032;
const PRISM_Y = HEAD_Y + 0.0865;
const PRISM_IN_X = BOARD_X + 0.008 + PRISM_HALF;
const PRISM_OUT = 0.03;

const PUNCH_AT: V3 = [-0.68, 0, 0.02];
const BOARD_AT: V3 = [-1.0, 0, -0.18];
const RIBBON_AT: V3 = [-1.2, 0.001, 0.47];

export function buildC1View(ctx: ViewContext, model: C1Model): StationView {
  const { stage, hud, people, sim, audio } = ctx;
  const loom = model.loom;
  const offs: (() => void)[] = [];
  const insideOnly: THREE.Object3D[] = [];
  let inside = false;

  const box = (w: number, hgt: number, d: number, m: THREE.Material, at: V3, parent: THREE.Object3D) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), m);
    b.position.set(...at);
    b.castShadow = true;
    b.receiveShadow = true;
    parent.add(b);
    return b;
  };
  const cyl = (r: number, len: number, m: THREE.Material, axis: 'x' | 'y' | 'z', at: V3, parent: THREE.Object3D, seg = 16) => {
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    if (axis === 'x') g.rotateZ(Math.PI / 2);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    const c = new THREE.Mesh(g, m);
    c.position.set(...at);
    c.castShadow = true;
    parent.add(c);
    return c;
  };
  /** A unit cylinder (height 1 along y) stretched between two points. */
  const UP = new THREE.Vector3(0, 1, 0);
  const tmp = new THREE.Vector3();
  const stretch = (m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) => {
    tmp.subVectors(b, a);
    const len = tmp.length();
    m.position.copy(a).addScaledVector(tmp, 0.5);
    m.scale.set(1, Math.max(1e-5, len), 1);
    if (len > 1e-9) m.quaternion.setFromUnitVectors(UP, tmp.multiplyScalar(1 / len));
  };
  const strand = (r: number, m: THREE.Material, parent: THREE.Object3D) => {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 6), m);
    parent.add(s);
    return s;
  };

  // ======================================================================================
  // the loom
  // ======================================================================================
  const loomG = new THREE.Group();
  loomG.name = 'loom';
  loomG.position.set(...LOOM_AT);
  stage.root.add(loomG);
  const wood = mat('c1-loom-wood');
  for (const x of [-0.2, 0.2]) {
    for (const z of [-0.36, 0.3]) box(0.024, HEAD_Y, 0.024, wood, [x, HEAD_Y / 2, z], loomG);
    box(0.024, 0.024, 0.69, wood, [x, HEAD_Y - 0.012, -0.03], loomG); // side rails
    box(0.02, 0.02, 0.66, wood, [x, 0.06, -0.03], loomG); // bottom rails
  }
  box(0.42, 0.024, 0.024, wood, [0, HEAD_Y - 0.012, -0.36], loomG);
  box(0.42, 0.024, 0.024, wood, [0, HEAD_Y - 0.012, 0.3], loomG);
  // the platform the head stands on
  box(0.26, 0.012, 0.16, wood, [0, HEAD_Y + 0.006, HEAD_Z], loomG);
  // warp beam (back), back rest, breast beam and cloth beam (front)
  const warpBeam = cyl(0.03, 0.36, mat('walnut'), 'x', [0, WARP_Y - 0.06, Z_BACK - 0.04], loomG);
  warpBeam.name = 'warp beam';
  cyl(0.008, 0.38, wood, 'x', [0, WARP_Y, Z_BACK], loomG);
  const breast = box(0.38, 0.016, 0.03, wood, [0, WARP_Y - 0.008, Z_BREAST], loomG);
  breast.name = 'breast beam';
  const clothBeam = cyl(0.022, 0.36, mat('walnut'), 'x', [0, WARP_Y - 0.11, Z_BREAST - 0.02], loomG);
  clothBeam.name = 'cloth beam';
  // the warp wound on its beam
  cyl(0.034, 0.17, mat('c1-warp'), 'x', [0, WARP_Y - 0.06, Z_BACK - 0.04], loomG);

  // ---- the warp: 16 threads, each in two pieces (beam to heddle eye, eye to the fell) ----
  const warpMat = mat('c1-warp');
  const warpLitMat = new THREE.MeshStandardMaterial({ color: 0x2b3f6b, emissive: new THREE.Color(FLOW.mark), emissiveIntensity: 0, roughness: 0.6 });
  const warpBack: THREE.Mesh[] = [];
  const warpFront: THREE.Mesh[] = [];
  for (let k = 0; k < THREADS; k++) {
    warpBack.push(strand(0.0011, warpMat, loomG));
    warpFront.push(strand(0.0011, warpMat, loomG));
  }

  // ---- heddles (mails), lingoes, harness cords, the comber board ----
  const heddleG = new THREE.Group();
  heddleG.name = 'heddles';
  loomG.add(heddleG);
  const heddles: THREE.Group[] = [];
  const wire = mat('c1-wire');
  for (let k = 0; k < THREADS; k++) {
    const g = new THREE.Group();
    g.position.set(tx(k), 0, Z_HEDDLE);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.0006, 0.0006, 0.14, 4), wire);
    top.position.y = WARP_Y + 0.075;
    const bottom = new THREE.Mesh(new THREE.CylinderGeometry(0.0006, 0.0006, 0.12, 4), wire);
    bottom.position.y = WARP_Y - 0.065;
    const eye = new THREE.Mesh(new THREE.TorusGeometry(0.003, 0.0007, 6, 10), mat('brass'));
    eye.position.y = WARP_Y;
    const lingo = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.05, 6), mat('iron-dark'));
    lingo.position.y = WARP_Y - 0.15;
    g.add(top, bottom, eye, lingo);
    heddleG.add(g);
    heddles.push(g);
  }
  const comber = box(0.2, 0.008, 0.05, wood, [0, WARP_Y + 0.2, Z_HEDDLE], loomG);
  comber.name = 'comber board';
  stage.tagPart(comber, 'comber-board', undefined, { name: 'Comber board', rule: 'A board drilled with a hole for every harness cord, which spreads the cords from the hooks above across the width of the warp, so each hook lifts the thread (or threads) it is tied to.' });
  const cordMat = mat('c1-cord');
  const cordLitMat = new THREE.MeshBasicMaterial({ color: FLOW.mark, toneMapped: false });
  const cordsUpper: THREE.Mesh[] = [];
  const cordsLower: THREE.Mesh[] = [];
  for (let k = 0; k < THREADS; k++) {
    cordsUpper.push(strand(0.0005, cordMat, loomG));
    cordsLower.push(strand(0.0005, cordMat, loomG));
  }

  // ---- the batten (hung from above), with the reed and the shuttle race ----
  const batten = new THREE.Group();
  batten.name = 'batten';
  batten.position.set(0, HEAD_Y - 0.02, 0.06);
  loomG.add(batten);
  const swordL = HEAD_Y - 0.02 - (WARP_Y - 0.02);
  for (const x of [-0.17, 0.17]) box(0.014, swordL, 0.014, wood, [x, -swordL / 2, 0], batten);
  box(0.36, 0.018, 0.03, wood, [0, -swordL, 0.008], batten); // the race board
  box(0.36, 0.012, 0.012, wood, [0, -swordL + 0.06, 0], batten); // the reed's cap
  for (let k = 0; k <= THREADS; k++) box(0.0012, 0.05, 0.004, mat('brass-dark'), [tx(k) - PITCH / 2, -swordL + 0.033, 0], batten);
  stage.tagPart(batten, 'batten', () => ({ position: loom.batten.at() > 0.5 ? 'beating the weft in' : 'back' }), { name: 'Batten and reed', rule: 'The weaver swings the batten forward after every pick: its reed, a comb with the warp threads between its dents, pushes the new weft thread against the cloth (the fell) and keeps the threads evenly spaced.' });

  // ---- the shuttle ----
  const shuttle = new THREE.Group();
  shuttle.name = 'shuttle';
  const shBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.0065, 0.045, 4, 10).rotateZ(Math.PI / 2), mat('mahogany'));
  shBody.castShadow = true;
  const pirn = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.03, 8).rotateZ(Math.PI / 2), mat('c1-weft'));
  pirn.position.y = 0.004;
  shuttle.add(shBody, pirn);
  loomG.add(shuttle);
  stage.tagPart(shuttle, 'shuttle', () => ({ side: loom.shuttle.target > 0 ? 'right' : 'left' }), { name: 'Shuttle', rule: 'A boat of wood carrying a bobbin of weft. The weaver throws it through the shed, the gap between the lifted threads and the ones left down, laying one weft thread across the warp: one pick.' });

  // ---- the treadle ----
  const treadle = new THREE.Group();
  treadle.name = 'treadle';
  treadle.position.set(0.05, 0.03, 0.2);
  box(0.03, 0.012, 0.3, wood, [0, 0, -0.15], treadle);
  loomG.add(treadle);
  stage.interact(treadle, { onClick: () => model.pick(), cursor: 'pointer' });

  // ---- the woven cloth on the loom: the newest pick at the fell ----
  const clothLen = Z_BREAST - Z_FELL;
  const cloth = stage.surface({ width: THREADS * PITCH, height: clothLen, pxPerMetre: 1800, name: 'cloth' });
  const clothMat = cloth.mesh.material as THREE.MeshStandardMaterial;
  clothMat.transparent = true;
  clothMat.alphaTest = 0.5;
  cloth.mesh.rotation.x = -Math.PI / 2;
  cloth.mesh.position.set(0, WARP_Y + 0.0006, (Z_FELL + Z_BREAST) / 2);
  loomG.add(cloth.mesh);
  let clothKey = '';
  const drawCloth = () => {
    const n = loom.cloth.length;
    const key = `${n}`;
    if (key === clothKey) return;
    clothKey = key;
    const g = cloth.ctx;
    const W = cloth.canvas.width;
    const H = cloth.canvas.height;
    const rows = Math.ceil(clothLen / PICK_LEN);
    const ph = H / rows;
    const cw = W / THREADS;
    g.clearRect(0, 0, W, H);
    for (let i = 0; i < rows; i++) {
      const p = loom.cloth[n - 1 - i];
      if (!p) break;
      const y = i * ph; // row 0 (top of the canvas) is the fell: the newest pick
      for (let k = 0; k < THREADS; k++) {
        g.fillStyle = p.lifted[k] ? '#2b3f6b' : '#efe3c2';
        g.fillRect(k * cw, y, cw, ph);
        g.fillStyle = p.lifted[k] ? 'rgba(255,255,255,0.08)' : 'rgba(120,90,40,0.12)';
        g.fillRect(k * cw, y + ph * 0.75, cw, ph * 0.25);
      }
    }
    cloth.update();
  };

  // ======================================================================================
  // the Jacquard head
  // ======================================================================================
  const head = new THREE.Group();
  head.name = 'jacquard-head';
  head.position.set(0, 0, HEAD_Z);
  loomG.add(head);
  // the frame, a casing: see-through in the Inside lens
  const casing = new THREE.Group();
  casing.userData.casing = true;
  head.add(casing);
  box(0.004, 0.2, 0.11, wood, [-0.1, HEAD_Y + 0.1, 0], casing);
  box(0.2, 0.004, 0.11, wood, [0, HEAD_Y + 0.202, 0], casing);
  box(0.2, 0.2, 0.004, wood, [0, HEAD_Y + 0.1, -0.055], casing);
  box(0.2, 0.2, 0.004, wood, [0, HEAD_Y + 0.1, 0.055], casing);
  stage.tagPart(head, 'jacquard-head', () => ({
    'card pressed': loom.pressed ? `card ${loom.chain.indexOf(loom.pressed) + 1}` : '—',
    'needles in holes': loom.felt ? loom.felt.filter(Boolean).length : '—',
    'hooks on the griffe': loom.selected.filter(Boolean).length,
    griffe: loom.griffe.at() > 0.5 ? 'up' : 'down',
  }), { name: 'Jacquard head', rule: 'Sixteen needles in rows of eight, each with an eye round an upright hook; springs behind push them forward. The cylinder presses a card to the needle points: a needle at a hole goes in and stays, so its hook stays over a blade of the griffe; a needle meeting card is pushed back and pushes its hook off the blade. The griffe rises and lifts only the hooks still over it, and each lifted hook lifts its thread.' });
  // the needle board and the spring box
  const board = box(0.006, 0.09, 0.07, wood, [BOARD_X + 0.003, needleY(3.5), 0], head);
  board.name = 'needle board';
  const springBox = box(0.016, 0.09, 0.07, mat('brass-dark'), [-0.078, needleY(3.5), 0], head);
  springBox.name = 'spring box';
  stage.tagPart(springBox, 'spring-box', undefined, { name: 'Spring box', rule: 'A spring behind every needle holds it forward against the card. A needle pushed back by the card compresses its spring; when the cylinder swings away, the spring pushes it forward again.' });
  // needles: tier t, short row c; a needle pushed back moves toward the spring box
  const needleMats = { rest: mat('c1-wire'), hole: new THREE.MeshBasicMaterial({ color: FLOW.mark, toneMapped: false }), card: new THREE.MeshBasicMaterial({ color: 0xff9b54, toneMapped: false }) };
  const needles: { mesh: THREE.Mesh; eye: THREE.Mesh; hook: number }[] = [];
  const needleLen = BOARD_X + 0.009 + 0.07;
  for (let c = 0; c < 2; c++)
    for (let t = 0; t < 8; t++) {
      const k = c * 8 + t;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0008, 0.0008, needleLen, 5).rotateZ(Math.PI / 2), needleMats.rest);
      m.position.set(-0.07 + needleLen / 2, needleY(t), hookZ(c));
      const eye = new THREE.Mesh(new THREE.TorusGeometry(0.0025, 0.0006, 5, 10).rotateX(Math.PI / 2), needleMats.rest);
      eye.position.set(hookX(t), needleY(t), hookZ(c));
      head.add(m, eye);
      needles.push({ mesh: m, eye, hook: k });
    }
  // hooks: upright wires with the bend at the top over the griffe blade
  const hookMats = { rest: mat('steel'), lifted: new THREE.MeshBasicMaterial({ color: FLOW.mark, toneMapped: false }) };
  const hooks: { g: THREE.Group; parts: THREE.Mesh[]; k: number; t: number; c: number }[] = [];
  for (let c = 0; c < 2; c++)
    for (let t = 0; t < 8; t++) {
      const k = c * 8 + t;
      const g = new THREE.Group();
      g.position.set(hookX(t), HEAD_Y + 0.02, hookZ(c));
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0009, 0.0009, 0.135, 5), hookMats.rest);
      stem.position.y = 0.0675;
      const bend = new THREE.Mesh(new THREE.CylinderGeometry(0.0009, 0.0009, 0.007, 5).rotateZ(Math.PI / 2), hookMats.rest);
      bend.position.set(0.0035, 0.135, 0);
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.0009, 0.0009, 0.006, 5), hookMats.rest);
      tip.position.set(0.007, 0.132, 0);
      g.add(stem, bend, tip);
      head.add(g);
      hooks.push({ g, parts: [stem, bend, tip], k, t, c });
    }
  // the griffe: eight blades, one under each tier's hooks
  const griffe = new THREE.Group();
  griffe.name = 'griffe';
  head.add(griffe);
  for (let t = 0; t < 8; t++) box(0.003, 0.006, 0.07, mat('iron'), [hookX(t) + 0.006, HEAD_Y + 0.02 + 0.126, 0], griffe);
  box(0.11, 0.006, 0.006, mat('iron'), [0.0, HEAD_Y + 0.02 + 0.13, 0.038], griffe);
  box(0.11, 0.006, 0.006, mat('iron'), [0.0, HEAD_Y + 0.02 + 0.13, -0.038], griffe);
  stage.tagPart(griffe, 'griffe', () => ({ lift: `${Math.round(loom.griffe.at() * 100)}%`, 'hooks it carries': loom.selected.filter(Boolean).length }), { name: 'Griffe', rule: 'A frame of eight blades that rises and falls once a pick, worked by the weaver’s treadle. It catches every hook still standing over its blade and lifts it; a hook pushed off its blade by its needle stays down.' });

  // ---- the cylinder (a square prism) and the card chain ----
  const prism = new THREE.Group();
  prism.name = 'cylinder';
  head.add(prism);
  const prismBody = new THREE.Mesh(new THREE.BoxGeometry(PRISM_HALF * 2 - 0.002, PRISM_HALF * 2 - 0.002, 0.07), mat('wood'));
  prismBody.castShadow = true;
  prism.add(prismBody);
  for (const z of [-0.0365, 0.0365]) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(PRISM_HALF * 2 + 0.004, PRISM_HALF * 2 + 0.004, 0.004), mat('iron'));
    cap.position.z = z;
    prism.add(cap);
  }
  stage.tagPart(prism, 'card-reader', () => ({
    'card on the face': loom.chain.length ? `card ${(loom.position % loom.chain.length) + 1} of ${loom.chain.length}` : '—',
    pressing: loom.pressed !== null,
    'cards felt': loom.needles.count,
  }));
  // the chain: cards before and after the one at the needles, posed along the prism and two hanging strands
  const SLOTS_BEFORE = 5;
  const SLOTS = 12;
  const [cardL, cardW] = cardSize(LOOM_CARD);
  const chainView = new ChainView(loom.chain, LOOM_CARD, SLOTS, { name: 'card-chain' });
  head.add(chainView.object);
  stage.tagPart(chainView.object, 'punched-card', () => ({ cards: loom.chain.length, 'laced in a loop': loom.chain.loop, 'holes in the chain': loom.chain.holes, spells: readWoven(loom.chain.cards.map((c) => c.pattern())).replace(/�/g, '?') || '—' }));
  const prismCentre = new THREE.Vector3();
  const qY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
  const Z = new THREE.Vector3(0, 0, 1);
  /**
   * Pose a card at place s along the chain (0: the face toward the needles; 1: the top face;
   * 2: the outer face; −1: the bottom face; beyond: hanging below). On a face with outward
   * direction θ the card's face looks along θ, its long side along the prism, row 1 (the top
   * tier of needles) uppermost when it is at the needles.
   */
  const placeCard = (s: number, obj: THREE.Object3D) => {
    const orient = (theta: number) => obj.quaternion.setFromAxisAngle(Z, theta - Math.PI).multiply(qY);
    if (s >= -1.5 && s <= 2.5) {
      const theta = Math.PI - s * (Math.PI / 2);
      const r = PRISM_HALF + 0.0015;
      obj.position.set(prismCentre.x + Math.cos(theta) * r, prismCentre.y + Math.sin(theta) * r, prismCentre.z);
      orient(theta);
      return;
    }
    if (s > 2.5) {
      // still to come: hanging below the outer face
      const d = s - 2.5;
      obj.position.set(prismCentre.x + PRISM_HALF + 0.004 + d * 0.004, prismCentre.y - PRISM_HALF - d * (cardW + 0.003), prismCentre.z);
      orient(0);
      return;
    }
    // read: hanging below the bottom face, toward the loom
    const d = -1.5 - s;
    obj.position.set(prismCentre.x - PRISM_HALF * 0.5 - d * 0.003, prismCentre.y - PRISM_HALF - 0.006 - d * (cardW + 0.003), prismCentre.z);
    orient(Math.PI);
  };

  // ======================================================================================
  // the card cutter's table: the plates, the point paper on its board
  // ======================================================================================
  const cutterTable = new THREE.Group();
  cutterTable.name = 'card-punch';
  cutterTable.position.set(...PUNCH_AT);
  stage.root.add(cutterTable);
  const pv = buildPunchView(stage, model.cutter, LOOM_CARD, { name: 'card-punch' });
  pv.object.position.set(0, 0, 0);
  cutterTable.add(pv.object);
  // a stack of blank cards beside the plates
  const blanks = box(cardL, 0.03, cardW, mat('card-stack'), [-0.11, 0.015, 0.0], cutterTable);
  blanks.name = 'blank cards';
  // the mallet
  const mallet = new THREE.Group();
  const malletHead = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.04, 12).rotateZ(Math.PI / 2), mat('walnut'));
  const malletHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.09, 6), mat('wood'));
  malletHandle.position.y = -0.045;
  mallet.add(malletHead, malletHandle);
  mallet.position.set(0.09, 0.02, 0.03);
  mallet.rotation.z = Math.PI / 2;
  cutterTable.add(mallet);

  // the point paper, on an easel
  const easel = new THREE.Group();
  easel.name = 'point paper';
  easel.position.set(...BOARD_AT);
  stage.root.add(easel);
  box(0.24, 0.32, 0.012, wood, [0, 0.2, 0], easel).rotation.x = -0.25;
  const pp = stage.surface({ width: 0.2, height: 0.28, pxPerMetre: 1600, name: 'the point paper' });
  pp.mesh.position.set(0, 0.2, 0.008);
  pp.mesh.rotation.x = -0.25;
  easel.add(pp.mesh);
  box(0.012, 0.36, 0.012, wood, [-0.1, 0.17, -0.06], easel).rotation.x = 0.3;
  box(0.012, 0.36, 0.012, wood, [0.1, 0.17, -0.06], easel).rotation.x = 0.3;
  let ppKey = '';
  const drawPaper = () => {
    const rows = model.design.rows;
    const cutRow = model.cutting ? model.loom.chain.length : -1;
    const key = `${model.design.version}:${cutRow}`;
    if (key === ppKey) return;
    ppKey = key;
    const g = pp.ctx;
    const W = pp.canvas.width;
    const H = pp.canvas.height;
    g.fillStyle = '#f3ecd8';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#5a4630';
    g.font = `${Math.round(H * 0.04)}px Georgia, serif`;
    g.fillText('Mise en carte', W * 0.05, H * 0.05);
    const show = 44;
    const first = cutRow >= 0 ? Math.max(0, cutRow - 20) : 0;
    const cell = Math.min((W * 0.86) / THREADS, (H * 0.88) / show);
    const x0 = (W - cell * THREADS) / 2;
    const y0 = H * 0.08;
    for (let i = 0; i < show; i++) {
      const r = rows[first + i];
      if (!r) break;
      for (let k = 0; k < THREADS; k++) {
        g.fillStyle = r[k] ? '#2b3f6b' : '#fbf6e8';
        g.fillRect(x0 + k * cell, y0 + i * cell, cell - 1, cell - 1);
      }
      if (first + i === cutRow) {
        g.strokeStyle = '#d06a1a';
        g.lineWidth = 3;
        g.strokeRect(x0 - 2, y0 + i * cell - 1, cell * THREADS + 2, cell + 1);
      }
    }
    // the squares are grouped in eights, as on point paper
    g.strokeStyle = 'rgba(120, 40, 30, 0.6)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x0 + 8 * cell - 0.5, y0);
    g.lineTo(x0 + 8 * cell - 0.5, y0 + show * cell);
    g.stroke();
    pp.update();
  };

  // ======================================================================================
  // the ribbon, cut off and laid on the table
  // ======================================================================================
  const ribbonSurf = stage.surface({ width: 1.0, height: 0.16, pxPerMetre: 1400, name: 'ribbon' });
  ribbonSurf.mesh.rotation.x = -Math.PI / 2;
  ribbonSurf.mesh.position.set(RIBBON_AT[0] + 0.5, RIBBON_AT[1], RIBBON_AT[2]);
  const ribbonMat = ribbonSurf.mesh.material as THREE.MeshStandardMaterial;
  ribbonMat.transparent = true;
  ribbonMat.alphaTest = 0.5;
  const ribbon = new THREE.Group();
  ribbon.name = 'ribbon';
  ribbon.add(ribbonSurf.mesh);
  stage.root.add(ribbon);
  const ribbonLabel = stage.label(ribbon, '', { offset: [RIBBON_AT[0] + 0.5, 0.05, RIBBON_AT[2] - 0.1] });
  let ribbonKey = '';
  const drawRibbon = () => {
    const last = loom.ribbons[loom.ribbons.length - 1];
    const picks = last ? last.picks : [];
    const key = `${loom.ribbons.length}`;
    if (key === ribbonKey) return;
    ribbonKey = key;
    const g = ribbonSurf.ctx;
    const W = ribbonSurf.canvas.width;
    const H = ribbonSurf.canvas.height;
    g.clearRect(0, 0, W, H);
    ribbonLabel.el.style.visibility = picks.length ? 'visible' : 'hidden';
    if (!picks.length) {
      ribbonLabel.set('');
      ribbonSurf.update();
      return;
    }
    // laid with the first pick at the left and thread 1 along the far edge, so the letters read left to right
    const scale = Math.min(1, 1.0 / (picks.length * PICK_LEN));
    const pw = (PICK_LEN * scale * W) / 1.0;
    const th = (PITCH * scale * W) / 1.0;
    const top = (H - th * THREADS) / 2;
    const left = (W - picks.length * pw) / 2;
    picks.forEach((p, i) => {
      for (let k = 0; k < THREADS; k++) {
        g.fillStyle = p[k] ? '#2b3f6b' : '#efe3c2';
        g.fillRect(left + i * pw, top + k * th, pw + 0.5, th + 0.5);
      }
    });
    ribbonLabel.set(last.text ? `the ribbon: «${last.text.replace(/�/g, '?')}»` : 'the ribbon');
    ribbonSurf.update();
  };

  // ======================================================================================
  // people
  // ======================================================================================
  const weaver = people.figure({ name: 'the weaver', role: 'seated', position: [LOOM_AT[0] + 0.02, 0, LOOM_AT[2] + 0.5], scale: 1.4 }) as PersonFigureExt;
  weaver.setSeated(true);
  weaver.face(Math.PI, 0);
  weaver.do('press', { drive: () => loom.griffe.at() });
  const battenGrip = new THREE.Vector3();
  weaver.reach(() => {
    battenGrip.set(0.12, WARP_Y - 0.0, 0.06 + 0.05 * loom.batten.at());
    return loomG.localToWorld(battenGrip.clone());
  }, 'right');
  const cutterFig = people.figure({ name: 'the card cutter', role: 'seated clerk', position: [PUNCH_AT[0], 0, PUNCH_AT[2] - 0.2], scale: 1.4 }) as PersonFigureExt;
  cutterFig.setSeated(true);
  cutterFig.face(0, 0);
  let cutterDoing = '';

  // ======================================================================================
  // labels (Inside), sounds, the HUD
  // ======================================================================================
  const label = (obj: THREE.Object3D, text: string, offset: V3) => stage.label(obj, text, { inside: true, offset });
  label(head, 'needles', [0.02, HEAD_Y + 0.135, 0.07]);
  label(head, 'hooks', [-0.06, HEAD_Y + 0.17, 0.07]);
  label(head, 'griffe', [-0.075, HEAD_Y + 0.155, -0.06]);
  label(head, 'spring box', [-0.09, HEAD_Y + 0.05, 0]);
  label(prism, 'cylinder', [0, 0.045, 0.04]);
  label(heddleG, 'heddles', [0.1, WARP_Y + 0.07, 0]);
  label(comber, 'comber board', [0.13, 0.01, 0]);
  label(shuttle, 'shuttle', [0, 0.02, 0]);
  label(batten, 'batten and reed', [0.2, -swordL + 0.05, 0]);
  label(loomG, 'the cloth', [0, WARP_Y + 0.02, (Z_FELL + Z_BREAST) / 2]);
  label(loomG, 'warp beam', [0.2, WARP_Y - 0.06, Z_BACK - 0.04]);

  const panel = hud.panel({ title: 'The Jacquard loom', corner: 'br', className: 'c1-hud' });
  const setCard = hud.readout(panel, 'Card on the cylinder', '');
  const setLift = hud.readout(panel, 'Threads lifted', '');
  const setPicks = hud.readout(panel, 'Picks woven', '');
  const setChain = hud.readout(panel, 'The chain spells', '');
  const setCutter = hud.readout(panel, 'Card cutter', '');
  const row = (...els: HTMLElement[]) => panel.append(h('div', { class: 'c1-row' }, ...els));
  const btn = (label: string, fn: () => void, title: string, primary = false) => h('button', { class: 'btn small' + (primary ? ' primary' : ''), title, onclick: fn }, label);
  row(
    btn('Weave the chain', () => model.weave(), 'The weaver works the treadle, shuttle and batten through every card (W)', true),
    btn('One pick', () => model.pick(), 'One card, one pick (space, or click the treadle)'),
    btn('Stop', () => model.stop(), 'Stop after this pick'),
  );
  row(
    btn('Cut the ribbon, give it', () => {
      const r = model.giveRibbon();
      hud.toast(r ? `You set off with the ribbon: «${r.text.replace(/�/g, '?') || 'a pattern'}»` : 'Nothing woven since the last cut');
    }, 'Cut off what has been woven and carry it to your friend across Lyon'),
    btn('Back to card 1', () => model.rewind(), 'Turn the cylinder back to the first card, to weave it again'),
  );
  panel.append(h('div', { class: 'c1-hint' }, 'Punch cards, draw on the point paper and re-lace the chain in the Code lens. Space: one pick. W: weave the chain.'));

  stage.keys.on(' ', { down: () => model.pick() });
  stage.keys.on('w', { down: () => model.weave() });

  let rate = 1;
  let lastSim = sim.now;
  let lastSound = 0;
  const sound = (name: 'thunk' | 'click' | 'tick' | 'punch', volume = 0.3) => {
    const now = performance.now();
    if (rate > 4 || now - lastSound < 30) return;
    lastSound = now;
    audio.play(name, { volume });
  };
  offs.push(loom.picked.on(() => sound('thunk', 0.35)));
  offs.push(loom.needles.sensed.on(() => sound('click', 0.18)));
  offs.push(model.cutter.punched.on(() => sound('punch', 0.25)));

  // ---- camera views ----
  const W = (x: number, y: number, z: number): V3 => [LOOM_AT[0] + x, y, LOOM_AT[2] + z];
  stage.addView('The workshop', { position: [-0.15, 0.95, 1.55], target: [-0.2, 0.2, 0] });
  stage.addView('The loom', { position: W(0.62, 1.02, 0.78), target: W(-0.04, 0.3, -0.08) });
  stage.addView('The Jacquard head', { position: W(0.34, 0.78, 0.36), target: W(0.03, HEAD_Y + 0.08, HEAD_Z) });
  stage.addView('Inside: needles and hooks', { position: W(0.2, HEAD_Y + 0.17, 0.22), target: W(0.03, HEAD_Y + 0.08, HEAD_Z) });
  stage.addView('The cards', { position: W(0.42, HEAD_Y + 0.05, 0.12), target: W(0.12, HEAD_Y + 0.02, HEAD_Z) });
  stage.addView('The shed and the cloth', { position: W(0.16, 0.42, 0.42), target: W(0, WARP_Y, 0.02) });
  stage.addView('The card cutter', { position: [PUNCH_AT[0] - 0.05, 0.42, PUNCH_AT[2] + 0.42], target: [PUNCH_AT[0] - 0.12, 0.06, PUNCH_AT[2] - 0.06] });
  stage.addView('The ribbon', { position: [RIBBON_AT[0] + 0.5, 0.55, RIBBON_AT[2] + 0.45], target: [RIBBON_AT[0] + 0.5, 0, RIBBON_AT[2]] });
  stage.setView('The loom', false);

  stage.onMode((m) => {
    inside = m === 'inside';
    for (const o of insideOnly) o.visible = inside;
    pv.setInside(inside);
  });

  // ======================================================================================
  // pose from the model, every frame
  // ======================================================================================
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  return {
    frame(dt) {
      rate = dt > 0 ? (sim.now - lastSim) / 1e6 / dt : rate;
      lastSim = sim.now;
      const lift = loom.griffe.at();
      // the shed: each thread at its heddle eye
      for (let k = 0; k < THREADS; k++) {
        const up = loom.lift(k) * SHED;
        heddles[k].position.y = up;
        const lit = inside && up > 0.001;
        a.set(tx(k), WARP_Y, Z_BACK);
        b.set(tx(k), WARP_Y + up, Z_HEDDLE);
        stretch(warpBack[k], a, b);
        a.set(tx(k), WARP_Y, Z_FELL + 0.0 * loom.batten.at());
        stretch(warpFront[k], b, a);
        warpBack[k].material = warpFront[k].material = lit ? warpLitMat : warpMat;
        // the harness: hook bottom → comber board → heddle top
        const t = k % 8;
        const c = Math.floor(k / 8);
        const hookLift = loom.lift(k) * 0.03;
        a.set(hookX(t), HEAD_Y + 0.02 + hookLift, HEAD_Z + hookZ(c));
        b.set(tx(k), WARP_Y + 0.2, Z_HEDDLE);
        stretch(cordsUpper[k], a, b);
        a.set(tx(k), WARP_Y + 0.145 + up, Z_HEDDLE);
        stretch(cordsLower[k], b, a);
        cordsUpper[k].material = cordsLower[k].material = lit ? cordLitMat : cordMat;
      }
      warpLitMat.emissiveIntensity = inside ? 0.6 : 0;
      // the head: the cylinder in or out, turning; needles pushed back where the card has no hole
      const pressIn = loom.cylinder.at();
      const turn = loom.turn.at();
      prismCentre.set(PRISM_IN_X + PRISM_OUT * (1 - pressIn), PRISM_Y, 0);
      prism.position.copy(prismCentre);
      prism.rotation.z = turn * (Math.PI / 2);
      const pressed = loom.pressed;
      for (const n of needles) {
        const hole = pressed ? pressed.hasAt(n.hook) : true;
        const back = pressed && !hole ? 0.006 * pressIn : 0;
        n.mesh.position.x = -0.07 + needleLen / 2 - back;
        n.eye.position.x = hookX(n.hook % 8) - back;
        const m = !inside || !pressed || pressIn < 0.5 ? needleMats.rest : hole ? needleMats.hole : needleMats.card;
        n.mesh.material = m;
        n.eye.material = m;
      }
      for (const hk of hooks) {
        const pushed = pressed && !pressed.hasAt(hk.k) ? 0.006 * pressIn : 0;
        hk.g.position.x = hookX(hk.t) - pushed;
        hk.g.position.y = HEAD_Y + 0.02 + loom.lift(hk.k) * 0.03;
        const m = inside && loom.lift(hk.k) > 0.05 ? hookMats.lifted : hookMats.rest;
        for (const p of hk.parts) p.material = m;
      }
      griffe.position.y = lift * 0.03;
      // the chain over the prism: where the chain stands, continuously through the quarter turn
      const n = loom.chain.length;
      const f = loom.turn.moving ? 1 + (turn - loom.turn.target) : 0;
      const cont = loom.position + (loom.turn.moving ? (f < 0.5 ? f : f - 1) : 0);
      const first = Math.floor(cont) - SLOTS_BEFORE;
      chainView.show(first, (slot, obj) => placeCard(first + slot - cont, obj));
      chainView.object.visible = n > 0;
      // shuttle, batten, treadle
      const sx = loom.shuttle.at() * 0.2;
      shuttle.position.set(sx, WARP_Y + SHED * 0.35 * Math.min(1, lift * 1.2), 0.035);
      batten.rotation.x = 0.12 * loom.batten.at() + 0.0;
      treadle.rotation.x = 0.14 * lift;
      drawCloth();
      drawPaper();
      drawRibbon();
      pv.update();
      // the card cutter: strikes while the punch is working
      const working = !model.cutter.idle;
      const want = working ? 'press' : 'idle';
      if (want !== cutterDoing) {
        cutterDoing = want;
        if (working) cutterFig.do('press', { drive: () => model.cutter.head.at() });
        else cutterFig.do('idle');
      }
      mallet.position.y = 0.02 + 0.03 * (1 - model.cutter.head.at()) * (working ? 1 : 0);
      // the HUD
      const cur = loom.chain.length ? loom.chain.at(loom.position % loom.chain.length) : undefined;
      setCard(cur ? `${(loom.position % n) + 1} of ${n} · ${cur.count} holes` : 'no cards');
      setLift(loom.selected.some(Boolean) ? loom.selected.map((x, k) => (x ? k + 1 : 0)).filter(Boolean).join(' ') : '—');
      setPicks(`${loom.cloth.length}${loom.cutFrom ? ` (${loom.cloth.length - loom.cutFrom} since the cut)` : ''}`);
      setChain(model.chainText().replace(/�/g, '?') || '—');
      setCutter(model.cutting ? `cutting card ${loom.chain.length + 1} of ${model.design.rows.length}` : `${model.cutter.cards} cards cut`);
    },
    dispose() {
      for (const o of offs) o();
      chainView.dispose();
      pv.dispose();
      weaver.dispose();
      cutterFig.dispose();
      warpLitMat.dispose();
      cordLitMat.dispose();
      needleMats.hole.dispose();
      needleMats.card.dispose();
      hookMats.lifted.dispose();
    },
  };
}
