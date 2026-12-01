/**
 * The ARPANET of December 1969: four sites, an IMP at each, joined by four
 * 50 kbit/s leased lines. "UTAH has access to UCLA and UCSB via SRI" (RFC 4,
 * March 1969): the lines were UCLA–SRI, UCLA–UCSB, UCSB–SRI and SRI–Utah.
 *
 * Positions are real latitude and longitude, drawn on the bench as a map;
 * line lengths are airline miles between the sites (the leased circuits' own
 * routes were longer and are not known here).
 */
export type SiteId = 'UCLA' | 'SRI' | 'UCSB' | 'UTAH';

export interface Site {
  id: SiteId;
  name: string;
  place: string;
  /** IMP number, in the order they were installed. */
  imp: number;
  /** The host computer in 1969. */
  host: string;
  /** Its operating system (secondary sources). */
  os: string;
  /** When its IMP came. */
  installed: string;
  lat: number;
  lon: number;
}

export const SITES: Site[] = [
  { id: 'UCLA', name: 'UCLA', place: 'Los Angeles', imp: 1, host: 'SDS Sigma 7', os: 'SEX', installed: 'arrived 30 August 1969; joined to the Sigma 7 on 2 September', lat: 34.07, lon: -118.44 },
  { id: 'SRI', name: 'SRI', place: 'Menlo Park', imp: 2, host: 'SDS 940', os: 'Genie (the Berkeley Time-Sharing System)', installed: 'early October 1969', lat: 37.46, lon: -122.18 },
  { id: 'UCSB', name: 'UCSB', place: 'Santa Barbara', imp: 3, host: 'IBM 360/75', os: 'OS/MVT', installed: 'November 1969', lat: 34.41, lon: -119.85 },
  { id: 'UTAH', name: 'Utah', place: 'Salt Lake City', imp: 4, host: 'DEC PDP-10', os: '', installed: 'December 1969', lat: 40.76, lon: -111.85 },
];

export const LINES: [SiteId, SiteId][] = [
  ['UCLA', 'SRI'],
  ['UCLA', 'UCSB'],
  ['UCSB', 'SRI'],
  ['SRI', 'UTAH'],
];

export function site(id: SiteId): Site {
  return SITES.find((s) => s.id === id)!;
}

/** Airline miles between two sites (a sphere of radius 3959 miles). */
export function milesBetween(a: SiteId, b: SiteId): number {
  const p = site(a);
  const q = site(b);
  const r = Math.PI / 180;
  const dLat = (q.lat - p.lat) * r;
  const dLon = (q.lon - p.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(p.lat * r) * Math.cos(q.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 3959 * Math.asin(Math.sqrt(h));
}

/** The bench's map: metres east and south of the map's centre for a latitude and longitude. */
export const MAP = { lat0: 37.2, lon0: -117.2, scale: 0.14, cx: 0.4, cz: -0.02 };

export function mapXZ(lat: number, lon: number): [number, number] {
  const k = Math.cos((MAP.lat0 * Math.PI) / 180);
  return [MAP.cx + (lon - MAP.lon0) * k * MAP.scale, MAP.cz - (lat - MAP.lat0) * MAP.scale];
}
