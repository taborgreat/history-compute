/**
 * The magnetic tape drive (born at E4: UNIVAC's UNISERVO, 1951; F3's batch tapes,
 * F4, Z). Its PartSpec is 'tape-drive' (spec.ts). The tape's surface is magnetic
 * recording, the carried part (src/parts/memory: MagneticTrack).
 *
 * ─ The rule (model.ts) ──────────────────────────────────────────────────────────────────────────────
 *   const reel = TapeReel.of('archive', texts)      blocks of 720 characters, 5.625 in each, 2.4 in apart
 *   const d = new TapeDrive(sim, { name, spec: UNISERVO_I, reel })
 *   d.readForward(done) · d.readBackward(done) · d.write(text, done) · d.rewind(done) · d.load(reel)
 *     one order at a time, each with the real motions: 10 ms to start, 10 ms up to 100 in/s, the block
 *     and the gap, 10 ms on at speed, 10 ms to stop (a block every 100 ms); 0.6 s to turn round;
 *     the leader (1.5 s) before the first block; rewinding at 100 in/s.
 *   d.position() (in along the tape) · d.speed() · d.state · d.activeBlock · d.nextBlock · d.headBlock()
 *   d.blockTime() · d.reelLengths() · d.reelAngle(len) · d.reelRadius(len) · d.done (TapeOp) · d.changed · d.card()
 *   TapeBlock: a MagneticTrack per channel, two cells a line, return to zero; TapeDriveSpec.code (a TapeCode:
 *   channels, line(ch), char(line)) says how a character goes across the tape (default UNIVAC_TAPE_CODE:
 *   sprocket, check, two zone, four excess-three). A later drive (F3's 7-track IBM tape) gives its own spec and code.
 *
 * ─ The UNIVAC code (univac-code.ts) ─────────────────────────────────────────────────────────────────
 *   UNIVAC_CODE · univacCheck · univacPulses · univacForm ('1 01 0100' for A) · encodeUnivac · decodeUnivac
 *
 * ─ The look (view.ts) ───────────────────────────────────────────────────────────────────────────────────
 *   buildTapeDriveView(stage, drive, { scale, name }) → the UNISERVO's front panel: two reels turning
 *   as the tape winds, the capstan and head, the two loops on their floating pulleys; Inside, the
 *   tape under the head magnified, its eight channels of magnetized patches going by.
 */
export * from './model';
export * from './univac-code';
export { spec } from './spec';
// DEC's TU77 and nine-track tape (Z, the 1986 lab's VAX)
export * from './dec';
