/**
 * D1's bench: a chalkboard on an easel with the expression, its truth table
 * and its simplification; the clerk who works the table by hand and applies
 * the rule to the telegram on his desk; the operator who sends it by the line
 * the rule chose.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatTimeOfDay } from '../../core/time';
import { buildKeyView } from '../../parts/key/view';
import { defineMaterial, FLOW, mat } from '../../parts/materials';
import { block, buildPoleLine, WireRun } from '../../parts/wire/view';
import { h } from '../../ui/dom';
import { drawChalkboard } from './chalk';
import { drawGateTree } from './gates';
import type { D1Model, OfficePhase } from './model';
import { lettersFor } from './model';
import './d1.css';

defineMaterial('d1-chalk', { color: 0xf2efe6, metalness: 0, roughness: 0.95 });

const BOARD = { w: 1.04, h: 0.58, y: 0.37, z: -0.36 };

export function buildD1View(ctx: ViewContext, model: D1Model): StationView {
  const { stage, hud, people, sim, courier } = ctx;
  const offs: (() => void)[] = [];

  // ---- the chalkboard on its easel ---------------------------------------------------------------------------------
  const easel = new THREE.Group();
  easel.name = 'chalkboard';
  const surface = stage.surface({ width: BOARD.w, height: BOARD.h, pxPerMetre: 2100, name: 'the chalkboard' });
  surface.mesh.position.set(0, BOARD.y, BOARD.z);
  easel.add(surface.mesh);
  const frameT = 0.03;
  const bar = (w: number, hgt: number, x: number, y: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, 0.03), mat('wood'));
    m.position.set(x, y, BOARD.z - 0.008);
    m.castShadow = true;
    easel.add(m);
  };
  bar(BOARD.w + frameT * 2, frameT, 0, BOARD.y + BOARD.h / 2 + frameT / 2);
  bar(BOARD.w + frameT * 2, frameT, 0, BOARD.y - BOARD.h / 2 - frameT / 2);
  bar(frameT, BOARD.h, -BOARD.w / 2 - frameT / 2, BOARD.y);
  bar(frameT, BOARD.h, BOARD.w / 2 + frameT / 2, BOARD.y);
  const tray = block(BOARD.w * 0.9, 0.012, 0.05, 'wood');
  tray.position.set(0, BOARD.y - BOARD.h / 2 - frameT - 0.006, BOARD.z + 0.02);
  easel.add(tray);
  for (const [x, len] of [
    [-0.2, 0.05],
    [0.12, 0.035],
  ] as [number, number][]) {
    const chalk = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, len, 8), mat('d1-chalk'));
    chalk.rotation.z = Math.PI / 2;
    chalk.position.set(x, BOARD.y - BOARD.h / 2 - frameT + 0.006, BOARD.z + 0.025);
    easel.add(chalk);
  }
  // two uprights behind the frame and a back leg: the board stands on the table
  const legH = BOARD.y + BOARD.h / 2 + 0.05;
  for (const x of [-BOARD.w / 2 + 0.08, BOARD.w / 2 - 0.08]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.028, legH, 0.026), mat('wood'));
    leg.position.set(x, legH / 2, BOARD.z - 0.04);
    leg.castShadow = true;
    easel.add(leg);
  }
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.026, legH * 1.02, 0.026), mat('wood'));
  back.position.set(0, legH / 2, BOARD.z - 0.2);
  back.rotation.x = 0.36;
  back.castShadow = true;
  easel.add(back);
  stage.root.add(easel);
  stage.tagPart(easel, 'chalkboard', () => model.state(), {
    name: 'The chalkboard',
    rule: 'An expression in Boole’s algebra, and its truth table: one row for every way its letters can be true or false, one column for every part of it, each worked from the columns before. A person works every cell, and applies the rule by hand.',
  });
  stage.interact(surface.mesh, { cursor: 'text', onClick: () => input.focus() });

  // ---- Inside: the rule as gates, lit for the telegram on the desk ----------------------------------------------------------
  const gateCard = stage.surface({ width: 0.5, height: 0.32, pxPerMetre: 1800, emissive: true, name: 'the rule as gates' });
  gateCard.mesh.position.set(0.84, 0.3, BOARD.z + 0.04);
  gateCard.mesh.rotation.y = -0.38;
  gateCard.mesh.visible = false;
  stage.root.add(gateCard.mesh);
  const gateTag = stage.label(gateCard.mesh, 'inside the rule: its parts as gates (D2 builds them from relays)', { inside: true, offset: [0, 0.19, 0], className: 'd1-tag' });
  offs.push(() => gateTag.dispose());

  // ---- the clerk at the board, the telegram on his desk ------------------------------------------------------------------
  const clerk = people.figure({ name: 'the clerk', role: 'clerk', position: [-0.66, 0, -0.18] });
  clerk.object.rotation.y = Math.PI * 0.72;
  const desk = block(0.2, 0.05, 0.13, 'walnut');
  desk.position.set(-0.8, 0, 0.26);
  stage.root.add(desk);
  const form = stage.surface({ width: 0.13, height: 0.095, pxPerMetre: 4200, name: 'telegram form' });
  form.mesh.rotation.x = -Math.PI / 2;
  form.mesh.rotation.z = 0.08;
  form.mesh.position.set(-0.8, 0.0505, 0.26);
  stage.root.add(form.mesh);

  // ---- the operator and the line ----------------------------------------------------------------------------------------
  const opDesk = block(0.2, 0.045, 0.16, 'walnut');
  opDesk.position.set(0.86, 0, -0.12);
  stage.root.add(opDesk);
  const key = buildKeyView(stage, model.sender.key, { name: 'key', current: () => model.sender.line.current, iRef: 0.05, color: FLOW.current });
  key.object.position.set(0.86, 0.045, -0.12);
  key.object.rotation.y = Math.PI;
  stage.root.add(key.object);
  const operator = people.figure({ name: 'the operator', role: 'operator', position: [1.01, 0, -0.12] });
  operator.setSeated(true);
  operator.object.rotation.y = -Math.PI / 2;
  const poles = buildPoleLine(stage, () => model.sender.line, { from: [0.74, 0, -0.5], to: [1.24, 0, -0.5], poles: 4, current: () => model.sender.line.current, iRef: 0.05, label: 'the line' });
  stage.root.add(poles.object);
  stage.root.updateMatrixWorld(true);
  const kb = key.posts.b.getWorldPosition(new THREE.Vector3());
  const toLine = new WireRun({ points: [[kb.x, kb.y, kb.z], [kb.x, 0.05, kb.z - 0.04], [kb.x, 0.003, kb.z - 0.1], [poles.start.x, 0.003, poles.start.z + 0.02], [poles.start.x, poles.start.y, poles.start.z]], current: () => model.sender.line.current, iRef: 0.05, material: 'rubber', radius: 0.0015 });
  stage.root.add(toLine.object);

  // ---- cameras -----------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0, 0.72, 1.12], target: [0, 0.26, -0.2] });
  stage.addView('The chalkboard', { position: [0.1, BOARD.y + 0.04, 0.72], target: [0.1, BOARD.y - 0.02, BOARD.z] });
  stage.addView('The clerk', { position: [-0.45, 0.3, 0.55], target: [-0.7, 0.08, 0.05] });
  stage.addView('The operator', { position: [0.62, 0.3, 0.3], target: [0.9, 0.05, -0.15] });
  stage.setView('Overview', false);

  // ---- HUD ---------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'The chalkboard', corner: 'br' });
  panel.classList.add('d1-hud');
  const input = h('input', { class: 'd1-input mono', type: 'text', spellcheck: false, value: model.source, placeholder: "south = (L + M)·C'" }) as HTMLInputElement;
  const err = h('div', { class: 'd1-err' });
  input.addEventListener('input', () => model.write(input.value));
  panel.append(h('div', { class: 'd1-write' }, h('span', { class: 'dim' }, 'Write on the board'), input, err));
  const setClerk = hud.readout(panel, 'The clerk', '');
  const setTelegram = hud.readout(panel, 'Telegram', '');
  const workBtn = hud.button(panel, 'Work the table, row by row', () => model.check(), { title: 'The clerk works every row of the truth table by hand; the Paper lens is his sheet' });
  const routeBtn = hud.button(panel, 'Let the clerk route the telegram', () => model.adapter.carry?.(), { primary: true, title: 'The clerk reads the city and the clock, applies the rule on the board, and the operator sends it' });
  offs.push(
    model.changed.on(() => {
      if (document.activeElement !== input && input.value !== model.source) input.value = model.source;
    }),
  );

  // ---- the telegram form ---------------------------------------------------------------------------------------------------
  let formSig = '';
  const drawForm = () => {
    const m = courier.message;
    const sig = `${m?.id}:${model.office.destination}:${model.office.route}`;
    if (sig === formSig) return;
    formSig = sig;
    const { ctx: g, canvas } = form;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#f2ead6';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#8a7a5a';
    g.lineWidth = 3;
    g.strokeRect(8, 8, W - 16, H - 16);
    g.fillStyle = '#4a3c28';
    g.textAlign = 'center';
    g.font = `bold ${Math.round(H * 0.08)}px Georgia, serif`;
    g.fillText('TELEGRAM', W / 2, H * 0.13);
    g.textAlign = 'left';
    g.font = `${Math.round(H * 0.065)}px Georgia, serif`;
    g.fillText(`To: ${model.office.destination}`, 24, H * 0.26);
    g.font = `italic ${Math.round(H * 0.058)}px Georgia, serif`;
    let line = '';
    let y = H * 0.38;
    for (const w of (m?.text ?? '').split(' ')) {
      const t = line ? `${line} ${w}` : w;
      if (g.measureText(t).width > W - 50 && line) {
        g.fillText(line, 24, y);
        line = w;
        y += H * 0.08;
        if (y > H * 0.78) break;
      } else line = t;
    }
    if (y <= H * 0.78) g.fillText(line, 24, y);
    const r = model.office.route;
    if (r) {
      g.save();
      g.translate(W * 0.7, H * 0.84);
      g.rotate(-0.12);
      g.strokeStyle = g.fillStyle = r === 'hold' ? '#7a4a1a' : '#1f4f8a';
      g.lineWidth = 4;
      g.font = `bold ${Math.round(H * 0.075)}px Georgia, serif`;
      const text = r === 'south' ? 'SOUTH LINE' : r === 'hold' ? 'HOLD: 8:00' : 'OTHER LINE';
      const tw = g.measureText(text).width;
      g.strokeRect(-tw / 2 - 10, -H * 0.07, tw + 20, H * 0.11);
      g.textAlign = 'center';
      g.fillText(text, 0, H * 0.012);
      g.restore();
    }
    form.update();
  };

  const phaseText = (p: OfficePhase): string =>
    ({
      waiting: 'the telegram is on the desk',
      reading: 'reads the address and the clock',
      working: 'works the rule for this telegram',
      'no rule': 'the rule on the board is not about L, M and C',
      unreadable: 'the rule gives a number he cannot read',
      held: 'holds it till the south line opens',
      sending: `the operator sends it on ${model.sender.lineName}`,
      sent: `sent on ${model.sender.lineName}`,
    })[p];

  stage.onMode((m) => (gateCard.mesh.visible = m === 'inside'));
  gateCard.mesh.visible = stage.mode === 'inside';
  let gateSig = '';

  // ---- every frame ----------------------------------------------------------------------------------------------------------
  let sig = '';
  let lastSim = sim.now;
  let hudAt = 0;
  let clerkDoing = '';
  let opDoing = '';
  return {
    frame(dt) {
      const simDt = Math.max(0, sim.now - lastSim) / 1e6;
      lastSim = sim.now;
      const step = Math.min(simDt, dt * 3);
      key.update();
      key.step(step);
      poles.step(step);
      toLine.update(step);
      const r = model.reading;
      const values = model.office.values ?? lettersFor(model.office.destination, sim.timeOfDay() ?? 12);
      let telegramRow: number | null = null;
      if (r.vars.length && r.vars.every((v) => v in values)) telegramRow = r.vars.reduce((acc, v) => acc * 2 + (values[v] ? 1 : 0), 0);
      const s = `${r.source}|${r.notation}|${model.rowsWorked}|${model.working}|${telegramRow}`;
      if (s !== sig) {
        sig = s;
        drawChalkboard(surface.ctx, surface.canvas.width, surface.canvas.height, { reading: r, rowsWorked: model.rowsWorked, working: model.working, telegramRow });
        surface.update();
        err.textContent = r.error ? r.error.message : '';
      }
      drawForm();
      if (gateCard.mesh.visible) {
        const gs = `${r.source}|${r.notation}|${r.vars.map((v) => (values[v] ? 1 : 0)).join('')}`;
        if (gs !== gateSig) {
          gateSig = gs;
          const env: Record<string, boolean> = {};
          for (const v of r.vars) env[v] = !!values[v];
          const lets = r.vars.map((v) => `${v} = ${env[v] ? 1 : 0}`).join(', ');
          drawGateTree(gateCard.ctx, gateCard.canvas.width, gateCard.canvas.height, r.error ? null : r.expr, env, `For the telegram to ${model.office.destination}: ${lets || 'no letters'}`);
          gateCard.update();
        }
      }
      const p = model.office.phase;
      const cd = model.working ? 'write' : p === 'reading' ? 'read' : p === 'working' ? 'think' : 'idle';
      if (cd !== clerkDoing) {
        clerkDoing = cd;
        clerk.do(cd);
      }
      const od = model.sender.sending ? 'key' : 'idle';
      if (od !== opDoing) {
        opDoing = od;
        if (od === 'key') operator.do('key', { drive: () => model.sender.key.lever.at() });
        else operator.do('idle');
      }
      const now = performance.now();
      if (now - hudAt > 100) {
        hudAt = now;
        setClerk(model.working ? `works row ${model.rowsWorked + 1} of ${r.results.length}` : p !== 'waiting' ? phaseText(p) : model.checked ? 'the table is worked' : 'at the board');
        const tod = sim.timeOfDay();
        setTelegram(`for ${model.office.destination}${tod !== null ? ` · ${formatTimeOfDay(tod)}` : ''}`);
        workBtn.disabled = model.working || !!r.error;
        routeBtn.disabled = ['reading', 'working', 'held', 'sending'].includes(p) || courier.allSent;
      }
    },
    dispose() {
      for (const o of offs) o();
      key.dispose();
      poles.dispose();
      toLine.dispose();
    },
  };
}
