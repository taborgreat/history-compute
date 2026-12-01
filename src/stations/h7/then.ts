import type { StationThen } from '../../contracts/station';

export const THEN: StationThen = {
  notes: [
    'DARPA paid Berkeley to put TCP/IP inside Unix, so that its contractors’ VAXes would all speak the ARPANET’s new protocols. Test releases (4.1a, 4.1c) went out in 1982–83; 4.2BSD shipped in August 1983. The socket interface came out of Berkeley’s Computer Systems Research Group, led by Bob Fabry, with Bill Joy and Sam Leffler among its designers (the IPC Primer is by Leffler, Fabry and Joy).',
    'A socket is a file descriptor: the program that read a file with read() reads the network the same way. The IPC Primer’s small servers and clients (socket, bind, listen, accept; socket, connect) are the first lines of almost every network program written since.',
    'For remote login 4.2BSD added pseudo-terminals: a terminal line whose far end is a program. rlogind copies between the connection and the line, and login and the shell never know there is no terminal there.',
  ],
  simplifications: [
    'The bench’s C has no structs and reads no header files: bind() and connect() take an address and a port where 4.2BSD took a struct sockaddr_in and its length; gethostbyname() returns the address (what h_addr held) instead of a struct hostent; accept()’s two pointers, when not 0, get the caller’s address and port; each program #defines AF_INET (2), SOCK_STREAM (1) and INADDR_ANY (0) itself.',
    '4.2BSD here is the Unix system’s 4.3bsd edition given 4.2BSD’s name and date: the Seventh Edition’s programs and their words on a VAX-11/780, with Berkeley’s scheduler; 4.2BSD’s own messages and its C shell are not reproduced. The VAX runs PDP-11-sized work at 1.2 µs an instruction (the Unix system’s estimate).',
    'Erase and kill are BACKSPACE and ^U: 4.2BSD still started every line with the Model 33’s # and @, which people changed with stty in their .login.',
    'The protocols’ own work (TCP, IP, ARP, the Ethernet driver) takes no processor time here; in 4.2BSD it ran inside the kernel at software-interrupt level and took a real share of a VAX. The socket calls are charged an estimate of their kernel instructions.',
    'TCP is H4’s RFC 793 engine (one retransmission timer, every data segment acknowledged at once, no urgent data), not 4.2BSD’s own code with its delayed acknowledgments and slow and fast timers. The socket buffers are 4.2BSD’s 2048 bytes.',
    'Only stream sockets in the Internet domain (TCP): no datagram (UDP) sockets, no Unix-domain sockets or socketpair, no socket options, no non-blocking I/O, no out-of-band data or SIGURG.',
    'select() takes lists of descriptors (the C library’s version, bit masks) and knows sockets, pseudo-terminal masters, terminals and pipes; a file is always ready. It sleeps on one channel that every change wakes, as 4.2BSD’s selwait did.',
    'rlogind reads the user names itself and hands the one to log in as to login, which asks for a password if the account has one. 4.2BSD’s login -r read the names and skipped the password for hosts in /etc/hosts.equiv or ~/.rhosts; that trust is not modelled (the file is there; the bench’s accounts have no passwords).',
    'rlogin runs as two processes as 4.2BSD’s did, but the parent reads the connection and the child the keyboard: 4.2BSD had them the other way round and used SIGCHLD, and the bench’s kernel gives signals only their default actions. For the same reason rlogind and the echo server fork twice per connection, so that init collects each process, where 4.2BSD’s servers caught SIGCHLD.',
    'Pseudo-terminals have no packet mode (TIOCPKT) and rlogin sends no window sizes or urgent flushes; the master holds 256 bytes of the slave’s output before the slave’s writer waits.',
    'who shows a remote user on ttyp0 but not the host they came from: 4.2BSD’s utmp added a host field, and the bench keeps the Seventh Edition’s.',
    'The machines’ names (alder, birch), their addresses (192.0.2.1 and .2, today’s range for examples) and the Ethernet boards’ addresses are the bench’s own; il0 is 4.2BSD’s name for an Interlan NI1010 board.',
    'The programs (rlogind, rlogin, the echo server, netstat, and send, recv and bounce in C) are written for the bench; none is Berkeley’s code.',
  ],
  sources: [
    'S. J. Leffler, R. S. Fabry and W. N. Joy, “A 4.2BSD Interprocess Communication Primer” (draft, July 1983), in the 4.2BSD UNIX Programmer’s Manual, volume 2C',
    'UNIX Programmer’s Manual, 4.2 Berkeley Software Distribution (August 1983): socket(2), bind(2), listen(2), accept(2), connect(2), shutdown(2), select(2), gethostbyname(3N), hosts(5), services(5), pty(4), rlogin(1C), rlogind(8C), netstat(1)',
    'W. Joy, E. Cooper, R. Fabry, S. Leffler, K. McKusick and D. Mosher, “4.2BSD System Manual” (1983)',
    'S. J. Leffler, M. K. McKusick, M. J. Karels and J. S. Quarterman, The Design and Implementation of the 4.3BSD UNIX Operating System (Addison-Wesley, 1989): chapter 9 (terminals and pseudo-terminals), chapters 10–13 (interprocess communication, network communication, the Internet protocols)',
    'B. Kantor, RFC 1282, “BSD Rlogin” (December 1991): the protocol as 4.2BSD began it',
    'J. Postel, RFC 862, “Echo Protocol” (May 1983)',
    'RFC 791 and RFC 793 (September 1981), RFC 826 (1982), and the DEC–Intel–Xerox Ethernet specification 1.0 (1980), as built at H3 and H4',
  ],
};
