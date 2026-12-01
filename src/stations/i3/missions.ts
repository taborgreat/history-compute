/**
 * I3's mission (spec: "Open a linked note from inside a message. The wall: A
 * demo, not a product."). Goals are read from the model only.
 */
import type { MissionDef } from '../../contracts/mission';
import type { NlsModel } from './model';

export const jumpLink: MissionDef<NlsModel> = {
  id: 'jump-link',
  brief: 'Your message is in an NLS file you share with your friend, and in it is a link to your notes. Open the linked note: move the mouse until the bug points at the link, give the command Jump Link (J, then L, on the keyset or the keyboard), and select the link with the right-hand mouse button.',
  goals: [
    { text: 'Move the mouse until the bug points at the link in your message', done: (c) => c.model.pointedAtLink },
    { text: 'Give the command Jump Link: J, then L', done: (c) => c.model.commandGiven },
    { text: 'Select the link: the note opens below the dotted line', done: (c) => c.model.showing !== null },
  ],
  wall: {
    text(c) {
      const m = c.model.mouse;
      const cm = (m.travelled * 100).toFixed(1);
      return (
        `You pushed the mouse ${cm} cm across the table. Its wheels turned ${Math.abs(m.turns(0)).toFixed(2)} and ${Math.abs(m.turns(1)).toFixed(2)} turns from the middle, each sliding sideways whenever you moved across it, and the controller read the A/D converter ${c.model.samples} times, every 30 ms, putting the bug where the two numbers said. ` +
        `On 9 December 1968 this worked live, in front of about a thousand people in San Francisco, with the computer, an SDS 940, thirty miles away at SRI in Menlo Park: the screens came back over two microwave links, and the keyboard, keyset and mouse went out over a leased line through two home-made 1200-baud modems. ` +
        `Each console's CRT, TV camera and monitor cost about $5,500, and one SDS 940 served twelve consoles in one laboratory. A demo, not a product: the mouse was first sold with a computer in the Xerox Star in 1981, and reached most people with the Macintosh in 1984.`
      );
    },
  },
  next: 'i4',
};

export const missions = [jumpLink];
