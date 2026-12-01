/**
 * G1's bench: a SAGE situation display console at half size. The 19-inch
 * situation display (the crt part's tube with its P14 screen: a purple flash
 * as the beam strikes, a long orange afterglow), the 5-inch digital display
 * above it, the switch panels, and the light gun on its cable (the light-pen
 * part). Behind: the long-range radar on Cape Cod and its telephone line, the
 * AN/FSQ-7's computer room (scale models), and the Air Movement
 * Identification Service's teletype.
 *
 * Click a spot on the situation display: the gun is held there and its
 * trigger pulled; it fires when the beam next draws something bright under
 * it. Escape puts the gun down. Inside: the electron gun and the beam, the
 * patch the gun's photocell sees, and which message the beam is drawing.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { buildCrtView } from '../../parts/crt/view';
import { buildLightPenView } from '../../parts/light-pen/view';
import { defineMaterial, glowMaterial, mat } from '../../parts/materials';
import type { G1Model } from './model';
import './g1.css';

defineMaterial('sage-console-grey', { color: 0x7d8288, metalness: 0.2, roughness: 0.55 });
defineMaterial('sage-console-dark', { color: 0x3b3f44, metalness: 0.2, roughness: 0.5 });

const S = 0.5; // half size

export function buildG1View(ctx: ViewContext, model: G1Model): StationView {
  const { stage, hud, people, sim } = ctx;
  const root = new THREE.Group();
  root.name = 'sage';
  stage.root.add(root);
  const tag = (obj: THREE.Object3D, text: string, at: [number, number, number], cls = 'g1-tag', inside = false) => {
    const o = new THREE.Object3D();
    o.position.set(...at);
    obj.add(o);
    return stage.label(o, text, { offset: [0, 0, 0], inside, className: cls });
  };

  // ---- the console ---------------------------------------------------------------------------------------
  const con = new THREE.Group();
  con.name = 'console';
  con.position.set(-0.12, 0, -0.05);
  root.add(con);
  const W = 1.5 * S;
  const deskH = 0.74 * S;
  const base = new THREE.Mesh(new THREE.BoxGeometry(W, deskH, 0.8 * S), mat('sage-console-grey'));
  base.position.set(0, deskH / 2, -0.1 * S);
  base.castShadow = true;
  base.receiveShadow = true;
  con.add(base);
  const desk = new THREE.Mesh(new THREE.BoxGeometry(W * 1.02, 0.02, 0.5 * S), mat('sage-console-dark'));
  desk.position.set(0, deskH + 0.01, 0.12 * S);
  desk.castShadow = true;
  con.add(desk);
  // the upper cabinet round the situation display, leaning back
  const upper = new THREE.Group();
  upper.position.set(0, deskH, -0.22 * S);
  upper.rotation.x = -0.32;
  con.add(upper);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(W * 0.98, 0.95 * S, 0.7 * S), mat('sage-console-grey'));
  hood.position.set(0, 0.475 * S, -0.35 * S);
  hood.castShadow = true;
  hood.userData.casing = true;
  upper.add(hood);
  // the situation display: a 19-inch tube (the crt part) with SAGE's P14 screen. Its spots are small
  // (the Charactron's characters are made of them), and the flash shows for 4 ms so it can be seen at 1/100
  const D = 0.483 * S;
  const crt = buildCrtView(stage, model.face, {
    name: 'situation-display',
    diameterM: D,
    housing: 'panel',
    phosphor: 'P14',
    spotSize: 0.0061,
    glowSize: 2.8,
    flashUs: 4000,
    panel: { width: W * 0.7, height: 0.62 * S },
    pxPerMetre: 1150 / D,
  });
  crt.object.position.set(0, 0.44 * S, 0.005);
  upper.add(crt.object);
  stage.tagPart(crt.object, 'crt', () => ({ drawing: model.display.current?.text ?? '—', cycle: model.display.cycle, 'messages this cycle': model.display.items.length }));
  // the digital display (a 5-inch Typotron) at the upper right
  const ddSurf = stage.surface({ width: 0.127 * S * 1.25, height: 0.127 * S, pxPerMetre: 5200, emissive: true, name: 'digital-display' });
  ddSurf.mesh.position.set(0.5 * W * 0.86, 0.74 * S, 0.006);
  upper.add(ddSurf.mesh);
  const ddBezel = new THREE.Mesh(new THREE.BoxGeometry(0.127 * S * 1.45, 0.127 * S * 1.2, 0.01), mat('enamel-black'));
  ddBezel.position.set(0.5 * W * 0.86, 0.74 * S, -0.002);
  upper.add(ddBezel);
  const ddGroup = new THREE.Group();
  ddGroup.name = 'digital-display';
  ddGroup.add(ddSurf.mesh, ddBezel);
  upper.add(ddGroup);
  stage.tagPart(ddGroup, 'digital-display', () => ({ lines: model.dd.lines.join(' / ') }), {
    name: 'Digital display',
    rule: 'A 5-inch character tube beside the situation display: the computer writes tabular messages to it through the display drum (each message in 20.48 ms) and it holds them on a storage mesh until the next. Here the program answers what the light gun picked.',
  });
  tag(upper, 'digital display', [0.5 * W * 0.86, 0.84 * S, 0.01], 'g1-tag small');
  // the switch panels on the desk: rows of push buttons
  const btnGeo = new THREE.BoxGeometry(0.012, 0.006, 0.012);
  const panel = new THREE.InstancedMesh(btnGeo, mat('enamel-cream'), 4 * 22);
  let k = 0;
  const m4 = new THREE.Matrix4();
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 22; c++) {
      m4.makeTranslation(-W * 0.45 + c * (W * 0.9) / 21, deskH + 0.024, 0.02 + r * 0.03);
      panel.setMatrixAt(k++, m4);
    }
  con.add(panel);
  tag(con, 'manual input switches', [0, deskH + 0.06, 0.2], 'g1-tag small');
  tag(con, 'situation display console (OA-1008) · half size', [0, deskH + 0.68, -0.25], 'g1-tag dim');

  // ---- the light gun (the light-pen part) -------------------------------------------------------------
  const faceToWorld = (x: number, y: number) => crt.faceToWorld(x, y);
  const faceNormal = () => crt.faceNormal();
  root.updateMatrixWorld(true);
  const holster = con.localToWorld(new THREE.Vector3(W * 0.56, deskH + 0.02, 0.1));
  const gunView = buildLightPenView(stage, model.gun, {
    look: 'sage-gun',
    name: 'light-gun',
    faceToWorld,
    faceNormal,
    rest: { position: [holster.x, holster.y + 0.02, holster.z], rotation: [0, -Math.PI / 2, 0] },
    cableFrom: [holster.x - 0.03, deskH * 0.6, holster.z - 0.12],
    scale: S,
  });
  stage.root.add(gunView.object);

  // ---- the operator --------------------------------------------------------------------------------------
  const op = people.figure({ name: 'your friend', role: 'seated on a chair', position: [0.5, 0, 0.3], scale: 2.85 });
  op.face(-Math.PI * 0.68, 0);
  op.do('look');
  let reaching = false;

  // ---- the radar, its telephone line, the computer room, the AMIS teletype ------------------------------------
  const radar = new THREE.Group();
  radar.name = 'radar';
  radar.position.set(-0.95, 0, -0.5);
  root.add(radar);
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.22, 8), mat('enamel-grey'));
  tower.position.y = 0.11;
  radar.add(tower);
  const ant = new THREE.Group();
  ant.position.y = 0.23;
  radar.add(ant);
  const dish = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.012), mat('nickel'));
  dish.position.z = 0.012;
  ant.add(dish);
  const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 6), mat('iron-dark'));
  feed.rotation.x = Math.PI / 2;
  feed.position.z = 0.04;
  ant.add(feed);
  tag(radar, 'long-range radar, Cape Cod · 5 rpm · scale model', [0, 0.32, 0], 'g1-tag dim');
  stage.tagPart(radar, 'radar', () => ({ antenna: `${model.antenna().toFixed(1)}°`, 'reports sent': model.radarLine.sent }), {
    name: 'Long-range search radar',
    rule: 'A rotating antenna sweeps a narrow beam round once every 12 seconds. As it passes an aircraft the echo comes back; the AN/FST-2 beside it turns range and azimuth into numbers (quarter miles, 4,096ths of a turn) and sends them to the direction center as a digital message over a telephone line.',
  });
  const fsq = new THREE.Group();
  fsq.name = 'fsq7';
  fsq.position.set(0.82, 0, -0.5);
  root.add(fsq);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.01, 0.28), mat('enamel-cream'));
  floor.position.y = 0.005;
  fsq.add(floor);
  for (let row = 0; row < 3; row++)
    for (let c = 0; c < 8; c++) {
      const cab = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.09, 0.04), mat(c % 4 === 0 ? 'enamel-grey' : 'sage-console-grey'));
      cab.position.set(-0.2 + c * 0.057, 0.055, -0.09 + row * 0.09);
      cab.castShadow = true;
      fsq.add(cab);
    }
  tag(fsq, 'AN/FSQ-7 · scale model', [0, 0.17, 0], 'g1-tag dim');
  stage.tagPart(fsq, 'fsq7', () => ({ tracks: model.tracks.length, 'radar reports in': model.radarLine.sent }), {
    name: 'AN/FSQ-7',
    rule: 'Whirlwind’s descendant, built by IBM: 32-bit words, a 6 µs core memory, about 75,000 instructions a second, two computers so one can always run. Drums buffer everything in and out: radar data from the telephone lines, the display messages the consoles draw, the switches and light guns of a hundred consoles.',
  });
  // the telephone line on its poles, from the radar to the computer room
  const lineA = new THREE.Vector3(-0.95, 0.12, -0.5);
  const lineB = new THREE.Vector3(0.6, 0.12, -0.5);
  for (let i = 0; i <= 6; i++) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.004, 0.13, 6), mat('pole-wood'));
    pole.position.copy(lineA).lerp(lineB, i / 6);
    pole.position.y = 0.065;
    pole.position.z -= 0.06;
    root.add(pole);
  }
  const wireMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, lineA.distanceTo(lineB), 6), mat('copper'));
  wireMesh.position.copy(lineA).lerp(lineB, 0.5);
  wireMesh.position.z -= 0.06;
  wireMesh.rotation.z = Math.PI / 2;
  root.add(wireMesh);
  tag(root, 'telephone line: 1,300 bits a second', [-0.62, 0.17, -0.56], 'g1-tag small');
  const pulseMat = glowMaterial(0x6fd3ff, 2);
  const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), pulseMat);
  pulse.visible = false;
  root.add(pulse);
  // the AMIS teletype, far away in Boston (scale model)
  const amis = new THREE.Group();
  amis.name = 'amis-teletype';
  amis.position.set(-0.86, 0, 0.3);
  root.add(amis);
  const tbl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.1), mat('walnut'));
  tbl.position.y = 0.025;
  amis.add(tbl);
  const tp = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.07), mat('enamel-grey'));
  tp.position.set(0, 0.07, 0);
  amis.add(tp);
  const clerk = people.figure({ name: 'the AMIS teletypist', role: 'clerk seated', position: [-0.86, 0, 0.4], scale: 1 });
  clerk.face(Math.PI, 0);
  tag(amis, 'Air Movement Identification Service, Boston: teletype', [0, 0.17, 0], 'g1-tag dim');

  // ---- camera ----------------------------------------------------------------------------------------------
  stage.addView('The console', { position: [0.05, 0.95, 1.55], target: [-0.05, 0.3, -0.2] });
  {
    root.updateMatrixWorld(true);
    const c = crt.object.localToWorld(new THREE.Vector3(0, 0, 0));
    const n = faceNormal();
    const cam = c.clone().addScaledVector(n, D * 1.7);
    stage.addView('The situation display', { position: cam.toArray() as [number, number, number], target: c.toArray() as [number, number, number] });
  }
  stage.addView('Radar and line', { position: [-0.3, 0.45, 0.35], target: [-0.4, 0.12, -0.5] });
  stage.setView('The console', false);

  // ---- pointer and keys ---------------------------------------------------------------------------------------
  // aiming the gun is the console's own click: in Inside it doesn't also open the tube's card
  stage.interact(crt.face.mesh, {
    cursor: 'crosshair',
    card: false,
    onClick: (e) => {
      if (!e.uv) return;
      const { x, y } = crt.uvToFace(e.uv);
      if (Math.hypot(x, y) > 1.06) return;
      model.aimGun(x, y);
      model.pullTrigger();
    },
  });
  stage.keys.on('Escape', { down: () => model.aimGun(null) });

  // ---- HUD ------------------------------------------------------------------------------------------------
  const p = hud.panel({ title: 'SAGE direction center · 1959', corner: 'tr', className: 'g1-hud' });
  const rBeam = hud.readout(p, 'the beam', '');
  const rGun = hud.readout(p, 'light gun', '');
  const rPick = hud.readout(p, 'last pick', '—');
  const rYou = hud.readout(p, 'your aircraft', '');
  const rPlan = hud.readout(p, 'flight plan 7', '');
  hud.button(p, 'Send the flight plan', () => model.sendFlightPlan(), { primary: true, title: 'The AMIS teletypist sends your flight plan, your message in its remarks' });
  hud.button(p, 'Put the gun down', () => model.aimGun(null));

  const beamLabel = tag(root, '', [-0.12, 0.88, -0.2], 'g1-tag beam', true);
  let insideMode = false;
  stage.onMode((m) => {
    insideMode = m === 'inside';
    crt.setInside(insideMode);
    gunView.setInside(insideMode);
  });

  // ---- the digital display's text ---------------------------------------------------------------------------
  let ddShown = -1;
  const drawDd = () => {
    if (model.dd.at === ddShown) return;
    ddShown = model.dd.at;
    const { ctx: g, canvas } = ddSurf;
    g.fillStyle = '#031008';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#7dffa0';
    const fs = Math.round(canvas.height / 8.5);
    g.font = `bold ${fs}px "Courier New", Courier, monospace`;
    const lines: string[] = [];
    for (const l of model.dd.lines) for (let i = 0; i < Math.max(1, l.length); i += 24) lines.push(l.slice(i, i + 24));
    lines.slice(0, 8).forEach((l, i) => g.fillText(l, fs * 0.4, fs * (1.15 + i * 1.02)));
    ddSurf.update();
  };

  return {
    frame() {
      crt.update();
      gunView.update();
      drawDd();
      ant.rotation.y = -(model.antenna() * Math.PI) / 180;
      // a message on its way down the telephone line (Inside)
      const busy = model.radarLine.busyUntil > sim.now;
      pulse.visible = insideMode && busy;
      if (pulse.visible) {
        const u = 1 - Math.min(1, (model.radarLine.busyUntil - sim.now) / 18_500);
        pulse.position.copy(lineA).lerp(lineB, u);
        pulse.position.z -= 0.06;
      }
      // the operator's hand on the gun while it is held to the screen
      const held = model.gun.aim !== null;
      if (held !== reaching) {
        reaching = held;
        op.reach(held ? () => gunView.grip() : null, 'right');
      }
      // HUD
      const cur = model.display.current;
      rBeam(cur ? `cycle ${model.display.cycle}, message ${cur.n} of ${model.display.items.length}: ${cur.text}` : '—');
      const g = model.gun;
      rGun(g.armed ? 'trigger pulled: waiting for the beam' : g.aim ? 'held to the screen' : 'in its holster');
      const pk = model.picks[model.picks.length - 1];
      rPick(
        pk
          ? pk.firedAt === null
            ? pk.result
            : `${pk.item ? pk.item.text : '?'} · fired ${formatDuration(pk.firedAt - pk.pulledAt)} after the trigger${pk.processedAt === null ? ' · the program will read it at its next subframe' : ` · ${pk.result}`}`
          : '—',
      );
      const f = model.friend();
      if (f && model.onScreen(f)) {
        const leaves = model.leavesAt(f);
        const tr = model.tracks.find((t) => t.aircraft === f.id);
        rYou(`${tr ? `track ${tr.number}` : 'no track yet (the new return in the north-east)'}${leaves ? ` · leaves the screen in ${formatDuration(leaves - sim.now)}` : ''}`);
      } else rYou('off the screen');
      rPlan(model.plan.status === 'none' ? 'not sent' : model.plan.status === 'arriving' ? `arriving: ${model.plan.received.length} characters` : `filed${model.plan.track !== null ? `, paired with track ${model.plan.track}` : ''}`);
      if (insideMode) beamLabel.set(cur ? `the beam is drawing message ${cur.n}: ${cur.text}${cur.bright ? ' (bright: the gun can see it)' : ''}` : '');
    },
    dispose() {
      gunView.dispose();
      crt.dispose();
      pulseMat.dispose();
    },
  };
}
