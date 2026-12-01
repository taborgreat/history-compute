/**
 * E3's mission (spec: "Build the message waiting flag three ways (relays,
 * tubes, transistors) and compare size, power and speed. The wall: Still one
 * part at a time, wired by hand: it has to become a chip."). You wire each
 * flag by hand in the Code lens (what SETs it, what RESETs it); the goals are
 * read from the bench's log of the lamps, kept as they really came on and went
 * out, and the wall puts the three side by side with numbers from the run.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { minutes, ms } from '../../core/time';
import type { E3Model } from './model';
import { TECHS, TECH_NAME, type Tech } from './nand';

type Ctx = MissionContext<E3Model>;

export const TELEGRAM = 'Shipment arrives Thursday. Meet the noon train with the cart.';

const litOnArrival = (c: Ctx, t: Tech) => {
  const l = c.model.log;
  const r = c.model.flags.records[t];
  return l.arrivedAt !== null && r.lampOnAt !== null && r.lampOnAt >= l.arrivedAt && r.lampOnAt - l.arrivedAt < ms(50);
};

function fmtTime(t: number | null): string {
  if (t === null) return '—';
  if (t >= 1000) return `${(t / 1000).toFixed(1)} ms`;
  if (t >= 1) return `${t.toFixed(1)} µs`;
  return `${Math.round(t * 1000)} ns`;
}

function fmtWatts(w: number): string {
  return w >= 1 ? `${w.toFixed(1)} W` : `${(w * 1000).toFixed(0)} mW`;
}

export const flagsMission: MissionDef<E3Model> = {
  id: 'three-flags',
  brief:
    'Build the “message waiting” flag three ways, by hand: a relay that holds itself in, a pair of triodes, a pair of transistors. In the Code lens, wire each one: which pulse SETS it (the line watcher, as a telegram starts to come in) and which RESETS it (READ, on your friend’s desk). Then have the far office send the telegram. All three lamps must light as it comes in, stay lit untouched until your friend comes back and reads it, and go out at READ. Then compare what each cost: size, power and speed.',
  setup(thread) {
    thread.setPlaces({ you: 'the head office', friend: 'the branch office' });
    thread.write(TELEGRAM);
  },
  start(c) {
    c.sim.clockStart = 9;
    for (const t of TECHS) c.model.setWiring(t, { set: 'none', reset: 'none' });
  },
  goals: [
    { text: 'The telegram comes in, and all three lamps light: relays, tubes, transistors', done: (c) => TECHS.every((t) => litOnArrival(c, t)) },
    {
      text: 'All three stay lit, untouched, until your friend comes back and reads it',
      done: (c) => {
        const l = c.model.log;
        return l.readAt !== null && l.arrivedAt !== null && l.readAt - l.arrivedAt >= minutes(20) && TECHS.every((t) => litOnArrival(c, t) && l.litThroughWait[t]);
      },
    },
    {
      text: 'READ puts all three out',
      done: (c) => {
        const l = c.model.log;
        return l.readAt !== null && TECHS.every((t) => l.litThroughWait[t] && !c.model.flags.lit(t) && (c.model.flags.records[t].lampOffAt ?? -1) >= l.readAt!);
      },
    },
  ],
  wall: {
    text(c) {
      const m = c.model;
      const r = m.flags.records;
      const parts = Object.fromEntries(TECHS.map((t) => [t, m.flags.flags[t].parts()])) as Record<Tech, { list: string; joints: number }>;
      const relayCoil = (24 / 400.5) ** 2 * 400;
      const tubeW = m.flags.flags.tube.watts().flag;
      const trW = m.flags.flags.transistor.watts().flag;
      const joints = TECHS.reduce((s, t) => s + parts[t].joints, 0);
      return (
        `One bit, three ways. To light: relays ${fmtTime(r.relay.setTook)}, tubes ${fmtTime(r.tube.setTook)}, transistors ${fmtTime(r.transistor.setTook)}. ` +
        `To hold it: the relay ${relayCoil.toFixed(1)} W in its coil, the triodes ${fmtWatts(tubeW)} (heaters burning whether or not a telegram waits), the transistors ${fmtWatts(trW)}. ` +
        `What it takes: ${TECHS.map((t) => `${TECH_NAME[t]}, ${parts[t].list}: ${parts[t].joints} joints`).join('; ')}. ` +
        `That is ${joints} connections made by hand for three bits, and a computer needs thousands: every transistor, resistor and wire still a separate part, soldered one at a time. ` +
        `It has to become a chip. In March 1960 Texas Instruments put the first integrated circuit on sale, the Type 502 binary flip-flop, for $450: this pair, made in one piece of semiconductor. By 1964 an SN7400 held four NAND gates on one chip, and two of them, each feeding the other, make the flag.`
      );
    },
  },
  next: 'j1',
};

export const missions = [flagsMission];
