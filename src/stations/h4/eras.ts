/**
 * H4's three versions: what changes between the 1974 design, the 1978 split
 * and the switch of 1 January 1983. The bench is the same in each: your
 * computer on an Ethernet, a gateway, a leased line, your friend's computer.
 */
import type { TcpStyle } from '../../systems/net/tcpip';
import { ETHERNET_1973, ETHERNET_1980, type EthernetSpec } from '../../systems/net';
import type { CalendarDate } from '../../core/calendar';

export type H4Version = 'v1' | 'v2' | 'v3';

export interface Era {
  version: H4Version;
  /** Which TCP: Cerf and Kahn's single protocol (1974), TCP version 4 over IP (1978), RFC 793 over RFC 791 (1981). */
  style: TcpStyle;
  ether: EthernetSpec;
  /** The leased line's rate, bit/s. */
  lineBps: number;
  /** 8-bit networks (1974; IEN 54 and RFC 760 in 1978–80) or RFC 791's classes (1981). */
  addressing: 'net8' | 'classful';
  addr: { A: string; G1: string; G2: string; B: string };
  /** The date on the time bar, or a fixed label. */
  calendar: CalendarDate | null;
  dateLabel: string | null;
  /** What the machines are on this bench (shown as scale models). */
  hostA: string;
  hostB: string;
  gateway: string;
  /** Short name for HUDs. */
  label: string;
}

export const ERAS: Record<H4Version, Era> = {
  v1: {
    version: 'v1',
    style: '1974',
    ether: ETHERNET_1973,
    lineBps: 50_000,
    addressing: 'net8',
    addr: { A: '1.0.0.5', G1: '1.0.0.1', G2: '2.0.0.1', B: '2.0.0.9' },
    calendar: null,
    dateLabel: 'May 1974: the design on paper',
    hostA: 'your computer',
    hostB: 'your friend’s computer',
    gateway: 'the GATEWAY',
    label: 'the 1974 design: one protocol',
  },
  v2: {
    version: 'v2',
    style: '1978',
    ether: ETHERNET_1973,
    lineBps: 50_000,
    addressing: 'net8',
    addr: { A: '1.0.0.5', G1: '1.0.0.1', G2: '2.0.0.1', B: '2.0.0.9' },
    calendar: { year: 1978, month: 9, day: 1 },
    dateLabel: null,
    hostA: 'your computer',
    hostB: 'your friend’s computer',
    gateway: 'the gateway',
    label: '1978: TCP over IP',
  },
  v3: {
    version: 'v3',
    style: '1981',
    ether: ETHERNET_1980,
    lineBps: 56_000,
    addressing: 'classful',
    addr: { A: '192.5.48.5', G1: '192.5.48.1', G2: '192.5.49.1', B: '192.5.49.2' },
    calendar: { year: 1983, month: 1, day: 1 },
    dateLabel: null,
    hostA: 'your VAX',
    hostB: 'your friend’s computer',
    gateway: 'the gateway',
    label: '1 January 1983: TCP/IP alone',
  },
};

export function eraOf(v: string | null): Era {
  return ERAS[(v as H4Version) ?? 'v3'] ?? ERAS.v3;
}

/** An address the way the version wrote it: 1974 'net 2 · TCP 9'; later the dotted form. */
export function showAddr(era: Era, a: string): string {
  if (era.style !== '1974') return a;
  const p = a.split('.').map(Number);
  return `net ${p[0]} · TCP ${(p[2] << 8) | p[3]}`;
}

/** The port your friend's program waits on: FTP's data port. */
export const FILE_PORT = 20;
/** The leased line: its length and how fast its signal travels in the cable. */
export const LINE_KM = 40;
export const LINE_VELOCITY = 0.66;
/** The largest datagram the bench sends on the line (RFC 791's 576, which every host must take). */
export const LINE_MTU = 576;
/** The Ethernet cable on the bench, metres, and where the two taps are. */
export const CABLE_M = 300;
export const TAP_A = 20;
export const TAP_GW = 280;
