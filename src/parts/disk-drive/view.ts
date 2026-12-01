/**
 * The disk file's look, and its Inside view: IBM's 350. Fifty disks, 24 inches
 * across and 0.41 inch apart, turning together on one shaft, behind a window;
 * beside them the access mechanism: a carriage riding up and down a vertical
 * way to the wanted disk, and on it the forked arm that slides in between the
 * disks to the wanted track (it must come right out of the stack before the
 * carriage can move). The heads light while they read or write.
 *
 * Inside: the cabinet's glass goes clear; the track under the head is drawn as
 * a ring on its disk with its five record places, the record being read lit,
 * and the wanted one marked; a magnified strip shows that record's magnetized
 * spots (seven places a character).
 *
 * At scale 1 the disks are real size (24 in); the cabinet is a box round them.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { defineMaterial, FLOW, mat } from '../materials';
import type { DiskFile } from './model';

defineMaterial('disk-oxide', { color: 0x7a4a2a, metalness: 0.35, roughness: 0.45 });
defineMaterial('disk-glass', { color: 0xdfe8ee, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.16, physical: true });
defineMaterial('disk-ibm-blue', { color: 0x30486e, metalness: 0.2, roughness: 0.45 });

const IN = 0.0254;

export interface DiskFileViewOptions {
  name?: string;
  /** 1 = real size (24-inch disks). */
  scale?: number;
  /** The record wanted now (marked on its track). */
  wanted?: () => number | null;
}

export interface DiskFileView extends PartView {
  /** The arm's tip, for a label. */
  readonly armTip: THREE.Object3D;
  readonly stack: THREE.Object3D;
}

export function buildDiskFileView(stage: Stage, file: DiskFile, o: DiskFileViewOptions = {}): DiskFileView {
  const s = file.spec;
  const g = new THREE.Group();
  g.name = o.name ?? 'disk-file';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  const R = (s.diameterIn / 2) * IN;
  const pitch = s.diskPitchIn * IN;
  const base = 0.12; // the bottom disk's height above the floor of the cabinet
  const stackH = (s.disks - 1) * pitch;
  const yOf = (disk: number) => base + stackH - disk * pitch; // disk 0 at the top
  // the cabinet: a plinth, a back, and a glass window round the stack
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.75), mat('disk-ibm-blue'));
  plinth.position.set(0.2, 0.05, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  body.add(plinth);
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.05, 0.75), mat('disk-ibm-blue'));
  top.position.set(0.2, base + stackH + 0.17, 0);
  top.userData.casing = true;
  body.add(top);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.5, stackH + 0.12, 0.75), mat('disk-glass'));
  glass.position.set(0.2, base + stackH / 2 + 0.085, 0);
  glass.userData.casing = true;
  body.add(glass);
  // the shaft and the motor below
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, stackH + 0.18, 16), mat('steel'));
  shaft.position.set(0, base + stackH / 2, 0);
  body.add(shaft);
  // the disks: one instanced mesh, turning with the shaft
  const spin = new THREE.Group();
  body.add(spin);
  const diskGeo = new THREE.CylinderGeometry(R, R, 0.0025, 72);
  const disks = new THREE.InstancedMesh(diskGeo, mat('disk-oxide'), s.disks);
  disks.frustumCulled = false;
  const m4 = new THREE.Matrix4();
  for (let d = 0; d < s.disks; d++) {
    m4.makeTranslation(0, yOf(d), 0);
    disks.setMatrixAt(d, m4);
  }
  disks.castShadow = true;
  spin.add(disks);
  // a mark on the top disk, so the turning shows
  const mark = new THREE.Mesh(new THREE.BoxGeometry(R * 0.9, 0.001, 0.012), mat('brass'));
  mark.position.set(R * 0.5, yOf(0) + 0.0018, 0);
  spin.add(mark);
  // the access mechanism: the vertical way, the carriage, the forked arm
  const wayX = R + 0.16;
  const way = new THREE.Mesh(new THREE.BoxGeometry(0.04, stackH + 0.16, 0.06), mat('iron-dark'));
  way.position.set(wayX + 0.04, base + stackH / 2, 0);
  way.castShadow = true;
  body.add(way);
  const carriage = new THREE.Group();
  body.add(carriage);
  const carBody = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.09), mat('enamel-grey'));
  carBody.position.set(wayX - 0.02, 0, 0);
  carBody.castShadow = true;
  carriage.add(carBody);
  const arm = new THREE.Group();
  carriage.add(arm);
  const armLen = 0.3;
  for (const dy of [-0.0035, 0.0035]) {
    const tine = new THREE.Mesh(new THREE.BoxGeometry(armLen, 0.0015, 0.02), mat('steel'));
    tine.position.set(-armLen / 2, dy, 0);
    arm.add(tine);
  }
  const headMat = new THREE.MeshStandardMaterial({ color: 0x55585c, metalness: 0.6, roughness: 0.4, emissive: new THREE.Color(FLOW.signal), emissiveIntensity: 0 });
  const heads = [-0.0025, 0.0025].map((dy) => {
    const hm = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.0016, 0.014), headMat);
    hm.position.set(-armLen + 0.012, dy, 0);
    arm.add(hm);
    return hm;
  });
  const armTip = new THREE.Object3D();
  armTip.position.set(-armLen, 0, 0);
  arm.add(armTip);
  // the track under the head, drawn on its disk (Inside): its five record places as arcs, a fifth of a turn each
  const n = s.recordsPerFace;
  // drawn through the disks above it (an X-ray of the stack), so the track shows wherever the arm is
  const slotMats = Array.from({ length: n }, () => new THREE.MeshBasicMaterial({ color: 0x5a6070, toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthTest: false }));
  const ringG = new THREE.Group();
  ringG.visible = false;
  spin.add(ringG);
  let slots: THREE.Mesh[] = [];
  let ringR = -1;
  const trackRadius = (track: number) => R - s.trackPitchIn * IN * (track + 1);
  const buildRing = (r: number) => {
    for (const m of slots) {
      ringG.remove(m);
      m.geometry.dispose();
    }
    slots = slotMats.map((sm, k) => {
      // record k comes under the head as the disks turn from k/5 to (k + 1)/5 of a turn
      const m = new THREE.Mesh(new THREE.RingGeometry(r - 0.008, r + 0.008, 24, 1, (2 * Math.PI * k) / n + 0.03, (2 * Math.PI) / n - 0.06), sm);
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 10;
      ringG.add(m);
      return m;
    });
  };
  const paintRing = (disk: number, track: number) => {
    const wanted = o.wanted?.() ?? null;
    for (let k = 0; k < n; k++) {
      const a = disk * 1000 + track * 10 + k;
      const b = a + 5;
      const lit = file.active === a || file.active === b;
      const want = wanted === a || wanted === b;
      slotMats[k].color.setHex(lit ? FLOW.signal : want ? FLOW.current : file.has(a) || file.has(b) ? 0xd0a070 : 0x5a6070);
    }
  };
  let inside = false;
  stage.tagPart(g, 'disk-drive', () => file.card());
  stage.tagPart(ringG, 'magnetic-recording', () => ({
    track: `disk ${Math.round(file.arm.disk)}, track ${Math.max(0, Math.round(file.arm.track))}`,
    records: '5 on this face, a fifth of a turn each; 5 more underneath',
    'a character': 'seven places along the track: 0, X, 1, 2, 4, 8 and the check',
  }));
  const placeArm = () => {
    const a = file.arm;
    carriage.position.y = yOf(a.disk);
    // the arm slides through the carriage: its tip at the track's radius (outside the disks when the track is negative)
    arm.position.x = trackRadius(a.track) + armLen;
  };
  return {
    partId: 'disk-drive',
    object: g,
    armTip,
    stack: spin,
    update() {
      spin.rotation.y = -file.angle() * Math.PI * 2;
      placeArm();
      const busy = file.state === 'reading' || file.state === 'writing';
      headMat.emissiveIntensity = busy ? 1.8 : 0;
      for (const h of heads) h.visible = true;
      if (inside) {
        const a = file.arm;
        const t = Math.max(0, Math.round(a.track));
        const d = Math.round(a.disk);
        const r = trackRadius(t);
        if (Math.abs(r - ringR) > 1e-6) {
          ringR = r;
          buildRing(r);
        }
        ringG.position.y = yOf(d) + 0.0016;
        ringG.visible = a.track >= 0;
        paintRing(d, t);
      }
    },
    setInside(on) {
      inside = on;
      ringG.visible = on;
    },
    state: () => file.card(),
    dispose() {
      headMat.dispose();
      for (const m of slotMats) m.dispose();
    },
  };
}
