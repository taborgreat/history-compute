/**
 * CONTRACT — owned by the lead. One station module per machine (spec 7.3,
 * refined). A station is a HEADLESS MODEL (deterministic, testable, no DOM,
 * no three.js) plus an optional VIEW (3D + HUD) and an optional CODE lens.
 *
 * Everything else a Bench shows comes from the harness:
 *  - title, years, five things, versions, Then text, mission brief and wall,
 *    leads-to: parsed from history-of-computing-sim.md (src/spec)
 *  - Use / Inside: the stage (src/bench/stage.ts) in its two modes
 *  - Wire: whatever the model records on ctx.wire
 *  - Paper: whatever the model records on ctx.paper
 *  - Then: spec text + this module's `then` (simplifications, sources)
 */
import type { Stage } from '../bench/stage';
import type { PaperRecorder } from '../core/paper';
import type { Sim } from '../core/sim';
import type { WireRecorder } from '../core/wire';
import type { MissionDef } from './mission';
import type { Courier, StationAdapter, StationId, VersionId } from './thread';
import type { AudioEngine, Hud, PersonDirector } from './view';

/** Everything a headless model gets. */
export interface ModelContext {
  sim: Sim;
  /** Selected version ('v2'), or null for a station without versions. */
  version: VersionId | null;
  /** The shared message, bound to this visit of this station. */
  courier: Courier;
  wire: WireRecorder;
  paper: PaperRecorder;
  /** Optional overrides from tests or missions. */
  params: Record<string, unknown>;
}

export interface StationModel {
  /** How this machine does the shared job (spec 2.2b). */
  adapter: StationAdapter;
  /** Plain-data snapshot of public state: what missions, tests and the Inside cards read. */
  state(): Record<string, unknown>;
  dispose?(): void;
}

/** Everything a view gets: the model context plus the stage and view services. */
export interface ViewContext extends ModelContext {
  stage: Stage;
  audio: AudioEngine;
  people: PersonDirector;
  hud: Hud;
  /**
   * The time controls: whether the clock is running and how fast (1 = real
   * time); play live sound only at speed 1. A view may change them for the
   * person (H3's "watch a collision" drops to 1 µs a second).
   */
  clock: { readonly running: boolean; readonly speed: number; setSpeed(s: number): void; setRunning(r: boolean): void };
}

export interface StationView {
  /** Every animation frame, after the sim advanced: pose the 3D from model state at sim.now. */
  frame?(dtWall: number): void;
  dispose?(): void;
}

export interface CodeLensDef<M extends StationModel = StationModel> {
  /**
   * 'program' for programmable machines; 'configuration' shows how a
   * non-programmable one is set up. A function when it differs by version
   * (C2: the Difference Engines are set up, the Analytical Engine is programmed).
   */
  kind: 'program' | 'configuration' | ((version: VersionId | null) => 'program' | 'configuration');
  /**
   * Build the lens into `el`. Return a dispose function, or `{ update, dispose }`
   * to be called every frame while the Code tab is open (a program counter
   * moving through a listing, registers changing).
   */
  mount(el: HTMLElement, ctx: ViewContext, model: M): (() => void) | void | { update?(): void; dispose?(): void };
}

export interface StationThen {
  /** Every simplification, named (rule 2.5.1). Shown in the Then lens. */
  simplifications: string[];
  /** Sources for the real numbers and mechanisms used. */
  sources: string[];
  /** Optional extra paragraphs: people, place, what it replaced. */
  notes?: string[];
}

export interface TourStop {
  /** Stage object name to point at (obj.name), and/or a camera view name. */
  target?: string;
  view?: string;
  text: string;
  /** Only on these versions (the register on v1, the quadruplex on v3). Default: every version. */
  versions?: VersionId[];
}

export interface StationDef<M extends StationModel = StationModel> {
  id: StationId;
  /** Build the headless machine. Called again on every version switch and reset. */
  model(ctx: ModelContext): M;
  /** Build the 3D bench and HUD for the model. Omitted: the Bench shows an empty table. */
  view?(ctx: ViewContext, model: M): StationView;
  code?: CodeLensDef<M>;
  missions?: MissionDef<M>[];
  then: StationThen;
  /** Per version: stage object names that glow when you switch to it. */
  versions?: Record<VersionId, { glow?: string[] }>;
  /** Learn mode walkthrough: what is on the bench and what each part does. */
  tour?: TourStop[];
  /**
   * Time controls: speed presets as multiples of real time, and the starting
   * speed; `versions` overrides them per version (E2: a core cycle wants
   * 1/100,000×, a drum 1/1,000×).
   */
  speeds?: { presets?: number[]; initial?: number; versions?: Record<VersionId, { presets?: number[]; initial?: number }> };
  /** Side stations (Spacewar!, Sketchpad, the mouse) show the message but do not carry it. */
  sideStation?: boolean;
}

/** Identity helper that keeps the model type flowing into view, code and missions. */
export function defineStation<M extends StationModel>(def: StationDef<M>): StationDef<M> {
  return def;
}
