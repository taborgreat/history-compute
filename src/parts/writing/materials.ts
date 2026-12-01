/**
 * Materials for the writing parts, added the add-only way (materials.ts
 * `defineMaterial`). Import this module before calling mat('flint') etc.
 */
import { defineMaterial } from '../materials';

defineMaterial('flint', { color: 0x4a4038, metalness: 0.05, roughness: 0.32 });
defineMaterial('flint-cortex', { color: 0xb9ab8f, metalness: 0, roughness: 0.95 });
defineMaterial('bone-old', { color: 0xd8c9a6, metalness: 0, roughness: 0.7 });
defineMaterial('notch', { color: 0x5a4632, metalness: 0, roughness: 0.95 });
defineMaterial('reed', { color: 0xc9b46e, metalness: 0, roughness: 0.6 });
defineMaterial('reed-cut', { color: 0xe6dcb4, metalness: 0, roughness: 0.8 });
defineMaterial('clay-dry', { color: 0xc49a70, metalness: 0, roughness: 0.97 });
defineMaterial('clay-baked', { color: 0xb5704a, metalness: 0, roughness: 0.9 });
defineMaterial('clay-shadow', { color: 0x6e4a30, metalness: 0, roughness: 1 });
defineMaterial('feather', { color: 0xf2eee4, metalness: 0, roughness: 0.75 });
defineMaterial('horn', { color: 0x3b2a1c, metalness: 0.1, roughness: 0.4 });
defineMaterial('ink-pot', { color: 0x2e2a26, metalness: 0.1, roughness: 0.5 });
defineMaterial('ink-wet', { color: 0x0e0c0a, metalness: 0.2, roughness: 0.15 });
defineMaterial('ochre', { color: 0xa8432a, metalness: 0, roughness: 0.9 });
defineMaterial('palette-wood', { color: 0xb08a58, metalness: 0, roughness: 0.75 });
defineMaterial('leather', { color: 0x6b4426, metalness: 0, roughness: 0.75 });
defineMaterial('vellum-edge', { color: 0xd8c08c, metalness: 0, roughness: 0.9 });

export const WRITING_MATERIALS = true;
