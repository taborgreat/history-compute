/**
 * The IBM keypunches' looks (K-7), added to the keyboard part's open looks:
 * import this module where you draw an 026 or an 029 (it also registers their
 * layouts, keypunch.ts).
 *
 *  - 'ibm-026': "the punching keys are gray with blue lettering and the
 *    control keys are blue with white lettering" (IBM 24/26 Card Punch
 *    Reference Manual, A24-0520-3, p. 11); round keytops; the green
 *    correction key carries its own colours in the layout. The shades are
 *    the bench's.
 *  - 'ibm-029': from the photograph of the keyboard in the IBM 29 Card Punch
 *    Reference Manual (A24-3332-3, Figure 28): light character keys with dark
 *    legends, the function keys a darker shade with white legends; their blue
 *    is assumed, as the 026's.
 */
import './keypunch';
import { defineKeyboardLook, type KeyboardLook } from './view';

const FONT = 'Arial, Helvetica, sans-serif';

export const IBM_026_LOOK: KeyboardLook = {
  top: '#a9afb4',
  ink: '#1d4a8c',
  fnTop: '#2b5a8e',
  fnInk: '#f3f1ea',
  rim: null,
  stem: 'iron-dark',
  lever: 'iron-dark',
  base: 'enamel-grey',
  font: FONT,
  caps: 'body',
};
export const IBM_029_LOOK: KeyboardLook = {
  top: '#e7e3d9',
  ink: '#1b1b1b',
  fnTop: '#5b7490',
  fnInk: '#f3f1ea',
  rim: null,
  stem: 'iron-dark',
  lever: 'iron-dark',
  base: 'enamel-grey',
  font: FONT,
  caps: 'body',
};

defineKeyboardLook('ibm-026', IBM_026_LOOK);
defineKeyboardLook('ibm-029', IBM_029_LOOK);
