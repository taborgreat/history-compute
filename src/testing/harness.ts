/**
 * Run a station with no DOM and no three.js: for tests of its Done-when list,
 * its adapter and its missions. Owned by the lead.
 *
 *   const b = mountHeadless(station, { version: 'v2' });
 *   b.model.adapter.carry?.();
 *   b.sim.runToIdle();
 *   expect(b.message.received).toBe('WHAT HATH GOD WROUGHT');
 */
import type { MissionContext } from '../contracts/mission';
import type { StationDef, StationModel } from '../contracts/station';
import type { Message } from '../contracts/thread';
import { PaperRecorder } from '../core/paper';
import { Sim } from '../core/sim';
import { WireRecorder } from '../core/wire';
import { MissionRun } from '../learn/engine';
import { ThreadStore } from '../thread/store';

export interface HeadlessOptions {
  version?: string | null;
  seed?: number;
  params?: Record<string, unknown>;
  /** Share one thread across stations to test carrying a message through several. */
  thread?: ThreadStore;
  /** Text of a fresh message to start with (otherwise the thread's current one). */
  message?: string;
  /**
   * Start this mission (its id) the way the shell does: its setup runs BEFORE
   * the model is built; `b.mission()` then returns its runner without running setup again.
   */
  mission?: string;
}

export function mountHeadless<M extends StationModel>(def: StationDef<M>, opts: HeadlessOptions = {}) {
  const thread = opts.thread ?? new ThreadStore(null);
  if (opts.message !== undefined) thread.write(opts.message);
  const early = opts.mission ? def.missions?.find((x) => x.id === opts.mission) : undefined;
  if (opts.mission && !early) throw new Error(`no mission ${opts.mission} on ${def.id}`);
  early?.setup?.(thread);
  const sim = new Sim({ seed: opts.seed ?? 1 });
  const wire = new WireRecorder(sim);
  const paper = new PaperRecorder(sim);
  const version = opts.version ?? null;
  const courier = thread.courier(def.id, version, () => sim.now);
  const model = def.model({ sim, version, courier, wire, paper, params: opts.params ?? {} });
  const missionCtx = (): MissionContext<M> => ({ thread, courier, message: thread.current, sim, model });
  return {
    sim,
    wire,
    paper,
    thread,
    courier,
    model,
    get message(): Message {
      return thread.current!;
    },
    /**
     * Start a mission headless: runs setup (unless `opts.mission` already ran it
     * before the model was built, as the shell does) and start; returns its runner.
     */
    mission(id?: string): MissionRun<M> {
      const m = id ? def.missions?.find((x) => x.id === id) : (early ?? def.missions?.[0]);
      if (!m) throw new Error(`no mission ${id ?? ''} on ${def.id}`);
      if (m !== early) m.setup?.(thread);
      const run = new MissionRun<M>(m, missionCtx);
      m.start?.(missionCtx());
      return run;
    },
    dispose() {
      model.dispose?.();
    },
  };
}
