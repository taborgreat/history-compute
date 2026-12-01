/**
 * Magnetic recording (a carried part, spec 1.3): born at E2 on the drum, the
 * same rule on E4's tape and disk and Z's disks. Its PartSpec is
 * 'magnetic-recording' in src/parts/registry.ts.
 *
 * The rule: a bit is the direction a small patch ("cell") of a magnetic
 * surface is magnetized. A write head, a coil on a ring of iron with a tiny
 * gap, magnetizes the patch passing under the gap one way or the other by the
 * direction of its current. A read head feels a pulse only where the
 * magnetization CHANGES under it (the flux reverses), so the surface must move:
 * you wait for the patch to come round (drum, disk) or along (tape). The
 * magnetization stays with the power off.
 *
 * Here a 1 is magnetized one way (+1, "N" up) and a 0 the other (−1): non-
 * return-to-zero recording. (Machines used several schemes: return-to-zero,
 * NRZ, phase modulation; the bench does not say which a given drum used.)
 *
 *   const track = new MagneticTrack(2560);
 *   track.writeBits(0, 40, value);          // a word into cells 0–39
 *   track.readBits(0, 40);                  // and back
 *   track.fluxChange(17);                   // +1 / −1 / 0: the read head's pulse at cell 17
 */

export class MagneticTrack {
  /** Each cell's magnetization: +1 (a 1) or −1 (a 0). */
  readonly cells: Int8Array;
  /** Bumped on every write (views redraw the surface when it moves). */
  version = 0;

  constructor(readonly length: number) {
    this.cells = new Int8Array(length).fill(-1);
  }

  bit(i: number): number {
    return this.cells[this.wrap(i)] > 0 ? 1 : 0;
  }

  /** The write head magnetizes one cell: +1 for a 1, −1 for a 0. */
  write(i: number, bit: number): void {
    const v = bit ? 1 : -1;
    const k = this.wrap(i);
    if (this.cells[k] === v) return;
    this.cells[k] = v;
    this.version++;
  }

  /** `n` cells from `at` as a number, least significant first (the first cell under the head). */
  readBits(at: number, n: number): number {
    let v = 0;
    for (let d = 0; d < n; d++) v += this.bit(at + d) * 2 ** d;
    return v;
  }

  writeBits(at: number, n: number, value: number): void {
    for (let d = 0; d < n; d++) this.write(at + d, Math.floor(value / 2 ** d) % 2);
  }

  /** What the read head feels as cell i arrives under it: the change from the cell before (+1 rising, −1 falling, 0 none). */
  fluxChange(i: number): number {
    const a = this.cells[this.wrap(i - 1)];
    const b = this.cells[this.wrap(i)];
    return a === b ? 0 : b > a ? 1 : -1;
  }

  wrap(i: number): number {
    const n = this.length;
    return ((i % n) + n) % n;
  }
}
