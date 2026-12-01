/** The Morse embossing register (1844): clockwork paper strip, embossed by an electromagnet's lever. Born at A2. */
import type { PartSpec } from '../../contracts/part';
import { partSpec } from '../registry';

export * from './model';
export * from './view';

export const spec: PartSpec = partSpec('register')!;
