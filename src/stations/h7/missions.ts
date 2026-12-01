import type { MissionDef } from '../../contracts/mission';
import type { H7Model } from './model';

/** Ports in use on birch, and who listens there, for the wall. */
function listeners(m: H7Model): string[] {
  return m.birch.inet
    .netstat()
    .filter((r) => r.state === 'LISTEN')
    .map((r) => r.local.split('.').pop() ?? '');
}

export const missions: MissionDef<H7Model>[] = [
  {
    id: 'socket-message',
    brief:
      'Write a tiny program that sends your message to a program on another machine. Your friend’s recv is already waiting on birch, port 2000. On alder, look at send.c (the Code lens has it), compile it with cc send.c -o send, run send birch, type your message and RETURN, then ^D to finish.',
    setup: (thread) => {
      thread.setPlaces({ you: 'alder, a VAX in the lab', friend: 'birch, the VAX beside it' });
    },
    goals: [
      { text: 'A program on alder connects to birch’s port 2000 (TCP’s handshake: SYN, SYN-ACK, ACK)', done: (c) => c.model.connected },
      { text: 'Your whole message is read() by recv on birch', done: (c) => !!c.message && c.message.sent >= Array.from(c.message.text).length && c.model.stats().bytesRead > 0 && c.message.received.length >= Array.from(c.message.text).length },
      { text: 'Your friend sees it on birch’s screen', done: (c) => !!c.message && c.message.trail.some((t) => t.station === 'h7' && t.step === 'understand') },
    ],
    wall: {
      text: (c) => {
        const s = c.model.stats();
        const ports = listeners(c.model);
        return `It worked: ${s.bytesRead} bytes went from your program into a socket, through ${s.segments} TCP segments on the Ethernet, and came out of recv’s read() on birch. But only because you and your friend agreed, between yourselves, on port ${2000} and on what the bytes mean: a line of text, then close. Birch is listening on ${ports.length} ports right now (${ports.join(', ')}), and each server there speaks a way of talking its authors made up: rlogind wants a NUL, two user names and a terminal type, each ended by a NUL; the echo server sends back whatever comes. Every new program needs a new agreement. Programs need one shared way to ask each other for things: Sun’s remote procedure calls (1984) for calling across the network, and later, for fetching anything from anywhere, the Web’s HTTP.`;
      },
    },
    next: 'i5',
  },
];
