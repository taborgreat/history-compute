/**
 * The people dev bench (#/bench/_people): a harness demo, not a historical
 * machine. The model only keeps the timetable the view shows: a walker who
 * crosses the bench and back, and three journeys timed with core/carry.ts,
 * each starting again after it arrives. Not on the Map, not in the Reading.
 */
import { STEPS, type Doer, type StationAdapter, type Step } from '../../contracts/thread';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { CarrierMode } from '../../contracts/view';
import { travelTime } from '../../core/carry';
import type { EventHandle } from '../../core/sim';
import { hours, minutes, sec, type Time } from '../../core/time';

export interface DemoJourney {
  id: string;
  from: string;
  to: string;
  km: number;
  by: CarrierMode;
  departsAt: Time;
  arrivesAt: Time;
}

export interface Walker {
  leg: number;
  fromX: number;
  toX: number;
  startsAt: Time;
  duration: Time;
  /** Carrying a bundle on this leg (and handing it over at the end). */
  carrying: boolean;
}

export interface PeopleDemoModel extends StationModel {
  readonly walker: Walker;
  readonly journeys: DemoJourney[];
  /** Bumps whenever a journey is (re)planned, so the view knows to redraw it. */
  readonly revision: number;
  /** Put a different carrier on the third map. */
  setCarrier(by: CarrierMode): void;
}

/** One sensible route per carrier for the third map. Distances are approximate. */
export const ROUTES: Record<CarrierMode, { from: string; to: string; km: number }> = {
  foot: { from: 'Sardis', to: 'Susa', km: 2700 }, // the Persian Royal Road: 90 days on foot (Herodotus 5.53)
  runner: { from: 'Athens', to: 'Sparta', km: 240 }, // Pheidippides' run (Herodotus 6.105–106)
  donkey: { from: 'Assur', to: 'Kanesh', km: 1000 }, // Old Assyrian caravans, about six weeks
  horse: { from: 'Rome', to: 'Brundisium', km: 580 }, // the Appian Way
  'relay-riders': { from: 'Susa', to: 'Sardis', km: 2700 }, // the king's relay riders (Herodotus 8.98)
  coach: { from: 'Bristol', to: 'London', km: 190 }, // Palmer's first mail coach, 1784
  ship: { from: 'Liverpool', to: 'New York', km: 5600 }, // a sailing packet across the Atlantic
  train: { from: 'Washington', to: 'Baltimore', km: 61 }, // the B&O Washington Branch (1835), about 38 miles
  'messenger-boy': { from: 'Telegraph office', to: "Friend's door", km: 2 },
};

const WALK_X = 0.7;
const LEG = sec(6);
const PAUSE = sec(2.5);

export function createPeopleDemo(ctx: ModelContext): PeopleDemoModel {
  const { sim } = ctx;
  sim.clockStart = 12; // noon, so the maps show daylight to start with

  const walker: Walker = { leg: 0, fromX: -WALK_X, toX: WALK_X, startsAt: sec(0.5), duration: LEG, carrying: false };
  sim.every(
    LEG + PAUSE,
    () => {
      walker.leg++;
      walker.fromX = walker.toX;
      walker.toX = -walker.toX;
      walker.startsAt = sim.now;
      walker.carrying = walker.leg % 2 === 1;
    },
    'the walker turns round',
    sec(0.5) + LEG + PAUSE,
  );

  let revision = 0;
  const journeys: DemoJourney[] = [];
  const next = new Map<string, EventHandle>();
  /** Plan a journey that left `ago` µs before now; it starts again `rest` after it arrives. */
  const plan = (j: Omit<DemoJourney, 'departsAt' | 'arrivesAt'>, agoFraction: number, rest: Time) => {
    const takes = travelTime(j.km, j.by);
    const departsAt = sim.now - takes * agoFraction;
    const planned: DemoJourney = { ...j, departsAt, arrivesAt: departsAt + takes };
    const i = journeys.findIndex((x) => x.id === j.id);
    if (i >= 0) journeys[i] = planned;
    else journeys.push(planned);
    revision++;
    sim.cancel(next.get(j.id));
    next.set(
      j.id,
      sim.at(planned.arrivesAt + rest, () => plan(j, 0, rest), `${j.id} sets out again`),
    );
  };
  plan({ id: 'uruk', from: 'Uruk', to: 'Ur', km: 60, by: 'foot' }, 28 / 48, hours(20));
  plan({ id: 'baltimore', from: 'Mount Clare depot', to: 'Fells Point', km: 3.2, by: 'messenger-boy' }, 0.3, minutes(10));
  plan({ id: 'any', ...ROUTES.train, by: 'train' }, 0.4, hours(1));

  const adapter: StationAdapter = {
    does: Object.fromEntries(STEPS.map((s) => [s, 'person'])) as Record<Step, Doer>,
    code: 'none (a demo of the people who do the steps)',
    encode: (text) => Array.from(text).map((ch) => ({ char: ch, code: ch, kind: 'char' as const })),
    decode: (units) => units.map((u) => u.char).join(''),
  };

  return {
    adapter,
    walker,
    journeys,
    get revision() {
      return revision;
    },
    setCarrier(by) {
      plan({ id: 'any', ...ROUTES[by], by }, 0.35, by === 'messenger-boy' ? minutes(10) : hours(6));
    },
    state: () => ({
      'walker leg': walker.leg,
      carrying: walker.carrying,
      journeys: journeys.map((j) => `${j.from} → ${j.to} ${j.by}`).join('; '),
    }),
  };
}
