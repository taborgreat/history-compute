/** A battery of cells in series (Grove, Daniell, gravity), on the circuit solver. Born at A2. */
import type { PartSpec } from '../../contracts/part';
import { partSpec } from '../registry';

export * from './model';
export * from './view';

export const spec: PartSpec = partSpec('battery')!;
