/**
 * M1's bench. Two flat work stones with a fire between them; on the left one
 * the bone and your flint blade, on the right the second person's place and
 * their own blade; behind, a painted sky with the sun, the stars and the moon
 * through the days.
 *
 *   you (left)          the hearth          the second person (right)
 *   stone · bone · blade                      stone · blade
 *                  the sky screen at the back
 *
 * Hold the space bar (or press on the bone) and your figure saws the notch,
 * holding the one flint blade there is (the bench's own, attached to its right
 * hand, its arm reaching the blade's back in the notch). Everything poses from
 * the model: the blade's stroke, the notches' depth, the bone crossing between
 * the stones.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import type { PersonAction } from '../../contracts/view';
import { Motion } from '../../core/motion';
import { formatDuration, formatTimeOfDay, sec } from '../../core/time';
import { glowMaterial, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { buildBladeView, buildBoneView, type BladeView, type BoneView } from '../../parts/writing';
import type { NotchedBone } from '../../parts/writing/bone/model';
import { HANDOVER_TIME, nightfall, type TallyModel } from './model';
import { buildSky } from './sky';
import './m1.css';

type V3 = [number, number, number];

const YOU: V3 = [-0.24, 0, -0.1];
const YOUR_STONE: V3 = [-0.24, 0, -0.018];
const SECOND: V3 = [0.24, 0, -0.1];
const SECOND_STONE: V3 = [0.24, 0, -0.018];
const STONE_TOP = 0.158;
const HEARTH: V3 = [0, 0, 0.06];
const SKY_AT: V3 = [0, 0.52, -0.56];

function workStone(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'work stone';
  const geo = new THREE.DodecahedronGeometry(0.1, 0);
  geo.scale(0.82, 0.79, 0.52);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0.05) pos.setY(i, 0.062 + (pos.getY(i) - 0.062) * 0.12); // a flattish top
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat('stone'));
  m.position.y = STONE_TOP - 0.07;
  m.castShadow = true;
  m.receiveShadow = true;
  g.add(m);
  return g;
}

function hearth(): { group: THREE.Group; flames: THREE.Mesh[]; light: THREE.PointLight; glow: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  group.name = 'hearth';
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.014, 0), mat('stone'));
    st.position.set(Math.cos(a) * 0.05, 0.008, Math.sin(a) * 0.05);
    st.rotation.set(a, a * 2, 0);
    st.castShadow = true;
    group.add(st);
  }
  for (let i = 0; i < 4; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, 0.075, 6), mat('walnut'));
    log.rotation.z = Math.PI / 2;
    log.rotation.y = (i * Math.PI) / 4;
    log.position.y = 0.008;
    group.add(log);
  }
  const glow = glowMaterial(0xff8a3a, 1.6);
  const flames: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.012 - i * 0.002, 0.05 - i * 0.01, 7), glow);
    f.position.set((i - 1) * 0.012, 0.03, (i % 2) * 0.008);
    group.add(f);
    flames.push(f);
  }
  const light = new THREE.PointLight(0xff9a4a, 0, 1.4, 1.6);
  light.position.set(0, 0.08, 0);
  group.add(light);
  return { group, flames, light, glow };
}

export function buildTallyView(ctx: ViewContext, model: TallyModel): StationView {
  const { stage, hud, people, sim, audio } = ctx;
  const root = new THREE.Group();
  root.name = 'm1';
  stage.root.add(root);

  // ---- the places ---------------------------------------------------------------------------------------------
  const yourStone = workStone();
  yourStone.position.set(...YOUR_STONE);
  const secondStone = workStone();
  secondStone.position.set(...SECOND_STONE);
  secondStone.rotation.y = 0.25;
  root.add(yourStone, secondStone);
  const fire = hearth();
  fire.group.position.set(...HEARTH);
  root.add(fire.group);
  const sky = buildSky(stage, model.moon);
  sky.group.position.set(...SKY_AT);
  root.add(sky.group);

  // ---- the bone (rebuilt if the message takes a fresh one) and the two blades ------------------------------------
  let shownBone: NotchedBone | null = null;
  let boneView: BoneView | null = null;
  let spareView: BoneView | null = null;
  const boneMove = new Motion(sim, 0); // 0 on your stone, 1 on the second person's
  const bonePlace = (u: number): THREE.Vector3 => {
    const a = new THREE.Vector3(YOUR_STONE[0] + 0.01, STONE_TOP, YOUR_STONE[2] + 0.02);
    const b = new THREE.Vector3(SECOND_STONE[0] - 0.01, STONE_TOP, SECOND_STONE[2] + 0.02);
    const p = a.lerp(b, u);
    p.y += Math.sin(Math.PI * u) * 0.06; // carried across, a little raised
    return p;
  };
  const syncBone = () => {
    if (shownBone === model.bone) return;
    shownBone = model.bone;
    if (boneView) {
      root.remove(boneView.object);
      boneView.dispose();
    }
    boneView = buildBoneView(stage, model.bone, { name: 'bone', notchScale: 1.5 });
    root.add(boneView.object);
    boneView.setInside(stage.mode === 'inside');
    stage.interact(boneView.object, { cursor: 'pointer', onDown: () => model.press(true), onUp: () => model.press(false) });
    boneMove.set(model.holder === 'second' ? 1 : 0);
    if (model.spare && !spareView) {
      spareView = buildBoneView(stage, model.spare, { name: 'the day count, set aside', notchScale: 1.5 });
      spareView.object.position.set(YOUR_STONE[0] - 0.06, 0.004, YOUR_STONE[2] + 0.17);
      spareView.object.rotation.y = 0.4;
      root.add(spareView.object);
    }
  };
  syncBone();

  /**
   * Each cutter's one flint: resting on their stone, or in their right hand while they cut. In
   * the hand it is placed where the notch is being sawn (`want`, the world pose worked out from
   * the bone each frame), and the arm reaches the blade's back (`grip`), so the hand holds the
   * real blade at the notch; the figure's own flake stays hidden while it does (a hand holds
   * one thing).
   */
  interface HeldBlade {
    cutter: TallyModel['you'];
    view: BladeView;
    rest: THREE.Vector3;
    held: boolean;
    want: THREE.Matrix4;
    grip: THREE.Vector3;
  }
  const blade = (cutter: TallyModel['you'], name: string, rest: THREE.Vector3): HeldBlade => ({ cutter, view: buildBladeView(stage, cutter.blade, { name }), rest, held: false, want: new THREE.Matrix4(), grip: new THREE.Vector3() });
  const bladeViews: HeldBlade[] = [
    blade(model.you, 'blade', new THREE.Vector3(YOUR_STONE[0] - 0.05, STONE_TOP + 0.004, YOUR_STONE[2] + 0.055)),
    blade(model.second, 'second blade', new THREE.Vector3(SECOND_STONE[0] + 0.04, STONE_TOP + 0.004, SECOND_STONE[2] + 0.05)),
  ];
  for (const b of bladeViews) {
    b.view.object.position.copy(b.rest);
    b.view.object.rotation.set(-Math.PI / 2, 0, 0.3);
    root.add(b.view.object);
  }
  const boneLabel = stage.label(root, '', { offset: [YOUR_STONE[0], STONE_TOP + 0.07, YOUR_STONE[2]], className: 'm1-reading', inside: true });

  // ---- the people ------------------------------------------------------------------------------------------------
  // 'counter' gives each a flint flake to cut with, but each holds the bench's own blade instead (attached below)
  const you = people.figure({ name: 'you', role: 'counter', color: '#8a5a38', position: YOU }) as PersonFigureExt;
  const second = people.figure({ name: 'the second person', role: 'counter', color: '#4f6274', position: SECOND }) as PersonFigureExt;
  const figureOf = (b: HeldBlade): PersonFigureExt => (b.cutter === model.you ? you : second);
  // the blade's back, where the fingers hold it (blade space), and the wrist about 9 mm above the fist
  const GRIP = new THREE.Vector3(-0.008, 0.008, 0);
  const WRIST_OVER_FIST = 0.0092;
  const IN_NOTCH = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0));
  const ONE = new THREE.Vector3(1, 1, 1);
  const notchTool = new THREE.Object3D();
  const toHand = new THREE.Matrix4();
  // after the people have posed this frame: put each held blade where it cuts, inside the hand that holds it
  stage.onFrame(() => {
    for (const b of bladeViews) {
      const o = b.view.object;
      if (!b.held || !o.parent) continue;
      o.parent.updateWorldMatrix(true, false);
      toHand.copy(o.parent.matrixWorld).invert().multiply(b.want).decompose(o.position, o.quaternion, o.scale);
    }
  });
  const doing = new Map<PersonFigureExt, string>();
  const act = (f: PersonFigureExt, a: PersonAction, drive?: () => number) => {
    const key = a + (drive ? '*' : '');
    if (doing.get(f) === key) return;
    doing.set(f, key);
    f.do(a, drive ? { drive } : undefined);
  };

  // ---- cameras -------------------------------------------------------------------------------------------------------
  stage.addView('The bench', { position: [0, 0.5, 1.02], target: [0, 0.3, -0.2] });
  stage.addView('You and the bone', { position: [-0.1, 0.4, 0.42], target: [-0.23, 0.17, -0.06] });
  stage.addView('The bone', { position: [YOUR_STONE[0] + 0.05, STONE_TOP + 0.1, YOUR_STONE[2] + 0.14], target: [YOUR_STONE[0] + 0.005, STONE_TOP + 0.004, YOUR_STONE[2] + 0.02] });
  stage.addView('The second person', { position: [SECOND_STONE[0] - 0.05, STONE_TOP + 0.16, SECOND_STONE[2] + 0.26], target: [SECOND_STONE[0], STONE_TOP, SECOND_STONE[2]] });
  stage.addView('The sky', { position: [0, 0.5, 0.5], target: [SKY_AT[0], SKY_AT[1], SKY_AT[2]] });
  stage.setView('The bench', false);

  // ---- HUD -----------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'The count', corner: 'tr', className: 'm1-hud' });
  const tallyEl = document.createElement('div');
  tallyEl.className = 'm1-tally';
  panel.append(tallyEl);
  const setNights = hud.readout(panel, 'Nights passed', '');
  const setMoon = hud.readout(panel, 'Moon', '');
  const setTonight = hud.readout(panel, 'Tonight', '');
  const setHolder = hud.readout(panel, 'Bone', '');
  const hint = document.createElement('div');
  hint.className = 'm1-hint';
  hint.textContent = 'Hold the space bar, or press on the bone, to saw a notch.';
  panel.append(hint);
  const btns = document.createElement('div');
  btns.className = 'm1-buttons';
  panel.append(btns);
  const cutBtn = hud.button(btns, 'Cut a notch', () => model.you.cutNotch(false, () => {}), { title: 'Your figure saws one whole notch' });
  const keepBtn = hud.button(btns, 'Keep count each night', () => model.keepCount(!model.keepingCount), { title: 'Your figure cuts the day’s notch at every nightfall' });
  const handBtn = hud.button(btns, 'Hand the bone over', () => model.handOver(), { primary: true, title: 'The second person carries the count on from the bone alone' });

  stage.keys.on(' ', { down: (e) => !e.repeat && model.press(true), up: () => model.press(false) });

  // ---- sounds: a scrape for each stroke, quiet when the clock runs fast ----------------------------------------------
  let rate = 1;
  let lastScrape = 0;
  const offs: (() => void)[] = [];
  for (const c of [model.you, model.second])
    offs.push(
      c.blade.stroked.on(() => {
        const now = performance.now();
        if (rate > 3 || now - lastScrape < 60) return;
        lastScrape = now;
        audio.noise(0.12, { volume: 0.05 });
      }),
    );

  const onMode = (m: string) => {
    boneView?.setInside(m === 'inside');
    spareView?.setInside(m === 'inside');
  };
  stage.onMode(onMode);

  // ---- every frame ---------------------------------------------------------------------------------------------------
  let lastSim = sim.now;
  let skyAt = -Infinity;
  let skyWall = 0;
  let animT = 0;
  let hudAt = 0;
  let handing = -1;
  return {
    frame(dt) {
      const simDt = Math.max(0, sim.now - lastSim) / 1e6;
      lastSim = sim.now;
      rate = dt > 0 ? simDt / dt : 1;
      animT += Math.min(simDt, dt * 3);
      syncBone();
      const hour = sim.timeOfDay() ?? 18;

      // the sky: redrawn as the time of day moves (at most twenty times a second)
      const wall = performance.now();
      if (Math.abs(sim.now - skyAt) > 2e8 && wall - skyWall > 120) {
        skyAt = sim.now;
        skyWall = wall;
        sky.draw(sim.now, hour);
      }
      // the fire burns at night
      const night = hour < 6.3 || hour > 17.7 ? 1 : 0;
      fire.light.intensity = night * (0.5 + 0.12 * Math.sin(animT * 9) + 0.08 * Math.sin(animT * 23));
      fire.glow.emissiveIntensity = 0.4 + night * 1.4;
      fire.flames.forEach((f, i) => (f.scale.y = 0.8 + 0.25 * Math.sin(animT * (7 + i * 3) + i)));

      // the bone: on your stone, crossing, or on the second person's
      if (model.holder === 'passing' && handing < 0) {
        handing = sim.now;
        boneMove.go(1, HANDOVER_TIME, 'inOut');
      }
      if (model.holder !== 'passing') handing = -1;
      const bv = boneView!;
      bv.object.position.copy(bonePlace(boneMove.at()));
      bv.object.rotation.y = boneMove.at() * 0.25;
      bv.update();
      spareView?.update();

      // the blades: in the cutter's hand and in the notch while cutting, resting on the stone otherwise
      bv.object.updateWorldMatrix(true, false);
      for (const b of bladeViews) {
        const o = b.view.object;
        const fig = figureOf(b);
        const cutting = b.cutter.blade.busy || (model.bone.cutting && model.bone.heldBy === b.cutter.who && b.cutter.busy);
        if (cutting && model.bone.heldBy === b.cutter.who) {
          // where it cuts: its edge in the notch under way, drawn to and fro along it as the model's edge goes
          const i = model.bone.cutting ? model.bone.cutting.index : Math.max(0, model.bone.notches.length - 1);
          bv.poseTool(notchTool, i, b.cutter.blade.edge.at(), 0);
          notchTool.position.y -= b.view.edgePoint.y * 0.95;
          b.want.compose(notchTool.position, IN_NOTCH, ONE).premultiply(bv.object.matrixWorld);
          b.grip.copy(GRIP).applyMatrix4(b.want);
          b.grip.y += WRIST_OVER_FIST;
          if (!b.held) {
            b.held = true;
            fig.attach(o, 'right-hand');
            fig.reach(() => b.grip);
          }
        } else {
          if (b.held) {
            b.held = false;
            fig.reach(null);
          }
          if (o.parent !== root) root.add(o);
          o.position.copy(b.rest);
          o.rotation.set(-Math.PI / 2, 0, b === bladeViews[0] ? 0.3 : -0.5);
          o.scale.setScalar(1);
        }
      }

      // the people
      const sleepy = hour >= 22.5 || hour < 5.5;
      if (model.holder === 'passing') {
        you.face(Math.PI / 2, sec(0.4));
        second.face(-Math.PI / 2, sec(0.4));
        act(you, 'hand-over');
        act(second, 'hand-over');
      } else {
        const youCut = model.you.blade.busy || model.you.busy;
        const secondCut = model.second.blade.busy || model.second.busy;
        you.face(0, sec(0.5));
        second.face(0, sec(0.5));
        // sawing the notch: the right hand draws the blade back and pushes it, as the model's edge goes
        if (youCut) act(you, 'cut', () => model.you.blade.drive());
        else act(you, sleepy ? 'sleep' : model.holder === 'second' ? 'look' : 'idle');
        if (secondCut) act(second, 'cut', () => model.second.blade.drive());
        else if (model.holder === 'second' && model.secondRead !== null && sim.now - (model.handedOverAt ?? 0) < HANDOVER_TIME + sec(8)) act(second, 'think');
        else act(second, sleepy ? 'sleep' : 'idle');
      }

      // the HUD
      if (wall - hudAt > 90) {
        hudAt = wall;
        const m = model;
        tallyEl.textContent = m.bone.read() || '·';
        const nights = m.nights();
        setNights(m.purpose === 'days' ? `${nights} (full moon on night ${m.fullMoonNight + 1})` : 'counting letters');
        setMoon(`${m.moon.phaseName(sim.now)}, ${Math.round(m.moon.lit(sim.now) * 100)}% lit`);
        const tod = formatTimeOfDay(hour);
        if (m.purpose !== 'days') setTonight(`a notch per letter · ${tod}`);
        else if (m.countMatches()) setTonight(`count is right · ${tod}`);
        else if (m.bone.count < nights) setTonight(`a notch is due · ${tod}`);
        else setTonight(`next notch at nightfall (${formatTimeOfDay(19)}) · ${tod}`);
        const st = m.stats();
        setHolder(
          m.holder === 'you'
            ? `in your hand${st.perNotch !== null ? ` · ${formatDuration(st.perNotch)} a notch` : ''}`
            : m.holder === 'passing'
              ? 'passing to the second person'
              : m.secondDone
                ? 'the full moon: the count is finished'
                : `the second person has it (read ${m.secondRead ?? '…'})`,
        );
        const mine = m.holder === 'you';
        cutBtn.disabled = !mine;
        keepBtn.disabled = !mine;
        handBtn.disabled = !mine;
        keepBtn.textContent = m.keepingCount ? 'Stop keeping count' : 'Keep count each night';
        boneLabel.set(`the bone says: ${m.bone.count || 'nothing'}${m.bone.count ? ' (of something)' : ''}`);
        // a nudge once the notch is due and nobody is cutting
        if (m.purpose === 'days' && mine && !m.keepingCount && m.bone.count < nights && sim.now > nightfall(nights - 1) + sec(2) && !m.you.busy) hint.textContent = 'Nightfall: cut today’s notch (hold the space bar).';
        else hint.textContent = mine ? 'Hold the space bar, or press on the bone, to saw a notch.' : 'Run the clock at 1 h/s or 1 day/s to see the count carried on.';
      }
    },
    dispose() {
      for (const off of offs) off();
      boneView?.dispose();
      spareView?.dispose();
      for (const b of bladeViews) b.view.dispose();
      boneLabel.dispose();
    },
  };
}
