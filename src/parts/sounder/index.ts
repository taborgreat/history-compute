/** The sounder: an electromagnet that clicks a lever down and a spring that clacks it back. Born at A2. */
import type { PartSpec } from '../../contracts/part';
import { partSpec } from '../registry';

export * from './model';
export * from './view';

export const spec: PartSpec = partSpec('sounder')!;
