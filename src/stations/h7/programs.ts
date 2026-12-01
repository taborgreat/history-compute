/**
 * The C programs on H7's two machines: written for the bench in the style of
 * the 4.2BSD IPC Primer's examples (Leffler, Fabry and Joy, 1983), in the
 * bench's C subset. It has no structs and reads no header files, so each
 * program defines the constants it needs (with the values <sys/socket.h>
 * and <netinet/in.h> gave them), and bind and connect take an address and a
 * port where 4.2BSD took a struct sockaddr_in.
 */

/** Yours, on alder: everything you type goes to the program on port 2000 of another machine. */
export const SEND_C = `/*
 * send: send what you type to the program listening on
 * port 2000 of another machine.   usage: send host
 */
#define AF_INET		2	/* <sys/socket.h> */
#define SOCK_STREAM	1	/* <sys/socket.h> */
#define PORT		2000	/* the port you and your friend agreed on */

main(argc, argv)
int argc;
char **argv;
{
	int s, addr, n;
	char buf[512];

	if (argc < 2) {
		printf("usage: send host\\n");
		exit(1);
	}
	addr = gethostbyname(argv[1]);	/* from /etc/hosts */
	if (addr == 0) {
		printf("%s: unknown host\\n", argv[1]);
		exit(1);
	}
	s = socket(AF_INET, SOCK_STREAM, 0);
	if (connect(s, addr, PORT) < 0) {	/* the handshake */
		printf("%s: can't connect\\n", argv[1]);
		exit(1);
	}
	while ((n = read(0, buf, 512)) > 0)	/* a line from your terminal */
		write(s, buf, n);		/* into the socket, as into a file */
	close(s);
	exit(0);
}
`;

/** Your friend's, on birch: waits on port 2000 and prints whatever comes. */
export const RECV_C = `/*
 * recv: wait on port 2000 for a program on another machine,
 * and print whatever it sends on this terminal.
 */
#define AF_INET		2	/* <sys/socket.h> */
#define SOCK_STREAM	1	/* <sys/socket.h> */
#define INADDR_ANY	0	/* <netinet/in.h>: any address of this machine */
#define PORT		2000

main()
{
	int s, c, n;
	char buf[512];

	s = socket(AF_INET, SOCK_STREAM, 0);
	if (bind(s, INADDR_ANY, PORT) < 0) {
		printf("recv: port %d is taken\\n", PORT);
		exit(1);
	}
	listen(s, 5);
	printf("recv: waiting on port %d\\n", PORT);
	for (;;) {
		c = accept(s, 0, 0);		/* sleeps until someone connects */
		while ((n = read(c, buf, 512)) > 0)
			write(1, buf, n);	/* onto this terminal */
		close(c);
	}
}
`;

/** An echo client, on alder: a line to the echo server (port 7, RFC 862) on another machine, and what comes back. */
export const BOUNCE_C = `/*
 * bounce: send words to the echo server (port 7) on another
 * machine and print what comes back.   usage: bounce host words...
 */
#define AF_INET		2	/* <sys/socket.h> */
#define SOCK_STREAM	1	/* <sys/socket.h> */
#define ECHO		7	/* the echo port, RFC 862 */

main(argc, argv)
int argc;
char **argv;
{
	int s, addr, i, n;
	char buf[512];

	if (argc < 3) {
		printf("usage: bounce host words...\\n");
		exit(1);
	}
	addr = gethostbyname(argv[1]);
	s = socket(AF_INET, SOCK_STREAM, 0);
	if (addr == 0 || connect(s, addr, ECHO) < 0) {
		printf("%s: can't connect\\n", argv[1]);
		exit(1);
	}
	for (i = 2; i < argc; i++) {
		write(s, argv[i], strlen(argv[i]));
		write(s, i < argc - 1 ? " " : "\\n", 1);
	}
	shutdown(s, 1);		/* nothing more to send: a FIN */
	while ((n = read(s, buf, 512)) > 0)
		write(1, buf, n);
	close(s);
	exit(0);
}
`;

/** The port send and recv agreed on. */
export const PORT = 2000;
