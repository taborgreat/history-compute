/**
 * D1b's bench: Turing's clerk at a long desk, a paper tape running along it
 * from roll to roll, the scanned square under his pencil, his state of mind
 * on a card beside him, the rule table on a board to his left (our right),
 * and his own sheet, one line a step, on a board to his right.
 *
 * The tape slides under the pencil: the scanned square stays in front of the
 * clerk and the paper moves one square left or right, so a long machine
 * stays in view. Everything is posed from the model every frame: the tape
 * from `clerk.at` (the square under the pencil, eased as the paper slides),
 * the clerk from `clerk.phase()`.
 *
 * Inside: the parts of the tape (the universal machine's state, rule table
 * and tape; the message and its copy) are marked and named, and the line the
 * clerk is following is written out by the scanned square.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { block } from '../../parts/wire/view';
import { example, type ExampleId } from './examples';
import type { D1bModel, TapeRegion } from './model';
import { BLANK, type Rule } from './tm';
import './d1b.css';

const DESK_Y = 0.13; // the desk top, at the seated clerk's writing height
const TAPE_Z = 0.1; // the tape's centre line, under his pencil
const SQ = 0.06; // one square
const TAPE_W = 1.9; // the length of tape in view
const TAPE_D = 0.08; // the strip's width
const CLERK_SCALE = 1.25;
const INK = '#2b2620';
const PENCIL_FONT = '"Segoe Script", "Bradley Hand", "Comic Sans MS", cursive';
const MARK = '#b0402a';
const REGION_COLORS = ['#c9a2ff', '#6fd3ff', '#7ee081'];

type Label = ReturnType<Stage['label']>;

export function buildD1bView(ctx: ViewContext, model: D1bModel): StationView {
  const { stage, hud, people, audio, sim } = ctx;
  const root = new THREE.Group();
  root.name = 'd1b';
  stage.root.add(root);
  const labels: Label[] = [];
  const offs: (() => void)[] = [];

  // ---- the desk, on two trestles ------------------------------------------------------------------
  const desk = new THREE.Group();
  desk.name = 'desk';
  const top = block(2.08, 0.012, 0.18, 'wood');
  top.position.set(0, DESK_Y - 0.012, TAPE_Z - 0.02);
  // an apron along the front, as a writing desk has
  const apron = block(2.0, 0.04, 0.01, 'wood');
  apron.position.set(0, DESK_Y - 0.052, TAPE_Z + 0.065);
  desk.add(top, apron);
  for (const x of [-0.93, 0.93]) {
    for (const z of [TAPE_Z - 0.1, TAPE_Z + 0.055]) {
      const leg = block(0.014, DESK_Y - 0.012, 0.014, 'walnut');
      leg.position.set(x, 0, z);
      desk.add(leg);
    }
    const rail = block(0.012, 0.012, 0.16, 'walnut');
    rail.position.set(x, 0.03, TAPE_Z - 0.02);
    desk.add(rail);
  }
  root.add(desk);

  // ---- the tape, from roll to roll ---------------------------------------------------------------------
  const tape = stage.surface({ width: TAPE_W, height: TAPE_D, pxPerMetre: 1500, name: 'tape' });
  tape.mesh.rotation.x = -Math.PI / 2;
  tape.mesh.position.set(0, DESK_Y + 0.0012, TAPE_Z);
  root.add(tape.mesh);
  for (const sx of [-1, 1]) {
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, TAPE_D + 0.004, 28), mat('paper'));
    roll.rotation.x = Math.PI / 2;
    roll.position.set(sx * (TAPE_W / 2 + 0.024), DESK_Y + 0.026, TAPE_Z);
    roll.castShadow = true;
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, TAPE_D + 0.016, 12), mat('wood'));
    core.rotation.x = Math.PI / 2;
    core.position.copy(roll.position);
    root.add(roll, core);
  }

  // the scanned square: a brass frame the paper slides under
  const scanned = new THREE.Group();
  scanned.name = 'scanned';
  const bar = (w: number, d: number, x: number, z: number) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.003, d), mat('brass'));
    b.position.set(x, DESK_Y + 0.003, z);
    scanned.add(b);
  };
  bar(0.004, TAPE_D + 0.012, -SQ / 2, TAPE_Z);
  bar(0.004, TAPE_D + 0.012, SQ / 2, TAPE_Z);
  bar(SQ + 0.004, 0.004, 0, TAPE_Z - TAPE_D / 2 - 0.004);
  bar(SQ + 0.004, 0.004, 0, TAPE_Z + TAPE_D / 2 + 0.004);
  root.add(scanned);

  // ---- the state card, the rule board and the clerk's sheet ------------------------------------------------
  const stateCard = stage.surface({ width: 0.13, height: 0.06, pxPerMetre: 3200, name: 'state card' });
  const stateGroup = new THREE.Group();
  stateGroup.name = 'state-card';
  stateCard.mesh.position.set(0, 0.03, 0);
  stateCard.mesh.rotation.x = -0.35;
  const easel = block(0.012, 0.03, 0.012, 'brass-dark');
  easel.position.set(0, 0, -0.012);
  stateGroup.add(stateCard.mesh, easel);
  stateGroup.position.set(0.19, DESK_Y, TAPE_Z - 0.078);
  root.add(stateGroup);

  const board = (name: string, w: number, h: number, at: [number, number, number]) => {
    const g = new THREE.Group();
    g.name = name;
    const s = stage.surface({ width: w, height: h, pxPerMetre: 1500, name });
    s.mesh.position.set(0, h / 2 + 0.03, 0.006);
    const back = block(w + 0.02, h + 0.02, 0.01, 'walnut');
    back.position.set(0, 0.02, 0);
    for (const x of [-w / 2 + 0.02, w / 2 - 0.02]) {
      const foot = block(0.016, 0.006, 0.08, 'walnut');
      foot.position.set(x, 0, 0.0);
      g.add(foot);
    }
    g.add(back, s.mesh);
    g.position.set(...at);
    g.rotation.x = -0.12;
    root.add(g);
    return s;
  };
  const ruleCard = board('rule-card', 0.44, 0.38, [0.52, 0, -0.13]);
  const sheet = board('sheet', 0.42, 0.34, [-0.52, 0, -0.13]);

  // ---- the clerk ----------------------------------------------------------------------------------------------
  const clerk = people.figure({ name: 'the clerk', role: 'seated clerk', position: [0, 0, 0], scale: CLERK_SCALE }) as PersonFigureExt;
  clerk.setSeated(true);
  clerk.object.rotation.y = 0; // facing the tape (and us)
  clerk.object.name = 'clerk';
  let clerkDoing = '';
  const clerkDo = (a: 'read' | 'write' | 'idle' | 'think') => {
    if (a === clerkDoing) return;
    clerkDoing = a;
    clerk.do(a);
  };

  // ---- labels ---------------------------------------------------------------------------------------------------
  const tagAt = (text: string, at: [number, number, number], inside = false, className = 'd1b-tag') => {
    const o = new THREE.Object3D();
    o.position.set(...at);
    root.add(o);
    const l = stage.label(o, text, { inside, className });
    labels.push(l);
    return { o, l };
  };
  tagAt('the scanned square', [0, DESK_Y + 0.012, TAPE_Z + TAPE_D / 2 + 0.02], true);
  tagAt('his state of mind (Turing: the m-configuration)', [0.19, DESK_Y + 0.085, TAPE_Z - 0.078], true);
  tagAt('the rule table: his program', [0.52, 0.45, -0.13], true);
  tagAt('the clerk’s sheet: one line a step', [-0.52, 0.41, -0.13], true);
  const ruleTag = tagAt('', [0, DESK_Y + 0.05, TAPE_Z + 0.09], true, 'd1b-tag d1b-rule-tag');
  const regionTags = [0, 1, 2].map((i) => {
    const t = tagAt('', [0, DESK_Y + 0.004, TAPE_Z - TAPE_D / 2 - 0.012], true, `d1b-tag d1b-region d1b-region-${i}`);
    t.l.el.style.borderColor = REGION_COLORS[i];
    return t;
  });

  // ---- cameras --------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0, 0.8, 0.86], target: [0, 0.16, -0.04] });
  stage.addView('The tape', { position: [0, 0.34, 0.5], target: [0, 0.13, 0.08] });
  stage.addView('The table', { position: [0.52, 0.34, 0.36], target: [0.52, 0.22, -0.13] });
  stage.addView('The sheet', { position: [-0.52, 0.33, 0.34], target: [-0.52, 0.2, -0.13] });
  stage.addView('The clerk', { position: [0.3, 0.3, 0.42], target: [0, 0.17, 0.03] });
  stage.setView('Overview', false);

  // ---- HUD -------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'Turing’s machine', corner: 'br', className: 'd1b-hud' });
  const setTable = hud.readout(panel, 'Table', '');
  const setState = hud.readout(panel, 'State', '');
  const setStep = hud.readout(panel, 'Step', '');
  const setClerk = hud.readout(panel, 'Clerk', '');
  const row = document.createElement('div');
  row.className = 'd1b-buttons';
  panel.append(row);
  const runBtn = hud.button(row, 'Run', () => (model.clerk.running ? model.pause() : model.run()), { primary: true, title: 'The clerk works step after step until the machine stops' });
  hud.button(row, 'One step', () => model.step(), { title: 'The clerk works one step' });
  hud.button(row, 'Start over', () => model.reset(), { title: 'The starting tape back, the head on its first square, the start state' });
  const copyBtn = hud.button(panel, 'Let the clerk copy the message', () => model.copyMessage(), {
    title: 'The clerk writes the message on the tape in teleprinter code and copies it with the copy table',
  });
  const legend = hud.panel({ title: 'Inside', corner: 'bl', className: 'd1b-legend' });
  legend.innerHTML = `<div class="d1b-legend-body">
    <div><span class="sw" style="background:${MARK}"></span>a mark under a symbol: the square the machine <i>on</i> the tape is scanning (the universal machine)</div>
    <div><span class="sw stroke"></span>a tally (I); a ticked tally (crossed) has been counted</div>
    <div>The coloured bands are the parts of the tape; the line by the scanned square is the rule being followed.</div></div>`;

  // ---- drawing ---------------------------------------------------------------------------------------------------
  const pxSq = tape.canvas.width / (TAPE_W / SQ);
  let inside = stage.mode === 'inside';

  const drawTape = (off: number, regions: TapeRegion[]) => {
    const { ctx: g, canvas } = tape;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#efe6cf';
    g.fillRect(0, 0, W, H);
    const m = model.machine;
    const half = TAPE_W / SQ / 2;
    const i0 = Math.floor(off - half) - 1;
    const i1 = Math.ceil(off + half) + 1;
    const xOf = (i: number) => W / 2 + (i - off) * pxSq;
    if (inside)
      regions.forEach((r, k) => {
        const a = Math.max(xOf(r.lo) - pxSq / 2, 0);
        const b = Math.min(xOf(r.hi) + pxSq / 2, W);
        if (b <= a) return;
        g.fillStyle = REGION_COLORS[k % REGION_COLORS.length];
        g.globalAlpha = 0.28;
        g.fillRect(a, 0, b - a, H);
        g.globalAlpha = 1;
        g.fillRect(a, 0, b - a, H * 0.07);
      });
    g.strokeStyle = 'rgba(90,74,50,0.55)';
    g.lineWidth = 2;
    g.beginPath();
    for (let i = i0; i <= i1; i++) {
      const x = xOf(i) - pxSq / 2;
      g.moveTo(x, H * 0.08);
      g.lineTo(x, H * 0.8);
    }
    g.moveTo(0, H * 0.8);
    g.lineTo(W, H * 0.8);
    g.stroke();
    for (let i = i0; i <= i1; i++) {
      const cx = xOf(i);
      drawSymbol(g, m.tape.get(i), cx, H * 0.45, pxSq * 0.62);
      g.fillStyle = 'rgba(90,74,50,0.75)';
      g.font = `${Math.round(H * 0.13)}px ui-monospace, Consolas, monospace`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(i), cx, H * 0.9);
    }
    tape.update();
  };

  const drawState = (state: string, status: string) => {
    const { ctx: g, canvas } = stateCard;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#f5edd8';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#8a7a5a';
    g.lineWidth = 4;
    g.strokeRect(4, 4, W - 8, H - 8);
    g.fillStyle = '#6b5a3e';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `${Math.round(H * 0.16)}px Georgia, serif`;
    g.fillText(status === 'halted' ? 'halted in state' : status === 'stuck' ? 'stuck: no rule for' : 'state', W / 2, H * 0.2);
    g.fillStyle = status === 'stuck' ? MARK : INK;
    g.font = `${Math.round(H * (state.length > 9 ? 0.32 : 0.44))}px ${PENCIL_FONT}`;
    g.fillText(state, W / 2, H * 0.62);
    stateCard.update();
  };

  const drawRules = (current: Rule | null) => {
    const { ctx: g, canvas } = ruleCard;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#f3ecd9';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#8a7a5a';
    g.lineWidth = 4;
    g.strokeRect(6, 6, W - 12, H - 12);
    const written = model.parsed.written;
    const name = model.sourceId === 'custom' ? 'Your table' : example(model.sourceId as ExampleId).name;
    g.fillStyle = '#5a4a32';
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.font = `bold ${Math.round(H * 0.055)}px Georgia, serif`;
    g.fillText(name.length > 34 ? name.slice(0, 33) + '…' : name, 22, H * 0.085);
    const cols = [0.05, 0.36, 0.52, 0.68, 0.8];
    const heads = ['state', 'read', 'write', 'move', 'next'];
    g.font = `italic ${Math.round(H * 0.04)}px Georgia, serif`;
    heads.forEach((t, i) => g.fillText(t, W * cols[i], H * 0.15));
    g.strokeStyle = 'rgba(90,74,50,0.5)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(16, H * 0.17);
    g.lineTo(W - 16, H * 0.17);
    g.stroke();
    const rows = 17;
    // a short table gets big lines; a long one (the universal machine) scrolls to the line in use
    const lh = (H * 0.8) / Math.min(rows, Math.max(8, written.length));
    const at = current ? written.findIndex((r) => r.line === current.line) : -1;
    const first = Math.max(0, Math.min(Math.max(0, written.length - rows), at - Math.floor(rows / 2)));
    g.font = `${Math.round(lh * 0.62)}px ui-monospace, Consolas, monospace`;
    for (let k = 0; k < rows && first + k < written.length; k++) {
      const r = written[first + k];
      const y = H * 0.18 + lh * (k + 0.5);
      if (first + k === at) {
        g.fillStyle = 'rgba(240, 200, 106, 0.55)';
        g.fillRect(12, y - lh / 2, W - 24, lh);
      }
      g.fillStyle = INK;
      g.textBaseline = 'middle';
      [r.state, r.read, r.write, r.move, r.next].forEach((t, i) => g.fillText(fit(t, i === 0 || i === 4 ? 9 : 4), W * cols[i], y));
    }
    if (!written.length) {
      g.fillStyle = MARK;
      g.fillText('no rules yet', W * 0.05, H * 0.3);
    }
    ruleCard.update();
  };

  const drawSheet = () => {
    const { ctx: g, canvas } = sheet;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#f6f0de';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(120,150,190,0.35)';
    g.lineWidth = 2;
    const rows = 12;
    const lh = (H * 0.84) / rows;
    for (let k = 0; k <= rows; k++) {
      g.beginPath();
      g.moveTo(10, H * 0.14 + lh * k);
      g.lineTo(W - 10, H * 0.14 + lh * k);
      g.stroke();
    }
    const cols = [0.03, 0.15, 0.42, 0.55, 0.66, 0.77, 0.86];
    const heads = ['step', 'state', 'sq.', 'read', 'write', 'move', 'next'];
    g.fillStyle = '#5a4a32';
    g.font = `italic ${Math.round(H * 0.05)}px Georgia, serif`;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    heads.forEach((t, i) => g.fillText(t, W * cols[i], H * 0.11));
    const all = ctx.paper.rows;
    const shown = all.slice(-rows);
    g.fillStyle = INK;
    g.textBaseline = 'middle';
    g.font = `${Math.round(lh * 0.6)}px ${PENCIL_FONT}`;
    shown.forEach((r, k) => {
      const y = H * 0.14 + lh * (k + 0.5);
      const c = r.cells;
      [String(r.n), fit(c.state, 9), c.square, c.read, c.write, c.move, fit(c.next, 6)].forEach((t, i) => g.fillText(t ?? '', W * cols[i], y));
    });
    sheet.update();
  };

  // ---- every frame -----------------------------------------------------------------------------------------------
  let lastOff = NaN;
  let lastVer = -1;
  let lastMachine: unknown = null;
  let lastRuleKey = '';
  let lastRows = -1;
  let lastState = '';
  let lastInside = !inside;
  let lastRegions = '';
  let hudAt = 0;
  let lastSim = sim.now;
  let lastSound = 0;

  const onMode = (m: string) => {
    inside = m === 'inside';
    legend.style.display = inside ? '' : 'none';
  };
  stage.onMode(onMode);
  onMode(stage.mode);
  offs.push(model.changed.on(() => (lastRuleKey = '')));

  return {
    frame(dt) {
      const m = model.machine;
      const c = model.clerk;
      const simRate = dt > 0 ? Math.max(0, sim.now - lastSim) / 1e6 / dt : 0;
      lastSim = sim.now;
      const off = c.at.at();
      const regions = model.regions();
      const regionKey = regions.map((r) => `${r.lo}:${r.hi}`).join(',');
      if (off !== lastOff || m.tape.version !== lastVer || m !== lastMachine || inside !== lastInside || regionKey !== lastRegions) {
        if (m.tape.version !== lastVer && m === lastMachine && simRate <= 3 && performance.now() - lastSound > 60) {
          lastSound = performance.now();
          audio.play('tick', { volume: 0.18, pitch: 1.6 });
        }
        lastOff = off;
        lastVer = m.tape.version;
        lastMachine = m;
        lastInside = inside;
        lastRegions = regionKey;
        drawTape(off, regions);
      }
      // the region names ride along with the paper
      regionTags.forEach((t, k) => {
        const r = regions[k];
        const halfW = TAPE_W / 2 - 0.08;
        if (!r || !inside) {
          t.l.el.style.display = 'none';
          return;
        }
        const a = Math.max((r.lo - off) * SQ, -halfW);
        const b = Math.min((r.hi - off) * SQ, halfW);
        if (b < a) {
          t.l.el.style.display = 'none';
          return;
        }
        t.l.el.style.display = '';
        t.l.set(r.label);
        t.o.position.x = (a + b) / 2;
      });

      const rule = c.rule ?? m.peek();
      const ruleKey = `${rule?.line ?? -1}|${model.source.length}|${model.sourceId}`;
      if (ruleKey !== lastRuleKey) {
        lastRuleKey = ruleKey;
        drawRules(rule);
      }
      ruleTag.l.set(rule ? `${rule.state}, reads ${show(rule.read)} → writes ${show(rule.write)}, moves ${rule.move}, next ${rule.next}` : m.status === 'stuck' ? `no rule for ${m.state} reading ${show(m.tape.get(m.head))}` : '');
      ruleTag.l.el.style.display = inside && (rule || m.status === 'stuck') ? '' : 'none';
      const lastN = ctx.paper.last?.n ?? 0;
      if (lastN !== lastRows) {
        lastRows = lastN;
        drawSheet();
      }
      const stateKey = `${m.state}|${m.status}`;
      if (stateKey !== lastState) {
        lastState = stateKey;
        drawState(m.state, m.status);
      }

      // the clerk: reading the square and the table, writing, or puzzled when no rule fits
      const ph = c.phase();
      if (ph === 'writing' || ph === 'inscribing') clerkDo('write');
      else if (ph === 'reading') clerkDo('read');
      else if (m.status === 'stuck') clerkDo('think');
      else clerkDo('idle');

      const now = performance.now();
      if (now - hudAt > 100) {
        hudAt = now;
        setTable(model.sourceId === 'custom' ? 'your table' : example(model.sourceId as ExampleId).name);
        setState(`${m.state}${m.status === 'halted' ? ' (halted)' : m.status === 'stuck' ? ' (stuck: no rule)' : ''}`);
        setStep(`${m.steps.toLocaleString('en-US')} · square ${m.head}`);
        setClerk(clerkText(ph, model, formatDuration(c.workedTime)));
        runBtn.textContent = c.running ? 'Pause' : 'Run';
        copyBtn.disabled = !ctx.courier.remaining() || (c.working && !!model.job && !model.job.complete);
      }
    },
    dispose() {
      for (const off of offs) off();
      for (const l of labels) l.dispose();
    },
  };
}

function clerkText(ph: string, model: D1bModel, worked: string): string {
  const j = model.job;
  if (ph === 'inscribing') return `writing the message on the tape (${j?.squares.length ?? 0} squares)`;
  const m = model.machine;
  if (m.status === 'halted') return `done · ${worked} of work`;
  if (m.status === 'stuck') return 'stuck: no rule fits';
  if (ph === 'idle') return 'waiting';
  return `${ph} · ${worked} of work`;
}

function show(s: string): string {
  return s === BLANK ? 'blank' : s;
}

function fit(s: string | undefined, n: number): string {
  if (!s) return '';
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

/** One symbol in a square, in pencil. Tallies are strokes; a ticked tally is crossed; x^ is x with a red mark under it. */
function drawSymbol(g: CanvasRenderingContext2D, s: string, cx: number, cy: number, size: number): void {
  if (s === BLANK) return;
  let t = s;
  let marked = false;
  if (t.length > 1 && t.endsWith('^')) {
    marked = true;
    t = t.slice(0, -1);
  }
  g.strokeStyle = INK;
  g.fillStyle = INK;
  if (t === 'I' || t === 'i') {
    g.lineWidth = Math.max(3, size * 0.09);
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(cx, cy - size * 0.42);
    g.lineTo(cx + size * 0.03, cy + size * 0.42);
    g.stroke();
    if (t === 'i') {
      g.strokeStyle = MARK;
      g.beginPath();
      g.moveTo(cx - size * 0.3, cy + size * 0.2);
      g.lineTo(cx + size * 0.3, cy - size * 0.2);
      g.stroke();
    }
  } else {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `${Math.round(size * (t.length > 1 ? 0.6 : 0.95))}px ${PENCIL_FONT}`;
    g.fillText(t, cx, cy);
  }
  if (marked) {
    g.fillStyle = MARK;
    g.beginPath();
    g.moveTo(cx - size * 0.28, cy + size * 0.62);
    g.lineTo(cx + size * 0.28, cy + size * 0.62);
    g.lineTo(cx, cy + size * 0.44);
    g.closePath();
    g.fill();
  }
}

