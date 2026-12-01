/**
 * G1 · Whirlwind, SAGE and the light gun (1950s). One situation display
 * console of a SAGE direction center: the radar's reports over a telephone
 * line, the picture rewritten every 2.5 s one message after another, and the
 * light gun (born here: src/parts/light-pen) picking by the beam's timing.
 *
 *   model.ts       the radar, the lines, the display cycle, the gun, the program's answers
 *   geo.ts         the sector map; charactron.ts the track numbers' stencils
 *   view.ts        the console in 3D; code.ts the Code lens; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountG1Code } from './code';
import { missions } from './missions';
import { createG1, type G1Model } from './model';
import { THEN } from './then';
import { buildG1View } from './view';

export default defineStation<G1Model>({
  id: 'g1',
  model: createG1,
  view: buildG1View,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountG1Code(el, ctx, model) },
  missions,
  tour: [
    { target: 'situation-display', view: 'The situation display', text: 'The situation display: a 19-inch tube rewritten every 2.5 s, one message after another. The coastline, the radar blips of the last seven scans (the newest bright), and the tracks: a bright locator dot, a number, a heading line.' },
    { target: 'light-gun', view: 'The situation display', text: 'The light gun. Click a blip to hold the gun to it and pull the trigger. It knows nothing of where it is: it waits for the beam to draw a bright spot under it, and the equipment records what was being drawn at that instant. Slow the clock to 1/100 to watch it.' },
    { target: 'digital-display', text: 'The digital display: the program’s answer about the track you picked, once it reads the gun’s entry (about every 5 s).' },
    { target: 'radar', text: 'The long-range radar on Cape Cod, turning every 12 s. As its beam passes each aircraft, range and azimuth go down a telephone line to the direction center at 1,300 bits a second (the Wire lens).' },
    { target: 'fsq7', text: 'The AN/FSQ-7: two computers, one on standby, almost 60,000 tubes. A scale model.' },
  ],
  speeds: { presets: [0.001, 0.01, 0.1, 1, 10, 60], initial: 1 },
  then: THEN,
});
