/**
 * What each action looks like: a function from time to a pose. Every loop is
 * driven by the figure's animation clock, which is SIMULATED time (capped when
 * the clock runs very fast, so a walk doesn't strobe), so pause and slow motion
 * just work. Hand positions are given as targets and reached with arm IK
 * (pose.ts); desk work uses the pelvis frame, things held against the body the
 * chest frame.
 *
 * How each reads (the figure faces +z):
 *  idle       breathing, a slow weight shift from foot to foot, looking about
 *  write      bent over a desk, pen hand travelling along a line and back, the
 *             other hand steadying the page; a scribe instead holds a clay
 *             tablet up in one hand and presses wedges into it with a reed.
 *             Driven, the hand sits where the model's pen is along the line
 *             (0–1), forms each letter as the pen moves on, and lifts back to
 *             start each new line one line further down
 *  read       a page held in both hands, eyes running along the lines, a page turned now and then
 *  walk/carry a walk cycle (a run when fast); carrying holds a tied bundle in both arms
 *  key        wrist tapping a telegraph key in a real Morse rhythm
 *  listen     head cocked, hand cupped behind the ear, nodding at each click
 *  crank      one hand turning a crank in a full circle, the body rocking with it
 *  type       both hands at a keyboard, fingers striking alternately
 *  press      both hands pushing down on a lever or platen, leaning in, knees dipping
 *  look       leaning in to an eyepiece, one hand steadying it
 *  hand-over  arm held out with a letter (or a tablet) to give
 *  think      hand to chin, the other arm across the waist
 *  sleep      dozing on the feet: head dropped, slow deep breaths
 *  kneel      on both knees, sitting back toward the heels, bent over work on
 *             the floor: one hand moving counters about, the other steadying
 *  cut        bent over work held in the left hand, the right drawing a blade
 *             to and fro along it, stopping now and then to look at the cut
 *  phone      a candlestick telephone: the stand held up to the mouth in the
 *             right hand, the receiver at the left ear; speaking (little nods
 *             with the syllables) and listening (head leaning to the receiver)
 *             by turns. A one-piece handset at the ear and mouth instead for
 *             the 'handset' role; a telephone operator's headset leaves both
 *             hands at the board
 *
 * Sitting (look.seated) folds the legs for whatever the action is: on a stool,
 * a chair or a bench the hips rest on the seat; on the ground the legs cross
 * and hands that would hang to the floor rest on the knees.
 */
import type { PersonAction } from '../../contracts/view';
import { A, armIK, chestToPelvis, clamp, headToChest, L, neutral, P, pelvisHeight, smoothstep, SIDE, wristInChest, type Pose, type Side } from './pose';
import { HELD, type Look } from './rig';

/** The public actions, plus 'ride' for the riders on journey maps. */
export type Act = PersonAction | 'ride';

/** Following a driven position along a line (write, kneel); kept per figure, reset when the action changes. */
export interface Track {
  act: Act | null;
  /** The last driven value, and the hand's smoothed position following it. */
  u: number;
  su: number;
  /** Lines started since the action began (the hand moves down a line each time). */
  line: number;
  /** Animation time of the last change in the drive, and of the last press it set off. */
  stepAt: number;
  tapAt: number;
}

export function newTrack(): Track {
  return { act: null, u: NaN, su: NaN, line: 0, stepAt: -1e9, tapAt: -1e9 };
}

export interface ActCtx {
  /** Animation time, seconds, offset per figure. */
  t: number;
  /** Animation seconds since the last frame. */
  dt: number;
  /** Gait phase in cycles (one cycle is two steps). */
  gait: number;
  /** Hip swing amplitude (radians) and how much of a run the gait is (0–1). */
  amp: number;
  run: number;
  /** A value from the model that drives the action instead of its own loop, or null. */
  drive: number | null;
  /** From the model: how far the tool is down on the work (0 lifted, 1 on it), or null. */
  down: number | null;
  look: Look;
  /** Per-figure constants (0–2π) so figures are not all in step. */
  k: readonly number[];
  /** Typing driven by the model: which hand strikes next. */
  typeHand: Side;
  lastDrive: number;
  trk: Track;
}

const TAU = Math.PI * 2;
const LEG = 0.136;

// Elbow directions for the arm IK (chest frame, x outward).
const POLE_DESK = [0.75, -0.6, -0.25] as const;
const POLE_HOLD = [0.6, -0.8, -0.15] as const;
const POLE_EAR = [0.3, -0.35, 1] as const;
const POLE_CHIN = [0.3, -1, 0.15] as const;
const POLE_ACROSS = [0.4, -1, 0.15] as const;
const POLE_REACH = [0.35, -0.9, -0.25] as const;
const POLE_CRANK = [0.9, -0.5, -0.4] as const;
const POLE_PRESS = [0.8, -0.3, -0.5] as const;
const POLE_LOOK = [0.7, -0.75, 0.1] as const;
const POLE_PHONE = [0.45, -0.85, 0.3] as const;
const POLE_STAND = [0.75, -0.65, -0.1] as const;
const POLE_REST = [0.55, -0.8, 0.1] as const;

/** Blend time into each action, seconds of animation time. */
export const BLEND_IN: Partial<Record<Act, number>> = { sleep: 0.7, 'hand-over': 0.4, think: 0.35, read: 0.3, kneel: 0.6, phone: 0.35 };

/** Actions done on the feet (or the knees) even by a figure that is seated for desk work. */
export const OFF_SEAT: ReadonlySet<Act> = new Set<Act>(['walk', 'carry', 'ride', 'kneel']);

/** Walk or run parameters for a speed in figure metres per second (a 0.30 m figure). */
export function gaitFor(v: number): { f: number; amp: number; run: number } {
  const run = smoothstep(0.36, 0.52, v);
  const fw = clamp(1.05 * Math.sqrt(Math.max(v, 1e-4) / 0.222), 0.6, 1.4);
  const ampW = clamp(Math.asin(clamp(v / fw / (4 * LEG), 0, 1)), 0.07, 0.5);
  const fr = clamp(1.3 + 0.5 * (v - 0.5), 1.25, 1.9);
  const ampR = clamp(Math.asin(clamp(v / fr / (5.2 * LEG), 0, 1)), 0.3, 0.75);
  return { f: fw + (fr - fw) * run, amp: ampW + (ampR - ampW) * run, run };
}

/** A natural walking pace for a figure walking in place, figure m/s. */
export const WALK_SPEED = 0.222;

export function poseFor(act: Act, o: Pose, c: ActCtx): void {
  neutral(o);
  if (c.trk.act !== act) resetTrack(c.trk, act);
  switch (act) {
    case 'idle':
      idle(o, c);
      break;
    case 'write':
      if (c.look.writing === 'impress') impress(o, c);
      else write(o, c);
      break;
    case 'read':
      read(o, c);
      break;
    case 'walk':
      gait(o, c, false);
      break;
    case 'carry':
      gait(o, c, true);
      break;
    case 'key':
      key(o, c);
      break;
    case 'listen':
      listen(o, c);
      break;
    case 'crank':
      crank(o, c);
      break;
    case 'type':
      type(o, c);
      break;
    case 'press':
      press(o, c);
      break;
    case 'look':
      look(o, c);
      break;
    case 'hand-over':
      handOver(o, c);
      break;
    case 'think':
      think(o, c);
      break;
    case 'sleep':
      sleep(o, c);
      break;
    case 'ride':
      ride(o, c);
      break;
    case 'kneel':
      kneel(o, c);
      break;
    case 'cut':
      cut(o, c);
      break;
    case 'phone':
      phone(o, c);
      break;
  }
  if (c.look.seated && !OFF_SEAT.has(act)) sit(o, c);
}

// --- following the model -----------------------------------------------------------------------

function resetTrack(r: Track, act: Act): void {
  r.act = act;
  r.u = r.su = NaN;
  r.line = 0;
  r.stepAt = r.tapAt = -1e9;
}

/**
 * Follow a driven position along a line (0–1): the hand eases after it
 * (quickly letter to letter, more slowly back to the start of a line), counts
 * each return to the start as a new line, and notes when the value last
 * moved. Returns the hand's position, how far it is still travelling back to
 * a line start (0–1), and how busy the hand is (1 just after a move, 0 when
 * it has been still for half a second or so).
 */
function track(c: ActCtx, raw: number): { u: number; returning: number; active: number } {
  const r = c.trk;
  const u = clamp(raw, 0, 1);
  if (Number.isNaN(r.u)) r.u = r.su = u;
  if (Math.abs(u - r.u) > 1e-4) {
    if (u < r.u - 0.25) r.line++;
    r.u = u;
    r.stepAt = c.t;
  }
  const tau = r.su - u > 0.2 ? 0.16 : 0.06;
  r.su += (u - r.su) * (1 - Math.exp(-Math.max(0, c.dt) / tau));
  return { u: r.su, returning: smoothstep(0.04, 0.2, r.su - u), active: 1 - smoothstep(0.3, 0.65, c.t - r.stepAt) };
}

/** A press of the tool for each step the drive takes (a wedge, a counter put down), at most about three a second. */
function tap(c: ActCtx): number {
  const r = c.trk;
  if (r.stepAt >= r.tapAt + 0.32) r.tapAt = r.stepAt;
  const x = c.t - r.tapAt;
  return x < 0 ? 0 : x < 0.1 ? smoothstep(0, 0.1, x) : x < 0.18 ? 1 : 1 - smoothstep(0.18, 0.38, x);
}

// --- the actions -------------------------------------------------------------------------------

function breathe(o: Pose, t: number, hz = 0.24, depth = 1): number {
  const b = 0.5 - 0.5 * Math.cos(TAU * hz * t);
  o[P.shrug] += 0.0011 * b * depth;
  o[P.spineBend] -= 0.012 * b * depth;
  return b;
}

function idle(o: Pose, c: ActCtx): void {
  const { t, k } = c;
  const b = breathe(o, t);
  // weight from foot to foot, about every nine seconds
  const w = 0.75 * Math.sin(t * 0.69 + k[0]) + 0.25 * Math.sin(t * 1.43 + k[1]);
  o[P.rootX] = 0.0035 * w;
  o[P.pelvisTilt] = 0.035 * w;
  o[P.spineSide] = -0.03 * w;
  o[P.leg[0] + L.knee] += 0.1 * Math.max(0, w);
  o[P.leg[1] + L.knee] += 0.1 * Math.max(0, -w);
  // looking about
  o[P.turn] = 0.24 * (0.7 * Math.sin(t * 0.21 + k[2]) + 0.3 * Math.sin(t * 0.53 + k[3]));
  o[P.nod] = 0.05 + 0.04 * Math.sin(t * 0.33 + k[4]);
  o[P.tilt] = 0.05 * Math.sin(t * 0.27 + k[5]);
  for (const s of [0, 1] as const) {
    const a = P.arm[s];
    o[a + A.flex] += 0.025 * Math.sin(t * 0.8 + k[s]);
    o[a + A.elbow] += 0.04 * b;
  }
}

function write(o: Pose, c: ActCtx): void {
  const { t, k } = c;
  breathe(o, t, 0.22, 0.6);
  o[P.spineBend] += 0.28;
  o[P.nod] = 0.52;
  o[P.spineTwist] = -0.05;
  let across: number;
  let writing: number;
  let n: number;
  let lift: number;
  if (c.drive !== null) {
    // the model's pen: the hand where the pen is along the line, forming letters as it moves on
    const tr = track(c, c.drive);
    across = tr.u;
    n = c.trk.line;
    writing = c.down !== null ? clamp(c.down, 0, 1) : tr.active;
    lift = 0.0026 * Math.max(0, Math.sin(t * TAU * 1.1 + k[1])) * writing + 0.0024 * (1 - writing) + 0.0062 * tr.returning;
  } else {
    // a line takes about 3.4 s: the pen travels from the writer's left to right (+x to −x), then back
    const line = 3.4;
    n = Math.floor(t / line + k[0]);
    const u = t / line + k[0] - n;
    across = u < 0.86 ? u / 0.86 : 1 - smoothstep(0.86, 1, u);
    writing = c.down !== null ? clamp(c.down, 0, 1) : u < 0.86 ? 1 : 0;
    lift = 0.0026 * Math.max(0, Math.sin(t * TAU * 1.1 + k[1])) * writing + 0.006 * smoothstep(0.84, 0.88, u) * (1 - smoothstep(0.97, 1, u));
  }
  const x = 0.006 - 0.036 * across;
  const z = 0.082 - 0.0045 * (n % 4);
  const jx = 0.0017 * Math.sin(t * TAU * 4.7) * writing;
  const jz = 0.0015 * Math.sin(t * TAU * 6.1 + 1.3) * writing;
  armIK(o, 0, x + jx, 0.024 + lift, z + jz, true, POLE_DESK);
  o[P.arm[0] + A.wrist] = 0.35;
  armIK(o, 1, 0.032, 0.021, 0.072, true, POLE_DESK);
  o[P.arm[1] + A.wrist] = 0.3;
  o[P.turn] = 0.06 - 0.22 * across;
}

function impress(o: Pose, c: ActCtx): void {
  const { t, k } = c;
  const tb = HELD.tablet;
  breathe(o, t, 0.22, 0.6);
  o[P.spineBend] += 0.16;
  o[P.nod] = 0.62;
  // the tablet rests in the left hand
  armIK(o, 1, tb.x + 0.012, tb.y - 0.011, tb.z - 0.006, false, POLE_HOLD);
  o[P.arm[1] + A.wrist] = -0.35;
  // the reed is pressed in, lifted, moved on: a row of wedges every few seconds;
  // driven, the reed sits where the model has got to along the row and presses once for each step
  let u: number;
  let press: number;
  if (c.drive !== null) {
    u = track(c, c.drive).u;
    press = c.down !== null ? clamp(c.down, 0, 1) : tap(c);
  } else {
    const row = 4.6;
    u = t / row + k[0] - Math.floor(t / row + k[0]);
    press = c.down !== null ? clamp(c.down, 0, 1) : pulse(t * 2.3 + k[1]);
  }
  const x = tb.x + 0.009 - 0.019 * u;
  // the wrist rides above the tablet so the reed's tip, below the hand, meets the clay
  armIK(o, 0, x, tb.y + 0.034 - 0.007 * press, tb.z + 0.001, false, POLE_DESK);
  o[P.arm[0] + A.wrist] = 0.45 + 0.15 * press;
  o[P.turn] = 0.05 - 0.1 * u;
}

function read(o: Pose, c: ActCtx): void {
  const { t, k } = c;
  const pg = HELD.page;
  breathe(o, t, 0.22, 0.8);
  o[P.spineBend] += 0.07;
  // eyes along the lines (the reader's left to right is +x to −x), back at the end of each
  const u = t / 2.6 + k[0] - Math.floor(t / 2.6 + k[0]);
  const scan = u < 0.88 ? u / 0.88 : 1 - smoothstep(0.88, 1, u);
  o[P.turn] = 0.08 - 0.16 * scan;
  o[P.nod] = 0.56 + 0.025 * (Math.floor(t / 2.6 + k[0]) % 4); // a little lower each line, down the page
  // turning the page now and then: the right hand sweeps across and back
  const v = t / 9 + k[1] - Math.floor(t / 9 + k[1]);
  const turn = v < 0.14 ? Math.sin((v / 0.14) * Math.PI) : 0;
  const ey = pg.y - 0.003;
  armIK(o, 0, -pg.w / 2 - 0.002 + 0.03 * turn, ey + 0.008 * turn, pg.z - 0.004 + 0.004 * turn, false, POLE_HOLD);
  armIK(o, 1, pg.w / 2 + 0.002, ey, pg.z - 0.004, false, POLE_HOLD);
  o[P.arm[0] + A.wrist] = 0.25 - 0.4 * turn;
  o[P.arm[1] + A.wrist] = 0.25;
}

function gait(o: Pose, c: ActCtx, carrying: boolean): void {
  const th = TAU * c.gait;
  const { amp, run } = c;
  const s0 = Math.sin(th);
  const scale = amp / 0.4;
  for (const s of [0, 1] as const) {
    const ph = th + (s ? Math.PI : 0);
    const l = P.leg[s];
    const swing = Math.pow(Math.max(0, Math.cos(ph + 0.63)), 1.6);
    // more swing in front than behind, as in a real stride
    o[l + L.flex] = 0.86 * amp * Math.sin(ph) + 0.05 * (1 - run) + run * 0.12;
    o[l + L.knee] = 0.05 + (0.95 + 0.8 * run) * swing * Math.min(1, 0.45 + scale * 0.55) + run * 0.25 * Math.max(0, -Math.sin(ph - 0.5));
    o[l + L.ankle] = -0.22 * swing + 0.2 * Math.max(0, -Math.sin(ph)) * (1 - swing);
    o[l + L.abd] = 0.02;
    if (!carrying) {
      const a = P.arm[s];
      const arm = -(0.3 + 0.35 * run) * Math.min(1.2, scale) * Math.sin(ph);
      o[a + A.flex] = arm + 0.04 + 0.25 * run;
      o[a + A.abd] = 0.1 + 0.05 * run;
      o[a + A.elbow] = 0.22 + 1.15 * run + 0.25 * Math.max(0, arm);
    }
  }
  o[P.pelvisTwist] = 0.07 * s0 * scale;
  o[P.spineTwist] = -0.1 * s0 * scale;
  o[P.rootX] = 0.0028 * Math.cos(th) * (1 - run);
  o[P.spineBend] = 0.035 + 0.2 * run - (carrying ? 0.08 : 0);
  o[P.nod] = -0.5 * o[P.spineBend] + 0.02 * Math.sin(2 * th);
  o[P.lift] = run * 0.008 * Math.max(0, Math.sin(2 * th + 1.2));
  if (carrying) {
    const b = HELD.bundle;
    const bob = 0.0015 * Math.sin(2 * th);
    for (const s of [0, 1] as const) {
      armIK(o, s, SIDE[s] * (b.w / 2 + 0.003), b.y - 0.006 + bob, b.z - 0.002, false, POLE_HOLD);
      o[P.arm[s] + A.wrist] = -0.25;
    }
  }
}

// a decorative keying rhythm: "WHAT HATH GOD WROUGHT" at about 12 words a minute
const KEY_PATTERN = '.-- .... .- - / .... .- - .... / --. --- -.. / .-- .-. --- ..- --. .... - /';
const KEY_UNIT = 0.1;
const keyOn: number[] = [];
const keyOff: number[] = [];
let keyLen = 0;
{
  let u = 0;
  for (const ch of KEY_PATTERN) {
    if (ch === '.' || ch === '-') {
      keyOn.push(u);
      u += ch === '.' ? 1 : 3;
      keyOff.push(u);
      u += 1;
    } else u += 2; // a space ends a letter (3 units), ' / ' ends a word (7)
  }
  keyLen = u;
}

/** Key down amount (0–1) and seconds since the last press began, for the built-in rhythm. */
function keying(t: number): { down: number; since: number } {
  const u = (((t / KEY_UNIT) % keyLen) + keyLen) % keyLen;
  let lo = 0;
  let hi = keyOn.length - 1;
  if (u < keyOn[0]) return { down: 0, since: (u + keyLen - keyOn[hi]) * KEY_UNIT };
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (keyOn[mid] <= u) lo = mid;
    else hi = mid - 1;
  }
  const down = smoothstep(0, 0.25, u - keyOn[lo]) - smoothstep(0, 0.3, u - keyOff[lo]);
  return { down, since: (u - keyOn[lo]) * KEY_UNIT };
}

function key(o: Pose, c: ActCtx): void {
  const { t } = c;
  breathe(o, t, 0.22, 0.6);
  const down = c.drive ?? keying(t).down;
  o[P.spineBend] += 0.2;
  o[P.nod] = 0.42;
  o[P.tilt] = 0.07;
  armIK(o, 0, -0.016, 0.031 - 0.0035 * down, 0.08, true, POLE_DESK);
  o[P.arm[0] + A.wrist] = 0.2 + 0.55 * down;
  armIK(o, 1, 0.034, 0.02, 0.066, true, POLE_DESK);
  o[P.arm[1] + A.wrist] = 0.25;
}

function listen(o: Pose, c: ActCtx): void {
  const { t } = c;
  breathe(o, t, 0.2, 0.7);
  const click = c.drive ?? Math.exp(-keying(t).since / 0.09);
  o[P.spineBend] += 0.12;
  o[P.spineSide] = 0.05;
  o[P.turn] = -0.3;
  o[P.tilt] = -0.22;
  o[P.nod] = 0.24 + 0.06 * click;
  armIK(o, 0, -0.028, 0.077, 0.004, false, POLE_EAR);
  o[P.arm[0] + A.wrist] = -0.6;
  armIK(o, 1, 0.032, 0.026, 0.07, true, POLE_DESK);
  o[P.arm[1] + A.wrist] = 0.25;
}

function crank(o: Pose, c: ActCtx): void {
  const { t } = c;
  breathe(o, t, 0.28, 0.6);
  const ang = c.drive ?? TAU * 0.75 * t;
  const R = 0.021;
  armIK(o, 0, -0.054, 0.04 + R * Math.sin(ang), 0.064 + R * Math.cos(ang), true, POLE_CRANK);
  o[P.arm[0] + A.wrist] = 0.15;
  o[P.spineBend] += 0.14 + 0.05 * Math.cos(ang);
  o[P.spineTwist] = -0.1 + 0.035 * Math.sin(ang);
  o[P.nod] = 0.3;
  o[P.turn] = -0.25;
  armIK(o, 1, 0.032, 0.03, 0.07, true, POLE_DESK);
  o[P.arm[1] + A.wrist] = 0.25;
  o[P.leg[0] + L.flex] = -0.08;
  o[P.leg[1] + L.flex] = 0.1;
  o[P.leg[0] + L.abd] = o[P.leg[1] + L.abd] = 0.07;
  o[P.leg[0] + L.knee] = 0.14 + 0.04 * Math.cos(ang);
  o[P.leg[1] + L.knee] = 0.16;
}

// a decorative typing rhythm: strokes alternate hands, irregularly, with pauses between words
const TYPE_STROKES: { t: number; hand: Side }[] = [];
let typeLen = 0;
{
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let t = 0;
  let hand: Side = 0;
  for (let i = 0; i < 48; i++) {
    if (rnd() < 0.62) hand = hand === 0 ? 1 : 0;
    TYPE_STROKES.push({ t, hand });
    t += 0.12 + rnd() * 0.12 + (i % 6 === 5 ? 0.32 : 0);
  }
  typeLen = t;
}

function strike(x: number): number {
  return x < 0 ? 0 : x < 0.035 ? x / 0.035 : x < 0.11 ? 1 - (x - 0.035) / 0.075 : 0;
}

function type(o: Pose, c: ActCtx): void {
  const { t, k } = c;
  breathe(o, t, 0.22, 0.6);
  o[P.spineBend] += 0.13;
  o[P.nod] = 0.45;
  const amt = [0, 0];
  if (c.drive !== null) {
    // driven: each new press is struck by the other hand
    if (c.drive > 0.5 && c.lastDrive <= 0.5) c.typeHand = c.typeHand === 0 ? 1 : 0;
    c.lastDrive = c.drive;
    amt[c.typeHand] = c.drive;
  } else {
    const u = ((t % typeLen) + typeLen) % typeLen;
    for (const st of TYPE_STROKES) {
      const a = strike(u - st.t) + strike(u + typeLen - st.t);
      if (a > amt[st.hand]) amt[st.hand] = a;
    }
  }
  for (const s of [0, 1] as const) {
    const wander = 0.005 * Math.sin(t * 1.7 + k[s]);
    armIK(o, s, SIDE[s] * 0.021 + wander, 0.03 - 0.006 * amt[s], 0.08 + 0.003 * amt[s], true, POLE_DESK);
    o[P.arm[s] + A.wrist] = 0.3 + 0.5 * amt[s];
  }
}

function press(o: Pose, c: ActCtx): void {
  const { t, k } = c;
  const d = c.drive ?? pulse(t / 1.7 + k[0] / TAU);
  o[P.spineBend] = 0.1 + 0.32 * d;
  o[P.nod] = 0.28 - 0.12 * d;
  for (const s of [0, 1] as const) {
    armIK(o, s, SIDE[s] * 0.021, 0.074 - 0.054 * d, 0.07, true, POLE_PRESS);
    o[P.arm[s] + A.wrist] = -0.45;
    o[P.leg[s] + L.knee] = 0.06 + 0.2 * d;
    o[P.leg[s] + L.flex] = 0.03 + 0.1 * d;
    o[P.leg[s] + L.abd] = 0.05;
  }
}

function look(o: Pose, c: ActCtx): void {
  const { t, k } = c;
  breathe(o, t, 0.2, 0.5);
  o[P.spineBend] += 0.36;
  o[P.nod] = -0.18 + 0.03 * Math.sin(t * 0.7 + k[0]);
  o[P.turn] = 0.035 * Math.sin(t * 0.43 + k[1]);
  armIK(o, 0, -0.012, 0.088, 0.04, false, POLE_LOOK);
  // now and then a turn of the focus
  o[P.arm[0] + A.wristTwist] = 0.25 * Math.max(0, Math.sin(t * 0.9 + k[2])) * Math.sin(t * 6);
  armIK(o, 1, 0.034, 0.04, 0.088, true, POLE_DESK);
  o[P.arm[1] + A.wrist] = 0.2;
  for (const s of [0, 1] as const) o[P.leg[s] + L.knee] = 0.06;
}

function handOver(o: Pose, c: ActCtx): void {
  const { t } = c;
  breathe(o, t, 0.24, 0.6);
  o[P.spineBend] += 0.12;
  o[P.nod] = 0.06;
  const bob = 0.0016 * Math.sin(t * TAU * 0.5);
  armIK(o, 0, -0.018, 0.076 + bob, 0.118, true, POLE_REACH);
  o[P.arm[0] + A.wrist] = -0.12;
  o[P.leg[0] + L.flex] = 0.17;
  o[P.leg[0] + L.knee] = 0.1;
  o[P.leg[1] + L.flex] = -0.1;
}

function think(o: Pose, c: ActCtx): void {
  const { t, k } = c;
  breathe(o, t, 0.2, 0.8);
  o[P.nod] = 0.14 + 0.04 * Math.sin(t * 0.4 + k[0]);
  o[P.tilt] = 0.1 * Math.sin(t * 0.23 + k[1]);
  o[P.turn] = 0.15 * Math.sin(t * 0.17 + k[2]);
  armIK(o, 0, -0.006, 0.054, 0.03, false, POLE_CHIN);
  // a finger tapping the chin now and then
  const tap = Math.max(0, Math.sin(t * 0.5 + k[3])) * Math.max(0, Math.sin(t * TAU * 2.2));
  o[P.arm[0] + A.wrist] = 0.35 + 0.25 * tap;
  armIK(o, 1, -0.02, 0.007, 0.034, false, POLE_ACROSS);
  o[P.arm[1] + A.wrist] = 0.1;
  o[P.rootX] = 0.003;
  o[P.pelvisTilt] = 0.03;
  o[P.spineSide] = -0.025;
  o[P.leg[0] + L.knee] += 0.1;
}

function sleep(o: Pose, c: ActCtx): void {
  const { t, k } = c;
  const b = breathe(o, t, 0.16, 2.2);
  o[P.nod] = 0.8 + 0.05 * b;
  o[P.tilt] = 0.12;
  o[P.turn] = 0.06;
  o[P.spineBend] += 0.17;
  o[P.spineSide] = 0.03;
  o[P.shrug] -= 0.002;
  const sway = Math.sin(t * 0.55 + k[0]);
  o[P.rootX] = 0.0025 * sway;
  o[P.pelvisTilt] = 0.02 * sway;
  for (const s of [0, 1] as const) {
    const a = P.arm[s];
    o[a + A.flex] = 0.1;
    o[a + A.abd] = 0.05;
    o[a + A.elbow] = 0.12;
    o[a + A.wrist] = 0.1;
    o[P.leg[s] + L.knee] = 0.13;
    o[P.leg[s] + L.flex] = 0.06;
  }
}

/** Astride a horse or donkey (only on journey maps): pelvis on the saddle, hands on the reins. */
function ride(o: Pose, c: ActCtx): void {
  const th = TAU * c.gait;
  o[P.seat] = 1;
  o[P.spineBend] = 0.08 + 0.25 * c.run;
  o[P.nod] = -0.6 * o[P.spineBend];
  o[P.lift] = 0.003 * Math.abs(Math.sin(th)) * (0.5 + c.run);
  for (const s of [0, 1] as const) {
    const l = P.leg[s];
    o[l + L.flex] = 0.85;
    o[l + L.abd] = 0.45;
    o[l + L.knee] = 1.35;
    o[l + L.ankle] = -0.2;
    armIK(o, s, SIDE[s] * 0.012, 0.022 + 0.002 * Math.sin(th), 0.072, true, POLE_DESK);
  }
}

/**
 * Sitting for desk work: on a stool, a chair or a bench the legs bend and the
 * hips rest on the seat; on the ground the legs cross (see crossLegs).
 */
function sit(o: Pose, c: ActCtx): void {
  o[P.seat] = 1;
  o[P.lift] = 0;
  o[P.rootX] *= 0.2;
  o[P.rootZ] = 0;
  o[P.pelvisTilt] *= 0.2;
  if (c.look.seat === 'ground') {
    crossLegs(o);
    return;
  }
  for (const s of [0, 1] as const) {
    const l = P.leg[s];
    o[l + L.flex] = 1.5;
    o[l + L.abd] = 0.13;
    o[l + L.knee] = 1.52;
    o[l + L.ankle] = 0;
    o[l + L.twist] = 0;
  }
}

/** Cross-legged legs, [right, left]: thighs out to the sides, knees fallen open, the right shin under the left. */
const CROSSED = [
  { flex: 1.42, abd: 0.8, knee: 2.5, twist: 1.45, ankle: 1.3 },
  { flex: 1.5, abd: 0.75, knee: 2.3, twist: 1.55, ankle: 1.3 },
] as const;
const tw = { x: 0, y: 0, z: 0 };
const armSave = new Float32Array(6);

/**
 * Sitting cross-legged on the ground, as Egypt's seated scribes are shown
 * (writing in the lap): the hips on the floor, the legs crossed in front.
 * Hands the action would let hang (idle, sleep) would go through the floor,
 * so they come to rest on the knees instead.
 */
function crossLegs(o: Pose): void {
  o[P.ground] = 1;
  for (const s of [0, 1] as const) {
    const l = P.leg[s];
    const g = CROSSED[s];
    o[l + L.flex] = g.flex;
    o[l + L.abd] = g.abd;
    o[l + L.knee] = g.knee;
    o[l + L.twist] = g.twist;
    o[l + L.ankle] = g.ankle;
  }
  for (const s of [0, 1] as const) {
    const w = wristInChest(o, s, tw);
    const y = chestToPelvis(o, w.x, w.y, w.z, tw).y;
    const low = smoothstep(0.018, 0.002, y);
    if (low <= 0) continue;
    const a = P.arm[s];
    for (let i = 0; i < 6; i++) armSave[i] = o[a + i];
    armIK(o, s, SIDE[s] * 0.047, 0.02, 0.041, true, POLE_REST);
    o[a + A.wrist] = 0.2;
    o[a + A.wristTwist] = 0;
    for (let i = 0; i < 6; i++) o[a + i] = armSave[i] + (o[a + i] - armSave[i]) * low;
  }
}

/** How a kneeling figure folds its legs: thighs leaning forward this much, shins flat on the floor behind. */
const KNEEL_FLEX = 1.0;

/**
 * Kneeling at low work (a counting board on the floor, a hearth): on both
 * knees, sitting back toward the heels, bent well over the work. Unless
 * driven, the right hand moves counters about: takes one, carries it, puts
 * it down, now here, now there; the left steadies the board. Driven (0–1 from
 * the worker's left to right), the hand goes where the model says and sets
 * something down at each step.
 */
function kneel(o: Pose, c: ActCtx): void {
  const { t, k } = c;
  breathe(o, t, 0.22, 0.6);
  for (const s of [0, 1] as const) {
    const l = P.leg[s];
    o[l + L.flex] = KNEEL_FLEX;
    o[l + L.abd] = 0.07;
    o[l + L.knee] = KNEEL_FLEX + Math.PI / 2 + 0.05;
    o[l + L.ankle] = 2.75;
  }
  o[P.lift] = -0.0025; // the shins lie on the floor
  o[P.spineBend] += 0.78;
  o[P.nod] = 0.3;
  const surf = -pelvisHeight(o) + 0.006; // the top of the work on the floor (pelvis frame)
  let x: number;
  let z: number;
  let dip: number;
  let lift = 0;
  if (c.drive !== null) {
    const tr = track(c, c.drive);
    x = 0.026 - 0.062 * tr.u;
    z = 0.086 - 0.004 * (c.trk.line % 3);
    dip = c.down !== null ? clamp(c.down, 0, 1) : tap(c);
    lift = 0.008 * tr.returning;
  } else {
    // spot i on the board, from a hash: take at 2n, put down at 2n+1, back for the next at 2n+2
    const spot = (i: number) => ({ x: 0.024 - 0.058 * rand(i, k[2]), z: 0.078 + 0.014 * rand(i + 0.5, k[3]) });
    const cyc = 1.9;
    const n = Math.floor(t / cyc + k[0]);
    const u = t / cyc + k[0] - n;
    const a = spot(2 * n);
    const b = spot(2 * n + 1);
    const e = spot(2 * n + 2);
    if (u < 0.62) {
      const m = smoothstep(0.12, 0.5, u);
      x = a.x + (b.x - a.x) * m;
      z = a.z + (b.z - a.z) * m;
      lift = 0.011 * Math.sin(Math.PI * m);
    } else {
      const m = smoothstep(0.62, 1, u);
      x = b.x + (e.x - b.x) * m;
      z = b.z + (e.z - b.z) * m;
      lift = 0.007 * Math.sin(Math.PI * m);
    }
    dip = c.down !== null ? clamp(c.down, 0, 1) : bump(u, 0, 0.12) + bump(u, 0.5, 0.62);
  }
  armIK(o, 0, x, surf + 0.011 - 0.006 * dip + lift, z, true, POLE_DESK);
  o[P.arm[0] + A.wrist] = 0.45 + 0.3 * dip;
  armIK(o, 1, 0.043, surf + 0.012, 0.074, true, POLE_DESK);
  o[P.arm[1] + A.wrist] = -0.25;
  o[P.turn] = 3.5 * x;
}

/**
 * Working a blade to and fro (notching a bone, trimming a quill): bent over
 * the work, which the left hand holds steady on the bench; the right hand
 * draws the blade back toward the body and pushes it away, bearing down
 * mid-stroke. Unless driven it saws about once a second and stops every few
 * seconds to look at the cut. Driven: 0 drawn back, 1 pushed away.
 */
function cut(o: Pose, c: ActCtx): void {
  const { t, k } = c;
  breathe(o, t, 0.24, 0.6);
  let u: number;
  let look = 0;
  if (c.drive !== null) u = clamp(c.drive, 0, 1);
  else {
    const v = t / 8.5 + k[0] - Math.floor(t / 8.5 + k[0]);
    look = v > 0.82 ? Math.sin(((v - 0.82) / 0.18) * Math.PI) : 0;
    u = 0.5 - 0.5 * Math.cos((t * Math.PI) / 0.6) * (1 - look);
  }
  const bear = Math.sin(Math.PI * u);
  o[P.spineBend] += 0.3 + 0.035 * (u - 0.5);
  o[P.spineTwist] = -0.07;
  o[P.nod] = 0.5 + 0.08 * look;
  o[P.tilt] = 0.14 * look;
  o[P.turn] = -0.06 + 0.1 * look;
  armIK(o, 1, 0.014, 0.025 + 0.007 * look, 0.079, true, POLE_DESK);
  o[P.arm[1] + A.wrist] = 0.35;
  armIK(o, 0, -0.012 + 0.003 * u, 0.031 - 0.0018 * bear + 0.009 * look, 0.061 + 0.027 * u, true, POLE_DESK);
  o[P.arm[0] + A.wrist] = 0.55 - 0.2 * look;
  for (const s of [0, 1] as const) {
    o[P.leg[s] + L.knee] = 0.08;
    o[P.leg[s] + L.abd] = 0.05;
  }
}

/**
 * On the telephone. With a candlestick (from the 1890s) the right hand holds the
 * stand up so its mouthpiece is at the mouth and the left holds the receiver
 * to the left ear (it hangs on the stand's left, so the left hand takes it);
 * with a one-piece handset the left hand holds it from ear to mouth and the
 * right rests; a switchboard operator's headset leaves both hands at the
 * board. Speaking: small nods with the syllables, leaning in; listening: the
 * head leans to the receiver, a slow nod now and then. Unless driven
 * (1 speaking, 0 listening), the two take turns.
 */
function phone(o: Pose, c: ActCtx): void {
  const { t, k } = c;
  breathe(o, t, 0.24, 0.7);
  let speak: number;
  if (c.drive !== null) speak = clamp(c.drive, 0, 1);
  else {
    const v = t / 7.8 + k[0] - Math.floor(t / 7.8 + k[0]);
    speak = smoothstep(0, 0.04, v) - smoothstep(0.4, 0.45, v);
  }
  const listen = 1 - speak;
  const syl = speak * Math.abs(Math.sin(t * TAU * 2.3 + k[1])) * (0.55 + 0.45 * Math.sin(t * 1.7 + k[2]));
  const yes = listen * Math.pow(Math.max(0, Math.sin(t * 1.9 + k[3])), 8);
  o[P.spineBend] += 0.05 + 0.04 * speak;
  o[P.nod] = 0.1 + 0.05 * speak + 0.045 * syl + 0.08 * yes;
  o[P.tilt] = -0.05 - 0.12 * listen;
  o[P.turn] = 0.06 * listen * Math.sin(t * 0.37 + k[4]);
  const look = c.look;
  if (look.headset) {
    armIK(o, 0, -0.024, 0.031 + 0.004 * Math.sin(t * 0.8 + k[5]), 0.074, true, POLE_DESK);
    o[P.arm[0] + A.wrist] = 0.25;
    armIK(o, 1, 0.027, 0.027, 0.07, true, POLE_DESK);
    o[P.arm[1] + A.wrist] = 0.25;
    return;
  }
  if (look.phone === 'handset') {
    const hs = HELD.handset;
    // the middle of the handle (bowed out from the cheek), from the head into the chest frame
    const mx = (hs.ear[0] + hs.mouth[0]) / 2 + 0.0048;
    const my = (hs.ear[1] + hs.mouth[1]) / 2 - 0.001;
    const mz = (hs.ear[2] + hs.mouth[2]) / 2 + 0.0018;
    const g = headToChest(o, mx, my, mz, tw);
    armIK(o, 1, g.x + 0.006, g.y - 0.0085, g.z - 0.001, false, POLE_PHONE);
    o[P.arm[1] + A.wrist] = 0.15;
    armIK(o, 0, -0.026, 0.025, 0.07, true, POLE_DESK);
    o[P.arm[0] + A.wrist] = 0.25;
    return;
  }
  // the receiver's grip, from the head frame into the chest frame
  const rc = HELD.receiver;
  const [dx, dy, dz] = rc.dir;
  const dl = Math.hypot(dx, dy, dz);
  const g = headToChest(o, rc.x + (dx / dl) * rc.grip, rc.y + (dy / dl) * rc.grip, rc.z + (dz / dl) * rc.grip, tw);
  armIK(o, 1, g.x + 0.0035, g.y - 0.0085, g.z - 0.002, false, POLE_PHONE);
  o[P.arm[1] + A.wrist] = 0.1;
  const st = HELD.stand;
  armIK(o, 0, st.x - 0.0078, st.y - 0.0025, st.z - 0.0035, false, POLE_STAND);
  o[P.arm[0] + A.wrist] = -0.1;
}

/** 0 outside [a, b], rising to 1 in the middle and back. */
function bump(u: number, a: number, b: number): number {
  return u <= a || u >= b ? 0 : Math.sin((Math.PI * (u - a)) / (b - a));
}

/** A steady pseudo-random number in [0, 1) for an integer-ish i (and a per-figure seed). */
function rand(i: number, seed: number): number {
  const s = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** One stroke of a press: quick down, a hold, a slower release, a rest (0–1 per cycle). */
function pulse(x: number): number {
  const u = x - Math.floor(x);
  if (u < 0.22) return smoothstep(0, 1, u / 0.22);
  if (u < 0.36) return 1;
  if (u < 0.8) return 1 - smoothstep(0, 1, (u - 0.36) / 0.44);
  return 0;
}
