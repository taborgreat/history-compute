# `systems/windows`: a window system on a bitmapped screen

Built at I5 (Sun workstations, 1986), for Z and any later workstation. It
uses I4's approach (the Alto desk: every change to the screen is a rasterop
on real bits) in shared form; I4's own code is unchanged. Headless and
deterministic: the screen is a `Bitmap` (the glyphs part's), and every rop
takes its time on the sim clock.

| File | What |
| --- | --- |
| `raster.ts` | `RasterQueue`: the screen and the processor's rops, one at a time, timed by a `RasterSpeed`, the bits changing a band of lines at a time; pixrect's op codes (`PIX_SRC` 0x18, `PIX_DST` 0x14, `PIX_NOT(op)`, `PIX_CLR`, `PIX_SET`), `opWords`, `ropTime`; rectangle helpers |
| `fonts.ts` | `FixedFont` faces for terminals (`screenFont()` 8 × 13, `consoleFont()` 12 × 22) and the bench's 12-point face for titles (`titleFont()`); text as glyph rops |
| `desktop.ts` | `Desktop`: windows with their own pictures, z-order, raise, move (one rop of the screen, then the uncovered strips repaired), the pattern, title bars, pop-up menus, the pointer, which window has the keyboard |
| `term.ts` | `SunTerm`: the Sun's terminal emulator (console(4S): ANSI X3.64 cursor motion, erasing, inserting and deleting lines and characters, reverse video, scrolling) drawing on a character grid into a window or the screen |
| `tools.ts` | What is inside a window: `TtyWindow` (a terminal; typed bytes kept for its process) and `MailWindow` (the mail tool's face: header list, buttons, status, letter) |
| `session.ts` | `WindowSystem`: the console (80 × 34) before the windows and after, then the desktop; `ConsolePort` (a `TerminalPort` for `/dev/console`); `installWindowSystem(unix, ws)`: the kernel's calls for the tools |
| `programs.ts` | Unix programs: `suntools` (reads `~/.suntools`, starts each tool, the root menu), `shelltool` (a pty and a shell or any program in a window), `mailtool` (reads `/usr/spool/mail/user`, every 30 s; sends by SMTP to `mailhost`); `windowsPackage()` |

## On a Unix system

```ts
import { RasterQueue, WindowSystem, installWindowSystem, windowsPackage } from '../windows';

const queue = new RasterQueue(sim, 1152, 900, SUN3_50_RASTER);   // the frame buffer and how fast rops are
const ws = new WindowSystem(sim, queue);
unix.attach('console', ws.consolePort);       // the console is a terminal drawn on the screen
installWindowSystem(unix, ws);                // wincreate, winevent, winctl, notty, suntools
unix.install(windowsPackage());               // /usr/bin/suntools, shelltool, mailtool; /usr/lib/suntools
// the machine also needs systems/unix/net's UnixInet (ptys for shelltool, sockets for mailtool)

ws.key(code);                     // a character from the keyboard: to the console, or the window under the pointer
ws.pointerTo(x, y); ws.button(0, true);   // the mouse, in screen dots (button 0 left, 2 right)
ws.desk.windows                   // back to front: title, rect, kind, handler (a TtyWindow, a MailWindow)
ws.console.text()                 // the console's characters
queue.screen                      // the bits (a view paints them); queue.version changes when they do
```

`SunWorkstation` (`systems/sun`) does all of this for a Sun, with its keyboard
and mouse on their serial lines; use it unless the machine is not a Sun.

A user's session: log in at the console; `.profile` runs `suntools`, which
takes the screen and starts each line of `~/.suntools`:

```
shelltool -Wp 14 36 -Ww 80 -Wh 22 -Wl "shell: you"
shelltool -Wp 70 452 -Ww 72 -Wh 24 -Wl "editor: ed plan" ed plan
mailtool -Wp 682 36 -Ws 456 640
```

(`-Wp x y` place, `-Ws w h` size in dots, `-Ww`/`-Wh` size in characters,
`-Wl` label: SunView's options.) The right button on the background opens the
root menu (Shell, Mail, Editor (ed), Leave the window system); leaving ends
`suntools` and the console returns.

## The rules it keeps

- **Every change is a rop.** Opening, raising, moving and closing windows,
  each character a terminal draws, a scroll, the cursor: each one is a
  `RopRecord` (op, source and destination pixrects and rectangles, words,
  time, purpose; `queue.log` keeps the latest few hundred). A rop's bits
  change at the end of each band of lines it does, so in slow motion a move
  is seen sweeping down the screen.
- **Time.** `ropTime` charges a set-up, a loop per scan line and a cost per
  32-bit word (more when the words must be shifted); the Sun-3/50's figures
  (`SUN3_50_RASTER` in `systems/sun`) are estimates. The rops run on their own
  queue and are not charged to the Unix processes; a tool is charged about 60
  instructions a character it writes.
- **Moving a window** is one screen-to-screen rop of its rectangle, then the
  uncovered strips are repaired from the pattern and each window's own
  picture (windows are retained). The keyboard follows the pointer.

## For the lenses

`queue.finished.on(r => …)` (every rop, done), `queue.current()` and
`queue.showing()` (the one in progress, with the band it has reached: Inside
outlines it), `queue.totals`, `ws.windowsChanged`, `term.acted` (each escape
sequence the terminal obeyed, in words: `ESC [ J  ED  erase to the end of the screen`).

## Not built

Icons, resizing, a tool's own menus, text selections and the clipboard,
colour, fonts other than these, SunView's library (the tools talk through
the bench's own system calls). Name what you use in your Then panel; I5's
lists these.

Tests: `windows.test.ts` (pixrect's op codes and rules, rop times, the queue's
bands; the terminal's sequences and a redraw from its character memory; open,
raise, move and close against the windows' pictures; the keyboard following
the pointer; dragging and the menu; the `.suntools` and letter parsers). The
whole session on Unix (`suntools`, a shell window on a pty, the mail tool by
SMTP and NFS) is tested in `systems/sun/sun.test.ts`.
