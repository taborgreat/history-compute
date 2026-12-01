/**
 * The Unix system (born at G5; used by G6, H7, H9, I5 and Z): a small
 * Unix kernel on the sim clock with its processes, file descriptors,
 * pipes, file systems, terminals, scheduler and swapper; the Thompson and
 * Bourne shells and the commands of the First to the Seventh Edition; a C
 * subset with cc. Headless: no three.js (the 3D machine is in ./view).
 * See README.md.
 *
 *   import { UnixSystem } from '../../systems/unix';
 *   const unix = new UnixSystem(sim, { hostname: 'research', edition: 'v6', users: [{ name: 'ken', uid: 6 }] });
 *   unix.attach(0, model33.port, { upperOnly: true });
 */
export * from './errno';
export * from './stat';
export * from './program';
export * from './aout';
export * from './clock';
export * from './disk';
export * from './machines';
export * from './editions';
export * from './fs';
export * from './file';
export * from './proc';
export * from './tty';
export * from './sched';
export * from './kernel';
export * from './syscalls';
export * from './libc';
export * from './system';
export { PROGRAMS, placements } from './bin';
export { parseUtmp, utmpRecord, parseTtys, ttysText, cronDue, cronMatch } from './bin/init';
export { splitLetters } from './bin/users';
export { edRegex } from './bin/ed';
export { runPipeline, execCommand, glob, globMatch, QUOTE, unquote, type Cmd, type Redir, type ShellHost } from './bin/shell';
export { STARTUP } from './bin/cmds';
export * from './c';
export * from './sccs';
export * from './inspect';
export * from './desk';
