/** The line: resistance per mile, the earth return; and the drawn wire with its Inside current. Born at A2. */
import type { PartSpec } from '../../contracts/part';
import { partSpec } from '../registry';

export * from './model';
export * from './view';

export const spec: PartSpec = partSpec('wire')!;
