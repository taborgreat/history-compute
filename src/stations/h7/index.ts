/**
 * H7 · Sockets: Unix meets TCP/IP (4.2BSD, 1983): two VAX-11/780s running
 * 4.2BSD on one Ethernet, each with a VT100. A program on one writes into a
 * socket; TCP carries the bytes; a program on the other reads them. Remote
 * login through a pseudo-terminal gives a shell on the other machine.
 *
 *   programs.ts  the C programs on the machines (send, recv, bounce)
 *   model.ts     the two machines (src/systems/unix with src/systems/unix/net), the people, Wire and Paper
 *   view.ts      the bench; code.ts the C programs to edit; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountCode } from './code';
import { missions } from './missions';
import { createSockets, type H7Model } from './model';
import { THEN } from './then';
import { buildSocketsView } from './view';

export default defineStation<H7Model>({
  id: 'h7',
  model: createSockets,
  view: buildSocketsView,
  code: { kind: 'program', mount: (el, ctx, model) => mountCode(el, ctx, model) },
  missions,
  tour: [
    { target: 'alder', view: 'The two machines', text: 'Two VAX-11/780s running 4.2BSD (scale models): alder, yours, and birch, your friend’s. TCP/IP is inside each one’s kernel now, and programs reach it through sockets.' },
    { target: 'cable', text: 'The lab’s Ethernet (H3): one yellow cable, a transceiver tap for each machine. Each frame lights the cable as it goes.' },
    { target: 'alder-terminal', view: 'Your terminal', text: 'Your VT100, on alder’s first line. Type here (click a terminal to type on it). send.c is in your directory: cc send.c -o send, then send birch.' },
    { target: 'birch-terminal', view: 'Your friend’s terminal', text: 'Your friend’s VT100 on birch. recv is waiting there on port 2000: it accept()s a connection and prints whatever it read()s.' },
    { text: 'Open the Inside lens to see each socket as a file descriptor joined to TCP’s send and receive buffers, and the Wire lens for the handshake and every segment. Try rlogin birch for a shell on the other machine; ~. ends it.' },
  ],
  speeds: { presets: [1 / 1000, 1 / 100, 1 / 10, 1, 10], initial: 1 },
  then: THEN,
});
