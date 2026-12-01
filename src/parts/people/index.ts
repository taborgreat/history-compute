/**
 * People: the figures who do every step a machine can't (spec 1.5, 2.2b).
 * "Where a machine can't do a step, a person does it, on screen... timed
 * realistically." The Bench shell makes one director per session with
 * `createPeople(stage, sim)` and hands it to the view as `ctx.people`.
 *
 *   const clerk = people.figure({ name: 'the clerk', role: 'clerk', position: [0.3, 0, -0.1] });
 *   clerk.do('write');                       // loops until another action starts
 *   clerk.walkTo(0.5, 0.1, sec(4));          // walks there on the sim clock, then writes again
 *   clerk.say('Twelve words, sir.');         // a speech bubble for a few (wall) seconds
 *   people.journey({ from: 'Uruk', to: 'Ur', km: 60, by: 'foot', departsAt, arrivesAt });
 *
 * Figures are about 0.30 m tall at scale 1 (a person standing at the bench
 * beside tabletop machines); a room at real size uses scale 5.7. They face +z
 * (toward the viewer) until turned (`face`, `object.rotation.y`) or walked.
 *
 * ACTIONS (`do`) loop on their own, or follow the model with `drive` (read
 * every frame; see DoOptions in figure.ts and the list in actions.ts):
 *   key, press   0–1 how far down            crank   the crank's angle (radians)
 *   type         0–1 strike (hands take turns) listen  0–1 a click heard
 *   write        0–1 where the pen is along the line: each move is a letter,
 *                a drop back toward 0 starts the next line (a scribe's reed:
 *                along the row of wedges, pressing once per step). Add
 *                `down: () => pen.nib.at()` for the model's own pen lifts.
 *                  scribe.do('write', { drive: () => model.pen.along, down: () => model.pen.nib.at() });
 *   kneel        0–1 where the hand works across the low work (from the
 *                worker's left), setting something down at each move
 *   cut          0–1 along the stroke, 0 drawn back, 1 pushed away
 *                  fig.do('cut', { drive: () => model.blade.drive() });
 *   phone        0–1, 1 speaking into the mouthpiece, 0 listening
 * 'kneel' is done on the knees even by a seated figure (its seat is put away).
 *
 * SEATS: `setSeated(true)` sits on a stool for desk work; `setSeated(true,
 * 'chair' | 'bench' | 'stool')` picks the furniture, all with the seat at the
 * same height (hips 0.081 at scale 1), so one desk suits them all;
 * `setSeated(true, 'ground')` sits cross-legged on the floor with no
 * furniture (hips 0.016), as Egypt's seated scribes are shown, writing in the
 * lap, or wherever a stool would be out of place. Leaving `seat` out keeps
 * the last one.
 * Sitting down and standing up blend over about half a second.
 *
 * ROLES (`role`, matched loosely) add small props: scribe (robe, reed, clay
 * tablet), monk (robe, hood, quill), messenger/courier (satchel), clerk (pen
 * behind the ear), telegrapher or operator (green eyeshade),
 * telephone-operator (a switchboard headset: receiver on a headband, a
 * transmitter horn on a breastplate; no eyeshade), boy/girl (smaller, a boy
 * in a cap), tally/counter (cuts with a flint flake, others with a small
 * knife), handset (telephones on a one-piece handset, others on a
 * candlestick); 'seated' sits the figure at once, 'seated on a chair' /
 * 'on a bench' / 'cross-legged' choose the seat (see rig.ts `lookFor`).
 *
 * ATTACH (`attach(object, to)`): the object hangs from a socket and follows
 * that part. Build it in figure units (metres for a figure at scale 1; the
 * figure's scale applies on top) around these frames:
 *   'head'        the hat line: the origin where a hat's band sits (just above
 *                 the ears, radius about 0.023 with the hair), y up through the
 *                 crown (0.021 above), z the way the face looks; the ears are
 *                 0.006 below at x = ±0.023 (+x is the figure's left)
 *   'chest'       on the breastbone, z out of the chest, y up toward the chin
 *                 (about 0.034 above); a badge or a breastplate at the origin lies on it
 *   'right-hand'  inside the closed fist; the fingers point along −y (y runs
 *   'left-hand'   back up the forearm) and z is where the thumb points: a handle
 *                 laid along z sits in the grip with its working end toward +z
 *                 (a cylinder, built along y, turned by π/2 about x)
 * Attaching again moves it; `object.removeFromParent()` takes it off. What is
 * still attached when the figure is disposed (or the bench resets) is freed
 * with it (geometry and materials, as the stage frees everything else).
 *
 * Every animation runs on SIMULATED time, so pause and slow motion work; when
 * the clock runs much faster than real time the limbs move at most 3× real
 * speed (positions stay exact), so a figure never strobes.
 */
import './people.css';
import type { Stage } from '../../bench/stage';
import type { JourneyView, PersonAction, PersonDirector, PersonFigure } from '../../contracts/view';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { Figure, type DoOptions, type FigureEnv, type FigureOptions } from './figure';
import { Journey, type JourneyEnv } from './journey';
import { Kit, type SeatKind } from './rig';

export { MAP_D, MAP_W } from './journey';
export { journeyClock, journeyProgress } from './schedule';
export type { DoOptions } from './figure';
export type { SeatKind } from './rig';

/** Limbs move at most this many times real speed when the clock runs fast. */
const MAX_ANIM_RATE = 3;

/**
 * What a figure from this director can do beyond the PersonFigure contract
 * (the `down` option for `do`). `const f = people.figure(...) as PersonFigureExt`.
 */
export interface PersonFigureExt extends PersonFigure {
  /** As `do`, with `drive` to follow the model and `down` for its pen or reed (see DoOptions). */
  do(action: PersonAction, opts?: DoOptions): void;
  /** Turn to face a direction (radians about y; 0 faces +z) over `duration` µs of sim time. */
  face(yaw: number, duration?: Time): void;
  /** Sit for desk work (on a stool, a chair, a bench, or cross-legged on the ground), or stand. */
  setSeated(on: boolean, seat?: SeatKind): void;
  /** Whether a walkTo is under way. */
  readonly walking: boolean;
}

export function createPeople(stage: Stage, sim: Sim): PersonDirector & { dispose(): void } {
  const kit = new Kit();
  const figures = new Set<Figure>();
  const journeys = new Set<Journey>();
  let animT = 0;
  let last = sim.now;

  const env: JourneyEnv & FigureEnv = {
    stage,
    sim,
    kit,
    forget: (f: Figure) => figures.delete(f),
    forgetJourney: (j: Journey) => journeys.delete(j),
    figure(opts: FigureOptions): Figure {
      const f = new Figure(env, opts, animT);
      figures.add(f);
      return f;
    },
  };

  // one failing figure (a station's drive function that throws, say) must not stop the bench drawing
  const failed = new WeakSet<object>();
  const report = (who: object, err: unknown) => {
    if (!failed.has(who)) console.error('people:', err);
    failed.add(who);
  };
  const off = stage.onFrame((dt, now) => {
    const simDt = Math.max(0, now - last) / 1e6;
    last = now;
    const animDt = Math.min(simDt, dt * MAX_ANIM_RATE);
    animT += animDt;
    for (const j of journeys)
      try {
        j.update(now, animT, animDt);
      } catch (err) {
        report(j, err);
      }
    for (const f of figures)
      try {
        f.update(animT, animDt, simDt, dt);
      } catch (err) {
        report(f, err);
      }
  });

  return {
    figure(opts): PersonFigureExt {
      const f = env.figure(opts);
      stage.root.add(f.object);
      return f;
    },
    journey(opts): JourneyView {
      const j = new Journey(env, opts);
      journeys.add(j);
      return j;
    },
    dispose() {
      off();
      for (const j of [...journeys]) j.dispose();
      for (const f of [...figures]) f.dispose();
      kit.dispose();
    },
  };
}
