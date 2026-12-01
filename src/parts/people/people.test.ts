/**
 * Headless checks for the people part: the arm IK reaches, poses blend,
 * journeys keep the model's times, driven actions follow the model, seats put
 * the hips where they belong, roles pick the right props, the rig hangs
 * attached things from the right sockets.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Stage } from '../../bench/stage';
import type { PersonAction } from '../../contracts/view';
import { travelTime } from '../../core/carry';
import { Sim } from '../../core/sim';
import { days, hours } from '../../core/time';
import { newTrack, poseFor, type Act, type ActCtx } from './actions';
import { Figure } from './figure';
import { armIK, blend, chestToPelvis, DIM, FIGURE_H, headToChest, HIP_Y, L, neutral, newPose, P, pelvisHeight, pelvisToChest, wristInChest, type Pose } from './pose';
import { HELD, Kit, lookFor, Rig, type Look, type SeatKind } from './rig';
import { journeyClock, journeyProgress } from './schedule';

describe('pose', () => {
  it('a figure at scale 1 is about 0.30 m tall', () => {
    expect(FIGURE_H).toBeGreaterThan(0.29);
    expect(FIGURE_H).toBeLessThan(0.31);
    expect(pelvisHeight(neutral(newPose()))).toBeCloseTo(HIP_Y, 2);
  });

  it('arm IK puts the wrist on reachable targets, in either frame', () => {
    const p = neutral(newPose());
    p[P.spineBend] = 0.3;
    p[P.spineTwist] = -0.1;
    const w = { x: 0, y: 0, z: 0 };
    const c = { x: 0, y: 0, z: 0 };
    const targets: [number, number, number][] = [
      [-0.02, 0.03, 0.07],
      [0.0, 0.07, 0.1],
      [-0.05, 0.0, 0.03],
      [0.01, 0.1, 0.03],
    ];
    for (const s of [0, 1] as const)
      for (const [x, y, z] of targets) {
        const tx = s === 1 ? -x : x;
        armIK(p, s, tx, y, z, true);
        wristInChest(p, s, w);
        pelvisToChest(p, tx, y, z, c);
        expect(Math.hypot(w.x - c.x, w.y - c.y, w.z - c.z), `side ${s} → ${tx},${y},${z}`).toBeLessThan(1e-4);
      }
  });

  it('pelvis and chest frames are inverses', () => {
    const p = neutral(newPose());
    p[P.spineBend] = 0.4;
    p[P.spineTwist] = 0.2;
    p[P.spineSide] = -0.1;
    const a = pelvisToChest(p, 0.01, 0.05, 0.07, { x: 0, y: 0, z: 0 });
    const b = chestToPelvis(p, a.x, a.y, a.z, { x: 0, y: 0, z: 0 });
    expect(b.x).toBeCloseTo(0.01, 6);
    expect(b.y).toBeCloseTo(0.05, 6);
    expect(b.z).toBeCloseTo(0.07, 6);
  });

  it('unreachable targets give a straight arm pointing at them', () => {
    const p = neutral(newPose());
    armIK(p, 0, -DIM.shoulderW, DIM.chestLen, 1);
    expect(p[P.arm[0] + 3]).toBeLessThan(0.05); // elbow (nearly) straight
  });

  it('blending is a straight mix', () => {
    const a = neutral(newPose());
    const b = newPose().fill(1);
    const o = blend(newPose(), a, b, 0.25);
    for (let i = 0; i < P.N; i++) expect(o[i]).toBeCloseTo(a[i] + (1 - a[i]) * 0.25, 6);
  });
});

describe('journey schedule', () => {
  it('starts at 0, ends at 1 exactly at the arrival the model chose', () => {
    for (const by of ['foot', 'runner', 'donkey', 'horse', 'relay-riders', 'coach', 'ship', 'train', 'messenger-boy'] as const) {
      for (const km of [2, 29, 31, 95, 400]) {
        const dep = hours(3);
        const arr = dep + travelTime(km, by);
        expect(journeyProgress(dep, dep, arr, by)).toBe(0);
        expect(journeyProgress(arr, dep, arr, by)).toBe(1);
        let last = 0;
        for (let i = 0; i <= 200; i++) {
          const u = journeyProgress(dep + ((arr - dep) * i) / 200, dep, arr, by);
          expect(u).toBeGreaterThanOrEqual(last);
          last = u;
        }
      }
    }
  });

  it('walkers rest at night, so a day of walking covers about a day’s distance', () => {
    const arr = travelTime(95, 'foot'); // 3 days and a bit, 30 km a day
    // end of the first day's walking: 30 of 95 km
    expect(journeyProgress(hours(8), 0, arr, 'foot')).toBeCloseTo(30 / 95, 3);
    // resting overnight: no progress between 8 h and 24 h
    expect(journeyProgress(hours(20), 0, arr, 'foot')).toBeCloseTo(30 / 95, 3);
    expect(journeyClock(hours(20), 0, arr, 'foot').resting).toBe(true);
    expect(journeyClock(hours(26), 0, arr, 'foot').resting).toBe(false);
  });

  it('with a sim clock, walkers travel by day: setting out at midnight, they wait for morning', () => {
    const arr = travelTime(95, 'foot');
    expect(journeyProgress(hours(4), 0, arr, 'foot', 0)).toBe(0);
    expect(journeyClock(hours(4), 0, arr, 'foot', 0).resting).toBe(true);
    expect(journeyClock(hours(12), 0, arr, 'foot', 0).resting).toBe(false); // noon
    expect(journeyProgress(arr, 0, arr, 'foot', 0)).toBe(1);
  });

  it('an arrival the model puts in the night is still reached on time, walking after dark', () => {
    const arr = days(2); // what travelTime(60, 'foot') gives: two whole days
    expect(journeyProgress(hours(32), 0, arr, 'foot')).toBeLessThan(1);
    expect(journeyClock(hours(40), 0, arr, 'foot').resting).toBe(false);
    expect(journeyProgress(arr - 1, 0, arr, 'foot')).toBeLessThan(1);
    expect(journeyProgress(arr, 0, arr, 'foot')).toBe(1);
  });

  it('round-the-clock carriers move steadily', () => {
    const arr = days(2);
    expect(journeyProgress(days(1), 0, arr, 'ship')).toBeCloseTo(0.5, 6);
    expect(journeyClock(days(1), 0, arr, 'ship').resting).toBe(false);
  });

  it('counts the days of the journey', () => {
    const arr = travelTime(95, 'foot');
    expect(journeyClock(hours(30), 0, arr, 'foot').day).toBe(2);
    expect(journeyClock(hours(30), 0, arr, 'foot').days).toBe(4);
    expect(journeyClock(-hours(2), 0, arr, 'foot').phase).toBe('waiting');
    expect(journeyClock(arr + 1, 0, arr, 'foot').phase).toBe('arrived');
  });
});

// --- actions, seats, roles, the rig ------------------------------------------------------------------

const ALL_ACTIONS: Act[] = ['idle', 'write', 'read', 'walk', 'carry', 'key', 'listen', 'crank', 'type', 'press', 'look', 'hand-over', 'think', 'sleep', 'kneel', 'cut', 'phone', 'ride'];
const FPS = 60;

function ctxFor(look: Look): ActCtx {
  return { t: 0, dt: 0, gait: 0, amp: 0.4, run: 0, drive: null, down: null, look, k: [0.3, 1.1, 2.2, 0.7, 4.1, 5.3], typeHand: 0, lastDrive: 0, trk: newTrack() };
}

/** Pose an action frame by frame for `seconds`, the drive (and down) read each frame as a figure does. */
function run(o: Pose, c: ActCtx, act: Act, seconds: number, drive?: (t: number) => number, down?: (t: number) => number): Pose {
  const t0 = c.t;
  const n = Math.round(seconds * FPS);
  for (let i = 1; i <= n; i++) {
    c.t = t0 + i / FPS;
    c.dt = 1 / FPS;
    c.drive = drive ? drive(c.t) : null;
    c.down = down ? down(c.t) : null;
    poseFor(act, o, c);
  }
  return o;
}

/** A wrist in the pelvis frame. */
function wrist(o: Pose, s: 0 | 1): { x: number; y: number; z: number } {
  const w = wristInChest(o, s, { x: 0, y: 0, z: 0 });
  return chestToPelvis(o, w.x, w.y, w.z, { x: 0, y: 0, z: 0 });
}

describe('actions', () => {
  it('every action, standing or on every seat, driven or not, gives a finite pose', () => {
    const contract: PersonAction[] = ['idle', 'write', 'read', 'walk', 'carry', 'key', 'listen', 'crank', 'type', 'press', 'look', 'hand-over', 'think', 'sleep', 'kneel', 'cut', 'phone'];
    expect(ALL_ACTIONS).toEqual(expect.arrayContaining(contract));
    for (const seat of [null, 'stool', 'chair', 'bench', 'ground'] as const)
      for (const act of ALL_ACTIONS)
        for (const drive of [undefined, (t: number) => 0.5 + 0.5 * Math.sin(t * 3)]) {
          const look = lookFor('someone', seat ? `seated ${seat === 'ground' ? 'cross-legged' : `on a ${seat}`}` : 'clerk', undefined);
          const o = run(newPose(), ctxFor(look), act, 0.5, drive);
          for (let i = 0; i < P.N; i++) expect(Number.isFinite(o[i]), `${act} on ${seat ?? 'feet'}, channel ${i}`).toBe(true);
        }
  });

  it('write, driven: the pen hand sits where the model’s pen is along the line, and a new line starts lower', () => {
    const c = ctxFor(lookFor('a clerk', 'clerk', undefined));
    const o = newPose();
    let u = 0;
    run(o, c, 'write', 1, () => u);
    const a = wrist(o, 0);
    u = 0.5;
    run(o, c, 'write', 1, () => u);
    const m = wrist(o, 0);
    u = 1;
    run(o, c, 'write', 1, () => u);
    const b = wrist(o, 0);
    // along the line from the writer's left to right (+x to −x), 0.036 at scale 1
    expect(a.x - b.x).toBeGreaterThan(0.03);
    expect(a.x - b.x).toBeLessThan(0.042);
    expect(m.x).toBeLessThan(a.x);
    expect(m.x).toBeGreaterThan(b.x);
    // back to the start: the next line, a little nearer the writer
    u = 0;
    run(o, c, 'write', 1, () => u);
    const next = wrist(o, 0);
    expect(Math.abs(next.x - a.x)).toBeLessThan(0.004);
    expect(a.z - next.z).toBeGreaterThan(0.003);
    expect(c.trk.line).toBe(1);
  });

  it('write, driven letter by letter: the hand moves on with each letter, not on its own loop', () => {
    const c = ctxFor(lookFor('a clerk', 'clerk', undefined));
    const o = newPose();
    const letter = (t: number) => Math.min(27, Math.floor(t / 0.25)) / 27;
    const lifted = () => 0; // sampled with the nib up, so the letter-forming wiggle is still
    run(o, c, 'write', 0.6, letter, lifted);
    const x1 = wrist(o, 0).x;
    run(o, c, 'write', 2, letter, lifted);
    const x2 = wrist(o, 0).x;
    // 0.6 s is two letters in, 2.6 s ten: the hand has moved on by 8/27 of the line
    expect(x1 - x2).toBeGreaterThan(0.036 * (7 / 27));
    expect(x1 - x2).toBeLessThan(0.036 * (9 / 27));
  });

  it('a scribe’s reed follows the row and goes into the clay when the model presses it', () => {
    const c = ctxFor(lookFor('a scribe', 'scribe', undefined));
    const o = newPose();
    run(o, c, 'write', 1, () => 0.2, () => 0);
    const up = wristInChest(o, 0, { x: 0, y: 0, z: 0 });
    run(o, c, 'write', 0.5, () => 0.2, () => 1);
    const down = wristInChest(o, 0, { x: 0, y: 0, z: 0 });
    expect(up.y - down.y).toBeGreaterThan(0.005);
    run(o, c, 'write', 1, () => 0.9, () => 0);
    const far = wristInChest(o, 0, { x: 0, y: 0, z: 0 });
    expect(up.x - far.x).toBeGreaterThan(0.01); // along the tablet
  });

  it('a scribe’s reed presses once for each step of the drive when the model gives no press of its own', () => {
    const c = ctxFor(lookFor('a scribe', 'scribe', undefined));
    const o = newPose();
    const ys: number[] = [];
    const wedge = (t: number) => Math.floor(t / 0.5) / 9;
    for (let i = 0; i < 4 * FPS; i++) {
      run(o, c, 'write', 1 / FPS, wedge);
      ys.push(wristInChest(o, 0, { x: 0, y: 0, z: 0 }).y);
    }
    // count the dips: one per wedge (a step every half second, 7 steps after the first in 4 s)
    let dips = 0;
    const lo = Math.min(...ys);
    const hi = Math.max(...ys);
    let down = false;
    for (const y of ys) {
      if (!down && y < lo + 0.3 * (hi - lo)) {
        dips++;
        down = true;
      } else if (down && y > lo + 0.7 * (hi - lo)) down = false;
    }
    expect(dips).toBe(7);
  });

  it('kneel: on both knees with the shins on the floor, the working hand down at the floor', () => {
    const o = run(newPose(), ctxFor(lookFor('a reckoner', 'reckoner', undefined)), 'kneel', 2);
    const hip = pelvisHeight(o);
    expect(hip).toBeGreaterThan(0.03);
    expect(hip).toBeLessThan(0.06);
    for (const s of [0, 1] as const) {
      const l = P.leg[s];
      const knee = hip - DIM.thigh * Math.cos(o[l + L.flex]) * Math.cos(o[l + L.abd]);
      expect(knee).toBeGreaterThan(0.003); // the knee joint about a shin's thickness off the floor
      expect(knee).toBeLessThan(0.014);
    }
    expect(hip + wrist(o, 0).y).toBeLessThan(0.035);
    expect(hip + wrist(o, 0).y).toBeGreaterThan(0.005);
  });

  it('kneel even when seated: the seat is not used', () => {
    const look = lookFor('a clerk', 'seated clerk', undefined);
    const o = run(newPose(), ctxFor(look), 'kneel', 1);
    expect(o[P.seat]).toBe(0);
    expect(pelvisHeight(o)).toBeLessThan(0.06);
  });

  it('cut, driven: the blade hand is drawn back at 0 and pushed away at 1', () => {
    const c = ctxFor(lookFor('a counter', 'tally counter', undefined));
    const o = newPose();
    run(o, c, 'cut', 0.3, () => 0);
    const back = wrist(o, 0);
    run(o, c, 'cut', 0.3, () => 1);
    const away = wrist(o, 0);
    expect(away.z - back.z).toBeGreaterThan(0.02);
  });

  it('phone: the left hand holds the receiver at the ear and the right the stand at the mouth', () => {
    const o = run(newPose(), ctxFor(lookFor('a caller', 'caller', undefined)), 'phone', 3);
    const rc = HELD.receiver;
    const ear = headToChest(o, rc.x, rc.y, rc.z, { x: 0, y: 0, z: 0 });
    const left = wristInChest(o, 1, { x: 0, y: 0, z: 0 });
    expect(Math.hypot(left.x - ear.x, left.y - ear.y, left.z - ear.z)).toBeLessThan(0.025);
    const st = HELD.stand;
    const right = wristInChest(o, 0, { x: 0, y: 0, z: 0 });
    expect(Math.hypot(right.x - st.x, right.y - st.y, right.z - st.z)).toBeLessThan(0.012);
  });

  it('phone, driven: speaking leans in to the mouthpiece, listening leans the head to the receiver', () => {
    const c = ctxFor(lookFor('a caller', 'caller', undefined));
    const o = newPose();
    run(o, c, 'phone', 1, () => 1);
    const speaking = { tilt: o[P.tilt], bend: o[P.spineBend] };
    run(o, c, 'phone', 1, () => 0);
    expect(o[P.tilt]).toBeLessThan(speaking.tilt - 0.08);
    expect(o[P.spineBend]).toBeLessThan(speaking.bend);
  });
});

describe('seats', () => {
  const seated = (seat: SeatKind, act: Act = 'idle') => {
    const look = lookFor('someone', 'seated', undefined);
    look.seat = seat;
    return run(newPose(), ctxFor(look), act, 1);
  };

  it('a stool, a chair and a bench all put the hips at the seat height; the ground at the floor', () => {
    for (const seat of ['stool', 'chair', 'bench'] as const) expect(pelvisHeight(seated(seat))).toBeCloseTo(DIM.seatY, 6);
    expect(pelvisHeight(seated('ground'))).toBeCloseTo(DIM.groundY, 6);
  });

  it('cross-legged: the thighs turn out and the knees stay near the floor', () => {
    const o = seated('ground');
    for (const s of [0, 1] as const) {
      expect(o[P.leg[s] + L.twist]).toBeGreaterThan(1.2);
      expect(o[P.leg[s] + L.abd]).toBeGreaterThan(0.5);
    }
  });

  it('on the ground, hands that would hang through the floor rest on the knees', () => {
    for (const act of ['idle', 'sleep'] as const) {
      const o = seated('ground', act);
      for (const s of [0, 1] as const) expect(DIM.groundY + wrist(o, s).y, `${act} hand ${s}`).toBeGreaterThan(0.02);
    }
  });

  it('the old stool sit is unchanged', () => {
    const o = seated('stool', 'write');
    for (const s of [0, 1] as const) {
      expect(o[P.leg[s] + L.flex]).toBeCloseTo(1.5, 6);
      expect(o[P.leg[s] + L.knee]).toBeCloseTo(1.52, 6);
      expect(o[P.leg[s] + L.twist]).toBe(0);
    }
    expect(o[P.ground]).toBe(0);
  });
});

describe('roles', () => {
  it('a telegrapher or an operator wears the eyeshade; a telephone operator the headset instead', () => {
    for (const role of ['telegrapher', 'operator', 'seated operator', 'telegraph operator']) {
      const l = lookFor('x', role, undefined);
      expect(l.visor, role).toBe(true);
      expect(l.headset, role).toBe(false);
    }
    for (const role of ['telephone-operator', 'seated telephone operator', 'switchboard operator']) {
      const l = lookFor('x', role, undefined);
      expect(l.headset, role).toBe(true);
      expect(l.visor, role).toBe(false);
    }
  });

  it('seat hints, blades and telephones', () => {
    expect(lookFor('x', 'seated', undefined)).toMatchObject({ seated: true, seat: 'stool' });
    expect(lookFor('x', 'scribe cross-legged', undefined)).toMatchObject({ seated: true, seat: 'ground' });
    expect(lookFor('x', 'clerk seated on a chair', undefined)).toMatchObject({ seated: true, seat: 'chair' });
    expect(lookFor('x', 'seated on a bench', undefined)).toMatchObject({ seated: true, seat: 'bench' });
    expect(lookFor('x', 'clerk', undefined).seated).toBe(false);
    expect(lookFor('x', 'tally counter', undefined).blade).toBe('flint');
    expect(lookFor('x', 'monk', undefined).blade).toBe('knife');
    expect(lookFor('x', 'caller', undefined).phone).toBe('candlestick');
    expect(lookFor('x', 'handset caller', undefined).phone).toBe('handset');
  });
});

describe('the rig', () => {
  const world = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

  it('turns the neck and head as headToChest says (what is held at the ear stays at the ear)', () => {
    const kit = new Kit();
    const rig = new Rig(kit, lookFor('x', 'caller', undefined));
    const p = neutral(newPose());
    p[P.nod] = 0.3;
    p[P.turn] = -0.4;
    p[P.tilt] = 0.2;
    p[P.spineBend] = 0.25;
    rig.apply(p);
    const probe = new THREE.Object3D();
    probe.position.set(0.02, 0.03, 0.01);
    rig.head.add(probe);
    rig.root.updateMatrixWorld(true);
    const inChest = rig.spine.worldToLocal(world(probe));
    const h = headToChest(p, 0.02, 0.03, 0.01, { x: 0, y: 0, z: 0 });
    expect(Math.hypot(inChest.x - h.x, inChest.y - h.y, inChest.z - h.z)).toBeLessThan(1e-6);
    kit.dispose();
  });

  it('attach hangs things from sockets: a hat on the head, a tool in the fist, a badge on the chest', () => {
    const kit = new Kit();
    const rig = new Rig(kit, lookFor('x', 'clerk', undefined));
    rig.apply(neutral(newPose()));
    expect(rig.socket('head').parent).toBe(rig.head);
    expect(rig.socket('chest').parent).toBe(rig.spine);
    expect(rig.socket('right-hand').parent).toBe(rig.wrist[0]);
    expect(rig.socket('left-hand').parent).toBe(rig.wrist[1]);
    rig.root.updateMatrixWorld(true);
    // the hat line just below the top of the head; the fist just below the wrist, on the figure's right (−x)
    const hat = world(rig.socket('head'));
    expect(hat.y).toBeGreaterThan(FIGURE_H - 0.03);
    expect(hat.y).toBeLessThan(FIGURE_H - 0.012);
    const fist = world(rig.socket('right-hand'));
    expect(world(rig.wrist[0]).y - fist.y).toBeGreaterThan(0.007);
    expect(fist.x).toBeLessThan(0);
    kit.dispose();
  });

  it('a robe spreads over legs folded on the ground, and hangs again standing', () => {
    const kit = new Kit();
    const look = lookFor('x', 'scribe', undefined);
    const rig = new Rig(kit, look);
    look.seated = true;
    look.seat = 'ground';
    const c = ctxFor(look);
    rig.apply(run(newPose(), c, 'write', 0.5));
    expect(rig.hip[0].visible).toBe(false);
    look.seated = false;
    rig.apply(run(newPose(), c, 'idle', 0.5));
    expect(rig.hip[0].visible).toBe(true);
    // kneeling, the spread robe is stretched so its hem still reaches the floor
    rig.apply(run(newPose(), c, 'kneel', 1));
    rig.root.updateMatrixWorld(true);
    const low = rig.pelvis.children.find((ch) => ch.visible && ch.type === 'Group' && ch.children.length === 1)!;
    const box = new THREE.Box3().setFromObject(low);
    expect(box.min.y).toBeGreaterThan(-0.001);
    expect(box.min.y).toBeLessThan(0.004);
    kit.dispose();
  });

  it('the blade and the telephone are made only when first wanted, the rest of the set hidden', () => {
    const kit = new Kit();
    const rig = new Rig(kit, lookFor('x', 'caller', undefined));
    expect(rig.props.blade).toBeUndefined();
    expect(rig.props.receiver).toBeUndefined();
    rig.setProp('blade', false);
    expect(rig.props.blade).toBeUndefined();
    rig.setProp('receiver', true);
    expect(rig.props.receiver?.visible).toBe(true);
    expect(rig.props.stand?.visible).toBe(false);
    expect(rig.props.cord?.visible).toBe(false);
    expect(rig.props.handset).toBeUndefined(); // a candlestick caller has no handset
    rig.setProp('blade', true);
    expect(rig.props.blade?.visible).toBe(true);
    kit.dispose();
  });

  it('seat furniture by kind, none on the ground', () => {
    const kit = new Kit();
    const rig = new Rig(kit, lookFor('x', 'clerk', undefined));
    for (const seat of ['stool', 'chair', 'bench'] as const) {
      rig.ensureSeat(seat);
      expect(rig.props.seat?.name).toBe(seat);
    }
    rig.ensureSeat('ground');
    expect(rig.props.seat).toBeUndefined();
    kit.dispose();
  });

  it('a hand holds one thing: a station’s own tool in the right hand puts the figure’s blade away', () => {
    const kit = new Kit();
    const env = { stage: {} as Stage, sim: new Sim(), kit, forget() {} };
    const f = new Figure(env, { name: 'x', role: 'tally counter', label: false }, 0);
    f.do('cut');
    f.update(1, 1, 0, 0);
    f.update(2, 1, 0, 0); // props change halfway through the blend
    expect(f.rig.props.blade?.visible).toBe(true);
    const own = new THREE.Object3D();
    f.attach(own, 'right-hand');
    f.update(3, 1, 0, 0);
    expect(f.rig.props.blade?.visible).toBe(false);
    own.visible = false; // the station puts its own down: the figure's comes back
    f.update(4, 1, 0, 0);
    expect(f.rig.props.blade?.visible).toBe(true);
    f.dispose();
    kit.dispose();
  });

  it('the phone cord runs from the receiver’s foot to the back of the stand’s base', () => {
    const kit = new Kit();
    const rig = new Rig(kit, lookFor('x', 'caller', undefined));
    const p = run(newPose(), ctxFor(rig.look), 'phone', 1);
    rig.setProp('cord', true);
    rig.apply(p);
    const cord = rig.props.cord!;
    const first = cord.children[0] as THREE.Mesh;
    const last = cord.children[cord.children.length - 1] as THREE.Mesh;
    const rc = HELD.receiver;
    const d = new THREE.Vector3(...rc.dir).normalize().multiplyScalar(rc.len + 0.0006);
    const foot = headToChest(p, rc.x + d.x, rc.y + d.y, rc.z + d.z, { x: 0, y: 0, z: 0 });
    expect(first.position.distanceTo(new THREE.Vector3(foot.x, foot.y, foot.z))).toBeLessThan(1e-6);
    const end = new THREE.Vector3(0, last.scale.y, 0).applyQuaternion(last.quaternion).add(last.position);
    const st = HELD.stand;
    expect(end.distanceTo(new THREE.Vector3(st.x + 0.0012, st.y - st.below + 0.0024, st.z - 0.0068))).toBeLessThan(1e-5);
    kit.dispose();
  });
});
