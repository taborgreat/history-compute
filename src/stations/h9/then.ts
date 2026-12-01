import type { StationThen } from '../../contracts/station';

export const THEN: StationThen = {
  notes: [
    'Tim Berners-Lee proposed the Web at CERN in March 1989; with Robert Cailliau he wrote the plan of November 1990, and by Christmas 1990 a browser-editor and a server were running on his NeXT computer. Nicola Pellow wrote the line-mode browser that let anyone with a plain terminal use it; on 6 August 1991 the Web was announced to the world on the alt.hypertext newsgroup. CERN put it in the public domain on 30 April 1993.',
    'At NCSA, Marc Andreessen and Eric Bina wrote Mosaic. Andreessen proposed the IMG tag on the www-talk list on 25 February 1993; Mosaic for the X Window System 1.0 came out in April 1993 and ran on the Unix workstations of the day, and the Web spread from there.',
    'HTTP in 1991 was one line out and the document back: GET and the document’s address, a carriage return and a line feed, then the HTML until the server closed the connection. Status lines and headers (HTTP/1.0) came into use over 1992–93 and were written down in RFC 1945 in 1996. Both versions run here: 0.9 at v1, 1.0 at v2.',
  ],
  simplifications: [
    'v1 speaks HTTP/0.9 as it was in 1991 (the one-line GET, the document alone back, no status line or headers); v2 speaks HTTP/1.0 as it was in use by 1993 (and as RFC 1945 described it in 1996). The 1.0 request sends Accept lines and a User-Agent, no Host header (that came with HTTP/1.1, 1997); nothing is cached and every document has a connection of its own.',
    'The server is the bench’s own program in the role of CERN’s httpd (a process for each request, the documents from a directory); its Server header, its error pages and its log are not CERN’s. In 1991 CERN’s server ran on a NeXT computer; here an unbranded black cube runs the bench’s 4.3BSD-based Unix.',
    'The line-mode browser (www) is the bench’s own, in the spirit of Nicola Pellow’s: the page as text and each link’s number after it; its prompt and commands are the bench’s words. In 1991 many people used it by logging in to info.cern.ch; here it runs on your friend’s own machine.',
    'The graphical browser and its window are the bench’s own design, not NeXT’s WorldWideWeb or NCSA Mosaic’s: Back, Home, Reload, an address field and a status line, in a 1-bit window. It shows one picture format, XBM (Mosaic in 1993 showed GIF and XBM), fetched one at a time after the page’s text; bold is struck twice and italic drawn plain; long pages are cut off, not scrolled.',
    'The letters are the glyphs part’s bitmap fonts (12 point drawn by hand; 14, 18 and 24 point filled from the bench’s outline letters), standing in for the X fonts (Times, Helvetica) a 1993 workstation used.',
    'HTML is a subset (headings, paragraphs, links, lists, ADDRESS, PRE, IMG, emphasis), in ISO Latin-1; anything else is passed over.',
    'Names: one root server is on the bench (C.NYSER.NET, 192.33.4.12, a real root of 1991 and 1993); the servers for CH. and CERN.CH., the site, and every other address are the bench’s own (today’s ranges for examples). The resolver library’s work is done by the kernel in one call (its UDP datagrams to the site’s name server are real); like 4.3BSD’s it keeps no cache, and the site’s name server does.',
    'The Internet between the two sites is one gateway with lines of assumed speeds and delays: 56 kbit/s to your friend’s site, T1 (1.544 Mbit/s) to CERN and the root, 45 ms across the ocean.',
    'Both machines run the Unix system’s 4.3bsd edition under the names of their day and keep Geneva’s time; their speeds are estimates (the cube a 25 MHz 68030, the workstation a RISC machine of about 20 MIPS); the protocols take no processor time.',
    'The workstation’s window system is one system call (win-event, the next click or key) and the browser draws straight into the window’s bitmap.',
    'You edit your page straight on the server’s disk (the Code lens); a person at the cube would have used an editor there.',
  ],
  sources: [
    'T. Berners-Lee, “Information Management: A Proposal” (CERN, March 1989; May 1990)',
    'T. Berners-Lee and R. Cailliau, “WorldWideWeb: Proposal for a HyperText Project” (CERN, 12 November 1990)',
    'T. Berners-Lee, “The Original HTTP as defined in 1991” (HTTP/0.9), and “HTML Tags” (CERN, 1991–92), on the W3C’s historical pages',
    'The first page, http://info.cern.ch/hypertext/WWW/TheProject.html (1991); T. Berners-Lee’s announcement on alt.hypertext, 6 August 1991',
    'M. Andreessen, “proposed new tag: IMG”, www-talk, 25 February 1993; NCSA Mosaic for the X Window System 1.0 (April 1993) and NCSA’s history of Mosaic',
    'T. Berners-Lee, R. Fielding and H. Frystyk, RFC 1945, “Hypertext Transfer Protocol: HTTP/1.0” (May 1996)',
    'J. Gillies and R. Cailliau, How the Web Was Born (Oxford University Press, 2000)',
    'P. Mockapetris, RFC 1034 and RFC 1035 (1987), as built at H8; the root servers: the root.cache posted to namedroppers on 28 June 1991, and NetBSD’s root.cache of July 1994',
    'The X Window System, version 11: the XBM bitmap format (XReadBitmapFile)',
  ],
};
