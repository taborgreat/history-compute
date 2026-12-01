/**
 * D6 · Colossus (Bletchley Park, 1943–1944). The German high command's
 * teleprinter traffic, enciphered by the Lorenz SZ42 ("Tunny"), is taken down
 * at Knockholt and broken at Bletchley Park: Colossus counts Tutte's
 * statistic for every setting of the χ wheels, the highest count is the
 * setting, the Testery sets the rest, and Tunny prints the plain text.
 *
 *   lorenz.ts    the SZ42: twelve wheels at their real sizes, the motor, the limitation
 *   message.ts   the mission's (made-up) intercept and the operators' doubled shifts
 *   link.ts      the radio link at 50 baud and Knockholt's reperforator (the paper-tape part)
 *   colossus.ts  Colossus Mark 2: the tape loop, the thyratron rings, five counters, the typewriter
 *   testery.ts   the ψ and motor settings from a crib
 *   model.ts     the bench and the message; view.ts the 3D; code.ts the switches (the Code lens)
 */
import { defineStation } from '../../contracts/station';
import { mountD6Code } from './code';
import { createD6, type D6Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildD6View } from './view';

export default defineStation<D6Model>({
  id: 'd6',
  model: createD6,
  view: buildD6View,
  code: { kind: 'program', mount: (el, ctx, model) => mountD6Code(el, ctx, model) },
  missions,
  tour: [
    { target: 'german-end', view: 'The German end', text: 'The German end of a Tunny link: a teleprinter and the Lorenz SZ42 cipher attachment, twelve wheels at the top. Every character typed has the key added to its five impulses before the radio sends it.' },
    { target: 'knockholt', view: 'Knockholt', text: 'Knockholt, in Kent: the receiver takes the signal down and a reperforator punches the cipher text on tape as it comes. The tape goes on to Bletchley Park by landline.' },
    { target: 'bedstead', view: 'The bedstead', text: 'The tape loop on Colossus’s “bedstead”, going round at 5,000 characters a second past eight photocells. Watch it at 1/1000×: each row of holes is one character of cipher text.' },
    { target: 'colossus', view: 'Colossus', text: 'Colossus Mark 2: 2,400 valves. Thyratron rings make the wheels’ patterns, the switch panel picks the condition, and five counters count where it holds, for five settings at once. Press START (or R) when the tape is on.' },
    { target: 'typewriter', view: 'The typewriter', text: 'Scores above the set total are printed on the typewriter while the tape goes round again. The highest is the setting of the wheels.' },
    { target: 'tunny', view: 'Tunny and the Testery', text: 'With the χ settings, the Testery sets the ψ and motor wheels by hand, and Tunny, a British copy of the German machine, prints the plain text.' },
    { view: 'Overview', text: 'The Code lens has the switches for each run, the scores, the settings found and the wheel patterns. The Then lens names every simplification.' },
  ],
  speeds: { presets: [0.0002, 0.001, 0.01, 1, 10, 60, 600], initial: 1 },
  then: THEN,
});
