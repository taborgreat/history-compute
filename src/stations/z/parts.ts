/**
 * Everything on this Bench is a carried part from an earlier station
 * (spec Z: "Everything on this Bench is a carried part from an earlier
 * station"). The lab's own view tags things only through `tagLab`, and only
 * with these ids, every one a part in the library (src/parts/registry.ts):
 * the part's own card shows, never one of the lab's. The parts the
 * registry says end in the lab (showsUpAt 'z') come with their own views,
 * built by the part's module (the line printer, the disk drive, the tape
 * drive, the modem, the mouse), which tag themselves.
 */
import type * as THREE from 'three';
import type { Stage } from '../../bench/stage';

/** Each id the lab's view tags itself, where it came from, and what it is in the room. */
export const LAB_TAGS = {
  'integrated-circuit': 'E3: the VAX-11/780’s logic boards, TTL on chips',
  gate: 'D2: the gates those chips are made of',
  'flip-flop': 'D5: the VAX’s registers, a flip-flop for each bit',
  byte: 'F4: the VAX’s memory, a byte at every address',
  'start-stop': 'A5: each terminal’s serial line to the VAX, 9600 baud, start and stop bits',
  'keyboard-qwerty': 'A3b: the keyboards (the VT100’s own carry it too)',
  'dial-pulses': 'B3: the calling unit dials hostvax with pulses',
  'magnetic-recording': 'E2: the disk packs and the tape',
  message: 'M1: the team’s letter, on the printer’s paper',
} as const;

export type LabTag = keyof typeof LAB_TAGS;

/** Tag an object of the lab with a library part (its own card): the only way the lab's view tags anything. */
export function tagLab(stage: Stage, obj: THREE.Object3D, id: LabTag, state?: () => Record<string, unknown>): void {
  stage.tagPart(obj, id, state);
}

/**
 * The part modules whose own views stand in the room, by the registry id
 * each tags itself with (they are built in view.ts from these modules).
 */
export const PART_VIEWS: Record<string, string> = {
  'line-printer': 'src/parts/line-printer (F3), with DEC’s LP26 band',
  'disk-drive': 'src/parts/disk-drive (E4), with DEC’s RP06 pack',
  'tape-drive': 'src/parts/tape-drive (E4), with DEC’s TU77',
  modem: 'src/parts/modem (H5): the Bell 103',
  mouse: 'src/parts/mouse (I3): the Sun’s, its optical variant on its pad (I5), built by the Sun’s own view (systems/sun/view)',
  glyphs: 'src/parts/glyphs (I1): each VT100’s character ROM, in the terminal system’s view',
  'keyboard-qwerty': 'src/parts/keyboard (A3b): each VT100’s keyboard, in the terminal system’s view, and the Sun’s (its ‘sun-3’ layout), in the Sun’s',
};
