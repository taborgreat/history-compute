/**
 * A5's bench. In front: your teleprinter (drawn after the Model 15), with the
 * keyboard (the carried part born at A3b), and to its left the tape punch
 * and the tape reader. In v3, the telex call unit with the dial (the part
 * born at B3) and the exchange at the back. Across the table, the line to the
 * far office and its teleprinter, which prints on its own.
 *
 * Inside: the cover goes see-through; the current runs in the loop; the
 * selector magnet pulls and drops with the line; the selector cam turns once
 * per character (lockstep: it turns all the time) and the five code bars
 * slide to the combination; the typebar they pick swings to the platen.
 *
 * Keys: type on your keyboard (the bench shifts to figures and back for you);
 * Enter is CR and LF.
 */
import * as THREE from 'three';
import { fiveUnitName, tapeRow5 } from '../../codes';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatTimeOfDay } from '../../core/time';
import { buildCarriageView, buildTypebarsView } from '../../parts/carriage/view';
import { buildDialView } from '../../parts/dial/view';
import { buildKeyboardView, InputClock } from '../../parts/keyboard/view';
import { FLOW, mat } from '../../parts/materials';
import { buildPunchView, buildReaderView } from '../../parts/paper-tape/view';
import type { PersonFigureExt } from '../../parts/people';
import type { Electromagnet } from '../../parts/relay/magnet';
import { WireRun } from '../../parts/wire/view';
import { h } from '../../ui/dom';
import { FIRM_NUMBER, lineSpeed } from './common';
import type { TeleprinterModel } from './model';
import type { PagePrinter } from './printer';

/** ITA2's "who are you?" (figure-case D), as the codes library reads it. */
const WRU = String.fromCharCode(5);
const NL = String.fromCharCode(10);

interface MachineView {
  group: THREE.Group;
  update(inside: boolean): void;
  setInside(on: boolean): void;
  dispose(): void;
}

/** One teleprinter: base, typing unit (selector, code bars, typebars, carriage), cover, and (if given) the keyboard. */
function buildMachine(
  ctx: ViewContext,
  printer: PagePrinter,
  selector: Electromagnet,
  cam: () => number | null,
  o: { name: string; keyboard?: TeleprinterModel['keyboard']; clickable?: boolean; visibleLines: number },
): MachineView {
  const { stage } = ctx;
  const g = new THREE.Group();
  g.name = o.name;
  const box = (w: number, hh: number, d: number, m: string, x: number, y: number, z: number) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat(m));
    b.position.set(x, y, z);
    b.castShadow = true;
    b.receiveShadow = true;
    return b;
  };
  g.add(box(0.46, 0.014, 0.42, 'enamel-black', 0, 0.007, -0.02));
  // the typing unit's frame
  g.add(box(0.02, 0.15, 0.22, 'iron-dark', -0.2, 0.089, -0.1));
  g.add(box(0.02, 0.15, 0.22, 'iron-dark', 0.2, 0.089, -0.1));
  g.add(box(0.38, 0.012, 0.22, 'iron-dark', 0, 0.02, -0.1));

  // the typebars (front strike) and the carriage
  const P = new THREE.Vector3(0, 0.15, -0.09); // the printing point
  const bars = buildTypebarsView(stage, printer.basket, { name: `${o.name} typebars`, barWidth: 0.0018 });
  bars.object.position.set(P.x, P.y - printer.basket.spec.geometry.height, P.z);
  g.add(bars.object);
  const R = 0.016;
  const car = buildCarriageView(stage, printer.carriage, { name: `${o.name} carriage`, strikeFrom: 'front', platenRadius: R, visibleLines: o.visibleLines, ribbon: true, bell: false });
  car.object.position.set(P.x, P.y, P.z - R);
  g.add(car.object);

  // the selector magnet (two coils and an armature) and the selector cam, at the back left
  const sel = new THREE.Group();
  sel.name = `${o.name} selector`;
  for (const dz of [-0.012, 0.012]) {
    const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.03, 16), mat('copper-coil'));
    coil.position.set(0, 0.015, dz);
    sel.add(coil);
  }
  const armature = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 0.036), mat('iron'));
  armature.position.set(0, 0.034, 0);
  sel.add(armature);
  const field = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.0012, 6, 24), new THREE.MeshBasicMaterial({ color: FLOW.magnet, transparent: true, opacity: 0.8, toneMapped: false }));
  field.rotation.y = Math.PI / 2;
  field.position.y = 0.018;
  sel.add(field);
  sel.position.set(-0.15, 0.026, -0.17);
  g.add(sel);
  const camShaft = new THREE.Group();
  camShaft.name = `${o.name} selector cam`;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.11, 10), mat('steel'));
  shaft.rotation.z = Math.PI / 2;
  camShaft.add(shaft);
  for (let k = 0; k < 7; k++) {
    const lobe = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.006, 3), mat(k === 0 || k === 6 ? 'brass-dark' : 'brass'));
    lobe.rotation.z = Math.PI / 2;
    lobe.position.x = -0.045 + k * 0.015;
    lobe.rotation.x = (k * Math.PI * 2) / 7;
    camShaft.add(lobe);
  }
  camShaft.position.set(-0.04, 0.05, -0.17);
  g.add(camShaft);
  // the five code bars, under the typebars
  const codeBars: THREE.Mesh[] = [];
  const barOn = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.8, roughness: 0.35, emissive: new THREE.Color(FLOW.mark), emissiveIntensity: 0 });
  for (let k = 0; k < 5; k++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.003, 0.006), mat('brass-dark'));
    b.position.set(0, 0.034 + k * 0.0045, -0.03 + k * 0.009);
    codeBars.push(b);
    g.add(b);
  }

  // the cover (see-through in Inside), with a window over the paper
  const cover = new THREE.Group();
  cover.userData.casing = true;
  cover.name = `${o.name} cover`;
  cover.add(box(0.46, 0.17, 0.012, 'enamel-black', 0, 0.095, -0.224)); // back
  cover.add(box(0.012, 0.17, 0.3, 'enamel-black', -0.226, 0.095, -0.08)); // sides
  cover.add(box(0.012, 0.17, 0.3, 'enamel-black', 0.226, 0.095, -0.08));
  cover.add(box(0.46, 0.09, 0.012, 'enamel-black', 0, 0.055, 0.07)); // front, behind the keys
  const lid = box(0.46, 0.012, 0.12, 'enamel-black', 0, 0.172, 0.01);
  cover.add(lid);
  g.add(cover);

  let kb: ReturnType<typeof buildKeyboardView> | null = null;
  if (o.keyboard) {
    kb = buildKeyboardView(stage, o.keyboard, { name: `${o.name} keyboard`, clickable: o.clickable !== false });
    kb.object.position.set(0, 0.014, 0.135);
    g.add(kb.object);
  }

  stage.tagPart(sel, 'start-stop', () => ({
    armature: selector.side === 'front' ? 'pulled (mark)' : 'released (space)',
    'coil current': `${(Math.abs(selector.drive()) * 1000).toFixed(1)} mA`,
    case: printer.case,
    'last combination': printer.lastCode === null ? '—' : `${printer.lastCode.toString(2).padStart(5, '0').split('').reverse().join('')} (${fiveUnitName(printer.code, printer.lastCode, printer.case)})`,
  }));
  stage.tagPart(camShaft, 'start-stop', () => ({ cam: cam() === null ? 'at rest, latched' : 'turning: one turn a character' }));
  for (const b of codeBars) stage.tagPart(b, 'five-unit-code', () => ({ 'code bars': printer.lastCode === null ? '—' : printer.lastCode.toString(2).padStart(5, '0').split('').reverse().join(' ') }));

  return {
    group: g,
    update(inside) {
      bars.update();
      car.update();
      kb?.update();
      armature.position.y = 0.034 - selector.armature.at() * 0.004;
      field.visible = inside && selector.strength() > 0.05;
      (field.material as THREE.MeshBasicMaterial).opacity = Math.min(0.9, selector.strength() * 1.2);
      const c = cam();
      camShaft.rotation.x = c ?? 0;
      const code = printer.lastCode ?? 0;
      codeBars.forEach((b, k) => {
        const on = ((code >> k) & 1) === 1;
        b.position.x = on ? 0.004 : -0.004;
        b.material = inside && on ? barOn : mat('brass-dark');
      });
      barOn.emissiveIntensity = inside ? 0.7 : 0;
    },
    setInside(on) {
      bars.setInside(on);
      car.setInside(on);
      kb?.setInside(on);
    },
    dispose() {
      bars.dispose();
      car.dispose();
      kb?.dispose();
      barOn.dispose();
      (field.material as THREE.Material).dispose();
    },
  };
}

export function buildTeleprinterView(ctx: ViewContext, model: TeleprinterModel): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const v3 = model.version === 'v3';
  const lockstep = model.config.framing === 'lockstep';
  const root = new THREE.Group();
  root.name = 'teleprinter bench';
  stage.root.add(root);

  // ---- the selector cams: angle on the sim clock ----------------------------------------------------------
  const turn = model.cams.turnUs;
  const camAngle = (start: () => number | null) => () => {
    if (lockstep) return (((sim.now - model.cams.epoch) / turn) * Math.PI * 2) % (Math.PI * 2);
    const s = start();
    if (s === null) return null;
    const u = (sim.now - s) / turn;
    return u >= 0 && u < 1 ? u * Math.PI * 2 : null;
  };

  // ---- your teleprinter -------------------------------------------------------------------------------------
  const mine = buildMachine(ctx, model.mine, model.loop.aSelector, camAngle(() => model.cams.mine), { name: 'your teleprinter', keyboard: model.keyboard, visibleLines: 9 });
  mine.group.position.set(-0.12, 0, 0.12);
  root.add(mine.group);
  const yourSelector = mine.group.getObjectByName('your teleprinter selector');
  if (yourSelector) yourSelector.name = 'your-selector';
  // the line switch, on the right of your machine's base: LINE (back) or LOCAL (forward)
  const lineSwitch = new THREE.Group();
  lineSwitch.name = 'line switch';
  const swPlate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 0.04), mat('brass-dark'));
  const swLever = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.028, 8), mat('nickel'));
  swLever.position.y = 0.014;
  const swKnob = new THREE.Mesh(new THREE.SphereGeometry(0.006, 12, 8), mat('bakelite'));
  swKnob.position.y = 0.028;
  const swArm = new THREE.Group();
  swArm.add(swLever, swKnob);
  lineSwitch.add(swPlate, swArm);
  lineSwitch.position.set(0.205, 0.016, 0.16);
  mine.group.add(lineSwitch);
  stage.interact(lineSwitch, { cursor: 'pointer', onClick: () => model.setLineMode(model.lineMode === 'line' ? 'local' : 'line') });
  const swLabel = stage.label(lineSwitch, 'LINE', { offset: [0, 0.045, 0] });

  // ---- the tape punch and reader, to the left -------------------------------------------------------------
  const punch = buildPunchView(stage, model.punch, { name: 'punch', rows: 46 });
  punch.object.position.set(-0.5, 0, 0.3);
  root.add(punch.object);
  const reader = buildReaderView(stage, model.reader, { name: 'reader' });
  reader.object.position.set(-0.62, 0, 0.04);
  root.add(reader.object);
  stage.interact(reader.object, {
    cursor: 'pointer',
    onClick: () => model.sendTape() || hud.toast('There is no punched tape to send yet.'),
  });

  // ---- the far teleprinter ----------------------------------------------------------------------------------
  const far = buildMachine(ctx, model.far, model.loop.bSelector, camAngle(() => model.cams.far), { name: 'far teleprinter', keyboard: undefined, clickable: false, visibleLines: 11 });
  far.group.position.set(-0.56, 0, -0.46);
  far.group.rotation.y = 0.35;
  far.group.scale.setScalar(0.85);
  root.add(far.group);
  const farSel = far.group.getObjectByName('far teleprinter selector');
  if (farSel) farSel.name = 'far-selector';
  if (lockstep) {
    const cam = far.group.getObjectByName('far teleprinter selector cam');
    if (cam) cam.name = 'far-distributor';
  }
  const farDesk = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.006, 0.55), mat('walnut'));
  farDesk.position.set(0, 0.003, -0.02);
  far.group.add(farDesk);
  const farLabel = stage.label(far.group, v3 ? 'Hartmann & Co., Hamburg' : 'the far office', { offset: [0, 0.3, 0] });

  // ---- v3: the call unit with the dial, and the exchange ----------------------------------------------------
  let dialView: ReturnType<typeof buildDialView> | null = null;
  let exLamp: THREE.Mesh | null = null;
  if (v3 && model.dial && model.exchange) {
    const unit = new THREE.Group();
    unit.name = 'dial';
    const ub = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.05, 0.13), mat('enamel-black'));
    ub.position.y = 0.025;
    ub.castShadow = true;
    unit.add(ub);
    dialView = buildDialView(stage, model.dial, {
      name: 'telex dial',
      radius: 0.042,
      onDial: (d) => {
        if (model.exchange!.state !== 'dialling') {
          hud.toast('Press CALL first: the exchange must be waiting for your digits.');
          return;
        }
        model.dial!.pull(d);
      },
    });
    dialView.object.rotation.x = -Math.PI / 2 + 0.45;
    dialView.object.position.set(0, 0.06, 0.005);
    unit.add(dialView.object);
    // CALL and CLEAR, on the unit's front
    const pushButton = (color: number, x: number, label: string, act: () => void) => {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.006, 20), new THREE.MeshStandardMaterial({ color, roughness: 0.4 }));
      b.rotation.x = Math.PI / 2;
      b.position.set(x, 0.026, 0.067);
      b.name = label;
      unit.add(b);
      stage.interact(b, { cursor: 'pointer', onDown: () => ((b.position.z = 0.064), act()), onUp: () => (b.position.z = 0.067) });
      stage.label(b, label, { offset: [0, -0.018, 0.004], className: 'small' });
      return b;
    };
    pushButton(0x2f7a3a, -0.04, 'CALL', () => (model.call() ? hud.toast(`Dial ${FIRM_NUMBER} for Hartmann & Co.`) : hud.toast('A call is already up.')));
    pushButton(0x8a2a22, 0.04, 'CLEAR', () => model.clearCall());
    unit.position.set(0.24, 0, 0.27);
    root.add(unit);
    stage.label(unit, 'Telex dial', { offset: [0, 0.12, 0] });
    // the exchange at the back
    const ex = new THREE.Group();
    ex.name = 'exchange';
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.1), mat('enamel-grey'));
    cab.position.y = 0.13;
    cab.castShadow = true;
    ex.add(cab);
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 12), mat('brass-dark'));
      s.position.set(-0.05 + i * 0.033, 0.18, 0.052);
      ex.add(s);
    }
    exLamp = new THREE.Mesh(new THREE.SphereGeometry(0.008, 12, 8), new THREE.MeshStandardMaterial({ color: 0x553300, emissive: new THREE.Color(0xffc861), emissiveIntensity: 0 }));
    exLamp.position.set(0, 0.08, 0.052);
    ex.add(exLamp);
    ex.position.set(0.1, 0, -0.56);
    root.add(ex);
    stage.label(ex, 'Telex exchange', { offset: [0, 0.32, 0] });
    stage.tagPart(ex, 'dial-pulses', () => ({ exchange: model.exchange!.state, dialled: model.exchange!.number || '—', 'far line': model.exchange!.farBusy ? 'busy' : 'free' }));
    const ab = far.group.getObjectByName('far teleprinter cover');
    if (ab) ab.name = 'answerback';
  }

  // ---- the line, with its current (Inside) ---------------------------------------------------------------------
  const lineAmps = model.config.lineAmps;
  const linePts: [number, number, number][] = v3
    ? [
        [-0.05, 0.03, -0.11],
        [-0.05, 0.03, -0.5],
        [0.02, 0.03, -0.5],
        [0.02, 0.03, -0.62],
        [-0.3, 0.03, -0.62],
        [-0.38, 0.03, -0.55],
      ]
    : [
        [-0.05, 0.03, -0.11],
        [-0.05, 0.03, -0.55],
        [-0.38, 0.03, -0.55],
      ];
  const line = new WireRun({ points: linePts, current: () => model.loop.bCoil.current, iRef: lineAmps, radius: 0.0016, smooth: false });
  root.add(line.object);
  const localLoop = new WireRun({
    points: [
      [-0.35, 0.03, 0.0],
      [-0.25, 0.03, -0.1],
    ],
    current: () => model.loop.aCoil.current,
    iRef: lineAmps,
    material: null,
  });
  root.add(localLoop.object);

  // ---- the people ----------------------------------------------------------------------------------------------------
  const op = people.figure({ name: 'you', role: 'seated operator', position: [-0.8, 0, 0.36] }) as PersonFigureExt;
  op.face(Math.PI / 2, 0);
  op.do('type', { drive: () => (model.keyboard.held().length ? 1 : 0) });
  const clerk = people.figure({ name: 'the far clerk', role: 'clerk', position: [-0.92, 0, -0.32] }) as PersonFigureExt;
  clerk.face(Math.PI * 0.6, 0);
  clerk.do('read');

  // ---- labels and views ------------------------------------------------------------------------------------------------
  stage.label(punch.object, 'Tape punch', { offset: [0.05, 0.1, 0] });
  stage.label(reader.object, 'Tape reader (click to send)', { offset: [0, 0.09, 0] });
  stage.label(mine.group, 'Selector magnet', { offset: [-0.15, 0.09, -0.17], inside: true });
  stage.label(mine.group, lockstep ? 'Distributor' : 'Selector cam', { offset: [-0.04, 0.1, -0.2], inside: true });
  stage.label(mine.group, 'Code bars', { offset: [0.17, 0.05, -0.03], inside: true });
  stage.addView('The bench', { position: [0.02, 0.8, 1.08], target: [-0.12, 0.04, -0.12] });
  stage.addView('Your teleprinter', { position: [-0.1, 0.48, 0.74], target: [-0.12, 0.1, 0.05] });
  stage.addView('The whole line', { position: [0.15, 0.95, 1.35], target: [0.1, 0.05, -0.1] });
  stage.addView('The keyboard', { position: [-0.12, 0.36, 0.55], target: [-0.12, 0.04, 0.24] });
  stage.addView('The tape', { position: [-0.42, 0.2, 0.5], target: [-0.6, 0.01, 0.27] });
  stage.addView('Inside: selector and code bars', { position: [0.05, 0.34, 0.22], target: [-0.18, 0.08, -0.05] });
  stage.addView('The far office', { position: [-0.3, 0.45, 0.2], target: [-0.56, 0.1, -0.46] });
  if (v3) stage.addView('The dial', { position: [0.3, 0.3, 0.55], target: [0.24, 0.05, 0.27] });
  stage.setView('The bench', false);

  // ---- sounds --------------------------------------------------------------------------------------------------------
  const offs: (() => void)[] = [];
  offs.push(model.mine.basket.struck.on(() => audio.play('typebar', { volume: 0.5 })));
  offs.push(model.far.basket.struck.on(() => audio.play('typebar', { volume: 0.25, pitch: 0.9 })));
  offs.push(model.mine.bell.on(() => audio.play('bell')));
  offs.push(model.punch.punched.on(() => audio.play('punch', { volume: 0.4 })));
  if (model.dial) offs.push(model.dial.pulse.on(() => audio.play('dial-tick', { volume: 0.6 })));
  offs.push(model.keyboard.refused.on(() => audio.play('thunk', { volume: 0.2 })));

  // ---- the computer's keyboard: characters, with the shifts done for you --------------------------------------------------
  const input = new InputClock(sim);
  const chars = new Set<string>();
  for (const k of model.keyboard.defs) {
    for (const c of [k.char, k.alt]) {
      if (!c || c.length !== 1 || c < ' ') continue;
      chars.add(c);
      chars.add(c.toLowerCase());
    }
  }
  for (const c of chars) stage.keys.on(c, { down: (e) => !e.repeat && type(e.key, e.timeStamp) });
  stage.keys.on('Enter', { down: (e) => !e.repeat && type('\n', e.timeStamp) });
  let warnedAt = -Infinity;
  const type = (ch: string, wallMs: number) => {
    if (v3 && model.lineMode === 'line' && !model.exchange?.connected && performance.now() - warnedAt > 6000) {
      warnedAt = performance.now();
      hud.toast('Not connected: what you type goes only as far as the exchange. Press CALL and dial, or switch to LOCAL to punch a tape first.', 4200);
    }
    const at = input.now(wallMs || performance.now());
    if (at > sim.now) sim.at(at, () => model.keyIn(ch), 'a key from your keyboard');
    else model.keyIn(ch);
  };

  // ---- HUD ------------------------------------------------------------------------------------------------------------------
  const sp = lineSpeed(model.config);
  const panel = hud.panel({ title: `${model.config.code.name} · ${model.config.format.baud} baud · ${Math.round(sp.cpm)} char/min`, corner: 'tr' });
  const setMode = hud.readout(panel, 'Line switch', '');
  const setCase = hud.readout(panel, 'Keyboard case', '');
  const setTape = hud.readout(panel, 'Tape', '');
  const setCall = v3 ? hud.readout(panel, 'Telex', '') : null;
  const setFar = hud.readout(panel, lockstep ? 'Far distributor' : 'Far machine', '');
  const setClock = v3 ? hud.readout(panel, 'Time', '') : null;
  const rowA = h('div', { class: 'hud-row' });
  const rowB = h('div', { class: 'hud-row' });
  panel.append(rowA, rowB);
  const modeBtn = hud.button(rowA, 'LOCAL', () => model.setLineMode(model.lineMode === 'line' ? 'local' : 'line'), { title: 'LINE: your keyboard sends. LOCAL: it works only your printer and the punch (to prepare a tape offline).' });
  const punchBtn = hud.button(rowA, 'Punch on', () => (model.punchOn = !model.punchOn), { title: 'Punch a tape of what you type' });
  hud.button(rowA, 'Send tape', () => model.sendTape() || hud.toast('Nothing punched yet.'), { title: 'Tear the tape off the punch and run it through the reader' });
  if (v3) {
    hud.button(rowB, 'CALL', () => (model.call() ? hud.toast(`Dial ${FIRM_NUMBER} for Hartmann & Co.`) : hud.toast('A call is already up.')), { title: 'Take the line: the exchange waits for your digits' });
    hud.button(rowB, `Dial ${FIRM_NUMBER}`, () => {
      if (model.exchange?.state !== 'dialling') model.call();
      model.dialNumber(FIRM_NUMBER);
    });
    hud.button(rowB, 'WRU?', () => model.keyIn(WRU), { title: 'FIGS D: "who are you?" The far machine answers by itself.' });
    hud.button(rowB, 'CLEAR', () => model.clearCall(), { title: 'End the call' });
  }
  if (lockstep) hud.button(rowB, 'Rephase', () => model.rephase(), { title: 'Put the far distributor back in step with yours' });
  const autoBtn = hud.button(rowB, 'Send it for me', () => (model.operatorBusy ? model.stopOperator() : model.adapter.carry?.()), { primary: true, title: 'An operator sends the rest of the message the way it was done' });

  // the tape, read by eye: the last rows punched, with the letters they stand for
  const tapePanel = hud.panel({ title: 'The tape, read by eye (hole = mark = 1)', corner: 'bl' });
  const tapeBox = h('pre', { class: 'mono', style: 'margin:0; font-size:12px; line-height:1.25; color:#1a1712; background:#ece2bd; padding:6px 10px; border-radius:3px; min-width:190px; min-height:120px;' });
  tapePanel.append(tapeBox);
  let tapeKey = '';

  // ---- Inside ------------------------------------------------------------------------------------------------------------------
  let inside = false;
  const applyMode = (m: 'use' | 'inside') => {
    inside = m === 'inside';
    mine.setInside(inside);
    far.setInside(inside);
    punch.setInside(inside);
    reader.setInside(inside);
    dialView?.setInside(inside);
    line.setInside(inside);
    localLoop.setInside(inside);
  };
  stage.onMode(applyMode);
  applyMode(stage.mode);

  let hudAt = 0;
  let lastNow = -1;
  return {
    frame(dt) {
      input.frame();
      mine.update(inside);
      far.update(inside);
      punch.update();
      reader.update();
      dialView?.update();
      line.update(dt);
      localLoop.update(dt);
      if (exLamp) (exLamp.material as THREE.MeshStandardMaterial).emissiveIntensity = model.exchange?.connected ? 2 : model.exchange?.state === 'dialling' ? 0.6 : 0;
      swArm.rotation.x = model.lineMode === 'line' ? -0.5 : 0.5;
      swLabel.set(model.lineMode === 'line' ? 'LINE' : 'LOCAL');
      // the far office is empty at night
      const tod = sim.timeOfDay();
      const open = tod === null || (tod >= model.farOffice.opens && tod < model.farOffice.closes);
      clerk.setVisible(open);
      farLabel.set(v3 ? `Hartmann & Co., Hamburg${open ? '' : ' (closed: no one there)'}` : 'the far office');

      if (sim.now === lastNow && performance.now() - hudAt < 250) return;
      lastNow = sim.now;
      hudAt = performance.now();
      setMode(model.lineMode === 'line' ? 'LINE' : 'LOCAL (offline)');
      modeBtn.textContent = model.lineMode === 'line' ? 'LOCAL' : 'LINE';
      punchBtn.textContent = model.punchOn ? 'Punch off' : 'Punch on';
      setCase(model.keyCase);
      setTape(`${model.tape.length} rows punched${model.reader.running ? ` · reading row ${model.reader.position + 1}` : ''}`);
      if (setCall && model.exchange) {
        const ex = model.exchange;
        setCall(ex.state === 'connected' ? `through to ${FIRM_NUMBER}${model.answerback.text ? ` · ${model.answerback.text}` : ''}` : ex.state === 'dialling' ? `dialling: ${ex.number || '…'}` : ex.state);
      }
      setFar(lockstep ? `slip ${(model.clockError * 100).toFixed(1)} % a unit` : model.far.motorOn ? `motor running · ${model.far.count} chars` : 'motor stopped');
      if (setClock) setClock(tod === null ? '—' : formatTimeOfDay(tod));
      autoBtn.textContent = model.operatorBusy ? 'Stop' : 'Send it for me';
      const t = model.tape;
      const key = `${t.version}|${t.length}`;
      if (key !== tapeKey) {
        tapeKey = key;
        const rows: string[] = [];
        let k: 'letters' | 'figures' = 'letters';
        const code = model.config.code;
        const from = Math.max(0, t.length - 9);
        for (let i = 0; i < t.length; i++) {
          const c = t.row(i);
          const name = fiveUnitName(code, c, k);
          if (c === code.ltrs) k = 'letters';
          if (c === code.figs) k = 'figures';
          if (i >= from) rows.push(`${tapeRow5(c, { hole: '●', blank: '·', feed: '•' })}   ${c === 0 ? '(blank)' : name}`);
        }
        tapeBox.textContent = rows.length ? rows.join('\n') : '(no tape punched yet)';
      }
    },
    dispose() {
      for (const off of offs) off();
      mine.dispose();
      far.dispose();
      punch.dispose();
      reader.dispose();
      dialView?.dispose();
      line.dispose();
      localLoop.dispose();
    },
  };
}
