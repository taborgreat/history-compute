/**
 * E1 v1: the Manchester Baby on the bench.
 *
 *   back:   a scale model of its seven racks (1:5)
 *   middle: the monitor tube in its cabinet: the store (or A, or control) as
 *           dots and dashes; the line in use shines brighter, and an amber
 *           mark follows the control line (the program counter) down the dots
 *   front:  the operating desk at full size: 40 typewriter buttons (32
 *           connected), five line switches, three function switches, Man/Auto,
 *           Write/Erase, the Run/Stop switch CS, the keys KC KCC KAC KSC KLC,
 *           the monitor's S A C buttons, the stop neon
 *
 * Every control works with the pointer. Keys: K = KC (one instruction),
 * R = CS (run/stop). Inside: the beats S1 A1 S2 A2 light in turn, the beam is
 * drawn to the spot it is writing, and a label says what the beat does.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { CrtFace } from '../../parts/crt/model';
import { buildCrtView } from '../../parts/crt/view';
import { mat } from '../../parts/materials';
import { bit } from '../../systems/cpu/bits';
import { babyNumber, decodeBaby } from '../../systems/cpu/machines/baby';
import { KILBURN_ORIGINAL } from '../../systems/cpu/machines/baby-programs';
import type { BabyStation } from './baby-station';
import { detailWatcher, lamp, pushKey, rackModel, tagAt, toggleSwitch } from './view-shared';

export function buildBabyView(ctx: ViewContext, model: BabyStation): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const { baby, panel, runner, operator } = model;
  const root = new THREE.Group();
  root.name = 'baby';
  stage.root.add(root);

  // ---- the racks, a scale model ---------------------------------------------------------------------
  const racks = rackModel({ racks: 7, width: 1.04, height: 0.45, depth: 0.1, name: 'baby-racks' });
  racks.position.set(0, 0, -0.62);
  root.add(racks);
  stage.label(racks, 'the Baby’s seven racks · scale model, 1:5', { offset: [0, 0.5, 0], className: 'e1-tag dim' });
  // the three tubes in their shielded boxes, on the racks
  for (const [x, name] of [
    [-0.3, 'store tube (S)'],
    [0, 'accumulator tube (A)'],
    [0.3, 'control tube (C: CI, PI)'],
  ] as [number, string][]) {
    const boxm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.11), mat('enamel-grey'));
    boxm.position.set(x, 0.28, 0.02);
    racks.add(boxm);
    tagAt(stage, racks, name, [x, 0.34, 0.06], { inside: true });
  }

  // ---- the monitor ------------------------------------------------------------------------------------
  const monitor = new THREE.Group();
  monitor.name = 'baby-monitor';
  root.add(monitor);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.24), mat('enamel-grey'));
  cab.position.set(0, 0.22, -0.33);
  cab.castShadow = true;
  monitor.add(cab);
  const face = new CrtFace(sim);
  const actionLine = (): number | null => {
    const ph = runner.phaseAt();
    if (ph.phase && (ph.phase.name === 'A1' || ph.phase.name === 'A2')) return ph.phase.addr ?? null;
    if (!runner.current) return baby.actionLine();
    return null;
  };
  const rowWord = (r: number): number => {
    if (panel.monitor === 'A') return baby.A;
    if (panel.monitor === 'C') return runner.running ? (r % 2 === 0 ? baby.CI : baby.PI) : baby.CI;
    return baby.store.read(r);
  };
  face.raster = {
    rows: 32,
    cols: 32,
    bit: (r, c) => bit(rowWord(r), c) === 1,
    bright: () => (panel.monitor === 'S' ? actionLine() : null),
    beam: () => {
      const ph = runner.phaseAt();
      const beat = baby.beatUs;
      if (ph.phase && runner.current && (ph.phase.name === 'A1' || ph.phase.name === 'A2')) {
        const into = sim.now - runner.current.t0 - ph.phase.at;
        return { row: ph.phase.addr ?? 0, action: true, col: Math.min(31, Math.floor(into / baby.digitUs)) };
      }
      // scan beats regenerate the lines in turn
      const b = Math.floor(sim.now / beat);
      return { row: Math.floor(b / 2) % 32, action: false, col: Math.min(31, Math.floor((sim.now % beat) / baby.digitUs)) };
    },
    marks: () => {
      if (panel.monitor !== 'S') return [];
      const pc = runner.current ? runner.current.preview.pc : baby.CI & 31;
      return [{ row: pc, color: '#ffb347', label: 'CI' }];
    },
  };
  const crt = buildCrtView(stage, face, { name: 'baby-monitor-tube', diameterM: 0.152, housing: 'panel', panel: { width: 0.36, height: 0.3 } });
  crt.object.position.set(0, 0.27, -0.2);
  monitor.add(crt.object);
  tagAt(stage, monitor, 'monitor tube', [0, 0.45, -0.2], { className: 'e1-tag dim' });
  // the beats, Inside: S1 A1 S2 A2
  const beatLamps = ['S1', 'A1', 'S2', 'A2'].map((n, i) => {
    const l = lamp(`beat-${n}`, i % 2 ? 0xffb347 : 0x6fd3ff, 0.005);
    l.group.position.set(-0.075 + i * 0.05, 0.43, -0.2);
    l.group.visible = false;
    monitor.add(l.group);
    tagAt(stage, l.group, n, [0, 0.016, 0], { inside: true, className: 'e1-tag small' });
    return l;
  });
  const phaseText = tagAt(stage, monitor, '', [0.0, 0.5, -0.2], { inside: true, className: 'e1-tag phase' });

  // ---- the desk ---------------------------------------------------------------------------------------------
  const deskBase = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.06, 0.26), mat('enamel-grey'));
  deskBase.position.set(0, 0.03, 0.03);
  deskBase.castShadow = true;
  root.add(deskBase);
  const desk = new THREE.Group();
  desk.name = 'baby-panel';
  desk.position.set(0, 0.085, 0.02);
  desk.rotation.x = 0.32;
  root.add(desk);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.02, 0.3), mat('enamel-grey'));
  top.castShadow = true;
  desk.add(top);
  const Y = 0.01;
  const place = (o: THREE.Object3D, x: number, z: number) => {
    o.position.set(x, Y, z);
    desk.add(o);
  };
  // typewriter: 40 buttons in 8 columns of 5, numbered down the columns; 0–31 connected
  const buttons = Array.from({ length: 40 }, (_, k) => {
    const b = pushKey(`typewriter-${k}`, k < 32 ? 'enamel-black' : 'enamel-grey', 0.0065);
    place(b.group, -0.27 + Math.floor(k / 5) * 0.025, -0.075 + (k % 5) * 0.027);
    if (k < 32)
      stage.interact(b.group, {
        onDown: () => {
          panel.press(k);
          held.add(k);
          audio.play('key-down', { volume: 0.4 });
        },
        onUp: () => {
          panel.release(k);
          held.delete(k);
        },
      });
    return b;
  });
  const held = new Set<number>();
  tagAt(stage, desk, 'typewriter: digits 0–31, down the columns', [-0.18, 0.02, -0.12], { className: 'e1-tag dim' });
  // line and function switches
  const lineSw = Array.from({ length: 5 }, (_, k) => {
    const s = toggleSwitch(`line-switch-${k}`);
    place(s.group, 0.0 + k * 0.022, -0.085);
    stage.interact(s.group, { onClick: () => (baby.setLineSwitch(k, !((baby.lineSwitches >> k) & 1)), audio.play('tick', { volume: 0.5 })) });
    return s;
  });
  const funcSw = Array.from({ length: 3 }, (_, k) => {
    const s = toggleSwitch(`func-switch-${13 + k}`);
    place(s.group, 0.13 + k * 0.022, -0.085);
    stage.interact(s.group, { onClick: () => (baby.setFuncSwitch(k, !((baby.funcSwitches >> k) & 1)), audio.play('tick', { volume: 0.5 })) });
    return s;
  });
  tagAt(stage, desk, 'line 0–4', [0.044, 0.03, -0.11], { className: 'e1-tag dim' });
  tagAt(stage, desk, 'function 13–15', [0.152, 0.03, -0.11], { className: 'e1-tag dim' });
  const stat = toggleSwitch('stat');
  place(stat.group, 0.0, -0.01);
  stage.interact(stat.group, { onClick: () => (baby.setStat(baby.stat === 'man' ? 'auto' : 'man'), audio.play('tick')) });
  const we = toggleSwitch('write-erase');
  place(we.group, 0.05, -0.01);
  stage.interact(we.group, { onClick: () => (baby.setWriteErase(baby.writeErase === 'write' ? 'erase' : 'write'), audio.play('tick')) });
  const cs = toggleSwitch('cs');
  cs.group.scale.setScalar(1.4);
  place(cs.group, 0.115, -0.01);
  stage.interact(cs.group, { onClick: () => (panel.setCS(panel.cs === 'run' ? 'stop' : 'run'), audio.play('relay')) });
  const statTag = tagAt(stage, desk, 'Auto', [0.0, 0.034, 0.012], { className: 'e1-tag small' });
  const weTag = tagAt(stage, desk, 'Write', [0.05, 0.034, 0.012], { className: 'e1-tag small' });
  const csTag = tagAt(stage, desk, 'CS Stop', [0.115, 0.04, 0.014], { className: 'e1-tag small' });
  // the keys
  const keyDefs: [string, () => void][] = [
    ['KC', () => panel.kc()],
    ['KCC', () => baby.kcc()],
    ['KAC', () => baby.kac()],
    ['KSC', () => baby.ksc()],
    ['KLC', () => baby.klc()],
  ];
  const keys = keyDefs.map(([name, fn], i) => {
    const k = pushKey(name, i === 0 ? 'magnet-red' : 'bakelite', 0.0075);
    place(k.group, 0.0 + i * 0.042, 0.075);
    stage.interact(k.group, {
      onDown: () => {
        pressedKey = name;
        audio.play('key-down');
      },
      onUp: () => {
        pressedKey = null;
        fn();
      },
    });
    tagAt(stage, k.group, name, [0, 0.022, 0.012], { className: 'e1-tag small' });
    return { name, k };
  });
  let pressedKey: string | null = null;
  // the monitor's selector
  const monButtons = (['S', 'A', 'C'] as const).map((m, i) => {
    const b = pushKey(`monitor-${m}`, 'enamel-cream', 0.006);
    place(b.group, 0.205 + i * 0.024, -0.085);
    stage.interact(b.group, { onClick: () => (panel.setMonitor(m), audio.play('tick')) });
    tagAt(stage, b.group, m, [0, 0.02, 0], { className: 'e1-tag small' });
    return { m, b };
  });
  const neon = lamp('stop-neon', 0xff7a2a, 0.005);
  place(neon.group, 0.24, 0.0);
  tagAt(stage, neon.group, 'stop', [0, 0.02, 0], { className: 'e1-tag small' });

  // ---- the operator ------------------------------------------------------------------------------------
  const fig = people.figure({ name: 'the operator', role: 'operator', position: [-0.46, 0, 0.3] });
  fig.face(Math.PI * 0.62, 0);
  let lastDoing = '';

  // ---- camera ---------------------------------------------------------------------------------------
  stage.addView('The Baby', { position: [0.3, 0.5, 0.7], target: [0, 0.2, -0.16] });
  stage.addView('The monitor tube', { position: [0, 0.3, 0.2], target: [0, 0.27, -0.2] });
  stage.addView('The switches', { position: [0.02, 0.42, 0.42], target: [0, 0.09, 0.02] });
  stage.addView('The racks', { position: [0.55, 0.5, 0.25], target: [0, 0.2, -0.62] });
  stage.setView('The Baby', false);

  // ---- keys ------------------------------------------------------------------------------------------
  stage.keys.on('k', { down: () => panel.kc() });
  stage.keys.on('r', { down: () => panel.setCS(panel.cs === 'run' ? 'stop' : 'run') });

  // ---- HUD ---------------------------------------------------------------------------------------------
  const p = hud.panel({ title: 'The Baby · 21 June 1948', corner: 'tr', className: 'e1-hud' });
  const rCI = hud.readout(p, 'CI', '0');
  const rPI = hud.readout(p, 'order', '');
  const rA = hud.readout(p, 'A', '0');
  const rN = hud.readout(p, 'instructions', '0');
  const rT = hud.readout(p, 'run time', '0');
  const rOp = hud.readout(p, 'operator', '');
  hud.button(p, 'Run (CS)', () => {
    if (baby.stopFF) panel.kc();
    panel.setCS('run');
  }, { primary: true, title: 'CS to Run (after a Stop, KC first)' });
  hud.button(p, 'Stop', () => panel.setCS('stop'));
  hud.button(p, 'KC: one instruction', () => {
    panel.setCS('stop');
    panel.kc();
  });
  hud.button(p, 'Key in Kilburn’s program', () => model.loadProgram(KILBURN_ORIGINAL, 'key'), { title: 'The operator keys all 25 lines in, bit by bit (a few minutes)' });
  hud.button(p, 'Put it in at once', () => model.loadProgram(KILBURN_ORIGINAL, 'at-once'), { title: 'A shortcut the real Baby did not have: every word in at once' });

  const watch = detailWatcher(sim, model);
  let insideMode = false;
  stage.onMode((m) => {
    insideMode = m === 'inside';
    crt.setInside(insideMode);
    for (const l of beatLamps) l.group.visible = insideMode;
  });

  return {
    frame(dt) {
      watch(dt);
      crt.update();
      // switches and keys pose from the machine
      lineSw.forEach((s, k) => s.set(((baby.lineSwitches >> k) & 1) === 1));
      funcSw.forEach((s, k) => s.set(((baby.funcSwitches >> k) & 1) === 1));
      stat.set(baby.stat === 'auto');
      we.set(baby.writeErase === 'write');
      cs.set(panel.cs === 'run');
      statTag.set(baby.stat === 'auto' ? 'Auto' : 'Man');
      weTag.set(baby.writeErase === 'write' ? 'Write' : 'Erase');
      csTag.set(panel.cs === 'run' ? 'CS Run' : 'CS Stop');
      const hand = operator.hand;
      buttons.forEach((b, k) => b.set(held.has(k) || baby.held.has(k) || (hand?.kind === 'button' && hand.k === k)));
      for (const { name, k } of keys) k.set(pressedKey === name || (hand?.kind === 'key' && hand.name === name));
      for (const { m, b } of monButtons) b.set(panel.monitor === m);
      neon.set(baby.stopFF);
      // the beats
      const ph = runner.phaseAt();
      beatLamps.forEach((l, i) => l.set(insideMode && ph.index === i && runner.current !== null));
      if (insideMode) {
        if (ph.phase && runner.current) phaseText.set(`${ph.phase.name} · ${ph.phase.kind === 'other' ? 'add to CI' : ph.phase.kind}: ${ph.phase.label ?? ''}`);
        else phaseText.set(baby.stopFF ? 'stopped (the neon is lit)' : runner.running ? '' : `stopped: the typewriter writes into line ${baby.actionLine()}`);
      }
      // the operator's figure
      if (operator.doing !== lastDoing) {
        lastDoing = operator.doing;
        const h = operator.hand;
        fig.do(!h ? 'idle' : h.kind === 'reading' ? 'read' : 'press');
        if (operator.doing) fig.say(operator.doing, 1200);
      }
      // the HUD
      rCI(String(baby.CI));
      const next = runner.current?.preview ?? baby.preview();
      const d = next ? next.decoded : decodeBaby(baby.PI);
      rPI(`${runner.current ? '' : 'next: '}line ${next?.pc ?? baby.CI & 31}: ${d.original} (${d.text})`);
      rA(String(babyNumber(baby.A)));
      rN(runner.count.toLocaleString('en-GB'));
      rT(formatDuration(runner.count * baby.barUs));
      rOp(operator.doing || (baby.stopFF ? 'the neon is lit: stopped' : runner.running ? 'running' : 'idle'));
    },
  };
}
