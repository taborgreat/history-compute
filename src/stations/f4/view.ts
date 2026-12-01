/**
 * F4 on the bench: two machine rooms of one family, side by side, as scale
 * models (about 1:6): the Model 30 on the left (its 2030 processor, a single
 * frame with the console on its front), the Model 75 on the right (the 2075
 * processor and its storage frames, a long console). Each has its own 2540
 * card reader (the punched-card part's reader inside) and 1403 printer (the
 * line-printer part). In front, full size: main storage as a row of bytes,
 * each cell its own address, a word four cells on a boundary of four.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { ebcdicChar } from '../../codes/ebcdic';
import { formatDuration, sec } from '../../core/time';
import { defineMaterial, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { buildByteStripView } from '../../parts/byte/view';
import { buildLinePrinterView } from '../../parts/line-printer/view';
import { IBM_80 } from '../../parts/punched-card';
import { buildReaderView } from '../../parts/punched-card/view';
import { hex2, hex6, type Decoded360 } from '../../systems/cpu/machines/s360';
import type { F4Model, Rig } from './model';
import './f4.css';

defineMaterial('f4-360-blue', { color: 0x2f5e8f, metalness: 0.2, roughness: 0.45 });
defineMaterial('f4-360-grey', { color: 0xc3c6c4, metalness: 0.15, roughness: 0.5 });
defineMaterial('f4-360-dark', { color: 0x2a2f35, metalness: 0.3, roughness: 0.5 });
defineMaterial('f4-floor', { color: 0x9a968c, metalness: 0, roughness: 0.9 });

const S = 1 / 6;

function box(w: number, h: number, d: number, m: string, x = 0, y = 0, z = 0): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(m));
  b.position.set(x, y + h / 2, z);
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
}

export function buildF4View(ctx: ViewContext, model: F4Model): StationView {
  const { stage, hud, people, sim } = ctx;
  const root = new THREE.Group();
  root.name = 'f4';
  stage.root.add(root);

  // ---- two machine rooms ------------------------------------------------------------------------------------
  const rooms: {
    rig: Rig;
    group: THREE.Group;
    panel: ReturnType<typeof stage.surface>;
    reader: ReturnType<typeof buildReaderView>;
    lp: ReturnType<typeof buildLinePrinterView>;
    tag: { set(t: string): void };
    step: { set(t: string): void };
  }[] = [];
  const build = (rig: Rig, x: number) => {
    const g = new THREE.Group();
    g.name = rig.spec.id === '30' ? 'f4-m30' : 'f4-m75';
    g.position.set(x, 0, -0.32);
    root.add(g);
    g.add(box(1.12, 0.004, 0.62, 'f4-floor', 0, 0, 0.06));
    if (rig.spec.id === '30') {
      // the 2030: one frame, the console panel on its front
      const cpu = box(0.27, 0.26, 0.13, 'f4-360-blue', -0.18, 0, -0.12);
      cpu.userData.casing = true;
      g.add(cpu);
      g.add(box(0.27, 0.05, 0.14, 'f4-360-grey', -0.18, 0.26, -0.12));
    } else {
      // the 2075 and its 2365 storage frames, in a row; the long console in front
      for (let i = 0; i < 4; i++) {
        const f = box(0.14, 0.3, 0.13, i < 2 ? 'f4-360-blue' : 'f4-360-grey', -0.36 + i * 0.15, 0, -0.14);
        f.userData.casing = true;
        g.add(f);
      }
      g.add(box(0.34, 0.1, 0.09, 'f4-360-grey', -0.18, 0, 0.04));
    }
    // the console's lamps: the PSW's address, the current instruction's bytes, the registers in use
    const panel = stage.surface({ width: 0.24, height: 0.1, pxPerMetre: 2800, name: `${g.name}-console`, emissive: true });
    panel.mesh.position.set(-0.18, rig.spec.id === '30' ? 0.17 : 0.14, rig.spec.id === '30' ? -0.053 : 0.09);
    if (rig.spec.id === '75') panel.mesh.rotation.x = -0.6;
    g.add(panel.mesh);
    // the 2540 reader, with the part's reader inside
    const rd = new THREE.Group();
    rd.position.set(0.1, 0, -0.08);
    g.add(rd);
    const rdCase = box(0.22, 0.1, 0.11, 'f4-360-grey', 0, 0, 0);
    rdCase.userData.casing = true;
    rd.add(rdCase);
    const reader = buildReaderView(stage, rig.reader.reader, IBM_80, { name: `${g.name}-reader`, look: 'brushes' });
    reader.object.scale.setScalar(S);
    reader.object.position.set(0, 0.101, 0);
    rd.add(reader.object);
    stage.label(rd, '2540 reader: 1,000 cards a minute', { offset: [0, 0.16, 0], className: 'f4-tag dim', inside: true });
    // the 1403
    const lp = buildLinePrinterView(stage, rig.printer.printer, { scale: S * 0.95, name: `${g.name}-1403`, paperLines: 30 });
    lp.object.position.set(rig.spec.id === '30' ? 0.34 : 0.3, 0, 0.12);
    lp.object.rotation.y = rig.spec.id === '30' ? -0.35 : -0.15;
    g.add(lp.object);
    stage.label(lp.object, '1403 printer', { offset: [0, 0.26, 0], className: 'f4-tag dim', inside: true });
    const title = rig.spec.id === '30' ? 'Model 30 · microprogrammed, a byte at a time' : 'Model 75 · wired, eight bytes at a time';
    stage.label(g, title, { offset: [-0.18, 0.42, -0.12], className: 'f4-tag' });
    const tag = stage.label(g, '', { offset: [-0.18, 0.36, -0.12], className: 'f4-tag phase' });
    const step = stage.label(g, '', { offset: [-0.18, 0.27, -0.12], className: 'f4-tag step', inside: true });
    stage.tagPart(g, 'system-360', () => rigState(rig), {
      name: rig.spec.name,
      rule: rig.spec.microcoded
        ? 'The Model 30 does each System/360 instruction as a small program of microinstructions, read from its read-only store one every 0.75 µs. Its data flow is 8 bits wide and storage gives one byte a cycle (1.5 µs), so a 32-bit add goes round the adder four times: AR takes 22 µs, about 29 microinstructions.'
        : 'The Model 75 does the same instructions in wired logic: an instruction unit fetching ahead and forming addresses, an execution unit working on 32 or 64 bits at once, storage eight bytes wide and interleaved. AR takes 0.4 µs, two 195 ns machine cycles.',
    });
    rooms.push({ rig, group: g, panel, reader, lp, tag, step });
  };
  build(model.m30, -0.56);
  build(model.m75, 0.5);

  // ---- main storage, full size: a row of bytes (the byte part, born here) -------------------------------------------
  const strip = buildByteStripView(stage, {
    source: (a, n) => model.m30.cpu.bytes(a, n),
    count: 16,
    width: 0.96,
    height: 0.16,
    pxPerMetre: 1800,
    name: 'f4-storage',
    addressDigits: 6,
    group: 4,
    charOf: ebcdicChar,
    state: () => {
      const w = model.word('30', focus());
      return { 'word at': hex6(w.address), bytes: w.bytes.map((b) => `${hex6(b.address)}: ${hex2(b.value)}`).join('  '), 'as a word': w.value.toString(16).toUpperCase().padStart(8, '0') };
    },
  });
  strip.mesh.position.set(0, 0.05, 0.47);
  strip.mesh.rotation.x = -1.05;
  const stripGroup = strip.object;
  root.add(stripGroup);
  stage.label(stripGroup, 'main storage of the Model 30: bytes, each with its own address; a word is four of them', { offset: [0, 0.14, 0.43], className: 'f4-tag' });

  // ---- the operator ---------------------------------------------------------------------------------------------
  const operator = people.figure({ name: 'the operator', role: 'operator', position: [0, 0, 0.0] }) as PersonFigureExt;
  operator.face(Math.PI, 0);

  // ---- views ----------------------------------------------------------------------------------------------------
  stage.addView('Both models', { position: [0, 0.98, 1.3], target: [0, 0.06, -0.08] });
  stage.addView('The Model 30', { position: [-0.62, 0.42, 0.42], target: [-0.66, 0.14, -0.3] });
  stage.addView('The Model 75', { position: [0.55, 0.42, 0.42], target: [0.5, 0.14, -0.3] });
  stage.addView('The bytes', { position: [0, 0.48, 0.92], target: [0, 0.07, 0.42] });
  stage.setView('Both models', false);

  // ---- the HUD: the two models in two columns -------------------------------------------------------------------
  const p = hud.panel({ title: 'System/360 · one program, two models', corner: 'tr', className: 'f4-hud' });
  const table = document.createElement('table');
  table.className = 'f4-hud-table';
  p.append(table);
  const cell = (tr: HTMLTableRowElement, text: string, tag: 'td' | 'th' = 'td') => {
    const c = document.createElement(tag);
    c.textContent = text;
    tr.append(c);
    return c;
  };
  const head = document.createElement('tr');
  cell(head, '', 'th');
  cell(head, 'Model 30', 'th');
  cell(head, 'Model 75', 'th');
  table.append(head);
  const line = (label: string) => {
    const tr = document.createElement('tr');
    cell(tr, label, 'th');
    const a = cell(tr, '');
    const b = cell(tr, '');
    table.append(tr);
    return (x: string, y: string) => {
      if (a.textContent !== x) a.textContent = x;
      if (b.textContent !== y) b.textContent = y;
    };
  };
  const rNow = line('now');
  const rInstr = line('instructions');
  const rSteps = line('steps');
  const rCpu = line('CPU time');
  const rTime = line('elapsed');
  const cmpEl = document.createElement('div');
  cmpEl.className = 'f4-cmp';
  p.append(cmpEl);
  const btns = document.createElement('div');
  btns.className = 'f4-btns';
  p.append(btns);
  hud.button(btns, 'Run on the 30', () => model.run('30') || hud.toast('The Model 30 is busy.'), { title: 'The deck into its 2540, and START' });
  hud.button(btns, 'Run on the 75', () => model.run('75') || hud.toast('The Model 75 is busy.'), { title: 'The same program, byte for byte, on the big model' });
  hud.button(btns, 'Run both', () => model.runBoth(), { primary: true });
  const nowOf = (w: '30' | '75') => {
    const r = w === '30' ? model.m30 : model.m75;
    const run = r.runs[r.runs.length - 1];
    if (!run) return 'ready';
    if (r.runner.state === 'waiting') return 'waiting for I/O';
    if (r.runner.running) return 'running';
    return run.done ? `done: ${run.letters} letters` : 'stopped';
  };
  const elapsedOf = (r: Rig) => {
    const run = r.runs[r.runs.length - 1];
    return run ? formatDuration((run.t1 ?? sim.now) - run.t0) : '—';
  };

  // ---- drawing ----------------------------------------------------------------------------------------------------
  const focus = (): number => {
    const r = model.m30;
    const cur = r.runner.current;
    if (cur) {
      const d = cur.preview.decoded as Decoded360;
      if (d.o) {
        const cpu = r.cpu;
        if (d.o.format === 'SS' || d.o.format === 'SI') return ((d.b1 ? cpu.gr[d.b1] : 0) + d.d1) & 0xffffff;
        if (d.o.format === 'RX') return ((d.x2 ? cpu.gr[d.x2] : 0) + (d.b2 ? cpu.gr[d.b2] : 0) + d.d2) & 0xffffff;
      }
      return cur.preview.pc;
    }
    return model.program.symbols.get('DEAR')!.value;
  };
  const drawStrip = () => {
    const f = focus();
    strip.show(Math.max(0, (f & ~3) - 4), { from: f & ~3, to: (f & ~3) + 4 });
  };
  const drawPanel = (room: (typeof rooms)[number]) => {
    const { rig, panel } = room;
    const { ctx: g, canvas } = panel;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#1b2026';
    g.fillRect(0, 0, W, H);
    const cpu = rig.cpu;
    const lampRow = (y: number, label: string, v: number, bits: number) => {
      g.fillStyle = '#cfc8b8';
      g.font = `${Math.floor(H * 0.12)}px Arial`;
      g.textBaseline = 'middle';
      g.fillText(label, W * 0.02, y);
      const w = (W * 0.8) / 32;
      for (let b = 0; b < bits; b++) {
        const on = Math.floor(v / 2 ** (bits - 1 - b)) % 2 === 1;
        g.beginPath();
        g.arc(W * 0.17 + (b + 32 - bits) * w + w / 2, y, Math.min(w, H * 0.1) * 0.36, 0, Math.PI * 2);
        g.fillStyle = on ? '#ffe9a8' : '#3a3833';
        g.fill();
      }
    };
    lampRow(H * 0.16, 'PSW IA', cpu.psw.ia, 24);
    const cur = rig.runner.current;
    const instWord = cur ? cpu.word(cur.preview.pc & ~3) : 0;
    lampRow(H * 0.36, 'INSTR', instWord, 32);
    lampRow(H * 0.56, 'R5', cpu.gr[5], 32);
    lampRow(H * 0.76, 'R14', cpu.gr[14], 32);
    g.fillStyle = cpu.waiting ? '#ffb347' : '#3a3833';
    g.beginPath();
    g.arc(W * 0.95, H * 0.9, H * 0.05, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#cfc8b8';
    g.font = `${Math.floor(H * 0.1)}px Arial`;
    g.fillText('WAIT', W * 0.84, H * 0.9);
    panel.update();
  };
  let insideOn = false;
  stage.onMode((m) => {
    insideOn = m === 'inside';
    for (const r of rooms) {
      r.reader.setInside(insideOn);
      r.lp.setInside(insideOn);
    }
  });

  let frameNo = 0;
  return {
    frame() {
      frameNo++;
      drawStrip();
      for (const room of rooms) {
        if (frameNo % 2 === 0) drawPanel(room);
        room.reader.update();
        room.lp.update();
        const r = room.rig;
        const cur = r.runner.current;
        room.tag.set(cur ? `${cur.preview.decoded.text}` : r.runner.state === 'waiting' ? 'wait state: the channel is busy' : r.cpu.halted ? (r.runs.length ? 'stopped: the job is done' : 'idle') : '');
        if (insideOn) {
          // the step under way: the Model 30's microinstruction phases, the Model 75's I and E units
          const ph = r.runner.phaseAt();
          const steps = cur ? Math.round((cur.t1 - cur.t0) / r.spec.stepUs) : 0;
          room.step.set(ph.phase ? `${ph.phase.name}: ${ph.phase.label ?? ''} · ${steps} ${r.spec.microcoded ? 'ROS cycles' : 'cycles'} in all` : r.runner.state === 'waiting' ? 'no steps: the CPU waits; the channel moves the bytes' : '');
        }
      }
      const k = model.compare();
      rNow(nowOf('30'), nowOf('75'));
      rInstr(model.m30.cpu.instructions.toLocaleString('en-US'), model.m75.cpu.instructions.toLocaleString('en-US'));
      rSteps(`${model.m30.cpu.steps.toLocaleString('en-US')} ROS`, `${model.m75.cpu.steps.toLocaleString('en-US')} cycles`);
      rCpu(formatDuration(model.m30.cpu.busyUs), formatDuration(model.m75.cpu.busyUs));
      rTime(elapsedOf(model.m30), elapsedOf(model.m75));
      cmpEl.textContent = k ? (k.identical ? `Byte for byte the same printout, from the same program: the 75 did the same instructions ${Math.round(k.busyUs[0] / Math.max(1, k.busyUs[1]))} times faster.` : 'The two printouts differ.') : 'One program, loaded into both. Run it on each model and compare.';
      // the operator walks to whichever machine was started last
      const last = model.m75.runs.length && (!model.m30.runs.length || model.m75.runs[model.m75.runs.length - 1].t0 >= model.m30.runs[model.m30.runs.length - 1].t0) ? 0.5 : -0.5;
      if (!operator.walking && Math.abs(operator.object.position.x - last) > 0.05 && (model.m30.runs.length || model.m75.runs.length)) operator.walkTo(last, 0.05, sec(6));
      if (!operator.walking) operator.do('look');
    },
    dispose() {
      strip.dispose();
      for (const r of rooms) {
        r.reader.dispose();
        r.lp.dispose();
      }
    },
  };
}

function rigState(rig: Rig): Record<string, unknown> {
  const cpu = rig.cpu;
  return {
    model: rig.spec.name,
    'step': rig.spec.stepName,
    'PSW address': hex6(cpu.psw.ia),
    'condition code': cpu.psw.cc,
    instructions: cpu.instructions,
    steps: cpu.steps,
    'CPU time': formatDuration(cpu.busyUs),
    storage: `${cpu.storage.size.toLocaleString('en-US')} bytes`,
  };
}
