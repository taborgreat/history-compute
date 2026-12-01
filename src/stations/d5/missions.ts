/**
 * D5's mission (spec: "Build a message waiting lamp that stays on until the
 * message is read. The wall: One bit is not a message."). You wire the flag in
 * the Code lens; the goals are read from the flag's log, kept by the model as
 * the lamp really came on and went out.
 */
import { encodeIta2 } from '../../codes';
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { minutes, ms } from '../../core/time';
import { TUBE_6SN7 } from '../../parts/tube/model';
import type { D5Model } from './model';

type Ctx = MissionContext<D5Model>;

export const TELEGRAM = 'Shipment arrives Thursday. Meet the noon train with the cart.';

const arrivedAndLit = (c: Ctx) => {
  const l = c.model.log;
  return l.arrivedAt !== null && l.lampOnAt !== null && l.lampOnAt >= l.arrivedAt && l.lampOnAt - l.arrivedAt < ms(1);
};

export const flagMission: MissionDef<D5Model> = {
  id: 'message-waiting',
  brief:
    'Build a “message waiting” lamp that stays on until the message is read. Your friend is out of the office. In the Code lens, wire the flip-flop: which pulse SETS it (a pulse on tube A’s grid stores 1), which RESETS it (on tube B’s grid: 0), and which tube’s neon is the lamp on your friend’s desk. Then have the far office send the telegram. The lamp must come on as the telegram comes in, stay on with nobody touching it until your friend comes back and reads it, and go out when they press READ.',
  setup(thread) {
    thread.setPlaces({ you: 'the head office', friend: 'the branch office' });
    thread.write(TELEGRAM);
  },
  start(c) {
    c.sim.clockStart = 9;
    c.model.setWiring({ set: 'none', reset: 'none', lamp: 0 });
  },
  goals: [
    { text: 'The telegram comes in, and the lamp on your friend’s desk lights', done: arrivedAndLit },
    {
      text: 'It stays lit, with nobody touching it, until your friend comes back and reads it',
      done: (c) => {
        const l = c.model.log;
        return arrivedAndLit(c) && l.readAt !== null && l.litThroughWait && l.readAt - l.arrivedAt! >= minutes(20);
      },
    },
    {
      text: 'Pressing READ puts the lamp out',
      done: (c) => {
        const l = c.model.log;
        return l.readAt !== null && l.litThroughWait && !c.model.lampOn && l.lampOffAt !== null && l.lampOffAt >= l.readAt;
      },
    },
  ],
  wall: {
    text(c) {
      const l = c.model.log;
      const waited = l.arrivedAt !== null && l.readAt !== null ? Math.round((l.readAt - l.arrivedAt) / minutes(1)) : null;
      const text = c.message?.text ?? TELEGRAM;
      const chars = Array.from(text).length;
      const combos = encodeIta2(text).length;
      const bits = combos * 5;
      const watts = TUBE_6SN7.heaterVolts * TUBE_6SN7.heaterAmps;
      const flagW = 2 * watts;
      return (
        `Your lamp held one bit, “a telegram is waiting”${waited !== null ? `, for ${waited} minutes` : ''}, with nothing moving and nobody touching it, on ${flagW.toFixed(1)} W of heaters. ` +
        `But one bit is not a message. The telegram itself is ${chars} characters: ${combos} combinations of five units with the shifts, ${bits} bits. ` +
        `To hold it in flip-flops would take ${bits} of them: ${bits * 2} triodes and about ${Math.round(bits * flagW)} W of heaters, burning all day to keep ${chars} letters. ` +
        `“A device with two stable positions, such as a relay or a flip-flop circuit, can store one bit of information”, Shannon wrote in 1948; N of them store N bits. The text still waits on paper.`
      );
    },
  },
  next: 'd6',
};

export const missions = [flagMission];
