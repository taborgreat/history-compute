/**
 * The sector on the situation display: a flat map round Cape Cod Bay, in
 * nautical miles (x east, y north), and the coastline the computer drew as
 * geographical boundaries. The coastline is the bench's own rough tracing of
 * a modern map (about 3 miles to a point), not SAGE's map data.
 */

/** The middle of the display. */
export const CENTRE = { lat: 41.9, lon: -70.3 } as const;
/** The display shows this far from its middle (nautical miles) at the face's edge mark. */
export const RANGE_NMI = 100;
/** The 100-mile circle sits at this radius in the crt part's face units. */
export const FACE_AT_RANGE = 0.92;

const COS_LAT = Math.cos((CENTRE.lat * Math.PI) / 180);

/** Latitude and longitude to the sector's flat map, nautical miles. */
export function toNmi(lat: number, lon: number): { x: number; y: number } {
  return { x: (lon - CENTRE.lon) * 60 * COS_LAT, y: (lat - CENTRE.lat) * 60 };
}

/** Sector miles to the face's units. */
export function toFace(p: { x: number; y: number }): { x: number; y: number } {
  return { x: (p.x / RANGE_NMI) * FACE_AT_RANGE, y: (p.y / RANGE_NMI) * FACE_AT_RANGE };
}

export function fromFace(p: { x: number; y: number }): { x: number; y: number } {
  return { x: (p.x / FACE_AT_RANGE) * RANGE_NMI, y: (p.y / FACE_AT_RANGE) * RANGE_NMI };
}

/** The long-range radar: on Cape Cod, at North Truro. */
export const RADAR = toNmi(42.03, -70.05);

const MAINLAND: [number, number][] = [
  [43.07, -70.75], [43.0, -70.73], [42.91, -70.8], [42.81, -70.82], [42.75, -70.79], [42.66, -70.62], [42.62, -70.66],
  [42.5, -70.85], [42.43, -70.92], [42.35, -71.03], [42.3, -70.9], [42.24, -70.8], [42.19, -70.72], [42.08, -70.65],
  [41.96, -70.66], [41.92, -70.55], [41.77, -70.52],
  // Cape Cod, the bay side out to Provincetown
  [41.74, -70.28], [41.77, -70.08], [41.83, -70.0], [41.93, -70.03], [42.0, -70.07], [42.05, -70.17], [42.08, -70.24],
  // and back down the ocean side
  [42.07, -70.12], [42.04, -70.06], [41.93, -69.96], [41.83, -69.94], [41.78, -69.93], [41.67, -69.95], [41.56, -69.99],
  [41.66, -70.08], [41.63, -70.28], [41.6, -70.43], [41.54, -70.62], [41.52, -70.67], [41.6, -70.65], [41.74, -70.63],
  // Buzzards Bay to Rhode Island
  [41.75, -70.72], [41.64, -70.8], [41.6, -70.92], [41.5, -71.07], [41.45, -71.19], [41.47, -71.33], [41.36, -71.48], [41.31, -71.86],
];
const VINEYARD: [number, number][] = [
  [41.35, -70.83], [41.46, -70.67], [41.42, -70.55], [41.39, -70.5], [41.36, -70.45], [41.35, -70.6], [41.33, -70.75], [41.35, -70.83],
];
const NANTUCKET: [number, number][] = [
  [41.27, -70.2], [41.29, -70.1], [41.39, -70.05], [41.26, -69.96], [41.24, -70.05], [41.25, -70.15], [41.27, -70.2],
];

/** The coastline as runs of points about 3 nautical miles apart (each run is one boundary message). */
export function coastRuns(spacing = 3): { x: number; y: number }[][] {
  const runs: { x: number; y: number }[][] = [];
  for (const line of [MAINLAND, VINEYARD, NANTUCKET]) {
    const pts = line.map(([la, lo]) => toNmi(la, lo));
    let run: { x: number; y: number }[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / spacing));
      for (let k = 0; k < n; k++) run.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
      // one boundary message for every dozen points or so
      if (run.length >= 12) {
        runs.push(run);
        run = [];
      }
    }
    run.push(pts[pts.length - 1]);
    runs.push(run);
  }
  return runs;
}
