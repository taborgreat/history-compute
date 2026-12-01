/**
 * D4's bench: the machine of the version (view-zuse.ts for the Z1 and Z3,
 * view-mark1.ts for the Mark I), the operator at its console, the tally sheet
 * the totals go onto, and the teleprinter that sends your telegram on.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import type { AudioEngine, PersonAction, SoundName } from '../../contracts/view';
import { formatDuration, formatTimeOfDay, sec } from '../../core/time';
import { block, buildPoleLine, type V3 } from '../../parts/wire/view';
import type { D4Model } from './model';
import { CITIES } from './office';
import { buildMarkBench } from './view-mark1';
import { buildZuseBench } from './view-zuse';
import './d4.css';

class Sounds {
  private last = new Map<string, number>();
  quiet = false;
  constructor(private readonly audio: AudioEngine) {}
  play(name: SoundName, opts?: { volume?: number; pitch?: number }, key: string = name): void {
    if (this.quiet) return;
    const now = performance.now();
    if (now - (this.last.get(key) ?? -1e9) < 25) return;
    this.last.set(key, now);
    this.audio.play(name, opts);
  }
}

export function buildD4View(ctx: ViewContext, model: D4Model): StationView {
  const { stage, hud, audio, people, sim, courier } = ctx;
  const m = model;
  const sounds = new Sounds(audio);
  const offs: (() => void)[] = [];
  const labels: ReturnType<typeof stage.label>[] = [];
  const label = (obj: THREE.Object3D, text: string, offset: [number, number, number], className = 'd4-tag', inside = false) => {
    const l = stage.label(obj, text, { offset, className, inside });
    labels.push(l);
    return l;
  };

  // ---- the machine ------------------------------------------------------------------------------------------
  const zb = m.zuse ? buildZuseBench(stage, m, label) : null;
  const mb = m.mark ? buildMarkBench(stage, m, label) : null;
  if (zb) stage.root.add(zb.object);
  if (mb) stage.root.add(mb.object);

  // ---- the operator, the tally sheet, the teleprinter --------------------------------------------------------
  const opAt: V3 = zb ? [-0.86, 0, 0.06] : [-0.86, 0, 0.4];
  const operator = people.figure({ name: 'the operator', role: 'operator', position: opAt });
  operator.setSeated(true);
  operator.object.rotation.y = Math.PI;
  const sheetG = new THREE.Group();
  sheetG.name = 'tally-sheet';
  sheetG.position.set(-0.45, 0, 0.36);
  sheetG.add(block(0.24, 0.04, 0.16, 'walnut'));
  const sheetS = stage.surface({ width: 0.2, height: 0.13, pxPerMetre: 3200, name: 'the tally sheet' });
  sheetS.mesh.rotation.x = -Math.PI / 2;
  sheetS.mesh.position.set(0, 0.0405, 0);
  sheetG.add(sheetS.mesh);
  stage.root.add(sheetG);
  label(sheetG, 'the day sheet and the tally', [0, 0.07, -0.05], 'd4-tag');
  stage.tagPart(sheetG, 'telegram-form', () => ({ ...Object.fromEntries(m.sheet.expected().map((e) => [e.label, m.sheet.totals.find((t) => t.label === e.label)?.value ?? '—'])) }), { name: 'The day sheet', rule: 'The office’s count of the day’s telegrams, city by city, hour by hour, and below it the totals the machine produced. Your telegram is one more for its city.' });
  const tpG = new THREE.Group();
  tpG.name = 'teleprinter';
  tpG.position.set(0.72, 0, 0.36);
  tpG.add(block(0.2, 0.045, 0.14, 'walnut'));
  const tpBody = block(0.13, 0.055, 0.1, 'enamel-grey');
  tpBody.position.set(0, 0.045 + 0.0275, 0);
  tpG.add(tpBody);
  stage.root.add(tpG);
  label(tpG, 'the teleprinter: your telegram goes on', [0, 0.16, 0], 'd4-tag');
  stage.tagPart(tpG, 'keyboard-qwerty', () => ({ sent: courier.message?.sent ?? 0, line: m.sender.line.value ? 'mark' : 'space', typing: m.sender.typing }), { name: 'The office teleprinter', rule: 'A key pressed sends its character as five units of the teleprinter code, framed by a start and a stop unit, down the line; the far office’s machine prints it.' });
  const tpOp = people.figure({ name: 'the teleprinter operator', role: 'operator', position: [0.72, 0, 0.52], label: false });
  tpOp.setSeated(true);
  tpOp.object.rotation.y = Math.PI;
  const poles = buildPoleLine(stage, () => null, { from: [0.86, 0, 0.3], to: [1.22, 0, -0.2], poles: 3, current: () => (m.sender.line.value ? 0.06 : 0), iRef: 0.06, label: 'to the far office' });
  stage.root.add(poles.object);

  // ---- cameras -------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0.0, 1.0, 1.08], target: [0.0, 0.0, -0.12] });
  if (zb) {
    stage.addView('The registers', { position: [-0.05, 0.42, 0.42], target: [-0.05, 0.0, -0.22] });
    stage.addView('The console', { position: [-0.7, 0.36, 0.42], target: [-0.86, 0.1, -0.16] });
    stage.addView('The film', { position: [0.82, 0.3, 0.18], target: [0.72, 0.04, -0.18] });
    if (m.gate) stage.addView('The gate of plates', { position: [0.28, 0.22, 0.6], target: [0.25, 0.02, 0.32] });
  } else {
    stage.addView('The counters', { position: [-0.38, 0.3, 0.3], target: [-0.38, 0.0, -0.18] });
    stage.addView('A counter’s last wheels', { position: [-0.16, 0.1, -0.06], target: [-0.16, 0.012, -0.3] });
    stage.addView('The whole machine', { position: [-0.05, 0.45, 0.55], target: [-0.05, 0.12, -0.56] });
    stage.addView('The tape', { position: [0.82, 0.3, 0.18], target: [0.72, 0.04, -0.18] });
    stage.addView('The typewriter', { position: [-0.78, 0.32, 0.62], target: [-0.86, 0.1, 0.2] });
  }
  stage.setView('Overview', false);

  // ---- HUD ---------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: m.machineName === 'the Z1' ? 'The Z1 (1938)' : m.machineName === 'the Z3' ? 'The Z3 (1941)' : 'The Harvard Mark I (1944)', corner: 'tr' });
  panel.classList.add('d4-hud');
  const setMachine = hud.readout(panel, 'Machine', '');
  const setIns = hud.readout(panel, m.zuse ? 'Instruction' : 'Line', '');
  const setRegs = hud.readout(panel, m.zuse ? 'R1 · R2' : 'Counters 1–4', '');
  const setTime = hud.readout(panel, 'Running', '');
  const runBtn = hud.button(panel, 'Run the tally', () => m.runTally(), { primary: true, title: 'The operator starts the machine on the day’s tally' });
  const sendBtn = hud.button(panel, 'Send your telegram on', () => m.adapter.carry?.(), { title: 'Tally the day with your telegram in it (if it is not done), then the teleprinter operator sends it' });
  const legend = hud.panel({ title: 'Inside', corner: 'bl' });
  legend.innerHTML = m.zuse
    ? `<div class="d4-legend"><div><span class="dot" style="background:#ffb347"></span>${m.zuse.tech.kind === 'relay' ? 'a relay holding itself in: a 1' : 'a pin across: a 1'}</div><div class="dim">A word is a sign, an exponent and a fraction. Watch R1 and R2 as each instruction runs.</div></div>`
    : `<div class="d4-legend"><div class="dim">Each wheel turns on its clutch from its digit’s time to zero time; the carries follow in the same cycle.</div></div>`;
  const onMode = (mode: string) => {
    const inside = mode === 'inside';
    zb?.setInside(inside);
    poles.setInside(inside);
    legend.style.display = inside ? '' : 'none';
  };
  stage.onMode(onMode);
  onMode(stage.mode);

  // keys: G and H move the Z1 gate's control plates; Enter runs the tally
  if (m.gate) {
    stage.keys.on('g', { down: (e) => !e.repeat && m.gateInputs[0].set(!m.gateInputs[0].value) });
    stage.keys.on('h', { down: (e) => !e.repeat && m.gateInputs[1].set(!m.gateInputs[1].value) });
  }
  stage.keys.on('Enter', { down: (e) => !e.repeat && m.runTally() });

  // sounds: relays clicking as words move, the clutches, the typewriter
  if (m.zuse && m.zuse.tech.kind === 'relay') {
    const z = m.zuse;
    for (const s of [z.r1, z.r2, ...z.memory]) {
      const rr = s as unknown as { relays?: { magnet: { struck: { on(f: () => void): () => void } } }[] };
      for (const r of rr.relays ?? []) offs.push(r.magnet.struck.on(() => sounds.play('relay', { volume: 0.08 }, 'relays')));
    }
  }
  if (m.mark) offs.push(m.mark.typedLine.on(() => sounds.play('typebar', { volume: 0.3 })));
  offs.push(m.sheet.changed.on(() => sounds.play('typebar', { volume: 0.25 })));

  // ---- the tally sheet --------------------------------------------------------------------------------------------
  let sheetSig = '';
  const drawSheet = () => {
    const sig = `${m.sheet.totals.length}`;
    if (sig === sheetSig) return;
    sheetSig = sig;
    const { ctx: c, canvas } = sheetS;
    const W = canvas.width;
    const H = canvas.height;
    c.fillStyle = '#f2ead6';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#3a3020';
    c.font = `bold ${Math.round(H * 0.07)}px Georgia, serif`;
    c.fillText('TELEGRAMS TODAY', W * 0.05, H * 0.1);
    c.font = `${Math.round(H * 0.055)}px Georgia, serif`;
    CITIES.forEach((city, ci) => {
      const es = m.sheet.byCity(ci);
      c.fillText(`${city}: ${es.map((e) => e.value).join(' + ')}`, W * 0.05, H * (0.22 + ci * 0.1));
    });
    c.font = `${Math.round(H * 0.06)}px "Courier New", monospace`;
    m.sheet.totals.forEach((t, i) => c.fillText(`${t.label.toUpperCase().padEnd(13)}${String(t.value).padStart(5)}`, W * 0.05, H * (0.58 + i * 0.1)));
    sheetS.update();
  };

  // ---- every frame ---------------------------------------------------------------------------------------------------
  let lastSim = sim.now;
  let hudAt = 0;
  let opDoing = '';
  let tpDoing = '';
  return {
    frame(dt) {
      const simDt = Math.max(0, sim.now - lastSim) / 1e6;
      lastSim = sim.now;
      sounds.quiet = dt > 0 && simDt / dt > 3;
      const step = Math.min(simDt, dt * 3);
      zb?.update(dt);
      zb?.step(step);
      mb?.update(dt);
      poles.step(step);
      drawSheet();
      // people
      const od: PersonAction = m.operator ? (m.operator.doing === 'keying' ? 'press' : m.operator.doing === 'reading' ? 'read' : m.operator.doing === 'typing' ? 'type' : 'idle') : m.office.phase === 'setting the registers' ? 'press' : m.mark?.state === 'printing' ? 'look' : 'idle';
      if (od !== opDoing) {
        opDoing = od;
        operator.do(od);
      }
      const td: PersonAction = m.sender.typing ? 'type' : 'idle';
      if (td !== tpDoing) {
        tpDoing = td;
        tpOp.do(td);
      }
      const now = performance.now();
      if (now - hudAt > 120) {
        hudAt = now;
        const s = m.stats();
        const tod = sim.timeOfDay();
        if (m.zuse) {
          const z = m.zuse;
          setMachine(`${z.state}${tod !== null ? ` · ${formatTimeOfDay(tod)}` : ''}`);
          setIns(z.current ? `row ${z.row + 1}: ${z.current.op}${z.current.z ? ' ' + z.current.z : ''}` : '—');
          setRegs(`${fmt(z.value(z.r1))} · ${fmt(z.value(z.r2))}`);
        } else if (m.mark) {
          const mk = m.mark;
          setMachine(`${mk.state}${m.office.phase === 'setting the registers' ? ` · registers set: ${m.office.registersSet} of ${mk.switches.length}` : ''}${tod !== null ? ` · ${formatTimeOfDay(tod)}` : ''}`);
          const l = mk.lines[mk.row];
          setIns(l ? `${mk.row + 1}: ${l.note ?? ''}` : '—');
          setRegs(mk.counters.slice(0, 4).map((c) => c.value()).join(' · '));
        }
        setTime(`${m.office.phase} · ${formatDuration(sec(s.seconds))} · ${s.cycles} cycles`);
        runBtn.disabled = m.office.phase === 'running the tally' || m.office.phase === 'setting the registers';
        sendBtn.disabled = m.office.phase === 'sending' || courier.allSent;
      }
    },
    dispose() {
      for (const o of offs) o();
      zb?.dispose();
      mb?.dispose();
      poles.dispose();
      for (const l of labels) l.dispose();
    },
  };
}

function fmt(v: number): string {
  if (Math.abs(v) < 1e-12) return '0';
  return Number.isInteger(v) ? String(v) : v.toPrecision(5);
}
