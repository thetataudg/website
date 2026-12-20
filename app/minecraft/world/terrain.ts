// Builds the floating island: grass on top, ore underneath, and the chapter's
// letters standing on it. Deterministic, so everybody starts from the same one.
import type { BlockId } from "./blocks";

export type Grid = Map<string, BlockId>;
export const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

const RADIUS = 13;
const THETA = [".###.", "#...#", "#...#", "#####", "#...#", "#...#", ".###."];
const TAU = ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."];
const LETTER_Z = -2;

export function hash(x: number, y: number, z = 0): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function noise(x: number, z: number, scale: number, seed: number): number {
  const fx = x / scale;
  const fz = z / scale;
  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const tx = ease(fx - x0);
  const tz = ease(fz - z0);
  const at = (i: number, j: number) => hash(x0 + i, z0 + j, seed);
  const a = at(0, 0) * (1 - tx) + at(1, 0) * tx;
  const b = at(0, 1) * (1 - tx) + at(1, 1) * tx;
  return a * (1 - tz) + b * tz;
}

const edge = (x: number, z: number) =>
  Math.hypot(x, z * 1.08) + (noise(x, z, 4, 1) - 0.5) * 4;

function oreAt(x: number, y: number, z: number): BlockId {
  const n = hash(x, y, z);
  if (y < -6 && n > 0.95) return "diamond_ore";
  if (n > 0.965) return "emerald_ore";
  if (n > 0.93) return "gold_ore";
  if (n > 0.9) return "redstone_ore";
  if (n > 0.86) return "iron_ore";
  if (n > 0.8) return "coal_ore";
  return "stone";
}

export function buildIsland(): Grid {
  const grid: Grid = new Map();
  const put = (x: number, y: number, z: number, id: BlockId) => grid.set(key(x, y, z), id);

  const isStream = (x: number, z: number) => (x === 7 || x === 8) && z >= 2;
  const heightAt = (x: number, z: number) => {
    if (Math.abs(x) <= 7 && z >= LETTER_Z - 2 && z <= 3) return 0;
    if (x >= 6 && x <= 9 && z >= 1) return 0;
    const hill = Math.max(0, 1 - Math.hypot(x + 7, z + 8) / 8) * 4;
    return Math.round(hill + noise(x, z, 5, 2) * 1.6 - 0.4);
  };

  const streamEnds = new Map<number, number>([[7, 2], [8, 2]]);
  for (let x = -RADIUS - 3; x <= RADIUS + 3; x++) {
    for (let z = -RADIUS - 3; z <= RADIUS + 3; z++) {
      const r = edge(x, z);
      if (r > RADIUS) continue;
      const top = heightAt(x, z);
      const depth = Math.pow(1 - r / RADIUS, 0.75) * 12 + hash(x, z, 9) * 2.4;
      for (let y = top; y >= -Math.round(depth) - 1; y--) {
        put(x, y, z, y === top ? "grass" : y > top - 3 ? "dirt" : oreAt(x, y, z));
      }
      if (isStream(x, z)) {
        put(x, top, z, "water");
        streamEnds.set(x, Math.max(streamEnds.get(x) ?? 2, z));
      } else if (z > 1 || z < LETTER_Z - 2 || Math.abs(x) > 8) {
        const n = hash(x, z, 31);
        if (n > 0.955) put(x, top + 1, z, "poppy");
        else if (n > 0.91) put(x, top + 1, z, "dandelion");
        else if (n > 0.72) put(x, top + 1, z, "tall_grass");
      }
    }
  }
  // Both lanes end together, then run over the edge as one waterfall. The
  // generated shoreline is uneven, so use the shorter lane's last supported
  // cell instead of leaving a couple of disconnected water blocks in midair.
  const streamEnd = Math.min(...streamEnds.values());
  for (const x of [7, 8]) {
    for (let z = streamEnd + 1; z <= (streamEnds.get(x) ?? streamEnd); z++) {
      if (grid.get(key(x, 0, z)) === "water") put(x, 0, z, "grass");
    }
  }
  for (const x of [7, 8]) for (let y = 0; y >= -13; y--) put(x, y, streamEnd + 1, "water");

  // Letters: glowstone faces on a red wool backing, on a stone plinth.
  for (let x = -7; x <= 6; x++) {
    for (let z = LETTER_Z - 1; z <= LETTER_Z; z++) put(x, 1, z, "stone_bricks");
  }
  [THETA, TAU].forEach((rows, index) =>
    rows.forEach((row, line) =>
      [...row].forEach((cell, column) => {
        if (cell !== "#") return;
        const x = (index ? 1 : -6) + column;
        const y = 2 + (rows.length - 1 - line);
        put(x, y, LETTER_Z, "glowstone");
        put(x, y, LETTER_Z - 1, "red_wool");
      })
    )
  );

  const tree = (x: number, z: number, height: number) => {
    const base = heightAt(x, z) + 1;
    const crown = base + height;
    for (let y = -2; y <= 1; y++) {
      const reach = y < 0 ? 2 : 1;
      for (let dx = -reach; dx <= reach; dx++) {
        for (let dz = -reach; dz <= reach; dz++) {
          const corner = Math.abs(dx) === reach && Math.abs(dz) === reach;
          if (corner && (y === 1 || hash(x + dx, y, z + dz) > 0.5)) continue;
          put(x + dx, crown + y, z + dz, "oak_leaves");
        }
      }
    }
    for (let y = base; y < crown; y++) put(x, y, z, "oak_log");
  };
  tree(-10, 1, 5);
  tree(9, -5, 5);
  tree(-5, -8, 6);
  tree(3, -9, 4);

  // A small camp in front of the letters.
  put(-6, 1, 5, "crafting_table");
  put(-5, 1, 5, "bookshelf");
  put(-5, 2, 5, "torch");
  for (const [x, z] of [[-8, 1], [5, 1], [0, 2], [-2, 7]]) put(x, heightAt(x, z) + 1, z, "torch");
  return grid;
}
