/**
 * The mission engine, headless (spec 2.6). The Bench shell runs one MissionRun
 * per mission; tests run them too. Goals are checked from state only.
 * Owned by the lead.
 */
import type { MissionContext, MissionDef } from '../contracts/mission';
import type { StationModel } from '../contracts/station';

export interface MissionStatus {
  goals: boolean[];
  complete: boolean;
  wallHit: boolean;
}

export class MissionRun<M extends StationModel = StationModel> {
  private status: MissionStatus;
  /** When the mission was completed (sim time), or null. */
  completedAt: number | null = null;

  constructor(
    readonly def: MissionDef<M>,
    private readonly ctx: () => MissionContext<M>,
  ) {
    this.status = { goals: def.goals.map(() => false), complete: false, wallHit: false };
  }

  get state(): MissionStatus {
    return this.status;
  }

  /** Re-check the goals. Goals stay done once done. Returns true if anything changed. */
  check(): boolean {
    if (this.status.complete) return false;
    const c = this.ctx();
    let changed = false;
    const goals = this.def.goals.map((g, i) => {
      if (this.status.goals[i]) return true;
      let ok = false;
      try {
        ok = g.done(c);
      } catch {
        ok = false;
      }
      if (ok) changed = true;
      return ok;
    });
    const complete = goals.every(Boolean);
    let wallHit = this.status.wallHit;
    if (!wallHit) {
      try {
        wallHit = complete || !!this.def.wall.hit?.(c);
      } catch {
        wallHit = complete;
      }
      if (wallHit) changed = true;
    }
    if (complete && !this.status.complete) this.completedAt = c.sim.now;
    this.status = { goals, complete, wallHit };
    return changed;
  }

  wallText(fallback: string): string {
    try {
      return this.def.wall.text?.(this.ctx()) ?? fallback;
    } catch {
      return fallback;
    }
  }
}
