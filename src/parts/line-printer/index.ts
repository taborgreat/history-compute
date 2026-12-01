/**
 * The line printer (born at F3): an IBM 1403-style chain printer that prints
 * whole lines at real lines-per-minute onto fanfold paper. F3's computing
 * centre prints its batch output on it, F4's System/360 prints on it, and the
 * 1986 lab's `lpr` queue can drive the same object. Model from here, the look
 * from './view':
 *
 *   import { LinePrinter, IBM_1403_MODEL_2, CHAIN_H } from '../../parts/line-printer';
 *   import { buildLinePrinterView } from '../../parts/line-printer/view';
 *
 * MODEL (./model.ts), on the sim clock
 *   new LinePrinter(sim, spec?)          spec: IBM_1403_MODEL_2 (600 lpm, 132 positions, the H chain)
 *                                        or your own: { linesPerMinute, positions, chainSet, slugs,
 *                                        chainInchesPerSecond, slugPitch, linesPerInch, formLines, … }
 *   print(text, { before: 1 | 2 | 0 | 'form', tag, done })   queued; one line at a time
 *   printControlled(line, { tag, done })  first character is carriage control: ' ' 0 - 1 +
 *   printed (Emitter<PrintedLine>) · wake (idle again) · busy · queued · backlogUs
 *   pages (string[][], the fanfold paper) · lines (every PrintedLine) · tearOff()
 *   paper (Motion, lines travelled) · current { text, t0, t1, fires } · chainAt(t) · fireTime(ch, col, t0)
 *   printUs, spaceUs(n): the real timing (a line at the rated speed; skips at 33 or 75 in/s)
 *
 * VIEW (./view.ts)
 *   buildLinePrinterView(stage, printer, { scale?, name?, paperLines? })
 *   a 1403 cabinet (scale 1 = full size; pass 1/5.7 to stand beside the people figurines),
 *   the printed fanfold coming out of the top, the stack behind; Inside: the chain running,
 *   the hammer bank with each hammer lighting as it fires. Tags itself 'line-printer'.
 */
export * from './model';
// DEC's band printers (Z: the 1986 lab's LP26 with the 96-character band)
export * from './band';
