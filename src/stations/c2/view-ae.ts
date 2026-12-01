/**
 * The Analytical Engine as a diagram on the bench (v3): the store's columns
 * (only those Note G uses), the mill with its two ingress axes and its egress,
 * the two prisms reading the operation cards and the variable cards (the
 * punched-card part), and Lovelace's table on a board behind, its current line
 * marked. Numbers moving between store and mill light the columns they leave
 * and reach.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import { FLOW, mat } from '../../parts/materials';
import { cardSize, ChainView } from '../../parts/punched-card/view';
import type { CardFormat, CardDeck } from '../../parts/punched-card';
import { AnalyticalEngine, bName, OP_CARD, VAR_CARD } from './analytical';
import { tableText } from './noteg';

/** The columns Note G uses: data, working variables, results. */
export const STORE_COLUMNS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 21, 22, 23, 24];

export interface AEView {
  readonly object: THREE.Group;
  /** Lovelace's table on its board. */
  readonly board: THREE.Object3D;
  update(dt: number): void;
  setInside(on: boolean): void;
  dispose(): void;
}

interface Reader {
  prism: THREE.Group;
  chain: ChainView;
  deck: CardDeck;
  format: CardFormat;
}

export function buildAEView(stage: Stage, ae: AnalyticalEngine): AEView {
  const g = new THREE.Group();
  g.name = 'analytical-engine';
  const SP = 0.052;
  const x0 = -0.62;
  const colX = (k: number) => x0 + k * SP + (k >= 13 ? 0.04 : 0);
  const COL_H = 0.2;

  // ---- the store ----
  const store = new THREE.Group();
  store.name = 'store';
  g.add(store);
  const base = new THREE.Mesh(new THREE.BoxGeometry(colX(STORE_COLUMNS.length - 1) - x0 + 0.08, 0.02, 0.12), mat('walnut'));
  base.position.set((x0 + colX(STORE_COLUMNS.length - 1)) / 2, 0.01, 0);
  base.receiveShadow = true;
  store.add(base);
  const plates: { v: number; mesh: THREE.Mesh; surf: ReturnType<Stage['surface']>; colMat: THREE.MeshStandardMaterial; key: string }[] = [];
  STORE_COLUMNS.forEach((v, k) => {
    const colMat = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.85, roughness: 0.35, emissive: new THREE.Color(FLOW.signal), emissiveIntensity: 0 });
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, COL_H, 14), colMat);
    col.position.set(colX(k), 0.02 + COL_H / 2, -0.015);
    col.castShadow = true;
    store.add(col);
    // figure wheels, drawn as rings up the column
    for (let i = 0; i < 9; i++) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.006, 14), mat('brass-dark'));
      ring.position.set(colX(k), 0.04 + i * 0.019, -0.015);
      store.add(ring);
    }
    const surf = stage.surface({ width: 0.046, height: 0.05, pxPerMetre: 4200, name: `V${v}` });
    surf.mesh.position.set(colX(k), 0.05, 0.034);
    surf.mesh.rotation.x = -0.35;
    store.add(surf.mesh);
    plates.push({ v, mesh: col, surf, colMat, key: '' });
  });
  stage.tagPart(store, 'store', () => Object.fromEntries(STORE_COLUMNS.filter((v) => !ae.value(v).isZero).map((v) => [`V${v}`, ae.value(v).toString()])), {
    name: 'The store',
    rule: 'Columns of figure wheels, each holding one number (Babbage planned a thousand, of fifty figures, with a sign wheel on top). A variable card sends a column’s number to the mill, leaving the column as it was or emptying it to zero, and sends a result from the mill back to a column.',
  });
  const drawPlate = (p: (typeof plates)[number]) => {
    const val = ae.value(p.v);
    const key = val.toString();
    if (key === p.key) return;
    p.key = key;
    const c = p.surf.ctx;
    const W = p.surf.canvas.width;
    const H = p.surf.canvas.height;
    c.fillStyle = '#efe6cf';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#5a3d18';
    c.textAlign = 'center';
    c.font = `600 ${Math.round(H * 0.3)}px Georgia, serif`;
    c.fillText(`V${p.v}`, W / 2, H * 0.32);
    c.fillStyle = '#1d1a16';
    const s = val.isZero ? '0' : val.toString();
    c.font = `${Math.round(H * (s.length > 6 ? 0.2 : 0.28))}px "Courier New", monospace`;
    c.fillText(s, W / 2, H * 0.62);
    c.font = `${Math.round(H * 0.15)}px "Courier New", monospace`;
    c.fillStyle = 'rgba(30,26,22,0.7)';
    c.fillText(val.isZero ? '' : val.toDecimal(5), W / 2, H * 0.86);
    p.surf.update();
  };

  // ---- the mill: two ingress axes and the egress, and what it is doing ----
  const mill = new THREE.Group();
  mill.name = 'mill';
  mill.position.set(colX(STORE_COLUMNS.length - 1) + 0.16, 0, 0);
  g.add(mill);
  const millMat = new THREE.MeshStandardMaterial({ color: 0x8a6a2c, metalness: 0.8, roughness: 0.4, emissive: new THREE.Color(FLOW.current), emissiveIntensity: 0 });
  const axes: THREE.Mesh[] = [];
  for (const [k, x] of [[0, -0.05], [1, 0.0], [2, 0.05]] as const) {
    const a = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.26, 16), millMat);
    a.position.set(x, 0.15, -0.02);
    a.castShadow = true;
    mill.add(a);
    axes.push(a);
    void k;
  }
  const millBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.02, 24), mat('walnut'));
  millBase.position.y = 0.01;
  mill.add(millBase);
  const millSurf = stage.surface({ width: 0.17, height: 0.07, pxPerMetre: 2600, name: 'mill dial' });
  millSurf.mesh.position.set(0, 0.06, 0.07);
  millSurf.mesh.rotation.x = -0.3;
  mill.add(millSurf.mesh);
  stage.tagPart(mill, 'mill', () => ({ operation: ae.mill.op ?? '—', 'ingress A': ae.mill.a?.toString() ?? '—', 'ingress B': ae.mill.b?.toString() ?? '—', result: ae.mill.result?.toString() ?? '—' }), {
    name: 'The mill',
    rule: 'Where the numbers are worked on. Two numbers come in from the store on the ingress axes; the operation card says what to do with them (add, subtract, multiply, divide); the result leaves on the egress axis for the store. By Babbage’s estimate an addition took a second, a multiplication or division of fifty-figure numbers a minute.',
  });
  let millKey = '';
  const drawMill = () => {
    const m = ae.mill;
    const key = `${m.stage}|${m.op}|${m.a}|${m.b}|${m.result}`;
    if (key === millKey) return;
    millKey = key;
    const c = millSurf.ctx;
    const W = millSurf.canvas.width;
    const H = millSurf.canvas.height;
    c.fillStyle = '#1b1712';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#f0c86a';
    c.font = `600 ${Math.round(H * 0.22)}px Georgia, serif`;
    c.textAlign = 'center';
    c.fillText(m.stage === 'idle' ? 'the mill' : m.stage === 'cards' ? 'reading the cards' : m.stage === 'working' ? `working: ${m.op}` : 'result to the store', W / 2, H * 0.3);
    c.fillStyle = '#e8e2d4';
    c.font = `${Math.round(H * 0.2)}px "Courier New", monospace`;
    const a = m.a?.toString() ?? '·';
    const b = m.b?.toString() ?? '·';
    const r = m.result?.toString() ?? '';
    c.fillText(`${a} ${m.op ?? ''} ${b}`, W / 2, H * 0.6);
    if (r) c.fillText(`= ${r}`, W / 2, H * 0.88);
    millSurf.update();
  };

  // ---- the two card readers: prisms with their chains ----
  const readers: Reader[] = [];
  const makeReader = (deck: CardDeck, format: CardFormat, z: number, name: string) => {
    const prism = new THREE.Group();
    prism.name = name;
    const [len, wid] = cardSize(format);
    const half = Math.max(wid, 0.03) / 2 + 0.002;
    // the prism's axis runs across the bench (x), so the card being read faces you
    const body = new THREE.Mesh(new THREE.BoxGeometry(len + 0.01, half * 2, half * 2), mat('wood'));
    body.castShadow = true;
    prism.add(body);
    prism.position.set(mill.position.x + 0.2, 0.2, z);
    g.add(prism);
    const chain = new ChainView(deck, format, 9, { name: `${name} cards` });
    g.add(chain.object);
    readers.push({ prism, chain, deck, format });
    return { prism, half, len, wid };
  };
  const opR = makeReader(ae.opChain, OP_CARD, -0.12, 'operation cards');
  const varR = makeReader(ae.varChain, VAR_CARD, 0.06, 'variable cards');
  const labels = [
    stage.label(store, 'the store', { offset: [(x0 + colX(STORE_COLUMNS.length - 1)) / 2, 0.27, 0] }),
    stage.label(mill, 'the mill', { offset: [0, 0.32, 0] }),
    stage.label(readers[0].prism, 'operation cards', { offset: [0, 0.05, 0] }),
    stage.label(readers[1].prism, 'variable cards', { offset: [0, 0.05, 0] }),
  ];
  stage.tagPart(readers[0].prism, 'card-reader', () => ({ 'operation card': ae.next, 'cards read': ae.opReader.count }));
  stage.tagPart(readers[1].prism, 'card-reader', () => ({ 'cards read': ae.varReader.count }));
  const placeChain = (r: Reader, info: { half: number; len: number; wid: number }, at: number) => {
    const first = Math.floor(at) - 3;
    r.chain.show(first, (slot, obj) => {
      const s = first + slot - at;
      obj.quaternion.identity();
      // the card being read is on the front face; the cards to come hang behind the prism, those read in front of it
      if (Math.abs(s) < 0.5) {
        obj.position.set(r.prism.position.x, r.prism.position.y, r.prism.position.z + info.half + 0.002);
        return;
      }
      const side = s > 0 ? -1 : 1;
      const d = Math.abs(s) - 0.5;
      obj.position.set(r.prism.position.x, r.prism.position.y - info.half - 0.004 - d * (info.wid + 0.003), r.prism.position.z + side * (info.half + 0.004 + d * 0.002));
    });
  };

  // ---- Lovelace's table on its board ----
  const board = stage.surface({ width: 0.95, height: 0.5, pxPerMetre: 1500, name: 'note-g' });
  board.mesh.position.set(-0.05, 0.36, -0.34);
  g.add(board.mesh);
  const frameMesh = new THREE.Mesh(new THREE.BoxGeometry(0.99, 0.54, 0.015), mat('walnut'));
  frameMesh.position.set(-0.05, 0.36, -0.35 - 0.008);
  g.add(frameMesh);
  for (const x of [-0.5, 0.4]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.36, 0.02), mat('walnut'));
    leg.position.set(x, 0.18, -0.36);
    g.add(leg);
  }
  stage.tagPart(board.mesh, 'note-g', () => ({ 'next operation': ae.next, pass: ae.pass + 1, n: ae.n, computing: bName(ae.n) }), {
    name: 'Note G (Lovelace, 1843)',
    rule: 'Her "Diagram for the computation by the Engine of the Numbers of Bernoulli": 25 operations, each with the variables acted upon, the variables receiving the result, and which columns are emptied. Operations 13 to 23 are repeated for each further term. The engine runs it card by card.',
  });
  let boardKey = '';
  const drawBoard = () => {
    const key = `${ae.next}|${ae.pass}|${ae.options.op4}|${ae.options.sign}|${ae.log.length}`;
    if (key === boardKey) return;
    boardKey = key;
    const { text, lineOf } = tableText(ae.options);
    const lines = text.split('\n');
    const c = board.ctx;
    const W = board.canvas.width;
    const H = board.canvas.height;
    c.fillStyle = '#f3ecd8';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#3a2a18';
    c.font = `italic ${Math.round(H * 0.04)}px Georgia, serif`;
    c.fillText('Diagram for the computation by the Engine of the Numbers of Bernoulli (A. A. L., 1843)', W * 0.02, H * 0.05);
    const lh = (H * 0.9) / lines.length;
    const cur = ae.log.length && !ae.running && ae.next === 1 ? -1 : lineOf(ae.next);
    c.font = `${Math.round(lh * 0.72)}px "Courier New", monospace`;
    lines.forEach((ln, i) => {
      const y = H * 0.08 + (i + 0.8) * lh;
      if (i + 1 === cur) {
        c.fillStyle = 'rgba(111, 211, 255, 0.35)';
        c.fillRect(0, y - lh * 0.8, W, lh);
      }
      c.fillStyle = i === 0 ? '#6a4a20' : '#1d1a16';
      c.fillText(ln, W * 0.015, y);
    });
    board.update();
  };

  let inside = false;
  return {
    object: g,
    board: board.mesh,
    update() {
      const m = ae.mill;
      const busy = ae.busy;
      for (const p of plates) {
        drawPlate(p);
        const from = busy && (m.stage === 'cards' || m.stage === 'working') && m.from.includes(p.v);
        const to = busy && m.stage === 'returning' && m.to.includes(p.v);
        p.colMat.emissiveIntensity = from || to ? (inside ? 1.2 : 0.5) : 0;
        p.colMat.emissive.setHex(to ? FLOW.mark : FLOW.signal);
      }
      millMat.emissiveIntensity = busy && m.stage === 'working' ? (inside ? 0.9 : 0.35) : 0;
      drawMill();
      drawBoard();
      placeChain(readers[0], opR, ae.next - 1);
      placeChain(readers[1], varR, ae.varPosition);
    },
    setInside(on) {
      inside = on;
    },
    dispose() {
      for (const l of labels) l.dispose();
      for (const r of readers) r.chain.dispose();
      for (const p of plates) p.colMat.dispose();
      millMat.dispose();
    },
  };
}
