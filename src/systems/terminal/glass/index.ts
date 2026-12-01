/**
 * Glass terminals (born at I1): DEC's VT05 (1970), VT52 (1975) and VT100
 * (1978), behind the same TerminalPort as the Model 33 (A7), so a host built
 * for one takes the other: G5's Unix and Z's lab attach a VT100 exactly where
 * a Model 33 attaches. Headless here; the 3D terminal is in ./view.
 *
 *   import { GlassTerminal, GlassTypist, termCaps, traceGlass } from '../../systems/terminal/glass';
 *   import { buildGlassTerminalView, bindGlassKeys } from '../../systems/terminal/glass/view';
 *
 * A host attaches to `term.port` (see ../README.md for TerminalPort):
 *
 *   const vt = new GlassTerminal(sim, { kind: 'vt100' });        // 9600 baud, 80 × 24, ANSI
 *   vt.port.received.on(({ code }) => vt.port.send(code));        // the echo host, as for a Model 33
 *   vt.port.send('\x1b[2J\x1b[5;10Hhello');                       // clear, cursor to line 5 column 10, text
 *   sim.runFor(ms(20));
 *   vt.screen.rowText(4);                                          // '         hello'
 *
 * Several terminals on one host: give each its own line,
 *   new GlassTerminal(sim, { kind: 'vt100', line: new TerminalLine(sim, glassFormat(9600), 'tty1') }).
 * A Model 33 and a VT100 can share a host: only their lines' speeds differ.
 *
 * What's here
 *   GlassTerminal(sim, { kind, baud?, line?, name?, setup? })
 *     .port              the host's end (TerminalPort): received / send / idle / drained …
 *     .keyboard          the carried keyboard part, with the terminal's own keys (glassLayout)
 *     .press(id, down)   press a key ('a', 'cr', 'up', 'pf1', 'shift', 'ctrl', 'no-scroll', 'break')
 *     .screen            GlassScreen: codes, attributes, line sizes; rowText(r), text(), find(s), version
 *     .row, .col         the cursor (0-based); .wrapPending the VT100's last-column flag
 *     .attr, .g, .gl     SGR attributes; G0/G1 character sets and which is in use
 *     .top, .bottom      the scrolling region; .origin, .cursorKeys, .keypadApp, .leds, .setup
 *     .silo, .txHeld     the VT100's 64-character silo; held by XOFF from the host (KBD LOCKED)
 *     .acted             every character and complete sequence acted on: { bytes, kind, name, meaning, row, col, t, cell? }
 *     .keyed, .sentByte  every key and what it sent; every byte the UART sent (key, report, flow)
 *     .bell, .click, .changed, .setupPressed
 *     .setOnline(on)     ON LINE / LOCAL; .sendBreak(); .reset() (RIS); .state() for the Inside card
 *   GLASS[kind]          the spec: rows, columns, speeds, lower case, language, cursor, matrix
 *   glassFormat(baud)    the line format (8 data units, 1 stop; 2 at 110 baud)
 *   vt05Fills(baud)      NULs a host must send after a slow VT05 function
 *   termCaps(type)       what a program sends for each terminal (termcap's role): cup, clear, el, ed, rev, box …
 *   vt05Codes            the VT05's own codes, for a program written for it
 *   GlassTypist          a person at the keys: type(text), keys(['up', 'pf1'])
 *   traceGlass(wire, term, { prefix, host })   both directions on the Wire lens, sequences decoded
 *   seqText(bytes), byteName(b)                'ESC [ 5 ; 1 0 H', 'CR'
 */
export * from './kinds';
export * from './screen';
export * from './keys';
export * from './terminal';
export * from './typist';
export * from './caps';
export * from './wire';
