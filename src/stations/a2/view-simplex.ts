/**
 * The one-wire telegraph on the bench (v1 the register, v2 the sounder).
 *
 *   Washington (left)              the line on its poles (back)              Baltimore (right)
 *   operator · key · battery   ───────────────────────────────────   relay · local battery · sounder · clerk · messenger boy
 *                                       (repeaters, if any)                 (v1: the register and its strip)
 *
 * Everything moves from the model: the key's lever, the relays' armatures, the
 * sounder, the register's paper. Inside: the current in every wire (amber in
 * the line circuit, blue in local circuits), the fields, the earth return.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import type { JourneyView } from '../../contracts/view';
import { travelTime } from '../../core/carry';
import { formatTimeOfDay, sec } from '../../core/time';
import { buildBatteryView } from '../../parts/battery/view';
import { buildKeyView } from '../../parts/key/view';
import type { Register } from '../../parts/register/model';
import { buildRegisterView, type RegisterView } from '../../parts/register/view';
import { fmtAmps } from '../../parts/relay/model';
import { buildRelayView } from '../../parts/relay/view';
import type { Sounder } from '../../parts/sounder/model';
import { buildSounderView, type SounderView } from '../../parts/sounder/view';
import { LINE_WIRES } from '../../parts/wire/model';
import { block, buildEarthPlate, buildPoleLine, type V3 } from '../../parts/wire/view';
import { DELIVER_KM, round1 } from './common';
import type { SimplexModel } from './simplex';
import { Sounds } from '../../bench/sound-throttle';
import { Layer } from '../../bench/view-layer';
import { LINE_FLOW, LOCAL_FLOW, placeLabel, prompter, TelegramBlank } from './view-shared';
import './a2.css';

const LOCAL_REF = 0.4;

interface WireStyle {
  iRef: number;
  color: number;
  material: string;
}
const Y = 0.003; // wires lie on the table

// where things stand on the bench
const W_KEY: V3 = [-0.74, 0, 0.24];
const W_BATTERY: V3 = [-0.9, 0, -0.16];
const W_EARTH: V3 = [-1.16, 0, -0.33];
const B_RELAY: V3 = [0.5, 0, -0.22];
const B_LOCAL: V3 = [0.76, 0, -0.33];
const B_SOUNDER: V3 = [0.66, 0, 0.0];
const B_REGISTER: V3 = [0.5, 0, 0.1];
const B_EARTH: V3 = [1.1, 0, -0.36];
const POLES_FROM = -0.56;
const POLES_TO = 0.44;
const POLES_Z = -0.47;

export function buildSimplexView(ctx: ViewContext, model: SimplexModel): StationView {
  const { stage, hud, audio, people, sim, courier } = ctx;
  const v1 = model.version === 'v1';
  const sounds = new Sounds(audio);
  const offs: (() => void)[] = [];

  // ---- the electrical bench (rebuilt when the relay is cut in or out, or repeaters change) ----------
  let layer: Layer;
  let inst: SounderView | RegisterView;
  let lineRef = 0.013;

  const build = () => {
    layer = new Layer(stage, 'telegraph');
    const net = model.net;
    const s0 = net.sections[0];
    const last = net.sections[net.sections.length - 1];
    const load = net.office ? net.office.relay.coils[0].ohms : net.instrument.coil.ohms;
    lineRef = Math.max(0.002, last.battery.volts / (last.battery.ohms + last.line.ohms + load));
    const lineWire: WireStyle = { iRef: lineRef, color: LINE_FLOW, material: 'rubber' };
    const localWire: WireStyle = { iRef: LOCAL_REF, color: LOCAL_FLOW, material: 'wire-silk-green' };
    const at = (p: THREE.Object3D) => p.getWorldPosition(new THREE.Vector3());
    /** A wire from post to post, lying on the table through (x, z) waypoints. */
    const run = (a: THREE.Object3D | V3, via: [number, number][], b: THREE.Object3D | V3, o: WireStyle & { current: () => number }) => {
      layer.group.updateMatrixWorld(true);
      const pa = a instanceof THREE.Object3D ? at(a) : new THREE.Vector3(...a);
      const pb = b instanceof THREE.Object3D ? at(b) : new THREE.Vector3(...b);
      return layer.wire([[pa.x, pa.y, pa.z], [pa.x, Y, pa.z], ...via.map(([x, z]) => [x, Y, z] as V3), [pb.x, Y, pb.z], [pb.x, pb.y, pb.z]], o);
    };

    placeLabel(stage, layer, 'Washington', [-0.86, 0.34, -0.12]);
    placeLabel(stage, layer, 'Baltimore', [0.74, 0.34, -0.14]);

    // Washington: the battery, the key, the earth plate
    const wBattery = layer.part(
      buildBatteryView(stage, s0.battery, { title: 'Washington battery', maxWidth: v1 ? 0.4 : 0.22, maxDepth: v1 ? 0.3 : 0.15, iRef: lineRef, name: 'battery' }),
      W_BATTERY,
    );
    const key = layer.part(
      buildKeyView(stage, model.key, { onPress: (d) => model.press(d), current: () => model.net.sections[0].contact.current, iRef: lineRef, color: LINE_FLOW }),
      W_KEY,
    );
    const kl = stage.label(key.object, 'Key · space bar', { offset: [0, 0.07, 0.04] });
    layer.own(() => kl.dispose());
    const wEarth = buildEarthPlate();
    wEarth.position.set(...W_EARTH);
    layer.add(wEarth);
    const et = stage.label(wEarth, 'earth plate', { offset: [0, 0.03, 0], inside: true, className: 'a2-tag' });
    layer.own(() => et.dispose());

    // the line on its poles, in sections with a repeater between each
    const n = net.sections.length;
    const gap = 0.2;
    const span = (POLES_TO - POLES_FROM - gap * (n - 1)) / n;
    const lines = net.sections.map((s, k) => {
      const x0 = POLES_FROM + k * (span + gap);
      return layer.part(
        buildPoleLine(stage, () => model.net.sections[k]?.line ?? null, {
          from: [x0, 0, POLES_Z],
          to: [x0 + span, 0, POLES_Z],
          poles: Math.max(2, Math.round(7 / n) + 1),
          current: () => model.net.sections[k]?.line.current ?? 0,
          iRef: lineRef,
          label: `${round1(s.line.miles)} miles of ${LINE_WIRES[v1 ? 'copper-no16' : 'iron-no9'].name} · ${Math.round(s.line.ohms)} Ω`,
        }),
        [0, 0, 0],
      );
    });
    const sec0 = () => model.net.sections[0];
    run(wBattery.minus, [[W_EARTH[0], W_BATTERY[2] - 0.17]], [W_EARTH[0], 0.004, W_EARTH[2]], { ...lineWire, current: () => -sec0().battery.current });
    run(wBattery.plus, [[W_BATTERY[0] + 0.15, W_BATTERY[2] + 0.02], [W_BATTERY[0] + 0.15, W_KEY[2] - 0.018]], key.posts.a, { ...lineWire, current: () => sec0().battery.current });
    const p0 = lines[0].start;
    layer.group.updateMatrixWorld(true);
    const kb = at(key.posts.b);
    layer.wire(
      [[kb.x, kb.y, kb.z], [kb.x, Y, kb.z], [kb.x + 0.05, Y, kb.z], [kb.x + 0.05, Y, POLES_Z + 0.03], [p0.x, Y, POLES_Z + 0.03], [p0.x, p0.y, p0.z]],
      { ...lineWire, current: () => sec0().line.current },
    );

    // repeaters between the sections: a relay whose contact sends a fresh battery down the next section
    net.repeaters.forEach((r, k) => {
      const xr = lines[k].end.x + gap / 2;
      const stand = block(0.18, 0.008, 0.2, 'walnut');
      stand.position.set(xr, 0, -0.3);
      layer.add(stand);
      const rv = layer.part(
        buildRelayView(stage, r, { name: `repeater-${k + 1}`, scale: 0.7, coilCircuit: `section ${k + 1}`, contactCircuit: `section ${k + 2}`, coilRef: lineRef, contactRef: lineRef, coilColor: LINE_FLOW, contactColor: LINE_FLOW }),
        [xr, 0.008, -0.345],
      );
      const bat = layer.part(buildBatteryView(stage, net.sections[k + 1].battery, { title: `repeater ${k + 1} battery`, maxWidth: 0.15, maxDepth: 0.07, iRef: lineRef }), [xr, 0.008, -0.255]);
      const earth = buildEarthPlate();
      earth.scale.setScalar(0.7);
      earth.position.set(xr + 0.07, 0.008, -0.4);
      layer.add(earth);
      const e: V3 = [xr + 0.07, 0.012, -0.4];
      const sk = () => model.net.sections[k];
      const sk1 = () => model.net.sections[k + 1];
      const le = lines[k].end;
      const ls = lines[k + 1].start;
      layer.wire([[le.x, le.y, le.z], [le.x, 0.012, le.z + 0.02], at(rv.posts.coilA).toArray() as V3], { ...lineWire, current: () => sk()?.line.current ?? 0 });
      layer.wire([at(rv.posts.coilB).toArray() as V3, e], { ...lineWire, current: () => model.net.repeaters[k]?.coils[0].current ?? 0 });
      layer.wire([at(bat.plus).toArray() as V3, at(rv.posts.contactA).toArray() as V3], { ...lineWire, current: () => sk1()?.battery.current ?? 0 });
      layer.wire([at(bat.minus).toArray() as V3, [xr - 0.08, 0.012, -0.21], [xr + 0.085, 0.012, -0.21], e], { ...lineWire, current: () => -(sk1()?.battery.current ?? 0) });
      layer.wire([at(rv.posts.contactB).toArray() as V3, [ls.x, 0.012, ls.z + 0.02], [ls.x, ls.y, ls.z]], { ...lineWire, current: () => sk1()?.line.current ?? 0 });
      const tag = stage.label(rv.object, `repeater ${k + 1}`, { offset: [0, 0.075, 0], className: 'a2-tag' });
      layer.own(() => tag.dispose());
    });

    // Baltimore
    const bEarth = buildEarthPlate();
    bEarth.position.set(...B_EARTH);
    layer.add(bEarth);
    const bEarthTop: V3 = [B_EARTH[0], 0.004, B_EARTH[2]];
    const le = lines[lines.length - 1].end;
    const lastI = () => model.net.sections[model.net.sections.length - 1].line.current;
    const fromPole = (to: THREE.Object3D, via: [number, number][]) => {
      layer.group.updateMatrixWorld(true);
      const pb = at(to);
      layer.wire(
        [[le.x, le.y, le.z], [le.x, Y, le.z + 0.03], ...via.map(([x, z]) => [x, Y, z] as V3), [pb.x, Y, pb.z], [pb.x, pb.y, pb.z]],
        { ...lineWire, current: lastI },
      );
    };
    if (net.office) {
      const relay = layer.part(
        buildRelayView(stage, net.office.relay, {
          name: 'relay',
          coilCircuit: 'line',
          contactCircuit: 'local',
          coilRef: lineRef,
          contactRef: LOCAL_REF,
          coilColor: LINE_FLOW,
          contactColor: LOCAL_FLOW,
        }),
        B_RELAY,
      );
      const rl = stage.label(relay.object, 'Relay', { offset: [0, 0.105, 0] });
      layer.own(() => rl.dispose());
      const local = layer.part(
        buildBatteryView(stage, net.office.battery, { title: 'local battery', name: 'local-battery', maxWidth: 0.08, maxDepth: 0.08, iRef: LOCAL_REF, color: LOCAL_FLOW }),
        B_LOCAL,
      );
      fromPole(relay.posts.coilA, []);
      run(relay.posts.coilB, [[B_RELAY[0] - 0.02, B_EARTH[2] - 0.05], [B_EARTH[0], B_EARTH[2] - 0.05]], bEarthTop, { ...lineWire, current: () => model.net.office?.relay.coils[0].current ?? 0 });
      const instI = () => model.net.instrument.coil.current;
      if (v1) {
        inst = layer.part(buildRegisterView(stage, net.instrument as Register, { iRef: LOCAL_REF, color: LOCAL_FLOW }), B_REGISTER);
        run(local.plus, [[B_LOCAL[0] - 0.08, B_RELAY[2] - 0.08], [B_RELAY[0] + 0.04, B_RELAY[2] - 0.08]], relay.posts.contactA, { ...localWire, current: () => model.net.office?.battery.current ?? 0 });
        run(relay.posts.contactB, [[B_RELAY[0] + 0.062, -0.005], [B_REGISTER[0] - 0.03, -0.005]], inst.posts.a, { ...localWire, current: instI });
        run(inst.posts.b, [[B_REGISTER[0] + 0.03, -0.005], [B_LOCAL[0] + 0.07, -0.005], [B_LOCAL[0] + 0.07, B_LOCAL[2]]], local.minus, { ...localWire, current: instI });
      } else {
        inst = layer.part(buildSounderView(stage, net.instrument as Sounder, { iRef: LOCAL_REF, color: LOCAL_FLOW }), B_SOUNDER, Math.PI);
        run(local.plus, [[B_LOCAL[0] - 0.08, B_RELAY[2] - 0.08], [B_RELAY[0] + 0.04, B_RELAY[2] - 0.08]], relay.posts.contactA, { ...localWire, current: () => model.net.office?.battery.current ?? 0 });
        run(relay.posts.contactB, [[B_RELAY[0] + 0.062, -0.06], [B_SOUNDER[0] + 0.052, -0.06]], inst.posts.b, { ...localWire, current: instI });
        run(inst.posts.a, [[B_SOUNDER[0] + 0.1, B_SOUNDER[2] + 0.03], [B_SOUNDER[0] + 0.1, B_LOCAL[2]]], local.minus, { ...localWire, current: instI });
      }
      // the two circuits, named where each one runs: the line coming in, and the local loop
      const c1At = new THREE.Object3D();
      c1At.position.set(le.x - 0.12, 0.13, -0.33);
      layer.add(c1At);
      const c2At = new THREE.Object3D();
      c2At.position.set(B_LOCAL[0] + 0.02, 0.2, B_LOCAL[2]);
      layer.add(c2At);
      const c1 = stage.label(c1At, 'circuit 1: the line, with Washington’s battery', { inside: true, className: 'a2-circuit a2-circuit-line' });
      const c2 = stage.label(c2At, 'circuit 2: the local circuit, its own battery', { inside: true, className: 'a2-circuit a2-circuit-local' });
      layer.own(() => (c1.dispose(), c2.dispose()));
    } else if (v1) {
      inst = layer.part(buildRegisterView(stage, net.instrument as Register, { iRef: lineRef, color: LINE_FLOW }), B_REGISTER);
      fromPole(inst.posts.a, [[0.4, -0.005], [B_REGISTER[0] - 0.03, -0.005]]);
      run(inst.posts.b, [[B_REGISTER[0] + 0.03, -0.005], [B_EARTH[0] + 0.07, -0.005], [B_EARTH[0] + 0.07, B_EARTH[2]]], bEarthTop, { ...lineWire, current: () => model.net.instrument.coil.current });
    } else {
      inst = layer.part(buildSounderView(stage, net.instrument as Sounder, { iRef: lineRef, color: LINE_FLOW }), B_SOUNDER, Math.PI);
      fromPole(inst.posts.b, [[le.x, -0.06], [B_SOUNDER[0] + 0.052, -0.06]]);
      run(inst.posts.a, [[B_SOUNDER[0] + 0.1, B_SOUNDER[2] + 0.03], [B_SOUNDER[0] + 0.1, B_EARTH[2]]], bEarthTop, { ...lineWire, current: () => model.net.instrument.coil.current });
    }
    const il = stage.label(inst.object, v1 ? 'Register' : 'Sounder', { offset: [0, v1 ? 0.21 : 0.1, 0] });
    layer.own(() => il.dispose());

    // the earth carries the current back: shown along the table's edge in the Inside lens
    layer.wire(
      [
        [B_EARTH[0], 0.004, B_EARTH[2]],
        [1.305, -0.02, B_EARTH[2]],
        [1.305, -0.02, 0.705],
        [-1.305, -0.02, 0.705],
        [-1.305, -0.02, W_EARTH[2]],
        [W_EARTH[0], 0.004, W_EARTH[2]],
      ],
      { current: lastI, iRef: lineRef, color: LINE_FLOW, material: null, spacing: 0.04 },
    );
    const earthLabel = new THREE.Object3D();
    earthLabel.position.set(0, -0.02, 0.705);
    layer.add(earthLabel);
    const eL = stage.label(earthLabel, 'the earth carries the current back', { inside: true, className: 'a2-tag' });
    layer.own(() => eL.dispose());

    // sounds from the instruments
    const m = net.instrument.magnet;
    layer.own(m.struck.on((s) => sounds.play(s === 'front' ? 'click' : 'clack', v1 ? { volume: 0.5, pitch: 0.7 } : undefined)));
    for (const r of [...net.repeaters, ...(net.office ? [net.office.relay] : [])]) layer.own(r.magnet.struck.on(() => sounds.play('relay', { volume: 0.25 }, `relay-${r.name}`)));
    layer.setInside(stage.mode === 'inside');
    stage.applyCasings();
  };
  build();
  offs.push(
    model.rebuilt.on(() => {
      layer.dispose();
      build();
      setViews();
    }),
  );
  offs.push(model.key.pressed.on(() => sounds.play('key-down', { volume: 0.6 })));
  offs.push(model.key.released.on(() => sounds.play('key-up', { volume: 0.5 })));

  // ---- the people -------------------------------------------------------------------------------------------
  const operator = people.figure({ name: 'the operator (you)', role: 'operator', position: [-0.9, 0, 0.27] });
  operator.setSeated(true);
  operator.object.rotation.y = Math.PI / 2; // face(yaw, 0) gives NaN in the people module; set the start yaw directly
  operator.do('key', { drive: () => model.key.lever.at() });
  const clerk = people.figure({ name: v1 ? 'the Baltimore clerk (reads the strip)' : 'the Baltimore clerk', role: 'clerk', position: v1 ? [0.93, 0, -0.06] : [0.86, 0, 0.05] });
  clerk.setSeated(true);
  clerk.object.rotation.y = v1 ? 0 : -Math.PI / 2;
  const boyHome: V3 = [1.2, 0, -0.38];
  const boy = people.figure({ name: 'a messenger boy', role: 'messenger boy', position: boyHome });
  boy.object.rotation.y = -Math.PI / 2;
  const blank = new TelegramBlank(stage, 'Baltimore');
  blank.surface.mesh.position.set(v1 ? 1.06 : 0.78, 0.0008, v1 ? 0.02 : 0.17);
  blank.surface.mesh.rotation.z = 0.12;
  stage.root.add(blank.surface.mesh);
  let journey: JourneyView | null = null;

  // ---- cameras --------------------------------------------------------------------------------------------------
  const setViews = () => {
    stage.addView('Overview', { position: [0, 0.8, 1.2], target: [0, 0.0, -0.12] });
    stage.addView('Washington', { position: [-0.8, 0.42, 0.8], target: [-0.84, 0.04, 0.0] });
    stage.addView('The key', { position: [-0.56, 0.16, 0.44], target: [-0.75, 0.03, 0.24] });
    stage.addView('The line', { position: [-0.05, 0.42, 0.5], target: [-0.05, 0.16, -0.45] });
    if (model.net.office) stage.addView('The relay', { position: [0.56, 0.19, 0.08], target: [0.56, 0.04, -0.2] });
    if (v1) stage.addView('The register', { position: [0.74, 0.34, 0.66], target: [0.74, 0.08, 0.12] });
    else stage.addView('The sounder', { position: [0.72, 0.2, 0.3], target: [0.82, 0.04, 0.03] });
    stage.addView('Baltimore', { position: [0.82, 0.5, 0.86], target: [0.82, 0.04, 0.0] });
  };
  setViews();
  stage.setView('Overview', false);

  // ---- HUD ----------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'Washington → Baltimore', corner: 'br' });
  const updatePrompt = prompter(panel, courier, () => model.config.variant);
  panel.classList.add('a2-hud');
  const setLine = hud.readout(panel, 'At Baltimore', '0 mA');
  const setCopy = hud.readout(panel, 'Clerk', '');
  const setPhase = hud.readout(panel, 'Telegram', '');
  const autoBtn = hud.button(panel, 'Let the operator send it', () => (model.autoRunning ? model.stopAuto() : model.sendAll()), {
    primary: true,
    title: 'An operator keys the rest of the telegram at the set speed',
  });
  const legend = hud.panel({ title: 'Inside', corner: 'bl' });
  legend.innerHTML = `<div class="a2-legend">
    <div><span class="dot" style="background:#ffb347"></span>current in the line circuit (Washington's battery)</div>
    <div><span class="dot" style="background:#6fd3ff"></span>current in a local circuit (its own battery)</div>
    <div><span class="dot" style="background:#9d7bff"></span>the magnetic field of a coil</div>
    <div class="a2-hint">Click any part for its rule.</div></div>`;

  // the space bar is the key
  stage.keys.on(' ', { down: (e) => !e.repeat && model.press(true), up: () => model.press(false) });

  const onMode = (m: string) => {
    layer.setInside(m === 'inside');
    legend.style.display = m === 'inside' ? '' : 'none';
  };
  stage.onMode(onMode);
  onMode(stage.mode);

  // ---- every frame ------------------------------------------------------------------------------------------------------
  let lastSim = sim.now;
  let hudAt = 0;
  let warned = false;
  let clerkDoing = '';
  const clerkDo = (what: 'listen' | 'write' | 'read' | 'idle' | 'hand-over') => {
    if (clerkDoing === what) return;
    clerkDoing = what;
    if (what === 'listen') clerk.do('listen', { drive: () => (model.net.instrument as Sounder).lever.at() });
    else clerk.do(what);
  };
  let boyState: 'home' | 'out' | 'away' | 'back' = 'home';

  const phaseText = (p: string, arrives: number | null, delivered: number | null): string => {
    const tod = (t: number) => {
      const h = sim.timeOfDay(t);
      return h === null ? '' : ` at ${formatTimeOfDay(h)}`;
    };
    switch (p) {
      case 'waiting':
        return 'on your desk';
      case 'sending':
        return 'going down the wire';
      case 'finishing':
        return 'the clerk is enveloping it';
      case 'with the boy':
        return `with the messenger boy${arrives !== null ? `, arrives${tod(arrives) || ` in ${Math.max(0, Math.round((arrives - sim.now) / 6e7))} min`}` : ''}`;
      case 'delivered':
        return `delivered${delivered !== null ? tod(delivered) : ''}`;
      case 'nothing came':
        return 'nothing reached Baltimore';
      default:
        return p;
    }
  };

  return {
    frame(dt) {
      const simDt = Math.max(0, sim.now - lastSim) / 1e6;
      lastSim = sim.now;
      sounds.setRate(dt > 0 ? simDt / dt : 0);
      layer.update(Math.min(simDt, dt * 3));
      const net = model.net;
      const d = model.desk;

      // a dead line deserves a word: the key is held, current arrives, but nothing in Baltimore moves
      if (!warned && model.key.isDown && model.key.since() > sec(0.35)) {
        const moved = net.office ? net.office.relay.magnet.bound === 'front' : net.instrument.magnet.bound === 'front';
        if (!moved) {
          warned = true;
          const need = net.office ? net.office.relay.magnet.pullIn : net.instrument.magnet.pullIn;
          hud.toast(
            `Nothing moves in Baltimore: the line brings ${fmtAmps(model.lineCurrent.value)}, the ${net.office ? 'relay' : v1 ? 'register' : 'sounder'} needs ${fmtAmps(need)}. Open the Code lens: put the relay in, add cells, or shorten the line.`,
            8000,
          );
        }
      }

      // the clerk: listening (or reading the strip) while it comes, writing as he copies, then the envelope
      const busy = sim.now - model.clerk.lastHeard < sec(3) || model.clerk.queued > 0;
      if (d.phase === 'finishing') clerkDo('write');
      else if (d.phase === 'with the boy' && d.boyDeparts !== null && sim.now - d.boyDeparts < sec(2)) clerkDo('hand-over');
      else if (busy) clerkDo(v1 ? 'read' : 'listen');
      else clerkDo('idle');
      const out = d.phase === 'with the boy' || d.phase === 'delivered';
      blank.set(out ? '' : d.receivedHere ? (courier.message?.received ?? '') : '');

      // the messenger boy goes out with the telegram, and comes back after delivering it
      if (d.phase === 'with the boy' && boyState === 'home') {
        boyState = 'out';
        boy.do('carry');
        boy.walkTo(1.36, 0.64, sec(2.5));
        journey?.dispose();
        journey = people.journey({ from: 'the Baltimore office', to: 'your friend', km: DELIVER_KM, by: 'messenger-boy', departsAt: d.boyDeparts!, arrivesAt: d.boyArrives!, position: [0.02, 0, 0.5] });
      }
      if (boyState === 'out' && !boy.walking) {
        boyState = 'away';
        boy.setVisible(false);
      }
      if (boyState === 'away' && d.deliveredAt !== null && sim.now > d.deliveredAt + travelTime(DELIVER_KM, 'messenger-boy')) {
        boyState = 'back';
        boy.setVisible(true);
        boy.walkTo(boyHome[0], boyHome[2], sec(2.5));
      }
      if (boyState === 'back' && !boy.walking) {
        boyState = 'home';
        boy.face(-Math.PI / 2, sec(0.5));
        boy.do('idle');
      }

      const now = performance.now();
      if (now - hudAt > 90) {
        hudAt = now;
        updatePrompt();
        const who = net.office ? 'relay' : v1 ? 'register' : 'sounder';
        const pulled = net.office ? net.office.relay.operated.value : net.instrument.magnet.side === 'front';
        setLine(`${fmtAmps(model.lineCurrent.value)} · ${who} ${pulled ? 'pulled' : 'at rest'}`);
        setCopy(model.clerk.copy.slice(-20) || '—');
        setPhase(phaseText(d.phase, d.boyArrives, d.deliveredAt));
        autoBtn.textContent = model.autoRunning ? 'Stop the operator' : 'Let the operator send it';
      }
    },
    dispose() {
      for (const off of offs) off();
      journey?.dispose();
      layer.dispose();
    },
  };
}
