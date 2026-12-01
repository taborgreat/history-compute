/**
 * Finds station modules automatically: every folder with an index.ts that
 * default-exports a StationDef. No registry file to edit, so parallel agents
 * never collide. Folders starting with '_' are dev benches (not on the Map).
 */
import type { StationDef, StationModel } from '../contracts/station';

type Loader = () => Promise<{ default: StationDef<StationModel> }>;

const modules = import.meta.glob<{ default: StationDef<StationModel> }>('./*/index.ts');

const loaders = new Map<string, Loader>();
for (const [path, load] of Object.entries(modules)) {
  const id = /^\.\/([^/]+)\/index\.ts$/.exec(path)?.[1];
  if (id) loaders.set(id, load as Loader);
}

/** Is there a working machine for this station yet? */
export function isBuilt(id: string): boolean {
  return loaders.has(id);
}

export function builtIds(): string[] {
  return [...loaders.keys()];
}

export async function loadStation(id: string): Promise<StationDef<StationModel> | null> {
  const l = loaders.get(id);
  if (!l) return null;
  const mod = await l();
  return mod.default;
}
