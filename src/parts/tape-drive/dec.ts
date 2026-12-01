/**
 * DEC's TU77 tape transport (added for Z, the 1986 lab: the VAX's dumps
 * and the tape the team sends out on Friday), on the tape-drive part's rule.
 * Nine tracks across the half-inch tape: a byte in eight of them and odd
 * parity in the ninth, 1,600 bytes to the inch (phase encoded), 125 inches
 * a second, 0.6 inch gaps, 2,400-foot reels, rewinding at 440 in/s
 * (DEC, TU77 Magnetic Tape Transport, and the PDP-11 and VAX peripherals
 * handbooks). The start and stop times (about 3 ms in the vacuum columns),
 * and the blocks of 10,240 bytes that 4.3BSD's dump wrote, are figures of
 * the class of drive, not the TU77's own.
 *
 *   import { TU77 } from '../../parts/tape-drive';
 *   const d = new TapeDrive(sim, { name: 'TU77', spec: TU77 });
 */
import type { TapeCode, TapeDriveSpec } from './model';

/** Nine-track tape: the eight bits of a byte, and a ninth channel making the count of ones odd. */
export const NINE_TRACK_CODE: TapeCode = {
  name: 'nine-track, odd parity',
  channels: 9,
  line(ch) {
    const c = ch.codePointAt(0) ?? 0;
    if (c > 255) return null;
    const bits = Array.from({ length: 8 }, (_, k) => (c >> (7 - k)) & 1);
    const ones = bits.reduce((a, b) => a + b, 0);
    return [...bits, ones % 2 === 0 ? 1 : 0];
  },
  char(p) {
    if (p.length < 9 || p.reduce((a, b) => a + b, 0) % 2 !== 1) return null;
    return String.fromCharCode(p.slice(0, 8).reduce((v, b) => v * 2 + b, 0));
  },
};

export const TU77: TapeDriveSpec = {
  name: 'DEC TU77',
  ips: 125,
  density: 1600,
  blockChars: 10240,
  gapInches: 0.6,
  startDelayMs: 1,
  accelMs: 3,
  stopDelayMs: 1,
  decelMs: 3,
  reverseMs: 10,
  rewindIps: 440,
  leaderInches: 180,
  reelFeet: 2400,
  reelBlocks: 3500,
  thicknessIn: 0.0015,
  hubIn: 2.25,
  channels: 9,
  code: NINE_TRACK_CODE,
  source: 'DEC TU77 Magnetic Tape Transport (EK-TU77-OP); DEC PDP-11 and VAX peripherals handbooks: 125 in/s, 800 and 1,600 bpi, nine tracks, 440 in/s rewind, 2,400-foot reels; start, stop and block size assumed',
};
