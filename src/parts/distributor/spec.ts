/** The synchronous distributor's entry in the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec = {
  id: 'distributor',
  name: 'Synchronous distributor',
  bornAt: 'a4',
  // Murray's code was still sent in lockstep on multiplex distributors (A5 v1)
  showsUpAt: ['a5'],
  carried: false,
  rule: 'A brush arm, driven round by governed clockwork, sweeps a ring of contact segments and joins each in turn to a ring wired to the line: the line belongs to each key or magnet for one segment of every turn. A matching distributor at the far end must turn in step, so a correcting current is sent once a turn; the far distributor is set to run a little fast, and each time it gets ahead the current works its corrector, which holds the brushes back by a small angle. If it ever runs slower, the corrector cannot help, and every unit lands on the wrong magnet.',
};
