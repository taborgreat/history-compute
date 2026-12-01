/**
 * The writing parts (born at M1–M3): tools and surfaces for marks by hand.
 * Each has a headless model (its rule) and a view (its look and Inside view);
 * the specs are in spec.ts. Stations import from here.
 *
 *   blade     flint blade               bone      notched bone
 *   tokens    clay tokens               stylus    reed stylus
 *   tablet    clay tablet (wet → baked) envelope  clay envelope: bulla or case
 *   pen       brush, reed pen, quill    sheet     papyrus roll, parchment page
 */
import './materials';
import './writing.css';

export { FlintBlade, type BladeOptions } from './blade/model';
export { buildBladeView, type BladeView, type BladeViewOptions } from './blade/view';
export { NotchedBone, type BoneOptions, type Grouping, type Notch } from './bone/model';
export { buildBoneView, type BoneView, type BoneViewOptions } from './bone/view';
export { TOKEN_TYPES, MAX_PER_GOOD, countGoods, decodeTokens, encodeTokens, readCount, tally, type Counted, type TokenKind, type TokenType } from './tokens/model';
export { buildImpression, buildToken, tagTokens } from './tokens/view';
export { ReedStylus, type StylusOptions } from './stylus/model';
export { buildStylusView, type StylusViewOptions } from './stylus/view';
export { ClayTablet, type ClayState, type PressedSign, type TabletOptions } from './tablet/model';
export { buildTabletView, type TabletView, type TabletViewOptions } from './tablet/view';
export { CLAY_CSS, cuneiformFont, hasCuneiformFont, paintClay, pressSign, signWidth } from './tablet/draw';
export { ClayEnvelope, type EnvelopeKind, type EnvelopeOptions, type OutsideMark } from './envelope/model';
export { buildEnvelopeView, type EnvelopeView, type EnvelopeViewOptions } from './envelope/view';
export { Pen, PEN_NAMES, type PenKind, type PenOptions } from './pen/model';
export { buildPenView, type PenView, type PenViewOptions } from './pen/view';
export { WrittenSheet, wrapItems, wrapText, type Glyph, type Material, type Omission, type SheetOptions, type Slip } from './sheet/model';
export { buildSheetView, type SheetView, type SheetViewOptions } from './sheet/view';
