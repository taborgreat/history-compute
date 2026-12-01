/**
 * Shared materials, so every Bench looks like it belongs to the same workshop.
 * Owned by the lead; agents may ADD materials. Materials are shared between
 * meshes: never mutate one in place (the stage clones per mesh when it glows
 * or ghosts something). Use `mat('brass')`.
 */
import * as THREE from 'three';

type Recipe = THREE.MeshStandardMaterialParameters | THREE.MeshPhysicalMaterialParameters;

const RECIPES: Record<string, Recipe & { physical?: boolean }> = {
  // metals
  brass: { color: 0xc9a24a, metalness: 0.9, roughness: 0.32 },
  'brass-dark': { color: 0x8a6a2c, metalness: 0.85, roughness: 0.45 },
  copper: { color: 0xc06a3c, metalness: 0.9, roughness: 0.35 },
  'copper-coil': { color: 0xb5562c, metalness: 0.7, roughness: 0.45 },
  iron: { color: 0x55585c, metalness: 0.75, roughness: 0.55 },
  'iron-dark': { color: 0x2c2e31, metalness: 0.7, roughness: 0.6 },
  steel: { color: 0xa9adb3, metalness: 0.9, roughness: 0.28 },
  nickel: { color: 0xd4d6d8, metalness: 0.95, roughness: 0.2 },
  mercury: { color: 0xd9dde2, metalness: 1, roughness: 0.05 },
  // woods and finishes
  wood: { color: 0x9a6b3f, metalness: 0, roughness: 0.7 },
  walnut: { color: 0x5b3a22, metalness: 0, roughness: 0.6 },
  mahogany: { color: 0x6e2f1e, metalness: 0, roughness: 0.5 },
  'enamel-black': { color: 0x16171a, metalness: 0.2, roughness: 0.35 },
  'enamel-green': { color: 0x3c5a48, metalness: 0.1, roughness: 0.4 },
  'enamel-grey': { color: 0x8b8f93, metalness: 0.1, roughness: 0.5 },
  'enamel-cream': { color: 0xe7ddc6, metalness: 0.05, roughness: 0.45 },
  bakelite: { color: 0x2a1d16, metalness: 0.05, roughness: 0.3 },
  rubber: { color: 0x1c1c1c, metalness: 0, roughness: 0.9 },
  // media
  paper: { color: 0xf1ead8, metalness: 0, roughness: 0.95 },
  'paper-tape': { color: 0xe9dfb9, metalness: 0, roughness: 0.9 },
  card: { color: 0xe8dcc0, metalness: 0, roughness: 0.85 },
  parchment: { color: 0xe3cf9f, metalness: 0, roughness: 0.9 },
  papyrus: { color: 0xd9c28a, metalness: 0, roughness: 0.95 },
  ink: { color: 0x15130f, metalness: 0, roughness: 0.6 },
  clay: { color: 0xb07a52, metalness: 0, roughness: 0.95 },
  'clay-wet': { color: 0x8f5d3c, metalness: 0, roughness: 0.55 },
  bone: { color: 0xe6dcc3, metalness: 0, roughness: 0.75 },
  cloth: { color: 0x6f6a5f, metalness: 0, roughness: 1 },
  'wire-insulated': { color: 0x7a5230, metalness: 0, roughness: 0.8 },
  // glass and light
  glass: { color: 0xffffff, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.18, physical: true },
  'crt-glass': { color: 0x203028, metalness: 0.2, roughness: 0.15 },
  ferrite: { color: 0x2b2b2e, metalness: 0.4, roughness: 0.5 },
  silicon: { color: 0x5a6070, metalness: 0.6, roughness: 0.3 },
  stone: { color: 0x8c877d, metalness: 0, roughness: 0.95 },
  // added for A2 (the telegraph's parts)
  zinc: { color: 0x9aa3a8, metalness: 0.6, roughness: 0.5 },
  'wire-silk-green': { color: 0x3f6b4c, metalness: 0, roughness: 0.75 },
  'insulator-glass': { color: 0x7fc4c0, metalness: 0, roughness: 0.15, transparent: true, opacity: 0.75, physical: true },
  acid: { color: 0xcfe0c8, metalness: 0, roughness: 0.1, transparent: true, opacity: 0.45 },
  'pole-wood': { color: 0x6b5a48, metalness: 0, roughness: 0.9 },
  'magnet-red': { color: 0x9c2b22, metalness: 0.3, roughness: 0.45 },
};

/**
 * Add a material from your own module (call it at import time) instead of
 * editing this file, so parallel agents never collide here. The first
 * definition of a name wins; use a distinctive name ('pascaline-brass').
 */
export function defineMaterial(name: string, recipe: Recipe & { physical?: boolean }): void {
  if (!(name in RECIPES)) RECIPES[name] = recipe;
}

const cache = new Map<string, THREE.MeshStandardMaterial>();

/** A shared material by name. Unknown names fall back to a neutral grey. */
export function mat(name: string): THREE.MeshStandardMaterial {
  let m = cache.get(name);
  if (!m) {
    const r = RECIPES[name] ?? { color: 0x888888, roughness: 0.6 };
    const { physical, ...params } = r as Recipe & { physical?: boolean };
    m = physical ? new THREE.MeshPhysicalMaterial(params) : new THREE.MeshStandardMaterial(params);
    m.name = name;
    cache.set(name, m);
  }
  return m;
}

/** A glowing material for lit lamps, current, active states. Not shared: you own it. */
export function glowMaterial(color: THREE.ColorRepresentation, intensity = 1.5): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.4 });
}

/** The colours the Inside lens uses for flows, so every Bench reads the same. */
export const FLOW = {
  current: 0xffb347, // electric current
  signal: 0x6fd3ff, // a signal or data on its way
  magnet: 0x9d7bff, // magnetic field
  mark: 0x7ee081, // mark / 1 / on
  space: 0x50555c, // space / 0 / off
  error: 0xff5a5a,
} as const;
