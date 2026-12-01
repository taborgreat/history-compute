/**
 * The rotary dial's look: the number plate, the finger plate with its ten
 * holes, the finger stop at four o'clock; behind it (Inside) the impulse
 * springs that break the line and the governor that holds the run-down
 * steady. Click a hole to dial that digit: the finger winds the plate round
 * to the stop, lets go, and the plate runs back sending the pulses.
 *
 * The dial faces +z (toward you) from its group's origin; its radius is about
 * 45 mm at scale 1. Holes are 30° apart; a digit's hole sits (its pulses +
 * the lost motion) × 30° counterclockwise from the finger stop, so 1 is at
 * two o'clock and 0 at five o'clock.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { FLOW, mat } from '../materials';
import { DIAL_STEP_DEG, type RotaryDial } from './model';

export interface DialViewOptions {
  name?: string;
  /** Radius of the finger plate, m. */
  radius?: number;
  /** What a click on a hole does (default: dial.pull(digit)). */
  onDial?: (digit: number) => void;
  /**
   * Under the holes: the digits ('numbers', default), or a dot in each hole as a target ('dots': the
   * 500 set's dial of 1949, whose numbers and letters moved out round the plate's rim).
   */
  plate?: 'numbers' | 'dots';
}

export interface DialView extends PartView {
  /** World position of a digit's hole (for a hand). */
  holePosition(digit: number, target?: THREE.Vector3): THREE.Vector3;
  /** Where a digit's hole rests on the face: radians, counterclockwise from +x as seen from the front. */
  holeAngle(digit: number): number;
}

/** The finger stop's angle on the face, radians (four o'clock). */
const STOP = (-30 * Math.PI) / 180;

export function buildDialView(stage: Stage, dial: RotaryDial, o: DialViewOptions = {}): DialView {
  const R = o.radius ?? 0.045;
  const group = new THREE.Group();
  group.name = o.name ?? 'dial';
  const holeR = R * 0.13;
  const ringR = R * 0.74; // where the holes sit
  const angleOf = (d: number) => STOP + (dial.holeAngle(d) * Math.PI) / 180;

  // the number plate behind the finger plate: digits printed where the holes rest
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#ece6d2';
  g.beginPath();
  g.arc(256, 256, 250, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#1a1712';
  g.font = 'bold 56px Arial, Helvetica, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const d of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]) {
    const a = angleOf(d);
    const x = 256 + Math.cos(a) * 256 * (ringR / R);
    const y = 256 - Math.sin(a) * 256 * (ringR / R);
    if (o.plate === 'dots') {
      g.beginPath();
      g.arc(x, y, 9, 0, Math.PI * 2);
      g.fill();
    } else g.fillText(String(d), x, y);
  }
  g.fillStyle = '#7a1f1a';
  g.beginPath();
  g.arc(256, 256, 70, 0, Math.PI * 2);
  g.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const plateMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 });
  const numberPlate = new THREE.Mesh(new THREE.CircleGeometry(R * 1.02, 48), plateMat);
  numberPlate.position.z = 0.001;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.12, R * 1.15, 0.012, 48), mat('bakelite'));
  base.rotation.x = Math.PI / 2;
  base.position.z = -0.006;
  base.castShadow = true;
  group.add(base, numberPlate);

  // the finger plate: a disc with ten holes, turning in front of the number plate
  const shape = new THREE.Shape();
  shape.absarc(0, 0, R, 0, Math.PI * 2, false);
  for (const d of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]) {
    const a = angleOf(d);
    const hole = new THREE.Path();
    hole.absarc(Math.cos(a) * ringR, Math.sin(a) * ringR, holeR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  const fingerGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.003, bevelEnabled: false, curveSegments: 24 });
  const fingerPlate = new THREE.Mesh(fingerGeo, mat('nickel'));
  fingerPlate.position.z = 0.003;
  fingerPlate.castShadow = true;
  const fingerGroup = new THREE.Group();
  fingerGroup.add(fingerPlate);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.26, R * 0.26, 0.004, 32), mat('enamel-cream'));
  hub.rotation.x = Math.PI / 2;
  hub.position.z = 0.0075;
  group.add(fingerGroup, hub);

  // the finger stop
  const stop = new THREE.Mesh(new THREE.BoxGeometry(R * 0.32, 0.003, 0.006), mat('steel'));
  stop.position.set(Math.cos(STOP) * R * 0.98, Math.sin(STOP) * R * 0.98, 0.009);
  stop.rotation.z = STOP + Math.PI / 2;
  group.add(stop);

  // inside: the impulse springs and the governor, behind the plate
  const works = new THREE.Group();
  works.name = 'dial works';
  const springA = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.022, 0.0015), mat('nickel'));
  springA.position.set(R * 0.5, -R * 0.55, -0.014);
  const springB = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.022, 0.0015), mat('nickel'));
  springB.position.set(R * 0.5 + 0.004, -R * 0.55, -0.014);
  const contactGlow = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 10, 8), new THREE.MeshBasicMaterial({ color: FLOW.current, toneMapped: false }));
  contactGlow.position.set(R * 0.5 + 0.002, -R * 0.55 + 0.008, -0.014);
  const governor = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.014, 12), mat('brass'));
  governor.rotation.x = Math.PI / 2;
  governor.position.set(-R * 0.45, -R * 0.5, -0.016);
  const cam = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.2, R * 0.2, 0.003, 10), mat('steel'));
  cam.rotation.x = Math.PI / 2;
  cam.position.set(0, 0, -0.014);
  works.add(springA, springB, contactGlow, governor, cam);
  works.visible = false;
  group.add(works);
  base.userData.casing = true;

  const onDial = o.onDial ?? ((d: number) => dial.pull(d));
  stage.interact(group, {
    cursor: 'pointer',
    onClick: (e) => {
      const local = group.worldToLocal(e.point.clone());
      // which hole: the nearest hole angle, measured on the finger plate as it stands at rest
      const a = Math.atan2(local.y, local.x);
      const r = Math.hypot(local.x, local.y);
      if (r < R * 0.35 || r > R * 1.05) return;
      let best = 1;
      let bestD = Infinity;
      for (const d of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]) {
        const da = Math.abs(Math.atan2(Math.sin(a - angleOf(d)), Math.cos(a - angleOf(d))));
        if (da < bestD) {
          bestD = da;
          best = d;
        }
      }
      if (bestD < (DIAL_STEP_DEG * Math.PI) / 180 / 1.6) onDial(best);
    },
  });
  stage.tagPart(group, dial.partId, () => dial.stateCard());

  let inside = false;
  return {
    partId: dial.partId,
    object: group,
    holeAngle: angleOf,
    holePosition(d, target = new THREE.Vector3()) {
      const a = angleOf(d) - (dial.plate.at() * DIAL_STEP_DEG * Math.PI) / 180;
      target.set(Math.cos(a) * ringR, Math.sin(a) * ringR, 0.006);
      return group.localToWorld(target);
    },
    update() {
      // winding turns the plate clockwise as you face it
      fingerGroup.rotation.z = -(dial.plate.at() * DIAL_STEP_DEG * Math.PI) / 180;
      cam.rotation.y = fingerGroup.rotation.z * 3;
      governor.rotation.y += dial.state === 'returning' ? 0.9 : 0;
      const open = !dial.contact.value;
      springB.position.x = R * 0.5 + (open ? 0.007 : 0.004);
      contactGlow.visible = inside && !open;
      works.visible = inside;
    },
    setInside(on) {
      inside = on;
    },
    state: () => dial.stateCard(),
    dispose() {
      tex.dispose();
      plateMat.dispose();
      (contactGlow.material as THREE.Material).dispose();
    },
  };
}
