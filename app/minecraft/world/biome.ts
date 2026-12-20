import * as THREE from "three";

export type Tint = [number, number, number];

// Minecraft publishes biome colors as sRGB hex values. The custom shader does
// its lighting in linear space, so passing the hex channels through unchanged
// makes vegetation look fluorescent. THREE.Color performs the required sRGB
// to linear conversion before these values reach the vertex tint attribute.
const tint = (hex: number): Tint => new THREE.Color(hex).toArray() as Tint;

export const FOREST_BIOME = {
  grass: tint(0x79c05a),
  foliage: tint(0x59ae30),
  water: tint(0x3f76e4),
} as const;

// Spruce and birch use fixed foliage colors in Java Edition rather than the
// ordinary biome foliage color.
export const SPRUCE_FOLIAGE = tint(0x619961);
export const BIRCH_FOLIAGE = tint(0x80a755);
