/**
 * The time-sharing system (born at G3, CTSS; reused by G5's Unix and Z, the
 * 1986 lab): many users at many terminals sharing one processor and one core
 * memory, on the sim clock. Headless: no three.js. See README.md.
 *
 *   import { Supervisor, ctssSupervisorOptions, compute, print, read, exit } from '../../systems/timeshare';
 */
export * from './job';
export * from './devices';
export * from './core';
export * from './policy';
export * from './supervisor';
export * from './load';
export * from './machines';
export * from './operator';
