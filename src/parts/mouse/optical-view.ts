/**
 * The optical mouse's look and its Inside view (the mouse part's optical
 * variant, optical.ts): a low case with three buttons and its cord, on a
 * metal pad printed with a grid of lines, blue one way and black the other.
 * Inside, the case turns see-through and shows the two lights shining down
 * (red, and infra-red drawn dark red), their beams on the pad, and the
 * detectors beside them; the line under each beam glows while the mouse
 * crosses lines in that direction. Real sizes, approximate. No station
 * logic here.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { defineMaterial, glowMaterial, mat } from '../materials';
import type { Mouse } from './model';
import { OPTICAL_PAD } from './optical';

defineMaterial('mouse-optical', { color: 0x3b3a38, metalness: 0.1, roughness: 0.55 });
defineMaterial('mouse-pad-metal', { color: 0xb8bcc0, metalness: 0.6, roughness: 0.35 });

export interface OpticalMouseView extends PartView {
  readonly pad: THREE.Group;
  readonly buttons: THREE.Object3D[];
}

function padTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 590;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c3c7cb';
  g.fillRect(0, 0, c.width, c.height);
  const per = c.width / (OPTICAL_PAD.width / 0.0254) / OPTICAL_PAD.linesPerInch;
  g.globalAlpha = 0.85;
  g.strokeStyle = '#2b4c9b';
  g.lineWidth = Math.max(1, per * 0.35);
  for (let x = 0; x < c.width; x += per) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, c.height);
    g.stroke();
  }
  g.strokeStyle = '#1d1d1f';
  for (let y = 0; y < c.height; y += per) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(c.width, y);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildOpticalMouseView(stage: Stage, mouse: Mouse, o: { name?: string; padAt?: [number, number]; interactive?: boolean } = {}): OpticalMouseView {
  const v = mouse.variant;
  const { width: W, length: L, height: H } = v.body;
  const root = new THREE.Group();
  root.name = o.name ?? 'mouse';
  // ---- the pad ----
  const pad = new THREE.Group();
  pad.name = `${root.name}-pad`;
  const padAt = o.padAt ?? [mouse.x, mouse.z];
  const plate = new THREE.Mesh(new THREE.BoxGeometry(OPTICAL_PAD.width, 0.002, OPTICAL_PAD.depth), mat('mouse-pad-metal'));
  plate.position.y = 0.001;
  plate.receiveShadow = true;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(OPTICAL_PAD.width - 0.006, OPTICAL_PAD.depth - 0.006), new THREE.MeshStandardMaterial({ map: padTexture(), roughness: 0.4, metalness: 0.35 }));
  face.rotation.x = -Math.PI / 2;
  face.position.y = 0.0021;
  face.receiveShadow = true;
  pad.add(plate, face);
  pad.position.set(padAt[0], 0, padAt[1]);
  stage.tagPart(pad, 'mouse', () => state(), { name: 'The mouse’s pad', rule: 'A sheet of metal printed with a grid of fine lines, one colour running one way and another colour the other. The mouse shines two lights on it; each colour is dark to one light and not the other, so one detector counts only the lines running one way (X) and the other only those running the other (Y). The mouse has to stay square to the pad, and on it.' });

  // ---- the mouse ----
  const body = new THREE.Group();
  root.add(body);
  const caseGroup = new THREE.Group();
  caseGroup.userData.casing = true;
  const lift = 0.0025;
  const shell = new THREE.Mesh(new THREE.BoxGeometry(W, H * 0.7, L), mat(v.look?.case ?? 'mouse-optical'));
  shell.position.y = lift + (H * 0.7) / 2;
  shell.castShadow = true;
  const dome = new THREE.Mesh(new THREE.CylinderGeometry(W * 0.5, W * 0.5, L, 20, 1, false, -Math.PI / 2, Math.PI), mat(v.look?.case ?? 'mouse-optical'));
  dome.rotation.x = Math.PI / 2;
  dome.scale.set(1, 1, 0.45);
  dome.position.y = lift + H * 0.7;
  dome.castShadow = true;
  caseGroup.add(shell, dome);
  body.add(caseGroup);
  const buttons: THREE.Object3D[] = [];
  const bw = (W - 0.012) / 3;
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw - 0.002, 0.004, 0.026), mat(v.look?.button ?? 'mouse-button'));
    b.position.set(-W / 2 + 0.006 + bw * (i + 0.5), lift + H * 0.7 + W * 0.22, -L / 2 + 0.016);
    b.castShadow = true;
    b.name = `${root.name}-button-${i + 1}`;
    body.add(b);
    buttons.push(b);
  }
  // the cord, out of the front, back toward the machine
  const cordFrom = new THREE.Vector3(0, lift + H * 0.4, -L / 2);
  const cord = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([cordFrom, new THREE.Vector3(0, 0.01, -L / 2 - 0.03), new THREE.Vector3(-0.02, 0.003, -L / 2 - 0.12), new THREE.Vector3(-0.08, 0.003, -L / 2 - 0.22)]), 20, 0.0022, 8), mat('rubber'));
  cord.castShadow = true;
  body.add(cord);

  // ---- inside: two lights and their detectors, looking down at the pad ----
  const lights: { beam: THREE.Mesh; spot: THREE.MeshBasicMaterial }[] = [];
  const insideParts: THREE.Object3D[] = [];
  const colours = [0xff3b30, 0x8a1010];
  [-0.007, 0.007].forEach((x, i) => {
    const led = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.005, 12), glowMaterial(colours[i], 1.2));
    led.position.set(x, lift + 0.012, 0.004);
    const det = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.003, 0.004), mat('enamel-black'));
    det.position.set(x, lift + 0.012, 0.014);
    const beamMat = new THREE.MeshBasicMaterial({ color: colours[i], transparent: true, opacity: 0.25, depthWrite: false });
    const beam = new THREE.Mesh(new THREE.ConeGeometry(0.004, 0.012, 12, 1, true), beamMat);
    beam.position.set(x, lift + 0.004, 0.006);
    const spotMat = new THREE.MeshBasicMaterial({ color: colours[i], transparent: true, opacity: 0.0, depthWrite: false });
    const spot = new THREE.Mesh(new THREE.CircleGeometry(0.004, 16), spotMat);
    spot.rotation.x = -Math.PI / 2;
    spot.position.set(x, 0.0035, 0.008);
    for (const m of [led, det, beam, spot]) {
      m.visible = false;
      insideParts.push(m);
    }
    body.add(led, det, beam, spot);
    lights.push({ beam: spot, spot: spotMat });
    stage.label(led, i === 0 ? 'red light' : 'infra-red light', { inside: true, offset: [0, 0.012, 0] });
    stage.label(det, i === 0 ? 'Y detectors' : 'X detectors', { inside: true, offset: [0, -0.004, 0.01] });
  });

  stage.tagPart(root, 'mouse', () => state(), {
    name: v.name,
    rule: 'An optical mouse: no ball, no wheels. Two lights shine down on the gridded pad; each detector sees only the lines of one colour, so one counts the lines crossed moving left and right, the other moving forward and back. Those two counts, and the three buttons, are what the computer reads. Lift it, or turn it across the grid, and it counts wrong.',
  });

  // ---- using it: drag it about its pad, press its buttons ----
  const offs: (() => void)[] = [];
  if (o.interactive !== false) {
    let last: THREE.Vector3 | null = null;
    offs.push(
      stage.interact(caseGroup, {
        cursor: 'grab',
        onDown: (e) => {
          last = e.point.clone();
        },
        onDrag: (e) => {
          if (!e.planePoint || !last) return;
          mouse.move(e.planePoint.x - last.x, e.planePoint.z - last.z);
          last = e.planePoint.clone();
        },
        onUp: () => {
          last = null;
        },
      }),
    );
    buttons.forEach((b, i) => offs.push(stage.interact(b, { onDown: () => mouse.press(i, true), onUp: () => mouse.press(i, false) })));
  }

  const state = () => {
    const out: Record<string, string | number | boolean> = {};
    v.wheels.forEach((w, i) => (out[w.name] = mouse.code(i as 0 | 1)));
    out.buttons = mouse.buttons.map((b) => (b ? '▼' : '▲')).join(' ');
    return out;
  };

  let inside = false;
  let lastCounts = [mouse.code(0), mouse.code(1)];
  const glow = [0, 0];
  return {
    partId: 'mouse',
    object: root,
    pad,
    buttons,
    update() {
      root.position.set(mouse.x, 0.002, mouse.z);
      root.rotation.y = mouse.yaw;
      buttons.forEach((b, i) => (b.position.y = lift + H * 0.7 + W * 0.22 + (mouse.buttons[i] ? -0.0012 : 0)));
      const now = [mouse.code(0), mouse.code(1)];
      // the red light's detectors count Y (across the lines one way), the infra-red's X: a spot flashes as its count changes
      if (now[1] !== lastCounts[1]) glow[0] = 1;
      if (now[0] !== lastCounts[0]) glow[1] = 1;
      lastCounts = now;
      lights.forEach((l, i) => {
        glow[i] *= 0.85;
        l.spot.opacity = inside ? 0.25 + glow[i] * 0.7 : 0;
      });
    },
    setInside(on) {
      inside = on;
      for (const p of insideParts) p.visible = on;
    },
    state,
    dispose() {
      for (const off of offs) off();
    },
  };
}
