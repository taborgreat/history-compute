/** The telegraph key: a lever whose contacts close (and open) circuits; it measures every press. Born at A2. */
import type { PartSpec } from '../../contracts/part';
import { partSpec } from '../registry';

export * from './model';
export * from './view';

export const spec: PartSpec = partSpec('key')!;
