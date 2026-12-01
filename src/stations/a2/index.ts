/**
 * A2 · The electric telegraph and Morse code (1837–1844), with v1 the embossing
 * register, v2 the sounder and v3 Edison's quadruplex. The reference station:
 * see docs/BUILDING.md.
 *
 *   model.ts     picks the machine: simplex.ts (v1, v2) or quad.ts (v3)
 *   operator.ts  the people at the two ends: the operator's ear, the auto-operator, the clerk
 *   desk.ts      the shared message: who does each step, line chatter, the messenger boy
 *   view*.ts     the bench in 3D; code.ts the Code lens; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountConfig } from './code';
import { createTelegraph, type TelegraphModel } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildTelegraphView } from './view';

export default defineStation<TelegraphModel>({
  id: 'a2',
  model: createTelegraph,
  view: buildTelegraphView,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountConfig(el, ctx, model) },
  missions,
  versions: {
    v1: { glow: ['register'] },
    v2: { glow: ['sounder', 'relay', 'local-battery'] },
    v3: { glow: ['quadruplex'] },
  },
  tour: [
    { target: 'key', view: 'The key', text: 'The key: press it (or hold the space bar) and its contact closes the line. A short press is a dot, a longer one a dash.' },
    { target: 'battery', text: 'Washington’s battery: Grove cells in glass jars, 1.96 volts each, joined in series.' },
    { target: 'line', view: 'The line', text: 'The line: one wire on poles, its resistance growing with every mile. The earth carries the current back.' },
    {
      target: 'relay',
      view: 'The relay',
      text: 'The relay: a weak current from the line pulls its light armature, which closes a second, local circuit with its own battery. Open Inside to see the two circuits. (On the 1844 line, v1, there was none: the register sat in the line itself. The Code lens cuts the relay in or out.)',
    },
    { target: 'sounder', view: 'The sounder', text: 'The sounder clicks down when the current comes and clacks up when it stops. The clerk hears the time between: dot or dash.' },
    { target: 'register', view: 'The register', text: 'Before the sounder (v1, 1844), a register embossed the dots and dashes into a moving paper strip, to be read by eye.' },
    { text: 'The clerk writes each letter down as he hears it; a messenger boy carries the telegram to the door. Settings (code, speed, miles, relay, cells) are in the Code lens.' },
  ],
  speeds: { presets: [0.01, 0.1, 1, 10, 60], initial: 1 },
  then: THEN,
});
