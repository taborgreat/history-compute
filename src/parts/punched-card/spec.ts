/** PartSpecs for the card punch and the card reader (the card itself is 'punched-card' in src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'card-punch',
    name: 'Card punch',
    bornAt: 'c1',
    showsUpAt: ['c3', 'f3'],
    carried: false,
    rule: "Holes are cut where the design or the data says, and nowhere else. Jacquard's card cutters laid the card between two perforated steel plates and drove a punch through each hole by hand; later a piano machine punched a loom card's row of eight at a stroke, Hollerith's pantograph one hole of a census card, and IBM's keypunch one column, a character, a keystroke. A wrong hole cannot be taken back: it is patched over, or the card is cut again.",
  },
  {
    id: 'card-reader',
    name: 'Card reader',
    bornAt: 'c1',
    showsUpAt: ['c2', 'c3', 'c4', 'f3'],
    carried: false,
    rule: "A card is pressed against a set of feelers, one for each hole position: Jacquard's needles, Hollerith's spring-loaded pins, IBM's wire brushes. Where there is a hole the feeler passes through (the needle stays, the pin dips into mercury, the brush touches the roller); where there is card it is stopped. Jacquard's and Hollerith's readers feel the whole card at once; IBM's readers pass the card under the brushes nine edge first, so each row is felt at its own moment in the card cycle.",
  },
];
