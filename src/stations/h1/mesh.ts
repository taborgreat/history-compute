/**
 * H1's distributed network: eight switching nodes joined by fourteen
 * microwave links, three to five links a node (Baran's "redundancy level"
 * of about 1.75: links per node are twice the redundancy level). Every node
 * can lose any two links and still reach every other.
 *
 * Positions are on the bench, in metres; the links' real lengths come from
 * MILES_PER_METRE, so the longest is about Baran's 150 miles ("links up to
 * about 150 miles in length transmitting 1024-bit Message Blocks at a data
 * rate of about 1 500 000 bits per second", Boehm and Baran, RM-3103).
 */
export interface MeshNodeDef {
  id: string;
  x: number;
  z: number;
}

export const NODES: MeshNodeDef[] = [
  { id: 'A', x: -1.0, z: 0.02 },
  { id: 'B', x: -0.56, z: -0.33 },
  { id: 'C', x: -0.56, z: 0.36 },
  { id: 'D', x: -0.08, z: 0.0 },
  { id: 'E', x: 0.12, z: -0.4 },
  { id: 'F', x: 0.1, z: 0.42 },
  { id: 'G', x: 0.55, z: 0.02 },
  { id: 'H', x: 1.0, z: 0.0 },
];

export const LINKS: [string, string][] = [
  ['A', 'B'],
  ['A', 'C'],
  ['A', 'D'],
  ['B', 'C'],
  ['B', 'D'],
  ['B', 'E'],
  ['C', 'D'],
  ['C', 'F'],
  ['D', 'G'],
  ['E', 'G'],
  ['E', 'H'],
  ['F', 'G'],
  ['F', 'H'],
  ['G', 'H'],
];

/** The bench is a scale map: the longest link (F–H, 0.99 m on the bench) is about 150 miles. */
export const MILES_PER_METRE = 150;

export function nodeDef(id: string): MeshNodeDef {
  return NODES.find((n) => n.id === id)!;
}

/** Length of a link in miles. */
export function linkMiles(a: string, b: string): number {
  const p = nodeDef(a);
  const q = nodeDef(b);
  return Math.hypot(p.x - q.x, p.z - q.z) * MILES_PER_METRE;
}
