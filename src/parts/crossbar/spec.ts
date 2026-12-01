/** The crossbar switch's entry in the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec = {
  id: 'crossbar',
  name: 'Crossbar switch',
  bornAt: 'b4',
  showsUpAt: [],
  carried: false,
  rule: 'A grid of contacts: vertical units, each with a hold magnet, crossed by five horizontal selecting bars that two select magnets each rock up or down, choosing among ten rows. Operate a row\'s select magnet, then a vertical\'s hold magnet, and the holding bar catches the finger at their crosspoint and closes its contacts. Release the select magnet and the crosspoint stays closed, held by the hold magnet alone, until the call ends. Each vertical holds one connection; each row is one path.',
};
