/** The modem and the acoustic coupler, born at H5 (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'modem',
    name: 'Modem (Bell 103)',
    bornAt: 'h5',
    showsUpAt: ['h6', 'z'],
    carried: false,
    rule: 'A telephone line carries sound, so the modem turns each bit into a tone and back (frequency-shift keying). The Bell 103 (1962): the modem that placed the call sends 1070 Hz for a 0 (space) and 1270 Hz for a 1 (mark); the one that answered sends 2025 and 2225 Hz. Different pairs, so both talk at once on one line. The far modem filters out its own tones, measures which of the two others it hears, and sets its data line to mark or space: up to 300 bits a second. It knows nothing of characters: the start and stop units are the terminal’s.',
  },
  {
    id: 'acoustic-coupler',
    name: 'Acoustic coupler',
    bornAt: 'h5',
    showsUpAt: [],
    carried: false,
    rule: 'Two rubber cups that hold a telephone handset: a small loudspeaker in one plays the modem’s tones into the handset’s mouthpiece, a microphone in the other listens at its earpiece. Nothing is wired to the telephone line, which the telephone company did not allow, so a coupler worked anywhere there was a telephone. The cups keep the room’s noise out, but not all of it.',
  },
];
