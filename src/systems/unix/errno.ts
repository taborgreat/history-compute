/**
 * Error numbers and signals, as the Sixth and Seventh Editions numbered them
 * (V6 /usr/sys/user.h; V7 /usr/include/errno.h and signal.h). A system call
 * that fails returns the negative of its error number to a TypeScript
 * program (the kernel's convention, so one value carries both), and -1 with
 * `errno` set to a C program, as the real library did.
 */

export const EPERM = 1;
export const ENOENT = 2;
export const ESRCH = 3;
export const EINTR = 4;
export const EIO = 5;
export const ENXIO = 6;
export const E2BIG = 7;
export const ENOEXEC = 8;
export const EBADF = 9;
export const ECHILD = 10;
export const EAGAIN = 11;
export const ENOMEM = 12;
export const EACCES = 13;
export const EFAULT = 14;
export const ENOTBLK = 15;
export const EBUSY = 16;
export const EEXIST = 17;
export const EXDEV = 18;
export const ENODEV = 19;
export const ENOTDIR = 20;
export const EISDIR = 21;
export const EINVAL = 22;
export const ENFILE = 23;
export const EMFILE = 24;
export const ENOTTY = 25;
export const ETXTBSY = 26;
export const EFBIG = 27;
export const ENOSPC = 28;
export const ESPIPE = 29;
export const EROFS = 30;
export const EMLINK = 31;
export const EPIPE = 32;

/** The C names, for traces and the Paper lens. */
export const ERRNAMES: Record<number, string> = {
  1: 'EPERM', 2: 'ENOENT', 3: 'ESRCH', 4: 'EINTR', 5: 'EIO', 6: 'ENXIO', 7: 'E2BIG', 8: 'ENOEXEC', 9: 'EBADF', 10: 'ECHILD',
  11: 'EAGAIN', 12: 'ENOMEM', 13: 'EACCES', 14: 'EFAULT', 15: 'ENOTBLK', 16: 'EBUSY', 17: 'EEXIST', 18: 'EXDEV', 19: 'ENODEV',
  20: 'ENOTDIR', 21: 'EISDIR', 22: 'EINVAL', 23: 'ENFILE', 24: 'EMFILE', 25: 'ENOTTY', 26: 'ETXTBSY', 27: 'EFBIG', 28: 'ENOSPC',
  29: 'ESPIPE', 30: 'EROFS', 31: 'EMLINK', 32: 'EPIPE',
};

/** perror's messages (the V7 sys_errlist wording). */
export const ERRMSG: Record<number, string> = {
  1: 'Not owner', 2: 'No such file or directory', 3: 'No such process', 4: 'Interrupted system call', 5: 'I/O error',
  6: 'No such device or address', 7: 'Arg list too long', 8: 'Exec format error', 9: 'Bad file number', 10: 'No children',
  11: 'No more processes', 12: 'Not enough core', 13: 'Permission denied', 14: 'Bad address', 15: 'Block device required',
  16: 'Mount device busy', 17: 'File exists', 18: 'Cross-device link', 19: 'No such device', 20: 'Not a directory',
  21: 'Is a directory', 22: 'Invalid argument', 23: 'File table overflow', 24: 'Too many open files', 25: 'Not a typewriter',
  26: 'Text file busy', 27: 'File too large', 28: 'No space left on device', 29: 'Illegal seek', 30: 'Read-only file system',
  31: 'Too many links', 32: 'Broken pipe',
};

/** Is a system call's result an error (a negative error number)? */
export const isErr = (r: unknown): r is number => typeof r === 'number' && r < 0;

export const SIGHUP = 1;
export const SIGINT = 2;
export const SIGQUIT = 3;
export const SIGILL = 4;
export const SIGTRAP = 5;
export const SIGIOT = 6;
export const SIGEMT = 7;
export const SIGFPE = 8;
export const SIGKILL = 9;
export const SIGBUS = 10;
export const SIGSEGV = 11;
export const SIGSYS = 12;
export const SIGPIPE = 13;
export const SIGALRM = 14;
export const SIGTERM = 15;

/** What the shells printed when a command died of a signal (V6 sh's mesg[]; interrupt prints nothing). */
export const SIGMSG: Record<number, string> = {
  1: 'Hangup', 3: 'Quit', 4: 'Illegal instruction', 5: 'Trace/BPT trap', 6: 'IOT trap', 7: 'EMT trap', 8: 'Floating exception',
  9: 'Killed', 10: 'Bus error', 11: 'Memory fault', 12: 'Bad system call', 14: 'Alarm clock', 15: 'Terminated',
};
