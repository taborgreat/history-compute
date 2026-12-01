/**
 * The magnetic disk file (born at E4: IBM's 350 for the 305 RAMAC, 1956; G5's Unix
 * disk, Z). Its PartSpec is 'disk-drive' (spec.ts). The records are magnetic
 * recording, the carried part (src/parts/memory: MagneticTrack).
 *
 * ─ The rule (model.ts) ──────────────────────────────────────────────────────────────────────────────
 *   const f = new DiskFile(sim, { spec: IBM_350 })
 *   f.read(address, done) · f.write(address, text, done) · f.update(address, (old) => next, done)
 *     one order at a time: the arm out, the carriage to the disk, the detent, the arm in, the heads
 *     down (or only in or out, on the same disk); wait for the record to come round; 10 ms to pass.
 *     An update reads, lets the disk turn once, and writes the record back in place.
 *   f.seekTime(from, to) · f.latencyAt(record, t) · f.angle() · f.arm · f.state · f.active · f.target
 *   f.peek(address) · f.has(address) · f.fill(records) · f.cells(address) · f.done (DiskOp) · f.card()
 *   parseAddress(12345) → { disk 12, track 34, record 5 } · addressOf · fmtAddress
 *   DiskFileSpec (IBM_350): geometry, rpm, the arm's figures; `access: 'comb'` for a head on every face
 *   (only the track changes); `code: DiskCode` for another machine's characters (default the 305's).
 *
 * ─ The 305's code (ramac-code.ts) ───────────────────────────────────────────────────────────────────
 *   ramacSpots(ch) (0, X, 1, 2, 4, 8, check) · ramacChar · ramacForm · encodeRamac · decodeRamac
 *
 * ─ The look (view.ts) ───────────────────────────────────────────────────────────────────────────────────
 *   buildDiskFileView(stage, file, { scale, name }) → fifty disks turning on their shaft, the access
 *   arm on its carriage riding up and down beside them and sliding in; Inside, the track under the
 *   head with its ten records, the one wanted lit, its magnetized spots.
 */
export * from './model';
export * from './ramac-code';
export { spec } from './spec';
// DEC's RP06 pack (Z, the 1986 lab's VAX)
export * from './dec';
