# Systems

Big subsystems born at one station and reused by later ones, so no station has to
reach into another station's folder:

| System | Born at | Used by |
| --- | --- | --- |
| `terminal/` — the Model 33 teleprinter (paper roll, echo, tape) and glass terminals (VT05/VT52/VT100) behind one character-device interface | A7, I1 | G3, G5, H2, H5, H7, I1, Z |
| `cpu/` — small stored-program machines (Baby, the F1 12-bit machine, 4004/8080) | E1, F1, J1 | F2, F3, J3 |
| `unix/` — the small Unix-like kernel: processes, fork/exec, file descriptors, pipes, ttys, the tree file system, the shells and commands, a C subset and `cc`, SCCS (G6); `unix/net/`: 4.2BSD sockets, ptys, rlogin, an HTTP server and browsers (H7, H9); `unix/nfs/`: Sun RPC and NFS v2 (I5) | G5 | G6, H7, H9, I5, Z |
| `net/` — packets, links, routers, Ethernet, TCP/IP, UUCP, DNS (sockets are in `unix/net/`) | H1, H4, H6, H8 | H7, H9, I4, I5, Z |
| `timeshare/` — the time-sharing supervisor: processes, the clock interrupt, the scheduler, swapping | G3 | G4, G5, Z |
| `postscript/` — a PostScript subset: operand stack, paths, fill and stroke, fonts, `show`, `showpage`, on a page device | I6 | N |
| `windows/` — a window system on a bitmapped screen (I4's approach, shared): rasterops on the sim clock, overlapping windows, the Sun's terminal emulator in a window on a pty, a mail tool, `suntools` | I5 | Z |
| `sun/` — Sun workstations (Sun-3/50) and a Sun-3/160S file server: Unix with the window system, keyboard and optical mouse on serial lines, Ethernet, TCP/IP and NFS; the 3D machine | I5 | Z |
| `unix/nfs/` — NFS version 2 on Sun RPC and XDR over UDP: the client file system, `nfsd`, `rpc.mountd`, the portmapper, `mount` | I5 | Z |

Each folder is owned by the package that builds its first station. Others import it.
Terminals connect to computers through `src/core/serial.ts` lines.
