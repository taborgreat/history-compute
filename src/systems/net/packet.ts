/**
 * Packets: the unit everything in this system carries. One shape for all of
 * them (Baran's message block, an IMP packet, an Ethernet frame, an IP
 * datagram, a TCP segment): who it is from and for, how many bits it takes on
 * the medium (which sets how long it takes to send), its header fields as the
 * protocol defines them (for the Wire lens and the Inside cards), and a
 * payload, which may itself be a packet (a frame carrying a datagram carrying
 * a segment).
 *
 * Headless: no DOM, no three.js. Times are microseconds on the sim clock.
 */
import type { Time } from '../../core/time';

/** A node's address on its network: 'UCLA', 'A', '0x07', '00-00-00-00-00-05', '10.0.0.1'. */
export type Address = string;

/** The destination meaning "every station" (an Ethernet broadcast). */
export const BROADCAST: Address = '*';

export type HeaderValue = string | number | boolean;

export interface Packet<P = unknown> {
  /** Unique within its Network. A copy (a retransmission, a carbon copy) keeps the id: it is the same packet. */
  readonly id: number;
  /** What it is: 'block', 'ack', 'routing', 'hello', 'frame', 'message'… Free text; lenses show it. */
  kind: string;
  /** Where it started. */
  src: Address;
  /** Where it is going (its final destination, or BROADCAST). */
  dst: Address;
  /** Its length on the medium, every header and check included: sending it takes bits ÷ rate. */
  bits: number;
  /** The header's fields as the protocol defines them ('handover': 2, 'seq': 3). */
  header: Record<string, HeaderValue>;
  /** What it carries (text, bytes, another packet). */
  payload: P;
  /** A short label for diagrams: '#3 h2', 'SYN seq=0', 'L'. */
  label: string;
  /** Links crossed so far (Baran's handover number, the IMP's hop count, IP's TTL used). */
  hops: number;
  /** When it was made (µs). */
  born: Time;
  /** A CSS colour for lenses and views. */
  color?: string;
}

/** What you give to make a packet; the network fills in the id, the birth time and the hop count. */
export interface PacketInit<P = unknown> {
  kind: string;
  src: Address;
  dst: Address;
  bits: number;
  header?: Record<string, HeaderValue>;
  payload: P;
  label?: string;
  color?: string;
}

/** A copy of a packet (same id: the same packet, as a carbon copy or a retransmission), with fields changed. */
export function copyPacket<P>(p: Packet<P>, patch: Partial<Omit<Packet<P>, 'id'>> = {}): Packet<P> {
  return { ...p, header: { ...p.header }, ...patch };
}

/** Bits in n bytes (octets). */
export const bytesToBits = (n: number): number => n * 8;

/** The time to put `bits` onto a medium of `bitsPerSecond`, µs. */
export function txTime(bits: number, bitsPerSecond: number): Time {
  return (bits * 1e6) / bitsPerSecond;
}

/** Signal delay along `metres` of a medium whose signals travel at `velocity` × c, µs. */
export function propagationTime(metres: number, velocity = 1): Time {
  return metres / (velocity * 299.792458); // c = 299.792458 m/µs
}

/** Miles to metres (1969 line lengths are in miles). */
export const milesToMetres = (mi: number): number => mi * 1609.344;
