/**
 * A figure's pose: every joint angle in one flat array, so blending two poses
 * is a loop. Pure maths, no three.js objects: the rig (rig.ts) applies a pose
 * to its joints, the actions (actions.ts) write poses.
 *
 * Frames (figure units, a 0.30 m figure at scale 1; the figure faces +z):
 *  - pelvis frame: origin between the hip joints, y up, z forward, +x is the
 *    figure's LEFT (so its right hand is on the -x side).
 *  - chest frame: origin at the waist pivot (DIM.spineY above the hips), turned
 *    with the spine. Things held against the body (a page, a bundle) live here.
 *
 * Angle conventions (radians): flexion forward is positive for hips and
 * shoulders, knees and elbows bend positive, abduction outward is positive on
 * both sides, an arm's `twist` turns the forearm's bend toward the body's
 * midline, a leg's `twist` turns the thigh outward about its own length (the
 * knees fall open, as when sitting cross-legged), nod forward / turn to the
 * figure's left / tilt the top of the head to its right are positive.
 *
 *  - head frame: the head joint (DIM.neck above the top of the neck), turned
 *    with the head; the centre of the head is DIM.headCY above it. Things
 *    worn or held at the head (a receiver at the ear) live here.
 */

/** Body measurements in metres for a figure at scale 1 (about 0.30 m tall). */
export const DIM = {
  footH: 0.012, // ankle above the sole
  shin: 0.066,
  thigh: 0.07,
  hipW: 0.0155, // half the distance between the hip joints
  spineY: 0.03, // waist pivot above the hip joints
  chestLen: 0.062, // waist pivot to the shoulder line
  shoulderW: 0.0355, // half the distance between the shoulder joints
  neck: 0.008,
  headR: 0.0225,
  headCY: 0.0255, // head centre above the top of the neck
  upperArm: 0.061,
  forearm: 0.055,
  seatY: 0.081, // hip joints above the ground when seated on a stool, a chair or a bench
  groundY: 0.016, // hip joints above the ground when sitting cross-legged on the ground
} as const;

export const HIP_Y = DIM.footH + DIM.shin + DIM.thigh; // 0.148
export const FIGURE_H = HIP_Y + DIM.spineY + DIM.chestLen + DIM.neck + DIM.headCY + DIM.headR * 1.12; // ≈ 0.30

/** Index 0 is the figure's right side (x < 0), 1 its left. */
export const SIDE = [-1, 1] as const;
export type Side = 0 | 1;

/** Offsets into a Pose. */
export const P = {
  rootX: 0,
  rootZ: 1,
  lift: 2,
  pelvisTilt: 3,
  pelvisTwist: 4,
  spineBend: 5,
  spineTwist: 6,
  spineSide: 7,
  shrug: 8,
  nod: 9,
  turn: 10,
  tilt: 11,
  arm: [12, 18] as const,
  leg: [24, 29] as const,
  /** 0 standing, 1 seated (the hips at DIM.seatY). */
  seat: 34,
  /** With seat 1: 0 on a seat, 1 on the ground (the hips at DIM.groundY). */
  ground: 35,
  N: 36,
} as const;

/** Per-arm offsets from P.arm[side]. */
export const A = { flex: 0, abd: 1, twist: 2, elbow: 3, wrist: 4, wristTwist: 5 } as const;
/** Per-leg offsets from P.leg[side]. */
export const L = { flex: 0, abd: 1, knee: 2, ankle: 3, twist: 4 } as const;

export type Pose = Float32Array;

export function newPose(): Pose {
  return new Float32Array(P.N);
}

/** Standing at rest: arms hanging a little away from the body, knees soft. */
export function neutral(p: Pose): Pose {
  p.fill(0);
  for (const s of [0, 1] as const) {
    const a = P.arm[s];
    p[a + A.flex] = 0.04;
    p[a + A.abd] = 0.11;
    p[a + A.twist] = 0.12;
    p[a + A.elbow] = 0.16;
    p[a + A.wrist] = 0.05;
    const l = P.leg[s];
    p[l + L.knee] = 0.04;
    p[l + L.abd] = 0.025;
  }
  return p;
}

/** out = a + (b - a) * w, joint by joint. */
export function blend(out: Pose, a: Pose, b: Pose, w: number): Pose {
  for (let i = 0; i < P.N; i++) out[i] = a[i] + (b[i] - a[i]) * w;
  return out;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);

/** Vertical reach of one leg from hip joint to sole, for keeping the lower foot on the ground. */
export function legReach(p: Pose, s: Side): number {
  const l = P.leg[s];
  const flex = p[l + L.flex];
  const ca = Math.cos(p[l + L.abd]);
  return (DIM.thigh * Math.cos(flex) + DIM.shin * Math.cos(flex - p[l + L.knee])) * ca + DIM.footH;
}

/** Height of the hip joints above the ground for this pose: standing on the lower foot, or seated (on a seat or on the ground). */
export function pelvisHeight(p: Pose): number {
  const stand = Math.max(legReach(p, 0), legReach(p, 1));
  return stand + (DIM.seatY - stand) * p[P.seat] + (DIM.groundY - DIM.seatY) * p[P.ground] + p[P.lift];
}

// --- arm IK -----------------------------------------------------------------------------

type V3 = { x: number; y: number; z: number };
const tv: V3 = { x: 0, y: 0, z: 0 };

function rotX(v: V3, a: number): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const y = v.y * c - v.z * s;
  v.z = v.y * s + v.z * c;
  v.y = y;
}
function rotY(v: V3, a: number): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const x = v.x * c + v.z * s;
  v.z = -v.x * s + v.z * c;
  v.x = x;
}
function rotZ(v: V3, a: number): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const x = v.x * c - v.y * s;
  v.y = v.x * s + v.y * c;
  v.x = x;
}

/** A point in the pelvis frame, expressed in the chest frame of this pose (undoing the spine's turn). */
export function pelvisToChest(p: Pose, x: number, y: number, z: number, out: V3): V3 {
  out.x = x;
  out.y = y - DIM.spineY;
  out.z = z;
  // the spine is Euler 'YXZ' (R = Ry·Rx·Rz); undo it in reverse
  rotY(out, -p[P.spineTwist]);
  rotX(out, -p[P.spineBend]);
  rotZ(out, -p[P.spineSide]);
  return out;
}

/**
 * A point in the head frame, expressed in the chest frame of this pose (the
 * neck and head turn as the rig turns them: 35% at the neck, 65% at the head).
 */
export function headToChest(p: Pose, x: number, y: number, z: number, out: V3): V3 {
  out.x = x;
  out.y = y;
  out.z = z;
  // each joint is Euler 'YXZ' (R = Ry·Rx·Rz)
  rotZ(out, p[P.tilt] * 0.65);
  rotX(out, p[P.nod] * 0.65);
  rotY(out, p[P.turn] * 0.65);
  out.y += DIM.neck;
  rotZ(out, p[P.tilt] * 0.35);
  rotX(out, p[P.nod] * 0.35);
  rotY(out, p[P.turn] * 0.35);
  out.y += DIM.chestLen;
  return out;
}

/** A point in the chest frame, expressed in the pelvis frame. */
export function chestToPelvis(p: Pose, x: number, y: number, z: number, out: V3): V3 {
  out.x = x;
  out.y = y;
  out.z = z;
  rotZ(out, p[P.spineSide]);
  rotX(out, p[P.spineBend]);
  rotY(out, p[P.spineTwist]);
  out.y += DIM.spineY;
  return out;
}

const DEFAULT_POLE: [number, number, number] = [0.45, -0.55, -0.75];

/**
 * Two-bone IK for one arm: put the WRIST at (x, y, z) and write the shoulder
 * and elbow angles into the pose. The target is in the chest frame, or in the
 * pelvis frame with `pelvis = true` (desk work: the desk doesn't move when you
 * lean). `pole` says roughly where the elbow points, in the chest frame with x
 * mirrored per side (+x = outward). Unreachable targets get the closest reach.
 */
export function armIK(p: Pose, s: Side, x: number, y: number, z: number, pelvis = false, pole: readonly [number, number, number] = DEFAULT_POLE): void {
  const side = SIDE[s];
  const t = pelvis ? pelvisToChest(p, x, y, z, tv) : ((tv.x = x), (tv.y = y), (tv.z = z), tv);
  // relative to the shoulder joint
  let qx = t.x - side * DIM.shoulderW;
  let qy = t.y - (DIM.chestLen + p[P.shrug]);
  let qz = t.z;
  const a = DIM.upperArm;
  const b = DIM.forearm;
  let d = Math.hypot(qx, qy, qz);
  if (d < 1e-6) {
    qy = -1e-3;
    d = 1e-3;
  }
  const nx = qx / d;
  const ny = qy / d;
  const nz = qz / d;
  d = clamp(d, Math.abs(a - b) + 1e-4, a + b - 1e-5);
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  // elbow direction: the pole, made perpendicular to the shoulder→wrist line
  let wx = pole[0] * side;
  let wy = pole[1];
  let wz = pole[2];
  const dot = wx * nx + wy * ny + wz * nz;
  wx -= dot * nx;
  wy -= dot * ny;
  wz -= dot * nz;
  let wl = Math.hypot(wx, wy, wz);
  if (wl < 1e-6) {
    // pole along the reach: pick any perpendicular (downward-ish)
    wx = 0;
    wy = -nz;
    wz = ny;
    wl = Math.hypot(wx, wy, wz) || 1;
  }
  wx /= wl;
  wy /= wl;
  wz /= wl;
  // elbow position and the two bone directions
  const ex = nx * a * cosA + wx * a * sinA;
  const ey = ny * a * cosA + wy * a * sinA;
  const ez = nz * a * cosA + wz * a * sinA;
  const ux = ex / a;
  const uy = ey / a;
  const uz = ez / a;
  let fx = nx * d - ex;
  let fy = ny * d - ey;
  let fz = nz * d - ez;
  const fl = Math.hypot(fx, fy, fz) || 1;
  fx /= fl;
  fy /= fl;
  fz /= fl;
  // shoulder Euler 'XZY': upper arm = (side·sin abd, -cos abd·cos flex, cos abd·sin flex)
  const abd = Math.asin(clamp(side * ux, -1, 1));
  const flex = Math.atan2(uz, -uy);
  const elbow = Math.acos(clamp(ux * fx + uy * fy + uz * fz, -1, 1));
  // twist: the forearm in the shoulder's own frame (undo flex, then abduction)
  tv.x = fx;
  tv.y = fy;
  tv.z = fz;
  rotX(tv, flex);
  rotZ(tv, -side * abd);
  const psi = elbow > 1e-3 ? Math.atan2(tv.x, tv.z) : 0;
  const o = P.arm[s];
  p[o + A.flex] = flex;
  p[o + A.abd] = abd;
  p[o + A.twist] = -side * psi;
  p[o + A.elbow] = elbow;
}

/**
 * Forward kinematics for checking: where the wrist ends up (chest frame) for
 * the arm angles in the pose. Used by the tests.
 */
export function wristInChest(p: Pose, s: Side, out: V3): V3 {
  const side = SIDE[s];
  const o = P.arm[s];
  const flex = p[o + A.flex];
  const abd = p[o + A.abd];
  const psi = -side * p[o + A.twist];
  const el = p[o + A.elbow];
  // forearm in the shoulder frame, then the whole arm through the shoulder rotation
  out.x = 0;
  out.y = -DIM.forearm * Math.cos(el);
  out.z = DIM.forearm * Math.sin(el);
  out.y -= DIM.upperArm;
  rotY(out, psi);
  rotZ(out, side * abd);
  rotX(out, -flex);
  out.x += side * DIM.shoulderW;
  out.y += DIM.chestLen + p[P.shrug];
  return out;
}
