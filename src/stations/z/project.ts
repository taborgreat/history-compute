/**
 * The lab's project: five small programs, one person's each, kept in SCCS
 * in /usr/proj/SCCS, built by make. Written in the C subset the bench's cc
 * compiles (systems/unix/c: int and char, arrays, pointers, printf), at about
 * the length of a small tool, so a compile takes the VAX a few seconds.
 * Each version a person makes later is one changed line (see EDITS).
 */

export interface ProjectFile {
  /** Who owns it, and the program it builds. */
  owner: string;
  prog: string;
  file: string;
  /** Version 1.1, as checked in at the start of the term. */
  text: string;
}

const COUNT = `/*
 * count: letters, blanks and lines in a message
 */
char msg[] = "The VAX is slow when everyone compiles at once.\\nGet coffee.\\n";

main()
{
	int i, c, letters, blanks, lines;

	letters = 0;
	blanks = 0;
	lines = 0;
	for (i = 0; msg[i] != 0; i++) {
		c = msg[i];
		if (c == ' ')
			blanks++;
		else if (c == '\\n')
			lines++;
		else
			letters++;
	}
	printf("%d letters, %d blanks, %d lines\\n", letters, blanks, lines);
}
`;

const TABLE = `/*
 * table: squares and cubes, for the handout
 */
main()
{
	int n, sq, cube;

	printf("   n   square     cube\\n");
	for (n = 1; n <= 10; n++) {
		sq = n * n;
		cube = sq * n;
		printf("%4d %8d %8d\\n", n, sq, cube);
	}
}

/*
 * total of the cubes from 1 to n
 */
cubes(n)
int n;
{
	int i, t;

	t = 0;
	for (i = 1; i <= n; i++)
		t = t + i * i * i;
	return t;
}
`;

const PRIMES = `/*
 * primes: the sieve of Eratosthenes, below 100
 */
#define N 100

char sieve[N];

main()
{
	int i, j, count;

	for (i = 2; i < N; i++)
		sieve[i] = 1;
	for (i = 2; i * i < N; i++)
		if (sieve[i])
			for (j = i * i; j < N; j = j + i)
				sieve[j] = 0;
	count = 0;
	for (i = 2; i < N; i++)
		if (sieve[i]) {
			printf("%d ", i);
			count++;
		}
	printf("\\n%d primes\\n", count);
}
`;

const REV = `/*
 * rev: each word of a line, backwards
 */
char line[] = "names are still kept by hand";

main()
{
	int i, j, k;
	char c;

	i = 0;
	while (line[i] != 0) {
		j = i;
		while (line[j] != 0 && line[j] != ' ')
			j++;
		for (k = j - 1; k >= i; k--) {
			c = line[k];
			putchar(c);
		}
		if (line[j] == ' ')
			putchar(' ');
		i = line[j] == 0 ? j : j + 1;
	}
	putchar('\\n');
}
`;

const SORT = `/*
 * sort: a bubble sort of the night's call times
 */
int t[8] = { 2330, 2300, 130, 45, 2345, 15, 300, 200 };

main()
{
	int i, j, x, n;

	n = 8;
	for (i = 0; i < n - 1; i++)
		for (j = 0; j < n - 1 - i; j++)
			if (t[j] > t[j + 1]) {
				x = t[j];
				t[j] = t[j + 1];
				t[j + 1] = x;
			}
	for (i = 0; i < n; i++)
		printf("%04d\\n", t[i]);
}
`;

export const PROJECT: ProjectFile[] = [
  { owner: 'you', prog: 'count', file: 'count.c', text: COUNT },
  { owner: 'ann', prog: 'table', file: 'table.c', text: TABLE },
  { owner: 'sam', prog: 'primes', file: 'primes.c', text: PRIMES },
  { owner: 'liz', prog: 'rev', file: 'rev.c', text: REV },
  { owner: 'raj', prog: 'sort', file: 'sort.c', text: SORT },
];

/** One change each person makes in the day: an ed substitution on one line. */
export const EDITS: Record<string, { find: string; ed: string; comment: string }[]> = {
  you: [
    { find: 'Get coffee.', ed: 's/Get coffee./Get coffee, or read your listing./', comment: 'advice' },
    { find: 'compiles at once', ed: 's/at once/all at once/', comment: 'wording' },
  ],
  ann: [
    { find: 'n <= 10', ed: 's/10/12/', comment: 'twelve rows for the handout' },
    { find: '%8d %8d', ed: 's/%8d %8d/%9d %9d/', comment: 'wider columns' },
  ],
  sam: [
    { find: '#define N 100', ed: 's/100/200/', comment: 'primes below 200' },
    { find: 'primes\\n', ed: 's/primes/primes found/', comment: 'say found' },
  ],
  liz: [
    { find: 'kept by hand', ed: 's/by hand/in a file by hand/', comment: 'a longer test line' },
    { find: 'backwards', ed: 's/backwards/turned round/', comment: 'comment' },
  ],
  raj: [
    { find: 'n = 8;', ed: 's/n = 8/n = 7/', comment: 'only seven calls' },
    { find: 'bubble sort', ed: 's/bubble sort/bubble sort, slow but sure,/', comment: 'comment' },
  ],
};

/** The lab's Makefile (one in each person's working directory). */
export function makefileFor(): string {
  const progs = PROJECT.map((p) => p.prog);
  let s = '# the lab\'s tools: make builds what changed\nCC = cc\n\n';
  s += `all: ${progs.join(' ')}\n\n`;
  for (const p of PROJECT) s += `${p.prog}: ${p.file}\n\t$(CC) -o ${p.prog} ${p.file}\n\n`;
  return s;
}
