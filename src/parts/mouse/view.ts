/**
 * The mouse's look and its Inside view. Closed: a wooden case with three
 * buttons on top and the cord out of the front. Opened (Inside): the case
 * turns see-through and shows the two knife-edged wheels at right angles,
 * each on the shaft of its potentiometer, the ball bearing that is the third
 * point of support, and each wheel turning as the model says (a white mark on
 * its face shows the turn); a wheel sliding sideways or skidding shows a red
 * streak along its axle. Real size: about 10 cm long. No station logic here.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { defineMaterial, FLOW, glowMaterial, mat } from '../materials';
import type { Mouse } from './model';

defineMaterial('mouse-wood', { color: 0x8a5a33, metalness: 0, roughness: 0.55 });
defineMaterial('mouse-button', { color: 0x2a2623, metalness: 0.1, roughness: 0.4 });
// the Alto's and the Star's cases: the bench's own colours (no colour figures were found)
defineMaterial('mouse-alto', { color: 0xb9b5aa, metalness: 0.15, roughness: 0.5 });
defineMaterial('mouse-star', { color: 0xd6ccb6, metalness: 0.05, roughness: 0.5 });
defineMaterial('mouse-pot', { color: 0x3b4a5c, metalness: 0.5, roughness: 0.4 });

export interface MouseViewOptions {
  /** Object name for tours and the version glow (default 'mouse'). */
  name?: string;
  /** Let the person drag it on the table, press its buttons and lift it (Shift held while dragging). Default true. */
  interactive?: boolean;
  /** Where the cord goes, table frame (default: 25 cm in front of the mouse, toward the back of the table). */
  cordTo?: [number, number, number];
}

export interface MouseView extends PartView {
  readonly buttons: THREE.Object3D[];
  readonly wheelObjects: THREE.Object3D[];
}

export function buildMouseView(stage: Stage, mouse: Mouse, o: MouseViewOptions = {}): MouseView {
  const v = mouse.variant;
  const { width: W, length: L, height: H } = v.body;
  const root = new THREE.Group();
  root.name = o.name ?? 'mouse';
  const body = new THREE.Group();
  root.add(body);

  // ---- the case (a casing: see-through in the Inside lens) ----
  const caseGroup = new THREE.Group();
  caseGroup.userData.casing = true;
  const lift = 0.004; // the case rides on the wheels and the bearing, a few millimetres up
  const caseMat = v.look?.case ?? 'mouse-wood';
  const shell = new THREE.Mesh(new THREE.BoxGeometry(W, H - 0.008, L), mat(caseMat));
  shell.position.y = lift + (H - 0.008) / 2;
  shell.castShadow = true;
  const top = new THREE.Mesh(new THREE.BoxGeometry(W - 0.006, 0.008, L - 0.006), mat(caseMat));
  top.position.y = lift + H - 0.004;
  top.castShadow = true;
  caseGroup.add(shell, top);
  body.add(caseGroup);

  // ---- the buttons, across the front of the top ----
  const buttons: THREE.Object3D[] = [];
  const bw = (W - 0.016) / v.buttons;
  for (let i = 0; i < v.buttons; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw - 0.003, 0.006, 0.026), mat(v.look?.button ?? 'mouse-button'));
    b.position.set(-W / 2 + 0.008 + bw * (i + 0.5), lift + H + 0.002, -L / 2 + 0.02);
    b.castShadow = true;
    b.name = `mouse-button-${i + 1}`;
    body.add(b);
    buttons.push(b);
  }

  // ---- the cord, out of the front ----
  const cordFrom = new THREE.Vector3(0, lift + H * 0.5, -L / 2);
  const cord = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([cordFrom, new THREE.Vector3(0, lift + H * 0.3, -L / 2 - 0.018), new THREE.Vector3(-0.004, 0.006, -L / 2 - 0.05), new THREE.Vector3(-0.04, 0.003, -L / 2 - 0.13), new THREE.Vector3(-0.11, 0.003, -L / 2 - 0.2)]),
      24,
      0.0025,
      8,
    ),
    mat('rubber'),
  );
  cord.castShadow = true;
  body.add(cord);

  // ---- inside: the wheels on their potentiometers, the bearing ----
  const wheelObjects: THREE.Object3D[] = [];
  const spinners: THREE.Object3D[] = [];
  const streaks: THREE.Mesh[] = [];
  const streakMats: THREE.MeshBasicMaterial[] = [];
  v.wheels.forEach((w, i) => {
    const r = w.diameter / 2;
    const pivot = new THREE.Group();
    pivot.name = i === 0 ? 'x-wheel' : 'y-wheel';
    // the axle is at right angles to the rolling direction; the pivot's z axis lies along it
    const ax = -w.rolls[1];
    const az = w.rolls[0];
    pivot.rotation.y = Math.atan2(ax, az);
    // a ball mouse's roller stands against the ball, where its hub is; a wheel stands on the table
    if (w.hub) pivot.position.set(w.hub[0], w.hub[1], w.hub[2]);
    else pivot.position.set(w.at[0], r, w.at[1]);
    const spinner = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.002, 40), mat('steel'));
    disc.rotation.x = Math.PI / 2;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(r - 0.0006, 0.0007, 6, 40), mat('nickel'));
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.0025, r * 0.9, 0.0026), new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.6 }));
    mark.position.y = r * 0.45;
    spinner.add(disc, rim, mark);
    pivot.add(spinner);
    // the axle and the potentiometer on it
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.03, 8), mat('steel'));
    axle.rotation.x = Math.PI / 2;
    axle.position.z = 0.012;
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.012, 20), mat(v.transducer.kind === 'potentiometer' ? 'mouse-pot' : 'brass-dark'));
    pot.rotation.x = Math.PI / 2;
    pot.position.z = 0.02;
    pot.castShadow = true;
    pivot.add(axle, pot);
    // the slip streak: lies along the axle under the wheel
    const sm = new THREE.MeshBasicMaterial({ color: FLOW.error, transparent: true, opacity: 0, depthWrite: false });
    const streak = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.0006, 0.03), sm);
    streak.position.set(0, -r + 0.0004, 0);
    // a roller on a ball does not slide on the table: no streak
    if (w.hub) streak.scale.set(0, 0, 0);
    pivot.add(streak);
    streaks.push(streak);
    streakMats.push(sm);
    body.add(pivot);
    wheelObjects.push(pivot);
    spinners.push(spinner);
    stage.label(pot, v.transducer.kind === 'potentiometer' ? `${w.name[0]} potentiometer` : `${w.name[0]} encoder`, { inside: true, offset: [0, 0.012, 0] });
    stage.label(pivot, w.name, { inside: true, offset: [0, r + 0.012, 0] });
  });
  if (v.ball) {
    // the ball that rolls on the table and turns the two rollers
    const rb = v.ball.diameter / 2;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(rb, 24, 16), mat('steel'));
    ball.position.set(v.ball.at[0], rb, v.ball.at[1]);
    ball.castShadow = true;
    body.add(ball);
    stage.label(ball, 'the ball', { inside: true, offset: [0, rb + 0.014, 0] });
  }
  for (const at of v.bearings ?? []) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.004, 16, 12), mat('steel'));
    b.position.set(at[0], 0.004, at[1]);
    body.add(b);
  }
  if (v.bearing) {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.004, 16, 12), mat('steel'));
    ball.position.set(v.bearing[0], 0.004, v.bearing[1]);
    body.add(ball);
    stage.label(ball, 'ball bearing', { inside: true, offset: [0, 0.012, 0] });
  }
  // the wires from the potentiometers to the cord (Inside only)
  const wireMat = glowMaterial(FLOW.signal, 0.6);
  const wires: THREE.Mesh[] = [];
  v.wheels.forEach((w) => {
    const from = new THREE.Vector3(w.at[0], w.diameter / 2 + 0.006, w.at[1]);
    const curve = new THREE.CatmullRomCurve3([from, new THREE.Vector3(w.at[0] * 0.5, lift + H * 0.6, (w.at[1] + cordFrom.z) / 2), cordFrom.clone()]);
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.0008, 6), wireMat);
    m.visible = false;
    body.add(m);
    wires.push(m);
  });

  stage.tagPart(root, 'mouse', () => state());

  // ---- using it ----
  const offs: (() => void)[] = [];
  if (o.interactive !== false) {
    let last: THREE.Vector3 | null = null;
    offs.push(
      stage.interact(caseGroup, {
        cursor: 'grab',
        onDown: (e) => {
          last = e.point.clone();
          mouse.setLifted(e.native.shiftKey);
        },
        onDrag: (e) => {
          if (!e.planePoint || !last) return;
          mouse.setLifted(e.native.shiftKey);
          const dx = e.planePoint.x - last.x;
          const dz = e.planePoint.z - last.z;
          last = e.planePoint.clone();
          // the table's frame is the stage's, less the parent's offset (none: the root sits in the stage's frame)
          mouse.move(dx, dz);
        },
        onUp: () => {
          last = null;
          mouse.setLifted(false);
        },
      }),
    );
    buttons.forEach((b, i) =>
      offs.push(
        stage.interact(b, {
          onDown: () => mouse.press(i, true),
          onUp: () => mouse.press(i, false),
        }),
      ),
    );
  }

  const state = () => {
    const t = v.transducer;
    const out: Record<string, string | number | boolean> = {};
    v.wheels.forEach((w, i) => {
      const ws = mouse.wheels[i];
      out[w.name] = `${mouse.turns(i as 0 | 1).toFixed(2)} turns${ws.atStop ? ' (at its stop)' : ''}`;
      if (t.kind === 'potentiometer') out[`${w.name[0]} wiper`] = `${mouse.voltage(i as 0 | 1).toFixed(3)} V → A/D ${mouse.code(i as 0 | 1)}`;
      else out[`${w.name[0]} count`] = mouse.code(i as 0 | 1);
    });
    out.buttons = mouse.buttons.map((b) => (b ? '▼' : '▲')).join(' ');
    out.lifted = mouse.lifted;
    return out;
  };

  let inside = false;
  return {
    partId: 'mouse',
    object: root,
    buttons,
    wheelObjects,
    update() {
      root.position.set(mouse.x, mouse.lifted ? 0.012 : 0, mouse.z);
      root.rotation.y = mouse.yaw;
      mouse.wheels.forEach((ws, i) => {
        spinners[i].rotation.z = -ws.angle;
        // a streak while it slides or skids, fading once the mouse stops (100 ms of sim time)
        const target = ws.slipping && !mouse.lifted && mouse.sim.now - mouse.movedAt < 100_000 ? 0.85 : 0;
        streakMats[i].opacity += (target - streakMats[i].opacity) * 0.25;
        streaks[i].visible = inside && streakMats[i].opacity > 0.02;
      });
      buttons.forEach((b, i) => (b.position.y = lift + H + (mouse.buttons[i] ? 0.0005 : 0.002)));
    },
    setInside(on) {
      inside = on;
      for (const w of wires) w.visible = on;
    },
    state,
    dispose() {
      for (const off of offs) off();
      wireMat.dispose();
      for (const m of streakMats) m.dispose();
    },
  };
}
