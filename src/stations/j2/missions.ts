/**
 * J2's mission (spec: "Change the banner: erase it under UV, then burn the new
 * one. The wall: Minutes of UV for every change."). Goals are read from the
 * bench's state only: the chip found blank after the lamp, a verified burn of
 * the new banner, and the banner on the Teletype's paper.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import type { J2Model } from './model';

type Ctx = MissionContext<J2Model>;

export const NEW_BANNER = 'HELLO FROM THE NEW CHIP';

const fmt = (m: number) => (m < 10 ? m.toFixed(1) : String(Math.round(m)));

export const changeBannerMission: MissionDef<J2Model> = {
  id: 'change-banner',
  brief:
    'The 8008 board prints its old start-up banner when you press RESET. Change it to the new one: take the 1702A out of the board, erase it in the UV eraser (the drawer, then START: the timer is set for the recommended dose), burn the new banner in the programmer (BURN: 32 loops over all 256 words, about two minutes), put it back in the board and press RESET. The Code lens has the bytes and the program that prints them.',
  setup(thread) {
    thread.write(NEW_BANNER);
  },
  goals: [
    { text: 'Erase the chip under the UV lamp until every bit reads 0', done: (c: Ctx) => c.model.stats().erasedBlank > 0 },
    { text: 'Burn the new banner: 32 loops, and every word reads back right', done: (c: Ctx) => c.model.stats().messageChars > 0 },
    { text: 'RESET the board: the Teletype prints the new banner', done: (c: Ctx) => c.model.stats().messagePrinted },
  ],
  wall: {
    text(c: Ctx) {
      const s = c.model.stats();
      const lamp = c.model.eraser.lamp;
      return (
        `You kept the chip under the ${lamp.id} lamp for ${fmt(s.uvMinutes)} minutes (a dose of ${s.dose.toFixed(1)} W·s/cm²; Intel asked for 6, with a guardband) ` +
        `and in the programmer for ${fmt(s.burnMinutes)} minutes, to change ${s.messageChars} characters of a banner` +
        `${s.changeMinutes !== null ? `: ${fmt(s.changeMinutes)} minutes from the first move to the new banner on the paper` : ''}. ` +
        `Every change to a program held in ROM went the same way: out of the socket, into the light, through the programmer, back in. ` +
        `Bigger EPROMs came (the 2708 in 1975, four times the bits) and needed more light, not less; only chips that could be erased electrically (the EEPROM, then flash in the 1980s) took the lamp away. ` +
        `A hobbyist’s computer would load its programs another way: by its switches and from paper tape into RAM.`
      );
    },
    hit: (c: Ctx) => c.model.stats().messagePrinted,
  },
  next: 'j3',
};

export const missions = [changeBannerMission];
