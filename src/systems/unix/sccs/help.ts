/**
 * SCCS's help files, /usr/lib/help/<prefix>, as PWB/UNIX 1.0 had them
 * (TUHS, PWB1 /usr/lib/help): only the messages this SCCS can give, and the
 * usage of its commands. A file is "* comment" lines and entries: "-key", the
 * message quoted, then what it means. `help ge17` looks for "-17" in the file
 * "ge" and prints what follows (help.c).
 */
const file = (...lines: string[]) => lines.join('\n') + '\n';

export const HELP_FILES: Record<string, string> = {
  cmds: file(
    '-delta',
    '\t  delta [-s] [-n] [-r<sid>] [-g<list>] [-y<history>] [-m<mrs>] [-p] name',
    '-get',
    '          get [-r<rel<.lev<.br<.seq>>>] [-c<cutoff>] [-i<incl-list>] ',
    '              [-x<excl-list] [-a<serial>] [-k] [-e] [-l<p>] [-p] [-m]',
    '              [-n] [-s] [-b] [-g] [-t] name ...',
    '-admin',
    '     admin [-n] [-i<name>] [-r<rel>] [-t<name>] [-f<add-flag<flag-val>>] ...',
    '           [-d<del-flag>] ... [-a<add-login>] ... [-e<erase-login>] ...',
    '           [-h] [-z] name ...',
    '-prt',
    '          prt [-d] [-s] [-a] [-i] [-u] [-f] [-t] [-b] [-e] [-y<sid>]',
    '          [-c<cutoff>] [-r<reverse-cutoff>] name ...',
    '-help',
    '\thelp [arg]',
    '',
    '(When all else fails execute "help stuck".)',
    '-stuck',
    'First, if you know the value of the system error number (errno),',
    'you can either look up a description of it in INTRO(II), or execute',
    '"help err<number>" (e.g., if the error number is 1 execute "help err1").',
    "If you don't know the error number, or you don't understand what's going on -",
    'Try the following, in order:',
    "1. Make sure the answer isn't in the documentation.  We get upset if you",
    '   call us and it is.',
    '2. Try to write(I) to anyone logged in as "pw" or "pw<name>".',
    '3. Contact your PWB counsellor.',
    '4. File an MR (see PIB-75-02).',
    '5. Go on to something else.',
    '6. Take a nap (after hanging up).  When you awake go to step 1.',
  ),
  ge: file(
    '*',
    '*\tMessages for get command of SCCS.',
    '*',
    '-4',
    '"writable `...\' exists"',
    "For safety's sake, SCCS won't overwrite an existing g-file if it's writable.",
    "If you don't need the g-file, remove it and rerun the get command.",
    '-5',
    '"nonexistent sid"',
    'The specified sid does not exist in the',
    'given file.',
    'Check for typos.',
    '-17',
    '"being edited: `...\'"',
    "You can't do a get with an -e argument because someone else already",
    "did and hasn't made a delta yet.  If that someone else is really you,",
    'you can regenerate a new file to be edited, if necessary, by using the -k',
    'argument.  If you want to cancel the reservation entirely, see your',
    'SCCS administrator, and tell him/her you want the p-file edited.',
    '',
    'The data in quotes is from the p-file.',
    '-18',
    '"being edited: `...\'"',
    'Someone else has done a get with an -e argument.',
    "This can't hurt what you're doing,",
    "but isn't it nice to know that someone else",
    'is making deltas to this file too?',
  ),
  de: file(
    '-1',
    '"missing -r argument"',
    'You must specify an SID when you are',
    'listed more than once in the p-file.',
    '-2',
    '"not in p-file"',
    "You're not listed in the p-file.",
    'You probably forgot to do a get -e.',
    '-3',
    '"invalid sid in p-file"',
    'Get your local source code administrator to fix',
    'up the p-file.',
  ),
  ad: file(
    '*',
    '*\tMessages for SCCS admin command.',
    '*',
    '-15',
    '"more than one file"',
    'You are trying to create more than one SCCS file, and you supplied',
    "the 'i' keyletter. You can only create one file when you supply",
    "the 'i' keyletter.",
    '-19',
    '"file ... exists"',
    'You are trying to create the named SCCS file, but it already',
    'exists.',
    '-20',
    '"file ... does not exist"',
    'You are trying to modify the named file, but it',
    'does not exist.',
  ),
  cm: file(
    '*',
    '*\tMessages common to more than one SCCS command.',
    '*',
    '-3',
    '"missing file arg"',
    'You left off the name of the file to be processed.',
    '-7',
    '"No id keywords"',
    'No SCCS identification keywords were substituted for.',
    'You may not have any keywords in the file,',
    'in which case you can ignore this warning.',
    'If this message came from delta then you just made a',
    'delta without any keywords.',
    'If this message came from get then',
    'the last time you made a delta you changed the lines',
    'on which they appeared.',
    "It's a little late to be",
    'telling you that you messed up the last time you made a delta, but this is',
    "the best we can do for now, and it's better than nothing.",
    '',
    "This isn't an error, only a warning.",
  ),
  co: file(
    '*',
    "*\tMessages from routines in 'com' directory of sccs.",
    '*',
    '-1',
    '"not an SCCS file"',
    'A file that you think is an SCCS file',
    'does not begin with the characters "s.".',
    '-4',
    '"format error at line ..."',
    '',
    'FIRST OF ALL, ARE YOU SURE THAT THE NAMED FILE IS A RELEASE 4 SCCS FILE?',
    '(see PIB 77-05).',
    '',
    'The format of the SCCS file is logically invalid.  The error',
    'was discovered at the stated line.  See if you can',
    'find the problem with the prt command.  If not, do a "help stuck".',
    '-6',
    '"corrupted file"',
    'The computed hash count of the input SCCS file did not check with the',
    'stored hash count.  The file may have been damaged since it was last',
    'accessed.  See your local SCCS maintenance person.',
  ),
  ut: file(
    '*',
    '*\tMessages for PWB utilities.',
    '*',
    '-1',
    '"directory `...\' nonexistent"',
    '-2',
    '"directory `...\' unwritable"',
    "The effective user (probably you) doesn't have write permission in",
    'the directory.  Do a "ls -ld ..." to check the modes.',
    '-3',
    '"no file"',
    "The system's table of open files is full,",
    'and temporarily no more opens',
    'can be accepted.',
    'If this error recurs, report it to your local UNIX support group.',
    '-4',
    '"`...\' nonexistent"',
    'The file does not exist.  Check for typos.',
    '-7',
    '"`...\' unreadable or unwritable"',
    "The file exists, but the effective user either doesn't",
    'have read permission, or write permission, or both.',
    "It is also possible that one or more directories in the path aren't executable.",
    '-10',
    '"no space!"',
    'The file system (on which the file which caused the error is being written)',
    'is out of space.  Very serious!!  Contact someone in',
    'your local UNIX Support Group immediately!',
    'Also, if you can remove any files please do so.',
    '-11',
    '"errno = ..., function = `...\'"',
    'An unusual and unexpected error occured.',
    'Try "help stuck".',
  ),
};

export const HELP_DIR = '/usr/lib/help/';
/** The help file before there were several (help.c still looked there); not on this machine. */
export const OLD_HELP = '/usr/lib/sccs.hf';

/** Which help file and which entry an argument means (help.c): all letters is a command ("cmds"); letters then digits (ge17) the file "ge", entry "17"; digits alone, or a file that isn't there, the old file with the whole argument. */
export function helpPlace(arg: string, exists: (path: string) => boolean): { path: string; key: string } {
  const m = /^(\D*)(.*)$/.exec(arg)!;
  let path = OLD_HELP;
  let key = arg;
  if (m[2] === '') path = HELP_DIR + 'cmds';
  else if (m[1] !== '') {
    path = HELP_DIR + m[1];
    key = m[2];
  }
  if (path !== OLD_HELP && !exists(path)) return { path: OLD_HELP, key: arg };
  return { path, key };
}

/** The entry "-key" of a help file, as help prints it (the lines after it up to the next entry, comments left out), or null. */
export function helpEntry(text: string, key: string): string | null {
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const at = lines.findIndex((l) => l === `-${key}`);
  if (at < 0) return null;
  let i = at + 1;
  while (i < lines.length && lines[i].startsWith('-')) i++;
  let out = '';
  for (; i < lines.length && !lines[i].startsWith('-'); i++) if (!lines[i].startsWith('*')) out += `${lines[i]}\n`;
  return out;
}
