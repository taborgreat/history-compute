/**
 * N's layers, read from the build document itself (history-of-computing-sim.md,
 * "N · Now", the table "The message, today, layer by layer"), so the diagram
 * and the spec can never disagree: each row's layer, what does it today, and
 * the Benches it came from ("A6, F4" → a6, f4; "—" → none).
 */
import { station, stationLabel } from '../catalog';

export interface Ancestor {
  /** A station id: 'a3b'. */
  id: string;
  /** As the spec writes it: 'A3b'. */
  code: string;
  /** 'A3b · The typewriter and QWERTY'. */
  label: string;
}

export interface Layer {
  layer: string;
  today: string;
  /** The "Came from" cell as written. */
  cameFrom: string;
  ancestors: Ancestor[];
}

/** Station codes in a "Came from" cell. */
export function parseCameFrom(cell: string): string[] {
  return cell
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^[A-Z]\d*[a-z]?$/.test(s));
}

/** The layer table from the spec: the first of N's tables whose header begins with "Layer". */
export function specLayerTable(): string[][] {
  const n = station('n');
  const t = n?.tables.find((rows) => (rows[0]?.[0] ?? '').toLowerCase() === 'layer');
  return t ?? [];
}

export function layers(): Layer[] {
  const t = specLayerTable();
  return t.slice(1).map((r) => {
    const codes = parseCameFrom(r[2] ?? '');
    return {
      layer: r[0] ?? '',
      today: r[1] ?? '',
      cameFrom: r[2] ?? '',
      ancestors: codes.map((code) => ({ id: code.toLowerCase(), code, label: stationLabel(code.toLowerCase()) })),
    };
  });
}

/** The Bench a click on a layer opens: its first ancestor (null for a layer with none). */
export function benchFor(l: Layer): string | null {
  return l.ancestors[0]?.id ?? null;
}

/** The address the shell opens a Bench at (the Map and the Reading link the same way). */
export function benchHash(id: string): string {
  return `#/bench/${id}`;
}
