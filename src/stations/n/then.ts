/** N's Then panel: what the picture says, what it leaves out, and the sources for its few dates. */
import type { StationThen } from '../../contracts/station';

export const THEN: StationThen = {
  notes: [
    'Today the message you started at the telegraph key goes like this. You press keys on a glass screen, still in the typewriter’s order. Each letter becomes a number: ASCII grown into Unicode (its first volume published in October 1991), sent as UTF-8 bytes (designed by Ken Thompson in September 1992, “on a placemat in a New Jersey diner”, as Rob Pike remembered it; the ASCII characters keep their ASCII codes, one byte each). An app hands the bytes to an operating system descended from Unix, which writes them to a socket, BSD’s; they are sealed by encryption (TLS, published in January 1999 from Netscape’s SSL of 1994–95), numbered by TCP, wrapped in IP packets, sent by radio (IEEE 802.11, approved in 1997) or on an Ethernet to a router, and passed on from router to router, each receiving and resending, like Chappe’s towers. DNS turned the server’s name into its address. The server holds the message in RAM, writes it to flash, and pushes it to your friend’s phone, where a font draws each letter as outlines filled into pixels by a graphics chip and its driver.',
    'Every step is done by a machine except one: understanding, by the person reading it. It only works because both ends share the code, as the telegraph operators shared Morse.',
  ],
  simplifications: [
    'Nothing on this Bench is simulated: it is a picture of today’s machines, each layer linked to the Bench it came from. Its layers and links are the build document’s own table, read from it.',
    'A layer with more than one ancestor opens the first when you click the layer; its other Benches are the chips beside it. The Sealed layer, TLS, has no Bench: encryption on the connection came after this history.',
    'The phone is the bench’s own drawing: its letters are the bench’s outline face, filled at the screen’s dots, and its glass keyboard shows only the letter keys, in the QWERTY rows every keyboard on these Benches keeps.',
    'The message is shown as the app would hand it to the socket, as UTF-8 bytes, before TLS seals it; the Wire lens shows those bytes, and the Paper lens each character’s code point and bytes.',
  ],
  sources: [
    'The build document, history-of-computing-sim.md, “N · Now: the stack today”: the layers and the Benches they came from; the Reading, history-of-computing.md, chapter 17, “The same message now”.',
    'The Unicode Consortium, “Unicode Publication Dates” (unicode.org/history/publicationdates.html): The Unicode Standard 1.0, volume 1, October 1991.',
    'R. Pike, “UTF-8 history” (2003, cl.cam.ac.uk/~mgk25/ucs/utf-8-history.txt): designed by Ken Thompson “on a placemat in a New Jersey diner one night in September or so 1992”.',
    'T. Dierks and C. Allen, RFC 2246, *The TLS Protocol Version 1.0* (January 1999), “based on the SSL 3.0 Protocol Specification as published by Netscape”; M. Andreessen, www-talk, 23 November 1994: “SSL -- Secure Sockets Layer -- is a security protocol that Netscape Communications is proposing”.',
    'IEEE 802.11 Working Group, timelines (ieee802.org/11/Reports/802.11_Timelines.htm): IEEE Std 802.11-1997, approved 26 June 1997.',
  ],
};
