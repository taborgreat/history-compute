/**
 * The byte (a carried part, src/parts/registry.ts 'byte': born at F4, again at
 * J1 and H4): eight bits with their own address, words as bytes in a row.
 * Headless helpers in model.ts; the memory strip in view.ts.
 *
 *   import { bytesAt, wordAt, hex2, asciiChar } from '../../parts/byte';
 *   import { buildByteStripView } from '../../parts/byte/view';
 */
export * from './model';
