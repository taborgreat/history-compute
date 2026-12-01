/**
 * A1's mission (spec: "Get SHIP ARRIVED from Lille to Paris before dusk. Fog
 * rolls in at tower 3. The wall: daylight, weather, and a trained person at
 * every hop."). Goals are read from the message, the clock and the model.
 *
 * The day is 1 December 1794 (11 Frimaire, Year III): the sun sets at Lille at
 * 16:07 by Paris solar time, so the posts near Lille close at about 16:22 and
 * Paris at 16:32. The fog at tower 3 is the mission's weather: it rolls in at
 * 15:42 and lifts at 16:07, leaving a quarter of an hour of working light.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, formatTimeOfDay, minutes, type Time } from '../../core/time';
import { signalsFor, type Dispatch, type OpticalTelegraphModel } from './model';
import type { CalendarDate } from './sun';

export const SHIP = 'SHIP ARRIVED';
export const MISSION_DATE: CalendarDate = { year: 1794, month: 12, day: 1 };
/** 15:40, Paris solar time. */
export const MISSION_START = 15 + 40 / 60;
/** The tower the fog comes down on: tower 3, counting Lille as 1. */
export const FOG_TOWER = 2;
export const FOG_IN: Time = minutes(2);
export const FOG_OUT: Time = minutes(27);

type Ctx = MissionContext<OpticalTelegraphModel>;

const tod = (c: Ctx, t: Time) => formatTimeOfDay(c.sim.timeOfDay(t) ?? 0);

/** The dispatch that carried the message on this visit (the last one handed over). */
function dispatchOf(c: Ctx): Dispatch | null {
  const ds = c.model.dispatches.filter((d) => d.handedAt !== null);
  return ds[ds.length - 1] ?? null;
}

/** When Paris's posts close on the mission day. */
function parisCloses(c: Ctx): Time {
  return c.model.line.hoursOf(c.model.line.length - 1, 0).close;
}

export const shipMission: MissionDef<OpticalTelegraphModel> = {
  id: 'ship-arrived',
  brief:
    'Lille, 1 December 1794 (11 Frimaire, Year III), 15:40. A dispatch must reach Paris tonight: SHIP ARRIVED. Fog is rolling in at tower 3, and the posts close a quarter of an hour after sunset. Encode it from the codebook (a page and a line for each word), hand it to the Lille stationnaire, and get it decoded in Paris before dusk.',
  setup(thread) {
    thread.setPlaces({ you: 'Lille', friend: 'Paris' });
    thread.write(SHIP);
  },
  start(c) {
    c.sim.clockStart = MISSION_START;
    c.model.setDate(MISSION_DATE);
    c.sim.at(FOG_IN, () => c.model.setFog(FOG_TOWER, true), 'fog rolls in at tower 3');
    c.sim.at(FOG_OUT, () => c.model.setFog(FOG_TOWER, false), 'the fog lifts at tower 3');
  },
  goals: [
    {
      text: 'Encode SHIP ARRIVED and hand it to the Lille stationnaire',
      done: (c) => c.model.dispatches.some((d) => d.handedAt !== null),
    },
    {
      text: 'The dispatch gets past the fog at tower 3',
      done: (c) => {
        const d = dispatchOf(c);
        const after = c.model.line.towers[FOG_TOWER + 1];
        return !!d && !!after && after.completions >= d.signals.length;
      },
    },
    {
      text: 'Paris decodes SHIP ARRIVED before the posts close at dusk',
      done: (c) => {
        const d = dispatchOf(c);
        return !!d && d.decodedAt !== null && d.decodedAt <= parisCloses(c) && (c.message?.received ?? '').trim() === SHIP;
      },
    },
  ],
  wall: {
    text(c) {
      const m = c.model;
      const d = dispatchOf(c);
      const line = m.line;
      const N = line.length;
      const lille = line.hoursOf(0, 0);
      const workDay = formatDuration(lille.close - lille.open);
      const people = N * 2 + 3;
      if (!d) return `Nothing was handed to the Lille stationnaire. The line could work only ${workDay} that day, from ${tod(c, lille.open)} to ${tod(c, lille.close)}.`;
      const took = d.decodedAt !== null && d.handedAt !== null ? formatDuration(d.decodedAt - d.handedAt) : null;
      const spelled = signalsFor(SHIP, false);
      const booked = signalsFor(SHIP, true);
      const ok = d.decodedAt !== null && d.decodedAt <= parisCloses(c);
      return (
        `${d.useBook ? 'From the codebook' : 'Spelled out'}, SHIP ARRIVED took ${d.signals.length} signals with the start and end signs ` +
        `(${d.useBook ? `spelled, it would have taken ${spelled}` : `from the codebook, only ${booked}`}). ` +
        `${took ? `It took ${took} from the director's hands at Lille to the director's pen at Paris, ` : ''}` +
        `${ok ? `decoded at ${tod(c, d.decodedAt!)}, before the posts closed at ${tod(c, parisCloses(c))}` : 'and dusk closed the posts before it was through: it waits on the towers until morning'}. ` +
        `Fog at one tower stopped all ${N - FOG_TOWER} towers beyond it for ${formatDuration(FOG_OUT - FOG_IN)}, and in December the line could work only ${workDay} a day. ` +
        `For two words, ${people} people stood at their posts: two stationnaires on each of ${N} towers, a director at each end and a courier. ` +
        `Messages moved at the speed of sight, but only by day, in clear weather, and with a person at every hop.`
      );
    },
  },
  next: 'a2',
};

export const missions = [shipMission];
