/**
 * A window system on a bitmapped screen (built at I5; the shared form of
 * I4's Alto desk): rasterops on the sim clock, overlapping windows moved
 * and repaired by them, a terminal emulator in a window bound to a Unix
 * pseudo-terminal, a mail tool, the console, and the Unix side (window
 * devices and the tools as programs). Headless. See README.md.
 *
 *   raster.ts    RasterQueue (the screen and the processor's rops), PIX_* ops, RasterSpeed
 *   fonts.ts     screenFont (8 × 13), consoleFont (12 × 22), titleFont; text as glyph rops
 *   desktop.ts   Desktop: windows, z-order, move/raise/repair, menus, the pointer and the keyboard's window
 *   term.ts      SunTerm: the Sun's ANSI X3.64 terminal (console(4S)) on a character memory
 *   tools.ts     TtyWindow, MailWindow (what is inside the windows)
 *   session.ts   WindowSystem (console or windows), ConsolePort, installWindowSystem (the kernel's calls)
 *   programs.ts  suntools, shelltool, mailtool; windowsPackage
 */
export * from './raster';
export * from './fonts';
export * from './desktop';
export * from './term';
export * from './tools';
export * from './session';
export * from './programs';
