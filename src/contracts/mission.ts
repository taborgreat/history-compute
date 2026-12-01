/**
 * CONTRACT — owned by the lead. The mission engine (spec 2.6, refined into goals).
 *
 * A mission is the shared message, done the way people did it then. You solve
 * it with the machine as it was; it is built so you hit the WALL that pushed
 * the next invention, shown with numbers from your own run.
 *
 * Goals are checked from state only (message, sim, model.state()), never by a
 * script that pretends.
 */
import type { Sim } from '../core/sim';
import type { ThreadStore } from '../thread/store';
import type { StationModel } from './station';
import type { Courier, Message, StationId, VersionId } from './thread';

export interface MissionContext<M extends StationModel = StationModel> {
  thread: ThreadStore;
  courier: Courier;
  message: Message | null;
  sim: Sim;
  model: M;
}

export interface MissionGoal<M extends StationModel = StationModel> {
  text: string;
  done(ctx: MissionContext<M>): boolean;
}

export interface MissionDef<M extends StationModel = StationModel> {
  id: string;
  /** The version this mission runs on (the Bench switches to it). */
  version?: VersionId;
  /** Plain words. Defaults to the spec's mission text. */
  brief?: string;
  /** Before the machine mounts: set people, places and the message on the thread. */
  setup?(thread: ThreadStore): void;
  /** After the machine mounts: arrange the machine and the clock. */
  start?(ctx: MissionContext<M>): void;
  /** All true means the mission is done. Hitting the wall can itself be a goal. */
  goals: MissionGoal<M>[];
  wall: {
    /** What you ran into, with numbers from this run. Defaults to the spec's wall text. */
    text?(ctx: MissionContext<M>): string;
    /** Show the wall before the goals are done (optional). */
    hit?(ctx: MissionContext<M>): boolean;
  };
  /** The station it points to next. */
  next: StationId;
}
