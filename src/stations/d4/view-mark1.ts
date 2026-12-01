/**
 * The Harvard Mark I's bench (v3): at the back, a 1:10 model of the whole
 * 15.5-metre front (its glass-fronted cabinets and the drive shaft turning
 * once a cycle); in front, eight of its counters close up, 24 numbered wheels
 * each, turning as numbers are read in; the constant registers' dials; the
 * 24-hole control tape in its reader; typewriter I typing the totals.
 */
import * as THREE from 'three';
import type { CanvasSurface, Stage } from '../../bench/stage';
import { defineMaterial, mat } from '../../parts/materials';
import { block } from '../../parts/wire/view';
import { holesOf, type MarkOne } from './machine-mark1';
import type { D4Model } from './model';
import { CITIES } from './office';

defineMaterial('d4-mk1-steel', { color: 0x9aa1a8, metalness: 0.7, roughness: 0.35 });
defineMaterial('d4-mk1-glass', { color: 0xdfe8ef, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.25, physical: true });
defineMaterial('d4-mk1-black', { color: 0x16171a, metalness: 0.3, roughness: 0.4 });

export interface MarkBench {
  object: THREE.Group;
  typewriterFront: THREE.Vector3;
  update(dt: number): void;
  dispose(): void;
}

/** A shared texture: the digits 0–9 around a wheel, upright on its face. */
function digitTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#efe8d6';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#1d1a16';
  g.font = 'bold 92px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let d = 0; d < 10; d++) {
    g.save();
    g.translate((d + 0.5) * (c.width / 10), c.height / 2);
    g.rotate(Math.PI / 2);
    g.fillText(String(d), 0, 4);
    g.restore();
    g.fillRect((d + 1) * (c.width / 10) - 1, 0, 2, c.height);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildMarkBench(stage: Stage, m: D4Model, label: (o: THREE.Object3D, t: string, off: [number, number, number], cls?: string, inside?: boolean) => { set(t: string): void }): MarkBench {
  const mk = m.mark as MarkOne;
  const g = new THREE.Group();
  g.name = 'mark-i';

  // ---- the whole machine, 1:10, at the back ------------------------------------------------------------------
  const model = new THREE.Group();
  model.position.set(-0.05, 0, -0.56);
  const L = 1.55;
  const base = block(L, 0.012, 0.075, 'd4-mk1-black');
  model.add(base);
  const cabinets = 8;
  for (let i = 0; i < cabinets; i++) {
    const w = L / cabinets - 0.004;
    const x = -L / 2 + (i + 0.5) * (L / cabinets);
    const cab = block(w, 0.23, 0.06, 'd4-mk1-steel');
    cab.position.set(x, 0.012 + 0.115, 0);
    model.add(cab);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.17, 0.002), mat('d4-mk1-glass'));
    glass.position.set(x, 0.14, 0.031);
    model.add(glass);
    // rows of tiny wheels behind the glass
    const rowsBehind = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, 0.15, 0.002), mat('d4-mk1-black'));
    rowsBehind.position.set(x, 0.14, 0.026);
    model.add(rowsBehind);
  }
  // the drive shaft along the back, 50 feet in the real machine
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, L + 0.1, 10), mat('steel'));
  shaft.rotation.z = Math.PI / 2;
  shaft.position.set(0, 0.03, -0.04);
  const shaftMark = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.012, 0.002), mat('d4-mk1-black'));
  shaftMark.position.set(L / 2 + 0.02, 0.03, -0.04);
  model.add(shaft, shaftMark);
  g.add(model);
  label(model, 'the Harvard Mark I, 1:10: 15.5 m long, 2.4 m high', [0, 0.3, 0], 'd4-title');
  stage.tagPart(model, 'relay', () => ({ cycle: '300 ms, 200 lines a minute', counters: '72 of 23 digits (8 here)', relays: 'about 3,500', parts: 'about 765,000' }), { name: 'The Harvard Mark I', rule: 'One long machine of counters, relays and switches, all turned by a 50-foot shaft from a 5-horsepower motor: every counter wheel and cam turns in step with it, one revolution a cycle of 300 ms. The program comes on a punched paper tape; numbers on dial switches, cards and counters.' });

  // ---- eight counters close up: 24 wheels each ----------------------------------------------------------------
  const wheels = new THREE.Group();
  wheels.name = 'counters';
  wheels.position.set(-0.7, 0, -0.04);
  const tex = digitTexture();
  const wheelMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0.05 });
  const R = 0.011;
  const P = 0.026;
  const rowsN = mk.counters.length + 1;
  const counters = [...mk.counters, mk.printCounter];
  const geo = new THREE.CylinderGeometry(R, R, 0.016, 24, 1, false);
  geo.rotateZ(Math.PI / 2);
  const inst = new THREE.InstancedMesh(geo, wheelMat, rowsN * 24);
  inst.frustumCulled = false;
  inst.castShadow = true;
  wheels.add(inst);
  const panelW = 24 * P + 0.05;
  const backing = block(panelW, 0.012, rowsN * 0.036 + 0.03, 'd4-mk1-black');
  backing.position.set(panelW / 2 - P, 0, -((rowsN - 1) * 0.036) / 2);
  wheels.add(backing);
  const rowZ = (j: number) => -(rowsN - 1 - j) * 0.036;
  const wx = (i: number) => (23 - i) * P; // the sign wheel on the left, the units on the right
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler();
  const tmpP = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const rowLabels = counters.map((c, j) => {
    const a = new THREE.Object3D();
    a.position.set(wx(0) + 0.03, 0.02, rowZ(j));
    wheels.add(a);
    return label(a, '', [0.05, 0, 0], j < 4 ? 'd4-word reg' : 'd4-word');
  });
  g.add(wheels);
  label(wheels, '8 of its 72 counters, and the print counter: 23 digits and a sign', [panelW / 2 - P, 0.06, rowZ(0) - 0.035], 'd4-title');
  stage.tagPart(wheels, 'gear', () => Object.fromEntries(counters.map((c) => [c.name, c.value()])), { name: 'A storage counter', rule: 'Twenty-four wheels: 23 decimal digits and a sign. Each turns on its own clutch from the continuously turning drive: to read in a 7 the clutch is engaged at “seven time” and knocked off at “zero time”, seven spots on. Carries go in later in the same cycle. A counter always adds what is read into it.' });

  // ---- the constant registers: dial switches set by hand ---------------------------------------------------------
  const sw = new THREE.Group();
  sw.name = 'switches';
  sw.position.set(0.0, 0, 0.18);
  const nSw = mk.switches.length;
  const swBoard = block(0.36, 0.012, 0.03 * Math.ceil(nSw / 2) + 0.03, 'd4-mk1-black');
  swBoard.position.set(0.16, 0, 0.03 * (Math.ceil(nSw / 2) - 1) * 0.5);
  sw.add(swBoard);
  const dialSurfaces: CanvasSurface[] = [];
  for (let k = 0; k < nSw; k++) {
    const s = stage.surface({ width: 0.16, height: 0.024, pxPerMetre: 3200, name: `constant register ${k + 1}` });
    s.mesh.rotation.x = -Math.PI / 2;
    s.mesh.position.set((k % 2) * 0.18 + 0.08, 0.0125, Math.floor(k / 2) * 0.03);
    sw.add(s.mesh);
    dialSurfaces.push(s);
  }
  g.add(sw);
  label(sw, 'constant registers: dial switches, set by hand', [0.16, 0.05, -0.03], 'd4-tag');
  stage.tagPart(sw, 'switch', () => Object.fromEntries(mk.switches.map((v, k) => [`register ${k + 1}`, v])), { name: 'Constant registers', rule: 'Rows of 24 ten-position dial switches, one row a number, set by hand before the run. Read out onto the bus like a counter, but they never change.' });
  const swSig: string[] = [];
  const drawDials = () => {
    dialSurfaces.forEach((s, k) => {
      const v = mk.switches[k];
      const key = `${v}`;
      if (swSig[k] === key) return;
      swSig[k] = key;
      const c = s.ctx;
      const W = s.canvas.width;
      const H = s.canvas.height;
      c.fillStyle = '#1d1e21';
      c.fillRect(0, 0, W, H);
      const digits = String(v).padStart(6, '0');
      for (let i = 0; i < 6; i++) {
        const x = W * (0.32 + i * 0.11);
        c.beginPath();
        c.arc(x, H / 2, H * 0.38, 0, Math.PI * 2);
        c.fillStyle = '#c8c2b0';
        c.fill();
        c.fillStyle = '#111';
        c.font = `bold ${Math.round(H * 0.5)}px sans-serif`;
        c.textAlign = 'center';
        c.fillText(digits[i], x, H * 0.68);
      }
      c.textAlign = 'left';
      c.fillStyle = '#c8c2b0';
      c.font = `${Math.round(H * 0.4)}px sans-serif`;
      c.fillText(`reg ${k + 1}`, W * 0.03, H * 0.66);
      s.update();
    });
  };

  // ---- the control tape: 24 holes a line ------------------------------------------------------------------------------
  const reader = new THREE.Group();
  reader.name = 'reader';
  reader.position.set(0.72, 0, -0.18);
  const rb = block(0.14, 0.05, 0.11, 'd4-mk1-steel');
  rb.userData.casing = true;
  reader.add(rb);
  const tape = stage.surface({ width: 0.075, height: 0.36, pxPerMetre: 4000, name: 'the control tape' });
  tape.mesh.rotation.x = -Math.PI / 2;
  tape.mesh.position.set(0, 0.052, 0);
  (tape.mesh.material as THREE.MeshStandardMaterial).transparent = true;
  (tape.mesh.material as THREE.MeshStandardMaterial).alphaTest = 0.4;
  reader.add(tape.mesh);
  g.add(reader);
  label(reader, 'the control tape: OUT · IN · MISC', [0, 0.1, 0], 'd4-tag');
  stage.tagPart(reader, 'tape-reader', () => {
    const l = mk.lines[mk.row];
    return { line: mk.row + 1, OUT: l?.out != null ? holesOf(l.out) : '—', IN: l?.in != null ? holesOf(l.in) : '—', MISC: l?.misc != null ? holesOf(l.misc) : '—' };
  }, { name: 'The control tape', rule: 'A paper tape with 24 holes a line, in three fields of eight: OUT (what reads out onto the bus), IN (what reads in from it) and MISC (what to do; blank means plus). The main sequence steps it a line a cycle, 200 lines a minute.' });
  let tapeSig = '';
  const drawTape = () => {
    const row = Math.max(0, mk.tapeTravel.at());
    const key = row.toFixed(3);
    if (key === tapeSig) return;
    tapeSig = key;
    const c = tape.ctx;
    const W = tape.canvas.width;
    const H = tape.canvas.height;
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#ece2bd';
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'destination-out';
    const pitch = H / 50;
    const mid = H / 2;
    for (let r = Math.floor(row) - 26; r <= Math.floor(row) + 26; r++) {
      if (r < 0 || r >= mk.lines.length) continue;
      const y = mid + (r - row) * pitch;
      const holes = mk.holes(mk.lines[r]);
      holes.forEach((on, k) => {
        if (!on) return;
        const x = W * (0.06 + k * 0.038 + Math.floor(k / 8) * 0.03);
        c.beginPath();
        c.arc(x, y, pitch * 0.3, 0, Math.PI * 2);
        c.fill();
      });
      // the feed holes
      c.beginPath();
      c.arc(W * 0.97, y, pitch * 0.15, 0, Math.PI * 2);
      c.fill();
    }
    c.globalCompositeOperation = 'source-over';
    c.strokeStyle = 'rgba(111, 211, 255, 0.95)';
    c.lineWidth = 3;
    c.strokeRect(W * 0.03, mid - pitch / 2, W * 0.94, pitch);
    tape.update();
  };

  // ---- typewriter I ----------------------------------------------------------------------------------------------------
  const tw = new THREE.Group();
  tw.name = 'typewriter';
  tw.position.set(-0.86, 0, 0.18);
  tw.add(block(0.2, 0.05, 0.14, 'walnut'));
  const body = block(0.16, 0.055, 0.1, 'd4-mk1-black');
  body.position.set(0, 0.05 + 0.0275, 0.01);
  tw.add(body);
  const paperS = stage.surface({ width: 0.13, height: 0.11, pxPerMetre: 3600, name: 'typed totals' });
  paperS.mesh.position.set(0, 0.17, -0.04);
  paperS.mesh.rotation.x = -0.2;
  tw.add(paperS.mesh);
  g.add(tw);
  label(tw, 'typewriter I', [0, 0.25, 0], 'd4-tag');
  stage.tagPart(tw, 'typewheel', () => ({ typed: mk.typed.join(', ') || '—', state: mk.state }), { name: 'Typewriter I', rule: 'An IBM electric typewriter whose keys are worked by magnets from the print counter: the machine types its own results, so nothing is lost by copying.' });
  let typedSig = '';
  const drawTyped = () => {
    const key = `${mk.typed.length}|${mk.state}`;
    if (key === typedSig) return;
    typedSig = key;
    const c = paperS.ctx;
    const W = paperS.canvas.width;
    const H = paperS.canvas.height;
    c.fillStyle = '#f2ead6';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#2a2418';
    c.font = `${Math.round(H * 0.08)}px "Courier New", monospace`;
    const labels = [...CITIES, 'THE DAY'];
    mk.typed.forEach((t, i) => c.fillText(`${(labels[i] ?? '').toUpperCase().padEnd(13, ' ')}${t.padStart(6, ' ')}`, W * 0.05, H * (0.14 + i * 0.11)));
    if (mk.state === 'printing') {
      c.fillStyle = '#a8261f';
      c.fillText('▌', W * 0.05, H * (0.14 + mk.typed.length * 0.11));
    }
    paperS.update();
  };

  return {
    object: g,
    typewriterFront: new THREE.Vector3(-0.86, 0, 0.36),
    update() {
      // the wheels: each turned to its digit, through its turning
      let k = 0;
      counters.forEach((c, j) => {
        for (let i = 0; i < 24; i++, k++) {
          const p = c.wheels[i].at();
          // the digit shown faces up and out toward the viewer, as through the machine's windows
          tmpE.set((Math.PI * 2 * (p + 0.5)) / 10 - 0.5, 0, 0);
          tmpQ.setFromEuler(tmpE);
          tmpM.compose(tmpP.set(wx(i), 0.0125 + R, rowZ(j)), tmpQ, one);
          inst.setMatrixAt(k, tmpM);
        }
        rowLabels[j].set(`${c.name} = ${c.value()}${j < 3 ? ` (${CITIES[j]})` : j === 3 ? ' (the day)' : ''}`);
      });
      inst.instanceMatrix.needsUpdate = true;
      shaft.rotation.x = mk.shaft() * Math.PI * 2;
      shaftMark.rotation.x = shaft.rotation.x;
      drawDials();
      drawTape();
      drawTyped();
    },
    dispose() {
      tex.dispose();
      wheelMat.dispose();
    },
  };
}

