/**
 * The error numbers 4.2BSD added for sockets (<errno.h>, 1983: 35 to 65,
 * the same numbers BSD systems still use), with the words its perror
 * printed. The Seventh Edition's 1–32 are in ../errno.ts; a program here
 * still gets minus the number from a system call (`-ECONNREFUSED`).
 */
import { ERRMSG, ERRNAMES } from '../errno';

export const EWOULDBLOCK = 35;
export const EINPROGRESS = 36;
export const EALREADY = 37;
export const ENOTSOCK = 38;
export const EDESTADDRREQ = 39;
export const EMSGSIZE = 40;
export const EPROTOTYPE = 41;
export const ENOPROTOOPT = 42;
export const EPROTONOSUPPORT = 43;
export const ESOCKTNOSUPPORT = 44;
export const EOPNOTSUPP = 45;
export const EPFNOSUPPORT = 46;
export const EAFNOSUPPORT = 47;
export const EADDRINUSE = 48;
export const EADDRNOTAVAIL = 49;
export const ENETDOWN = 50;
export const ENETUNREACH = 51;
export const ENETRESET = 52;
export const ECONNABORTED = 53;
export const ECONNRESET = 54;
export const ENOBUFS = 55;
export const EISCONN = 56;
export const ENOTCONN = 57;
export const ESHUTDOWN = 58;
export const ETOOMANYREFS = 59;
export const ETIMEDOUT = 60;
export const ECONNREFUSED = 61;
export const ELOOP = 62;
export const ENAMETOOLONG = 63;
export const EHOSTDOWN = 64;
export const EHOSTUNREACH = 65;

/** The C names (4.2BSD <errno.h>). */
export const NET_ERRNAMES: Record<number, string> = {
  35: 'EWOULDBLOCK', 36: 'EINPROGRESS', 37: 'EALREADY', 38: 'ENOTSOCK', 39: 'EDESTADDRREQ', 40: 'EMSGSIZE',
  41: 'EPROTOTYPE', 42: 'ENOPROTOOPT', 43: 'EPROTONOSUPPORT', 44: 'ESOCKTNOSUPPORT', 45: 'EOPNOTSUPP',
  46: 'EPFNOSUPPORT', 47: 'EAFNOSUPPORT', 48: 'EADDRINUSE', 49: 'EADDRNOTAVAIL', 50: 'ENETDOWN', 51: 'ENETUNREACH',
  52: 'ENETRESET', 53: 'ECONNABORTED', 54: 'ECONNRESET', 55: 'ENOBUFS', 56: 'EISCONN', 57: 'ENOTCONN', 58: 'ESHUTDOWN',
  59: 'ETOOMANYREFS', 60: 'ETIMEDOUT', 61: 'ECONNREFUSED', 62: 'ELOOP', 63: 'ENAMETOOLONG', 64: 'EHOSTDOWN', 65: 'EHOSTUNREACH',
};

/** perror's words (4.2BSD sys_errlist). */
export const NET_ERRMSG: Record<number, string> = {
  35: 'Operation would block', 36: 'Operation now in progress', 37: 'Operation already in progress',
  38: 'Socket operation on non-socket', 39: 'Destination address required', 40: 'Message too long',
  41: 'Protocol wrong type for socket', 42: 'Protocol not available', 43: 'Protocol not supported',
  44: 'Socket type not supported', 45: 'Operation not supported on socket', 46: 'Protocol family not supported',
  47: 'Address family not supported by protocol family', 48: 'Address already in use', 49: "Can't assign requested address",
  50: 'Network is down', 51: 'Network is unreachable', 52: 'Network dropped connection on reset',
  53: 'Software caused connection abort', 54: 'Connection reset by peer', 55: 'No buffer space available',
  56: 'Socket is already connected', 57: 'Socket is not connected', 58: "Can't send after socket shutdown",
  59: "Too many references: can't splice", 60: 'Connection timed out', 61: 'Connection refused',
  62: 'Too many levels of symbolic links', 63: 'File name too long', 64: 'Host is down', 65: 'No route to host',
};

/** perror's text for any error number (a negative one as a call returned it, or positive). */
export function netErrText(err: number): string {
  const n = Math.abs(err);
  return ERRMSG[n] ?? NET_ERRMSG[n] ?? `Error ${n}`;
}

/** The C name for any error number. */
export function netErrName(err: number): string {
  const n = Math.abs(err);
  return ERRNAMES[n] ?? NET_ERRNAMES[n] ?? `E${n}`;
}

/** What a TCP connection's ending (tcp.ts: its `error`) becomes for a program. */
export function errnoOfTcp(why: string | null): number {
  if (!why) return 0;
  if (why === 'connection refused') return ECONNREFUSED;
  if (why === 'timed out') return ETIMEDOUT;
  if (why === 'connection reset' || why === 'reset') return ECONNRESET;
  if (why === 'aborted') return ECONNABORTED;
  if (why.startsWith('no route')) return ENETUNREACH;
  return ECONNRESET;
}
