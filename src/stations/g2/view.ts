/**
 * G2's bench: a half-size PDP-1. Back: the main frame's cabinets with the
 * operator's console (lamps for PC, AC and IO, the test word and sense
 * switches). Left: the Type 30 display, its 16-inch tube drawing the points
 * the program plots (the crt part, points mode). Front: the console
 * typewriter (the keyboard part, the Soroban layout) with its paper, and the
 * two control boxes.
 *
 * Keys: type on your keyboard (the typewriter); arrow keys left / right turn,
 * up thrusts, down is box 1's button. Inside: the electron gun and beam in the
 * tube, the cabinets clear, and the instruction under way.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { buildCrtView } from '../../parts/crt/view';
import { bindComputerKeys, buildKeyboardView, InputClock } from '../../parts/keyboard/view';
import { defineMaterial, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import type { Control, G2Model } from './model';
import './g2.css';

defineMaterial('pdp1-blue', { color: 0x2f5f8f, metalness: 0.15, roughness: 0.45 });
defineMaterial('pdp1-white', { color: 0xe9e6dc, metalness: 0.05, roughness: 0.5 });
defineMaterial('pdp1-panel', { color: 0x1f2a36, metalness: 0.2, roughness: 0.5 });

const S = 0.5; // the bench's scale: half size

export function buildG2View(ctx: ViewContext, model: G2Model): StationView {
  const { stage, hud, audio, people, sim, clock } = ctx;
  const { pdp1, runner } = model;
  const root = new THREE.Group();
  root.name = 'pdp1';
  stage.root.add(root);
  const label = (obj: THREE.Object3D, text: string, at: [number, number, number], inside = false, cls = 'g2-tag') => {
    const o = new THREE.Object3D();
    o.position.set(...at);
    obj.add(o);
    return stage.label(o, text, { offset: [0, 0, 0], inside, className: cls });
  };

  // ---- the main frame: four bays, the console in the second -------------------------------------------
  const frame = new THREE.Group();
  frame.name = 'console';
  frame.position.set(0.36, 0, -0.45);
  root.add(frame);
  const bayW = 0.62 * S;
  const bayH = 1.75 * S;
  const bayD = 0.62 * S;
  for (let b = 0; b < 4; b++) {
    const bay = new THREE.Group();
    bay.position.x = (b - 1.5) * bayW;
    const body = new THREE.Mesh(new THREE.BoxGeometry(bayW * 0.98, bayH, bayD), mat('pdp1-blue'));
    body.position.y = bayH / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    body.userData.casing = true;
    bay.add(body);
    // the white top band and the plinth
    const band = new THREE.Mesh(new THREE.BoxGeometry(bayW * 0.985, bayH * 0.07, bayD * 1.01), mat('pdp1-white'));
    band.position.y = bayH * 0.95;
    bay.add(band);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(bayW * 0.98, 0.02, bayD * 1.01), mat('iron-dark'));
    plinth.position.y = 0.01;
    bay.add(plinth);
    // inside: racks of transistor cards
    const cards = new THREE.Mesh(new THREE.BoxGeometry(bayW * 0.8, bayH * 0.7, bayD * 0.6), mat('copper'));
    cards.position.set(0, bayH * 0.5, 0);
    cards.scale.set(1, 1, 1);
    bay.add(cards);
    frame.add(bay);
  }
  label(frame, 'PDP-1 · half size', [0, bayH + 0.05, 0], false, 'g2-tag dim');
  label(frame, 'transistor logic cards: about 2,700 transistors', [0, bayH * 0.6, bayD / 2 + 0.01], true);
  // the console panel and its shelf, on the second bay
  const consoleSurf = stage.surface({ width: bayW * 0.95, height: 0.3 * S, pxPerMetre: 2600, name: 'console-panel' });
  consoleSurf.mesh.position.set(-0.5 * bayW, 0.66 * bayH, bayD / 2 + 0.002);
  frame.add(consoleSurf.mesh);
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(bayW * 1.9, 0.012, 0.18 * S), mat('pdp1-white'));
  shelf.position.set(-0.5 * bayW, 0.42 * bayH, bayD / 2 + 0.045);
  shelf.castShadow = true;
  frame.add(shelf);
  stage.tagPart(consoleSurf.mesh, 'pdp1-console', () => model.state(), {
    name: 'PDP-1 console',
    rule: 'Lamps show the machine’s registers as it runs: the program counter (where the next instruction is), the memory buffer, the accumulator and the in-out register, 18 bits each; toggle switches set an address, a test word and six sense switches. Start, Stop, Continue, Examine, Deposit and Read In work the machine by hand.',
  });

  // ---- the Type 30 display ---------------------------------------------------------------------------
  const disp = new THREE.Group();
  disp.name = 'type30';
  disp.position.set(-0.62, 0, -0.3);
  disp.rotation.y = 0.32;
  root.add(disp);
  const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.62 * S, 0.95 * S, 0.62 * S), mat('pdp1-blue'));
  pedestal.position.y = 0.475 * S;
  pedestal.castShadow = true;
  pedestal.userData.casing = true;
  disp.add(pedestal);
  // The crt part draws the tube, its gun and the beam, and the program's points on its P7 screen: small
  // spots (about 2 of the 1,024 points across), a blue-white flash as the beam strikes, then the
  // yellow-green afterglow fading with the face's persistence
  const TUBE = 0.406 * S;
  const crt = buildCrtView(stage, model.face, {
    name: 'type30-tube',
    diameterM: TUBE,
    housing: 'panel',
    phosphor: 'P7',
    spotSize: 0.0046,
    glowSize: 2.6,
    flashUs: 200,
    panel: { width: 0.6 * S, height: 0.6 * S },
    pxPerMetre: 1100 / TUBE,
  });
  crt.object.position.set(0, 0.95 * S + 0.3 * S, 0.12 * S);
  crt.object.rotation.x = -0.12;
  disp.add(crt.object);
  label(disp, 'Type 30 precision display', [0, 0.95 * S + 0.66 * S, 0.1], false, 'g2-tag dim');

  // ---- the typewriter -------------------------------------------------------------------------------------
  const tw = new THREE.Group();
  tw.name = 'typewriter';
  tw.position.set(-0.2, 0, 0.2);
  root.add(tw);
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.06, 0.3), mat('pdp1-white'));
  stand.position.y = 0.03;
  stand.castShadow = true;
  stand.receiveShadow = true;
  tw.add(stand);
  // the machine behind the keys: body, platen, paper
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.14), mat('enamel-grey'));
  body.position.set(0, 0.085, -0.02);
  body.castShadow = true;
  body.userData.casing = true;
  tw.add(body);
  const platen = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.26, 18), mat('rubber'));
  platen.rotation.z = Math.PI / 2;
  platen.position.set(0, 0.122, -0.06);
  tw.add(platen);
  const sheet = stage.surface({ width: 0.15, height: 0.1, pxPerMetre: 5200, name: 'typewriter-paper' });
  sheet.mesh.position.set(0, 0.17, -0.072);
  sheet.mesh.rotation.x = -0.22;
  tw.add(sheet.mesh);
  const kbView = buildKeyboardView(stage, model.keyboard, { name: 'typewriter-keys', leverLength: 0 });
  kbView.object.scale.setScalar(S);
  kbView.object.position.set(0, 0.062, 0.115);
  tw.add(kbView.object);
  stage.tagPart(kbView.object, 'keyboard-qwerty', () => model.keyboard.state());
  label(tw, 'console typewriter', [0, 0.24, -0.08], false, 'g2-tag dim');
  let paperShown = '\u0000';
  const drawPaper = () => {
    const text = model.paper;
    if (text === paperShown) return;
    paperShown = text;
    const { ctx: g, canvas } = sheet;
    g.fillStyle = '#f2ecdc';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#1d1a16';
    const fs = Math.round(canvas.height / 11);
    g.font = `${fs}px "Courier New", Courier, monospace`;
    const lines: string[] = [];
    for (const raw of text.split('\n')) for (let i = 0; i < Math.max(1, raw.length); i += 30) lines.push(raw.slice(i, i + 30));
    lines.slice(-8).forEach((l, i) => g.fillText(l, fs * 0.6, fs * (1.3 + i * 1.15)));
    sheet.update();
  };
  drawPaper();

  // ---- the control boxes ---------------------------------------------------------------------------------
  const boxes = [0, 1].map((b) => {
    const g = new THREE.Group();
    g.name = `control-box-${b + 1}`;
    g.position.set(0.22 + b * 0.16, 0, 0.32);
    g.rotation.y = -0.15;
    root.add(g);
    const wood = new THREE.Mesh(new THREE.BoxGeometry(0.2 * S, 0.06 * S, 0.14 * S), mat('walnut'));
    wood.position.y = 0.03 * S;
    wood.castShadow = true;
    g.add(wood);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.205 * S, 0.008 * S, 0.145 * S), mat('bakelite'));
    top.position.y = 0.064 * S;
    g.add(top);
    // the turning switch (a lever left or right), the thrust lever (pulled back), the silent button
    const turn = new THREE.Group();
    turn.position.set(-0.05 * S, 0.068 * S, 0);
    const tLever = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.05 * S, 8), mat('nickel'));
    tLever.position.y = 0.025 * S;
    turn.add(tLever);
    const tKnob = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 10, 8), mat('bakelite'));
    tKnob.position.y = 0.05 * S;
    turn.add(tKnob);
    g.add(turn);
    const thrust = new THREE.Group();
    thrust.position.set(0.03 * S, 0.068 * S, 0);
    const hLever = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.06 * S, 8), mat('nickel'));
    hLever.position.y = 0.03 * S;
    thrust.add(hLever);
    const hKnob = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 10, 8), mat('magnet-red'));
    hKnob.position.y = 0.06 * S;
    thrust.add(hKnob);
    g.add(thrust);
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.006, 14), mat('enamel-black'));
    btn.position.set(0.075 * S, 0.071 * S, 0.03 * S);
    g.add(btn);
    // pointer: press and hold
    const hold = (obj: THREE.Object3D, c: Control | ((e: PointerEvent) => Control)) =>
      stage.interact(obj, {
        onDown: (e) => {
          const cc = typeof c === 'function' ? c(e.native) : c;
          held.set(obj, cc);
          model.setControl(b as 0 | 1, cc, true);
        },
        onUp: () => {
          const cc = held.get(obj);
          if (cc) model.setControl(b as 0 | 1, cc, false);
          held.delete(obj);
        },
      });
    const held = new Map<THREE.Object3D, Control>();
    // the turning switch: the left half of the box turns left, the right half right
    hold(turn, (e) => {
      const r = (stage.renderer?.domElement as HTMLCanvasElement | undefined)?.getBoundingClientRect();
      const p = turn.getWorldPosition(new THREE.Vector3()).project(stage.camera);
      const sx = r ? r.left + ((p.x + 1) / 2) * r.width : 0;
      return e.clientX < sx ? 'left' : 'right';
    });
    hold(thrust, 'thrust');
    hold(btn, 'button');
    label(g, `box ${b + 1}`, [0, 0.11, 0.05], false, 'g2-tag small');
    stage.tagPart(g, 'control-box', () => ({ turn: model.boxes[b][0] ? 'left' : model.boxes[b][1] ? 'right' : 'centre', thrust: model.boxes[b][2], button: model.boxes[b][3] }), {
      name: 'Control box',
      rule: 'Two switches and a button on a wooden box, wired to the PDP-1 and read by the program with one in-out instruction (iot 11) as four bits of a word: turn left, turn right, thrust, and a button. Alan Kotok and Bob Saunders built the first pair in 1962 from wood, bakelite and switchboard parts, because playing from the console\'s switches was hard on the hands.',
    });
    return { g, turn, thrust, btn };
  });

  // ---- you, at the console typewriter ---------------------------------------------------------------------
  // a figurine on a chair in front of the typewriter, facing its keys (as A7 seats its typist): at this
  // scale a seated figure's hands (0.03 above its hips, 0.08 in front, at scale 1) come to the keys
  const YOU_SCALE = 1.1;
  const you = people.figure({ name: 'you', role: 'typist', position: [tw.position.x, 0, 0.42], scale: YOU_SCALE }) as PersonFigureExt;
  you.setSeated(true, 'chair');
  you.face(Math.PI, 0);
  you.do('type', { drive: () => (model.keyboard.held().some((k) => k.kind !== 'shift') ? 1 : 0) });

  // ---- camera ---------------------------------------------------------------------------------------------
  stage.addView('The PDP-1', { position: [0.12, 1.0, 1.85], target: [0.02, 0.26, -0.15] });
  {
    root.updateMatrixWorld(true);
    const c = crt.object.localToWorld(new THREE.Vector3(0, 0, 0));
    const n = new THREE.Vector3(0, 0, 1).transformDirection(crt.object.matrixWorld);
    const cam = c.clone().addScaledVector(n, TUBE * 1.75);
    stage.addView('The scope', { position: cam.toArray() as [number, number, number], target: c.toArray() as [number, number, number] });
  }
  // over your right shoulder, so the keys and the paper show past you
  stage.addView('The typewriter', { position: [0.1, 0.42, 0.62], target: [-0.2, 0.09, 0.24] });
  stage.addView('The console', { position: [0.2, 0.62, 0.25], target: [0.2, 0.58, -0.28] });
  stage.addView('The control boxes', { position: [0.32, 0.3, 0.66], target: [0.3, 0.03, 0.32] });
  stage.setView('The PDP-1', false);

  // ---- keys -----------------------------------------------------------------------------------------------
  const input = new InputClock(sim);
  bindComputerKeys(stage, model.keyboard, { at: (w) => input.now(w) });
  const arrow = (key: string, c: Control) => stage.keys.on(key, { down: (e) => !e.repeat && model.setControl(0, c, true), up: () => model.setControl(0, c, false) });
  arrow('ArrowLeft', 'left');
  arrow('ArrowRight', 'right');
  arrow('ArrowUp', 'thrust');
  arrow('ArrowDown', 'button');
  let lastStrokes = model.keyboard.strokes;

  // ---- HUD ------------------------------------------------------------------------------------------------
  const p = hud.panel({ title: 'PDP-1 · MIT, 1962', corner: 'tr', className: 'g2-hud' });
  const rProg = hud.readout(p, 'program', '');
  const rFps = hud.readout(p, 'frames a second', '');
  const rPts = hud.readout(p, 'points a frame', '');
  const rLat = hud.readout(p, 'key → scope', '—');
  const rOrb = hud.readout(p, 'round the star', '');
  hud.button(p, 'Type my message', () => model.typeText(ctx.courier.message?.text ?? ''), { primary: true, title: 'The auto-typist types the message at a typist’s pace' });
  hud.button(p, 'Read in the typewriter tape', () => model.readIn('typewriter'), { title: 'The reader reads the program at 400 lines a second' });
  hud.button(p, 'Read in the orbit tape', () => model.readIn('orbit'));

  // ---- Inside: what the machine is doing ---------------------------------------------------------------------
  const phase = label(root, '', [-0.3, 0.7, 0.05], true, 'g2-tag phase');
  let insideMode = false;
  stage.onMode((m) => {
    insideMode = m === 'inside';
    crt.setInside(insideMode);
    kbView.setInside(insideMode);
  });

  // trace detail follows the clock: one Paper row per instruction only when slow enough to read; faster than that the
  // machine runs ahead of the clock between events (every point still at its own time). Slowed to where single
  // instructions can be followed, the clock first catches up with the machine (up to 2 ms ahead).
  let lastNow = sim.now;
  let rate = 0;
  const watch = (dt: number) => {
    const adv = sim.now - lastNow;
    lastNow = sim.now;
    if (dt > 0) rate = rate * 0.8 + (adv / dt) * 0.2;
    const want = clock.running && rate > 0 && rate <= 2500 ? 'full' : clock.running ? 'quiet' : model.detail;
    if (want !== model.detail) model.setDetail(want);
    const fast = model.detail === 'quiet';
    if (fast !== model.fast) {
      model.setFast(fast);
      if (!fast && runner.time > sim.now) sim.runUntil(runner.time);
      lastNow = sim.now;
    }
  };

  // the console lamps, drawn on its panel
  let lampsShown = '';
  const drawConsole = () => {
    const key = `${pdp1.PC}|${pdp1.AC}|${pdp1.IO}|${pdp1.flags}|${runner.running}|${model.loading ? 1 : 0}`;
    if (key === lampsShown) return;
    lampsShown = key;
    const { ctx: g, canvas } = consoleSurf;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#1d2733';
    g.fillRect(0, 0, W, H);
    const rows: [string, number, number][] = [
      ['PROGRAM COUNTER', pdp1.PC, 12],
      ['ACCUMULATOR', pdp1.AC, 18],
      ['IN-OUT', pdp1.IO, 18],
      ['PROGRAM FLAGS', pdp1.flags >> 1, 6],
    ];
    const r = H * 0.045;
    g.font = `${Math.round(H * 0.06)}px Arial, sans-serif`;
    rows.forEach(([name, v, bits], i) => {
      const y = H * (0.16 + i * 0.2);
      g.fillStyle = '#c9d4dd';
      g.fillText(name, W * 0.03, y - r * 1.6);
      for (let k = 0; k < bits; k++) {
        const on = ((v >> (bits - 1 - k)) & 1) === 1;
        const x = W * 0.05 + (k + Math.floor(k / 3) * 0.4) * (W * 0.85) / 24.5;
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fillStyle = on ? '#ffe9a8' : '#3b3a33';
        g.fill();
      }
    });
    g.fillStyle = runner.running ? '#ffe9a8' : '#3b3a33';
    g.beginPath();
    g.arc(W * 0.93, H * 0.16, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#c9d4dd';
    g.fillText('RUN', W * 0.9, H * 0.08);
    consoleSurf.update();
  };

  return {
    frame(dt) {
      input.frame();
      watch(dt);
      crt.update();
      kbView.update();
      drawPaper();
      drawConsole();
      if (model.keyboard.strokes !== lastStrokes) {
        lastStrokes = model.keyboard.strokes;
        if (clock.running && clock.speed >= 0.5) audio.play('typebar', { volume: 0.35 });
      }
      for (const [b, bx] of boxes.entries()) {
        const s = model.boxes[b];
        bx.turn.rotation.z = s[0] ? 0.4 : s[1] ? -0.4 : 0;
        bx.thrust.rotation.x = s[2] ? -0.45 : 0;
        bx.btn.position.y = (s[3] ? 0.066 : 0.071) * S;
      }
      // HUD
      if (model.loading) {
        const left = Math.max(0, model.loading.until - sim.now);
        rProg(`reading in the ${model.loading.program} tape: ${model.loading.words} words, ${formatDuration(left)} left`);
      } else rProg(model.program === 'orbit' ? 'orbit (control box 1)' : model.program === 'typewriter' ? 'typewriter: type!' : '—');
      rFps(model.frame.fps ? model.frame.fps.toFixed(1) : '—');
      rPts(model.frame.pointsPerFrame ? `${model.frame.pointsPerFrame} (${((model.frame.pointsPerFrame * 50) / 1000).toFixed(1)} ms of the ${(model.frame.frameUs / 1000).toFixed(1)} ms frame)` : '—');
      const lat = model.latencies[model.latencies.length - 1];
      rLat(lat !== undefined ? `${(lat / 1000).toFixed(1)} ms` : '—');
      rOrb(model.program === 'orbit' ? `${Math.abs(model.orbit.swept).toFixed(2)} turns (best ${model.orbit.best.toFixed(2)}), ${model.orbit.crashes} into the star` : '—');
      if (insideMode) {
        const cur = runner.current;
        if (cur && rate <= 2500) {
          const ph = runner.phaseAt();
          phase.set(`${cur.preview.pc.toString(8).padStart(4, '0')}: ${cur.preview.decoded.text}${ph.phase ? ` · ${ph.phase.name}${ph.phase.label ? ': ' + ph.phase.label : ''}` : ''}`);
        } else phase.set(model.loading ? 'reading in' : `${runner.count.toLocaleString('en-GB')} instructions · slow the clock to watch one`);
      }
    },
    dispose() {
      crt.dispose();
      kbView.dispose();
    },
  };
}
