/**
 * C2's bench: Babbage's drawing room, Dorset Street, London.
 *
 *   v1  the 1832 demonstration piece of Difference Engine No. 1 at the centre (full size), Babbage at
 *       its crank, a friend copying the table at a desk on the right
 *   v2  Difference Engine No. 2 as built in 1991, a model at a third of its size, its printer at the left
 *   v3  the Analytical Engine as a diagram (store, mill, card readers) with Lovelace's table on a board;
 *       the 1832 piece stands at the back left
 *   and always: the writing desk where letters come and go by post.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import type { JourneyView } from '../../contracts/view';
import { mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { h } from '../../ui/dom';
import { bName } from './analytical';
import { TURNS_PER_RESULT } from './engine';
import type { C2Model } from './model';
import type { Letter } from './post';
import { buildAEView } from './view-ae';
import { buildDEView, type DEView } from './view-de';
import './c2.css';

type V3 = [number, number, number];

const TURN_WORK = (cols: number, printer: boolean) =>
  cols > 3
    ? ['adding: odd differences into the even columns', 'carrying the even columns', 'adding: even into odd · the table to the printer', 'carrying the odd columns']
    : ['adding: D1 into the table', 'carrying the table column', `adding: D2 into D1 · the table ${printer ? 'printed' : 'copied'}`, 'carrying D1'];

export function buildC2View(ctx: ViewContext, model: C2Model): StationView {
  const { stage, hud, people, sim, audio } = ctx;
  const de = model.de;
  const ae = model.ae;
  const v = model.version;
  const offs: (() => void)[] = [];

  // ======================================================================================
  // the engines
  // ======================================================================================
  const DE_AT: V3 = v === 'v1' ? [-0.08, 0, -0.06] : v === 'v2' ? [-0.12, 0, -0.1] : [-0.95, 0, -0.42];
  const deView: DEView =
    de.design.id === 'de1'
      ? buildDEView(stage, de, { radius: 0.042, thick: 0.024, pitch: 0.088, spacing: 0.2, name: 'de1', crank: 'top' })
      : buildDEView(stage, de, { radius: 0.022, thick: 0.0115, pitch: 0.0155, spacing: 0.072, name: 'de2', crank: 'right' });
  deView.object.position.set(...DE_AT);
  if (v === 'v3') deView.object.scale.setScalar(0.62);
  stage.root.add(deView.object);
  stage.interact(deView.crank, { onClick: () => model.crank(), cursor: 'grab' });

  const aeView = ae ? buildAEView(stage, ae) : null;
  if (aeView) {
    aeView.object.position.set(0.05, 0, 0.12);
    stage.root.add(aeView.object);
  }

  // ---- No. 2's printer: the paper roll and the printed table coming out ----
  let printerSheet: ReturnType<typeof stage.surface> | null = null;
  const printer = new THREE.Group();
  printer.name = 'printer';
  if (de.design.printer) {
    printer.position.set(DE_AT[0] - deView.width / 2 - 0.2, 0, DE_AT[2]);
    stage.root.add(printer);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 0.16), mat('iron-dark'));
    body.position.y = 0.15;
    body.castShadow = true;
    printer.add(body);
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.12, 16).rotateZ(Math.PI / 2), mat('paper'));
    roll.position.set(0, 0.32, 0);
    printer.add(roll);
    const typeWheels = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.13, 12).rotateZ(Math.PI / 2), mat('brass'));
    typeWheels.position.set(0, 0.2, 0.085);
    printer.add(typeWheels);
    printerSheet = stage.surface({ width: 0.12, height: 0.3, pxPerMetre: 2600, name: 'the printed table' });
    printerSheet.mesh.rotation.x = -Math.PI / 2;
    printerSheet.mesh.position.set(0, 0.002, 0.24);
    printer.add(printerSheet.mesh);
    stage.tagPart(printer, 'printer', () => ({ 'lines printed': de.lines.length, last: de.lines[de.lines.length - 1]?.value.toString() ?? '—' }), {
      name: 'Printing and stereotyping apparatus',
      rule: 'In the third turn of each cycle the table column’s value is passed by sectors to type wheels, which print it on a paper roll and press it into soft material to make a stereotype mould for printing plates: the table reaches paper with no person copying it (Swade 2005).',
    });
  }

  // ---- No. 1: a friend copies the table at a desk ----
  let copySheet: ReturnType<typeof stage.surface> | null = null;
  const COPY_AT: V3 = [0.52, 0, 0.16];
  let copyist: PersonFigureExt | null = null;
  if (v === 'v1') {
    const desk = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.012, 0.22), mat('mahogany'));
    desk.position.set(COPY_AT[0], 0.006, COPY_AT[2]);
    desk.receiveShadow = true;
    stage.root.add(desk);
    copySheet = stage.surface({ width: 0.14, height: 0.19, pxPerMetre: 2600, name: 'the copied table' });
    copySheet.mesh.rotation.x = -Math.PI / 2;
    copySheet.mesh.position.set(COPY_AT[0], 0.013, COPY_AT[2] + 0.01);
    stage.root.add(copySheet.mesh);
    copyist = people.figure({ name: 'a friend, copying', role: 'seated', position: [COPY_AT[0], 0, COPY_AT[2] - 0.17] }) as PersonFigureExt;
    copyist.setSeated(true);
    copyist.face(0, 0);
  }
  let sheetKey = '';
  const drawSheet = () => {
    const s = printerSheet ?? copySheet;
    if (!s) return;
    const lines = model.tableLines();
    const key = `${lines.length}|${de.table?.label}`;
    if (key === sheetKey) return;
    sheetKey = key;
    const c = s.ctx;
    const W = s.canvas.width;
    const H = s.canvas.height;
    c.fillStyle = '#f3ecd9';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#3a2a18';
    c.font = `${printerSheet ? '' : 'italic '}${Math.round(H * 0.035)}px ${printerSheet ? '"Courier New", monospace' : 'Georgia, serif'}`;
    c.fillText(`Table of ${de.table?.label ?? '…'}`, W * 0.06, H * 0.05);
    const show = 24;
    const from = Math.max(0, lines.length - show);
    c.font = `${Math.round(H * 0.033)}px ${printerSheet ? '"Courier New", monospace' : 'Georgia, serif'}`;
    lines.slice(from).forEach((l, i) => {
      const y = H * 0.1 + i * H * 0.037;
      c.fillStyle = '#6a5a40';
      c.textAlign = 'right';
      c.fillText(String(l.x), W * 0.24, y);
      c.fillStyle = '#1d1a16';
      c.fillText(l.value.toString(), W * 0.92, y);
      c.textAlign = 'left';
    });
    s.update();
  };

  // ======================================================================================
  // the writing desk, the letters and their journeys
  // ======================================================================================
  const DESK: V3 = v === 'v1' ? [-0.78, 0, 0.18] : v === 'v2' ? [0.72, 0, 0.18] : [0.95, 0, 0.42];
  const letters = new THREE.Group();
  letters.name = 'letters';
  letters.position.set(...DESK);
  stage.root.add(letters);
  const ldesk = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.012, 0.22), mat('walnut'));
  ldesk.position.y = 0.006;
  ldesk.receiveShadow = true;
  letters.add(ldesk);
  const sheet = stage.surface({ width: 0.13, height: 0.17, pxPerMetre: 2800, name: 'the letter' });
  sheet.mesh.rotation.x = -Math.PI / 2;
  sheet.mesh.rotation.z = 0.06;
  sheet.mesh.position.set(0, 0.013, 0.01);
  letters.add(sheet.mesh);
  const well = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.024, 14), mat('enamel-black'));
  well.position.set(0.1, 0.024, -0.06);
  letters.add(well);
  let letterKey = '';
  const drawLetter = () => {
    const l = model.post.last;
    const now = sim.now;
    let text = '';
    let note = 'no letter yet';
    if (l) {
      if (l.dir === 'out') {
        const k = l.writeTo !== null && now < l.writeTo ? Math.floor(((now - (l.writeFrom ?? now)) / Math.max(1, l.writeTo - (l.writeFrom ?? 0))) * l.chars) : l.chars;
        text = Array.from(l.text).slice(0, Math.max(0, k)).join('');
        note = model.post.phase(l);
      } else if (now >= l.deliveredAt) {
        text = l.text;
        note = now < l.readAt ? 'reading it…' : `from ${l.from}`;
      } else note = `a letter is coming: ${model.post.phase(l)}`;
    }
    const key = `${l?.id}:${text.length}:${note}`;
    if (key === letterKey) return;
    letterKey = key;
    const c = sheet.ctx;
    const W = sheet.canvas.width;
    const H = sheet.canvas.height;
    c.fillStyle = '#f3ecd9';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#2b2620';
    c.font = `italic ${Math.round(H * 0.045)}px Georgia, serif`;
    let line = '';
    let y = H * 0.1;
    for (const word of text.split(' ')) {
      const t = line ? `${line} ${word}` : word;
      if (c.measureText(t).width > W * 0.86 && line) {
        c.fillText(line, W * 0.07, y);
        line = word;
        y += H * 0.06;
        if (y > H * 0.88) break;
      } else line = t;
    }
    if (line && y <= H * 0.88) c.fillText(line, W * 0.07, y);
    c.fillStyle = 'rgba(80,60,40,0.65)';
    c.font = `${Math.round(H * 0.038)}px Georgia, serif`;
    c.fillText(note, W * 0.07, H * 0.95);
    sheet.update();
  };
  let journey: JourneyView | null = null;
  let shown: Letter | null = null;

  // ======================================================================================
  // people
  // ======================================================================================
  let you: PersonFigureExt;
  if (v === 'v2') {
    you = people.figure({ name: 'you', position: [DE_AT[0] + deView.width / 2 + 0.4, 0, DE_AT[2] - 0.1], scale: 1.9 }) as PersonFigureExt;
    you.face(-Math.PI / 2, 0);
    you.do('crank', { drive: () => -de.crank.at() * Math.PI * 2 });
    you.reach(() => (de.busy ? deView.handleWorld() : null), 'right');
  } else if (v === 'v1') {
    you = people.figure({ name: 'Mr Babbage', position: [DE_AT[0] - 0.3, 0, DE_AT[2] + 0.12] }) as PersonFigureExt;
    you.face(Math.PI / 2, 0);
  } else {
    you = people.figure({ name: 'Ada Lovelace', role: 'seated', position: [0.6, 0, -0.08] }) as PersonFigureExt;
    you.setSeated(true);
    you.face(Math.PI * 0.85, 0);
    you.do('read');
  }
  let youDoing = '';
  let copyDoing = '';

  // ======================================================================================
  // HUD
  // ======================================================================================
  const panel = hud.panel({ title: ae ? 'The Analytical Engine' : de.design.id === 'de1' ? 'Difference Engine No. 1 (1832 piece)' : 'Difference Engine No. 2', corner: 'br', className: 'c2-hud' });
  const btn = (label: string, fn: () => void, title: string, primary = false) => h('button', { class: 'btn small' + (primary ? ' primary' : ''), title, onclick: fn }, label);
  const row = (...els: HTMLElement[]) => panel.append(h('div', { class: 'c2-row' }, ...els));
  const setters: Record<string, (s: string) => void> = {};
  if (!ae) {
    setters.table = hud.readout(panel, 'Table column', '');
    setters.d1 = hud.readout(panel, 'Difference 1', '');
    setters.d2 = hud.readout(panel, 'Difference 2', '');
    setters.turn = hud.readout(panel, 'Next turn', '');
    setters.lines = hud.readout(panel, de.design.printer ? 'Lines printed' : 'Lines copied', '');
    const sel = h('select', { class: 'c2-select', title: 'Set the columns for a table (the locks off, by hand)' }, model.presets.map((p) => h('option', { value: p.id }, p.label))) as HTMLSelectElement;
    sel.value = model.presets.find((p) => p.label === de.table?.label)?.id ?? 'euler';
    row(sel, btn('Set the columns', () => model.setupPreset(sel.value), 'Set the wheels to the first differences of this table'));
    row(
      btn('Turn the crank', () => model.crank(), 'One turn (or click the crank, or the space bar)', true),
      btn('One result', () => model.runResults(1), 'Four turns'),
      btn('Ten', () => model.runResults(10), 'Forty turns'),
      btn('Stop', () => model.stopCranking(), 'Stop at the end of this turn'),
    );
    row(btn('Send the table by post', () => {
      const l = model.sendTable();
      hud.toast(l ? (model.questionRead ? 'You write the table out and post it.' : 'You write the message out and post it.') : 'A letter is already being written.');
    }, 'Write the table into a letter and post it'));
  } else {
    setters.next = hud.readout(panel, 'Next card', '');
    setters.mill = hud.readout(panel, 'The mill', '');
    setters.v24 = hud.readout(panel, `V${20 + ae.n} (${bName(ae.n)})`, '');
    setters.ops = hud.readout(panel, 'Operations', '');
    row(
      btn('One operation', () => model.aeStep(), 'Read the next operation card and its variable cards (space)', true),
      btn(`Run to ${bName(ae.n)}`, () => model.aeRun(), 'Run the cards to the end of this Bernoulli number'),
      btn('Stop', () => model.aeStop(), 'Stop after this operation'),
    );
    row(btn('From B1 to B7', () => {
      model.aeLoad(1); // n = 1, nothing given: each number from the ones before
      model.aeRun(4);
    }, 'Start at n = 1 with nothing given: the engine computes each number from the ones before'), btn('Set n = 4', () => model.aeLoad(4), 'V1 = 1, V2 = 2, V3 = 4, and B1, B3, B5 given'));
  }
  panel.append(h('div', { class: 'c2-hint' }, ae ? 'Step through Lovelace’s table in the Code lens. Space: one operation.' : 'Hold the space bar to keep turning. Tables and settings are in the Code lens.'));

  if (!ae) {
    stage.keys.on(' ', { down: () => (de.busy ? null : model.runResults(1000)), up: () => model.stopCranking() });
  } else stage.keys.on(' ', { down: () => model.aeStep() });

  // ---- sounds ----
  let rate = 1;
  let lastSim = sim.now;
  let lastSound = 0;
  const sound = (name: 'click' | 'tick' | 'thunk' | 'ratchet' | 'typebar' | 'punch', volume = 0.3) => {
    const now = performance.now();
    if (rate > 6 || now - lastSound < 25) return;
    lastSound = now;
    audio.play(name, { volume });
  };
  for (const c of de.columns) offs.push(c.carried.on((e) => e.to >= 0 && sound('click', 0.25)));
  offs.push(de.turned.on(() => sound('ratchet', 0.25)));
  offs.push(de.printed.on(() => sound(de.design.printer ? 'typebar' : 'tick', 0.3)));
  if (ae) offs.push(ae.opReader.sensed.on(() => sound('punch', 0.2)), ae.executed.on(() => sound('thunk', 0.3)));

  // ---- camera views ----
  if (v === 'v1') {
    stage.addView('The engine', { position: [DE_AT[0] + 0.15, 0.62, DE_AT[2] + 1.05], target: [DE_AT[0], 0.32, DE_AT[2]] });
    stage.addView('The crank', { position: [DE_AT[0] + 0.2, 0.95, DE_AT[2] + 0.45], target: [DE_AT[0] - 0.1, 0.62, DE_AT[2]] });
    stage.addView('Inside: the carriage', { position: [DE_AT[0] + 0.12, 0.46, DE_AT[2] + 0.66], target: [DE_AT[0] - 0.06, 0.3, DE_AT[2]] });
    stage.addView('The copyist', { position: [COPY_AT[0], 0.36, COPY_AT[2] + 0.36], target: [COPY_AT[0], 0, COPY_AT[2]] });
  } else if (v === 'v2') {
    stage.addView('The engine', { position: [DE_AT[0] - 0.18, 0.62, DE_AT[2] + 1.2], target: [DE_AT[0] + 0.02, 0.27, DE_AT[2]] });
    stage.addView('The crank', { position: [DE_AT[0] + 0.62, 0.42, DE_AT[2] + 0.5], target: [DE_AT[0] + 0.36, 0.3, DE_AT[2]] });
    stage.addView('Inside: the carriage', { position: [DE_AT[0] + 0.12, 0.36, DE_AT[2] + 0.46], target: [DE_AT[0] + 0.02, 0.2, DE_AT[2]] });
    stage.addView('The printer', { position: [printer.position.x + 0.05, 0.45, printer.position.z + 0.55], target: [printer.position.x, 0.08, printer.position.z + 0.12] });
  } else {
    stage.addView('The Analytical Engine', { position: [0.1, 0.98, 1.42], target: [0.05, 0.2, -0.06] });
    stage.addView('The store', { position: [-0.18, 0.32, 0.62], target: [-0.18, 0.12, 0.1] });
    stage.addView('The mill and the cards', { position: [0.8, 0.42, 0.62], target: [0.62, 0.18, 0.1] });
    stage.addView('Note G', { position: [0.0, 0.42, 0.42], target: [0.0, 0.36, -0.22] });
  }
  stage.addView('The letter', { position: [DESK[0], 0.36, DESK[2] + 0.34], target: [DESK[0], 0, DESK[2]] });
  stage.setView(v === 'v3' ? 'The Analytical Engine' : 'The engine', false);

  stage.onMode((m) => {
    deView.setInside(m === 'inside');
    aeView?.setInside(m === 'inside');
  });

  const WORK = TURN_WORK(de.design.columns, de.design.printer);
  return {
    frame(dt) {
      rate = dt > 0 ? (sim.now - lastSim) / 1e6 / dt : rate;
      lastSim = sim.now;
      deView.update(dt);
      aeView?.update(dt);
      drawSheet();
      drawLetter();
      // a journey map for each new letter
      const l = model.post.last;
      if (l && l !== shown) {
        shown = l;
        journey?.dispose();
        journey = people.journey({ from: l.from, to: l.to, km: l.route.km, by: l.route.by, departsAt: l.departsAt, arrivesAt: l.arrivesAt, position: [DESK[0] - 0.05, 0, DESK[2] + 0.3] });
      }
      // what you are doing
      const writing = model.post.writing;
      const reading = !!l && l.dir === 'in' && sim.now >= l.deliveredAt && sim.now < l.readAt;
      const doing = writing ? 'write' : reading ? 'read' : de.busy && v !== 'v3' ? 'crank' : ae?.busy ? 'look' : v === 'v3' ? 'read' : 'idle';
      if (doing !== youDoing && v !== 'v2') {
        youDoing = doing;
        you.do(doing === 'crank' ? 'crank' : (doing as 'write' | 'read' | 'look' | 'idle'));
      }
      if (copyist) {
        const lines = de.lines;
        const busy = lines.some((x) => sim.now >= x.t && sim.now < x.writtenAt);
        const want = busy ? 'write' : 'idle';
        if (want !== copyDoing) {
          copyDoing = want;
          copyist.do(want);
        }
      }
      // the HUD
      if (!ae) {
        setters.table(de.value(0).toString());
        setters.d1(de.value(1).toString());
        setters.d2(de.value(2).toString());
        setters.turn(`${de.phase + 1} of ${TURNS_PER_RESULT}: ${WORK[de.phase]}`);
        setters.lines(`${model.tableLines().length}${de.table ? ` · ${de.table.label}` : ''}`);
      } else {
        const r = ae.nextOp();
        setters.next(`${r.n}: V${r.a} ${r.op} V${r.b} → V${r.recv.join(', V')}${ae.pass && r.n >= 13 && r.n <= 23 ? ` (pass ${ae.pass + 1})` : ''}`);
        const m = ae.mill;
        setters.mill(m.op ? `${m.a ?? '·'} ${m.op} ${m.b ?? '·'}${m.result ? ` = ${m.result}` : ''}` : '—');
        setters.v24(ae.value(20 + ae.n).toString());
        setters.ops(`${ae.log.length} · ${Math.round(ae.tally().time / 1e6)} s of the mill`);
      }
    },
    dispose() {
      for (const o of offs) o();
      deView.dispose();
      aeView?.dispose();
      journey?.dispose();
      you.dispose();
      copyist?.dispose();
    },
  };
}
