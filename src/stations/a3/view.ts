/**
 * A3's bench: the central office's keyboard transmitter and its three
 * batteries on the left; three brokers' offices on the right, each with a
 * ticker under a glass dome; the three wires running from the transmitter
 * through every office in turn to the earth. Type on your keyboard (or click
 * the keys) to send; the panels lose pulses and send the inspector.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import type { JourneyView } from '../../contracts/view';
import { buildBatteryView, type BatteryView } from '../../parts/battery/view';
import type { PersonFigureExt } from '../../parts/people';
import { FLOW } from '../../parts/materials';
import { WireRun, buildEarthPlate, type V3 } from '../../parts/wire/view';
import { h, clear } from '../../ui/dom';
import { buildTickerView, buildTransmitterView, type TickerView } from './instruments';
import { DELIVER_KM, type TickerModel } from './model';
import { LETTERS, FIGURES } from './wheels';
import './a3.css';

const WIRE_COLORS: Record<'L' | 'F' | 'P', THREE.ColorRepresentation> = { L: FLOW.current, F: FLOW.signal, P: FLOW.mark };

export function buildA3View(ctx: ViewContext, model: TickerModel): StationView {
  const { stage, hud, people, audio, sim } = ctx;
  const tx = model.transmitter;
  const offices = model.offices;
  const n = offices.length;

  // ---- the central office ---------------------------------------------------------------------------------
  const txView = buildTransmitterView(stage, tx);
  txView.object.position.set(-0.82, 0, 0.16);
  // the keyboard faces left, so the operator works it side-on to us
  txView.object.rotation.y = -Math.PI / 2;
  stage.root.add(txView.object);
  const batteries: BatteryView[] = (['L', 'F', 'P'] as const).map((w, i) => {
    const b = buildBatteryView(stage, model.wires[w].battery, { name: `battery-${w}`, maxWidth: 0.17, maxDepth: 0.1, perRow: 4, title: `${w === 'L' ? 'letter' : w === 'F' ? 'figure' : 'print'} wire battery`, color: WIRE_COLORS[w] });
    b.object.position.set(-1.12 + i * 0.2, 0, -0.3);
    stage.root.add(b.object);
    return b;
  });
  const earthTx = buildEarthPlate();
  earthTx.position.set(-1.22, 0, -0.05);
  const earthEnd = buildEarthPlate();
  earthEnd.position.set(1.12, 0, -0.3);
  stage.root.add(earthTx, earthEnd);
  stage.label(txView.object, 'Central office: the transmitter', { offset: [0, 0.12, 0], className: 'a3-place' });

  // ---- the offices ----------------------------------------------------------------------------------------
  const xs = Array.from({ length: n }, (_, k) => (n === 1 ? 0.25 : -0.25 + (k * 1.0) / Math.max(1, n - 1)));
  const tickers: TickerView[] = offices.map((o, k) => {
    const v = buildTickerView(stage, o.ticker, `ticker-${k + 1}`);
    v.object.position.set(xs[k], 0, -0.08);
    stage.root.add(v.object);
    stage.label(v.object, o.name, { offset: [0, 0.25, 0], className: 'a3-place' });
    return v;
  });
  stage.root.updateMatrixWorld(true);

  // ---- the wires: from the transmitter through every office to the earth, one lane each ----------------------------
  const wp = (o: THREE.Object3D): THREE.Vector3 => o.getWorldPosition(new THREE.Vector3());
  const runs: WireRun[] = [];
  const lay = (pts: V3[], current: () => number, color: THREE.ColorRepresentation) => {
    const r = new WireRun({ points: pts, current, iRef: 0.3, color, radius: 0.0016, material: 'wire-silk-green' });
    stage.root.add(r.object);
    runs.push(r);
  };
  (['L', 'F', 'P'] as const).forEach((w, i) => {
    const lane = -0.42 - i * 0.018;
    const cur = () => model.wires[w].line.current;
    const color = WIRE_COLORS[w];
    // battery + to the transmitter's post
    const b = batteries[i];
    const bp = wp(b.plus);
    const tp = wp(txView.posts[w]);
    lay(
      [
        [bp.x, bp.y, bp.z],
        [bp.x, 0.003, bp.z],
        [bp.x, 0.003, tp.z - 0.02],
        [tp.x, 0.003, tp.z - 0.02],
        [tp.x, tp.y, tp.z],
      ],
      cur,
      color,
    );
    // battery − to the earth at the central office
    const bm = wp(b.minus);
    const e0 = wp(earthTx);
    lay(
      [
        [bm.x, bm.y, bm.z],
        [bm.x, 0.003, bm.z],
        [e0.x, 0.003, bm.z],
        [e0.x, 0.004, e0.z],
      ],
      () => -cur(),
      color,
    );
    // the line: transmitter → office 1 → office 2 → … → earth
    let from = tp;
    for (let k = 0; k <= n; k++) {
      const to = k < n ? wp(tickers[k].posts[w]) : wp(earthEnd);
      lay(
        [
          [from.x, from.y, from.z],
          [from.x, 0.003, from.z],
          [from.x, 0.003, lane],
          [to.x, 0.003, lane],
          [to.x, 0.003, to.z],
          [to.x, to.y, to.z],
        ],
        cur,
        color,
      );
      from = to;
    }
  });
  stage.label(earthEnd, 'earth', { offset: [0, 0.03, 0], inside: true, className: 'a3-tag' });

  // ---- people ---------------------------------------------------------------------------------------------
  const operator = people.figure({ name: 'the operator', role: 'telegraph operator seated', position: [-1.06, 0, 0.16] }) as PersonFigureExt;
  operator.face(Math.PI / 2, 0);
  let strike = 0;
  operator.do('type', { drive: () => strike });
  const clerks = offices.map((o, k) => {
    const f = people.figure({ name: `${k === 0 ? 'your friend’s clerk' : `clerk, office ${k + 1}`}`, role: 'clerk', position: [xs[k] + 0.08, 0, -0.3], label: k === 0, scale: 0.85 }) as PersonFigureExt;
    f.face(0, 0);
    f.do('read');
    return f;
  });
  const inspectorHome: [number, number] = [-0.62, -0.5];
  const inspector = people.figure({ name: 'the inspector', role: 'inspector', position: [inspectorHome[0], 0, inspectorHome[1]] }) as PersonFigureExt;
  inspector.do('idle');
  const inspectorState = new Map<number, 'walking' | 'setting' | 'done'>();
  let boyJourney: JourneyView | null = null;
  let boyFor: number | null = null;

  // ---- the HUD ----------------------------------------------------------------------------------------------
  const txPanel = hud.panel({ title: 'Central office · the transmitter', corner: 'tl', className: 'a3-panel' });
  const msgLine = h('div', { class: 'a3-msg mono' });
  const sendBtn = h('button', { class: 'btn primary small', title: 'The operator keys the rest of the message' }, 'Send the message');
  const repeatBtn = h('button', { class: 'btn small', title: 'Send the last text again (it prints in every office; the message does not move on)' }, 'Send it again');
  const status = h('div', { class: 'a3-status' });
  const lose = h('div', { class: 'a3-lose' });
  const unisonBtn = h('button', { class: 'btn small', title: 'Run the wheels round four turns without printing: every unison stop catches its wheel at the blank' }, 'Unison');
  sendBtn.addEventListener('click', () => model.sendMessage());
  repeatBtn.addEventListener('click', () => model.lastSent && model.sendText(model.lastSent));
  unisonBtn.addEventListener('click', () => model.unison());
  lose.append(h('span', { class: 'dim' }, 'Lose a pulse:'));
  offices.forEach((o, k) => {
    const b = h('button', { class: 'btn small', title: `The letter pawl at ${o.name} misses the next pulse` }, `office ${k + 1}`);
    b.addEventListener('click', () => model.losePulse(k, 'L'));
    lose.append(b);
  });
  const lineBtn = h('button', { class: 'btn small', title: 'A bad contact at the transmitter: the next letter pulse is too short for any magnet' }, 'on the line');
  lineBtn.addEventListener('click', () => model.losePulse('line', 'L'));
  lose.append(lineBtn);
  txPanel.append(msgLine, h('div', { class: 'a3-buttons' }, sendBtn, repeatBtn, unisonBtn), status, lose, h('div', { class: 'dim a3-hint' }, 'Type on your keyboard, or click the keys, to send a character.'));

  const offPanel = hud.panel({ title: 'The offices', corner: 'tr', className: 'a3-panel' });
  const rows = offices.map((o, k) => {
    const name = h('div', { class: 'a3-office-name' });
    const badge = h('span', { class: 'a3-badge' });
    const tape = h('div', { class: 'a3-tape mono' });
    const insp = h('button', { class: 'btn small', title: `Send the inspector to set the wheels at ${o.name}` }, 'Send the inspector');
    insp.addEventListener('click', () => model.inspect(k));
    const row = h('div', { class: 'a3-office' }, h('div', { class: 'a3-office-head' }, name, badge), tape, insp);
    offPanel.append(row);
    return { name, badge, tape, insp };
  });

  // ---- your hands --------------------------------------------------------------------------------------------
  for (const k of txView.keys) stage.interact(k.mesh, { onClick: () => model.key(k.ch) });
  stage.keys.on('*', {
    down: (e) => {
      if (e.key.length !== 1) return;
      const c = e.key.toUpperCase();
      if (c === ' ' || LETTERS.has(c) || FIGURES.has(c)) model.key(c);
    },
  });

  // ---- Inside: the magnets' fields and the current in the wires -------------------------------------------------
  stage.onMode((m) => {
    const on = m === 'inside';
    for (const t of tickers) t.setInside(on);
    for (const r of runs) r.setInside(on);
    for (const b of batteries) b.setInside(on);
  });

  // ---- camera views --------------------------------------------------------------------------------------------
  stage.addView('The circuit', { position: [0, 0.95, 1.45], target: [0, 0.05, -0.05] });
  stage.addView('The keyboard', { position: [-1.22, 0.38, 0.5], target: [-0.82, 0.05, 0.14] });
  offices.forEach((o, k) => stage.addView(`Office ${k + 1}`, { position: [xs[k] + 0.12, 0.3, 0.38], target: [xs[k] + 0.04, 0.1, -0.08] }));
  stage.addView('Inside a ticker', { position: [xs[n - 1] + 0.16, 0.2, 0.2], target: [xs[n - 1] - 0.01, 0.1, -0.08] });
  stage.setView('The circuit', false);

  // ---- sounds ------------------------------------------------------------------------------------------------
  let lastTick = 0;
  const offStep = offices[0].ticker.ratchets.L.stepped.on(() => {
    const now = performance.now();
    if (now - lastTick < 35) return;
    lastTick = now;
    audio.play('tick', { volume: 0.12 });
  });
  const offPrint = offices[0].ticker.printed.on(() => audio.play('typebar', { volume: 0.22 }));

  // ---- every frame ----------------------------------------------------------------------------------------------
  let lastKey = '';
  return {
    frame(dt) {
      txView.update();
      for (const t of tickers) t.update(dt);
      for (const r of runs) r.update(dt);
      for (const b of batteries) {
        b.update();
        b.step(dt);
      }
      strike = tx.contacts.L.closed || tx.contacts.F.closed ? 1 : 0;
      // the inspector
      offices.forEach((o, k) => {
        const ins = o.inspector;
        if (!ins) return;
        const st = inspectorState.get(k);
        if (ins.done === null && st !== 'walking' && sim.now < ins.arrives) {
          inspectorState.set(k, 'walking');
          inspector.do('walk');
          inspector.walkTo(xs[k] - 0.16, -0.22, Math.max(0, ins.arrives - sim.now));
        } else if (ins.done === null && sim.now >= ins.arrives && st !== 'setting') {
          inspectorState.set(k, 'setting');
          inspector.do('press');
        } else if (ins.done !== null && st !== 'done') {
          inspectorState.set(k, 'done');
          inspector.do('walk');
          inspector.walkTo(inspectorHome[0], inspectorHome[1], 30e6);
        }
      });
      if (!inspector.walking && [...inspectorState.values()].every((s) => s === 'done')) inspector.do('idle');
      // the office boy
      const walk = model.boyWalk;
      if (walk && boyFor !== walk.departs) {
        boyJourney?.dispose();
        boyJourney = people.journey({ from: 'Office 1’s ticker', to: 'your friend', km: DELIVER_KM, by: 'messenger-boy', departsAt: walk.departs, arrivesAt: walk.arrives, position: [0.2, 0, 0.45] });
        boyFor = walk.departs;
      }
      // the panels
      const rest = model.phase === 'sending' ? '' : '';
      void rest;
      const key = `${tx.jobsDone}|${tx.queue.length}|${model.phase}|${offices.map((o) => `${o.ticker.reading.length}${o.inspector?.done ?? ''}${o.inspector ? 1 : 0}${model.inStep(o.index)}`).join(',')}|${model.config.unison}|${ctx.courier.message?.sent}`;
      if (key !== lastKey) {
        lastKey = key;
        const remaining = ctx.courier.remaining();
        msgLine.textContent = remaining ? remaining : 'All of the message has gone out.';
        sendBtn.style.display = remaining ? '' : 'none';
        repeatBtn.style.display = model.lastSent ? '' : 'none';
        unisonBtn.style.display = model.config.unison ? '' : 'none';
        const job = tx.current;
        status.textContent = job
          ? job.kind === 'unison'
            ? 'Running the wheels round to the unison stop…'
            : `Sending ${job.p.ch === ' ' ? 'a space' : `“${job.p.ch}”`} · ${tx.queue.length} more queued · ${tx.pulses.L + tx.pulses.F} pulses so far`
          : `Idle · dials at ${LETTERS.charAt(tx.l) || 'blank'} / ${FIGURES.charAt(tx.f) || 'blank'} · ${tx.pulses.L + tx.pulses.F} pulses so far`;
        offices.forEach((o, k) => {
          const r = rows[k];
          r.name.textContent = o.name;
          const ok = model.inStep(k);
          r.badge.textContent = ok ? 'in step' : 'out of step';
          r.badge.className = 'a3-badge ' + (ok ? 'ok' : 'bad');
          clear(r.tape);
          r.tape.append(o.ticker.reading.slice(-34) || '…');
          const ins = o.inspector;
          r.insp.disabled = !!ins && ins.done === null;
          r.insp.textContent = ins && ins.done === null ? (sim.now < ins.arrives ? 'Inspector on his way…' : 'Inspector at work…') : 'Send the inspector';
        });
      }
    },
    dispose() {
      offStep();
      offPrint();
      for (const t of tickers) t.dispose();
      for (const r of runs) r.dispose();
      for (const b of batteries) b.dispose();
      txView.dispose();
      boyJourney?.dispose();
      void clerks;
    },
  };
}
