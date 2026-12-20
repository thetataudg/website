// Turns a WorldEdit schematic into the model the Minecraft page draws.
//
//   node scripts/minecraft-schematic.mjs path/to/MushroomHouse.schem
//
// Run it again whenever the spawn base changes. Writes
// app/minecraft/world/spawn-base.json: a palette of block states resolved to
// boxes (in sixteenths of a block) and a run-length list of palette indexes.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const data = gunzipSync(readFileSync(process.argv[2]));
let at = 0;
const take = (method, size) => {
  const value = data[method](at);
  at += size;
  return value;
};
const text = () => {
  const length = take("readUInt16BE", 2);
  at += length;
  return data.toString("utf8", at - length, at);
};
const list = (read) => Array.from({ length: take("readInt32BE", 4) }, read);
function tag(type) {
  switch (type) {
    case 1: return take("readInt8", 1);
    case 2: return take("readInt16BE", 2);
    case 3: return take("readInt32BE", 4);
    case 4: return Number(take("readBigInt64BE", 8));
    case 5: return take("readFloatBE", 4);
    case 6: return take("readDoubleBE", 8);
    case 7: {
      const length = take("readInt32BE", 4);
      at += length;
      return data.subarray(at - length, at);
    }
    case 8: return text();
    case 9: {
      const inner = take("readInt8", 1);
      return list(() => tag(inner));
    }
    case 10: {
      const out = {};
      for (let inner; (inner = take("readInt8", 1)); ) {
        const name = text();
        out[name] = tag(inner);
      }
      return out;
    }
    case 11: return list(() => take("readInt32BE", 4));
    case 12: return list(() => Number(take("readBigInt64BE", 8)));
    default: throw new Error(`Unknown NBT tag ${type}`);
  }
}

const rootType = take("readInt8", 1);
text();
let root = tag(rootType);
root = root.Schematic ?? root;
const blocks = root.Blocks ?? root;
const cells = blocks.Data ?? blocks.BlockData;

// Shapes. Boxes are [x0, y0, z0, x1, y1, z1]; north is -z.
const TURNS = { north: 0, east: 1, south: 2, west: 3 };
function turn([x0, y0, z0, x1, y1, z1], facing) {
  let box = [x0, y0, z0, x1, y1, z1];
  for (let i = 0; i < TURNS[facing]; i++) {
    const [a0, b0, c0, a1, b1, c1] = box;
    box = [16 - c1, b0, a0, 16 - c0, b1, a1];
  }
  return box;
}
const flip = ([x0, y0, z0, x1, y1, z1]) => [x0, 16 - y1, z0, x1, 16 - y0, z1];
const LEAF = [0.26, 0.55, 0.2];
const PLANT = [0.5, 0.92, 0.32];
const WOOD = {
  oak: "oak_planks", birch: "birch_planks", jungle: "jungle_planks", mangrove: "mangrove_planks",
  spruce: "spruce_planks", mud_brick: "mud_bricks", end_stone_brick: "end_stone_bricks",
  waxed_exposed_cut_copper: "exposed_cut_copper", diorite: "diorite",
};
const CUBES = {
  stone: "stone", packed_mud: "packed_mud", moss_block: "moss_block", netherrack: "netherrack",
  oak_planks: "oak_planks", birch_planks: "birch_planks", mangrove_planks: "mangrove_planks",
  calcite: "calcite", gold_block: "gold_block", purpur_pillar: "purpur_pillar", shroomlight: "shroomlight",
  stripped_oak_wood: "stripped_oak_log", stripped_birch_wood: "stripped_birch_log",
};
const POTS = {
  flower_pot: null, potted_red_mushroom: "red_mushroom", potted_brown_mushroom: "brown_mushroom",
  potted_lily_of_the_valley: "lily_of_the_valley", potted_fern: "fern",
};
const madeOf = (name, suffix) => {
  const texture = WOOD[name.slice(0, -suffix.length)];
  if (!texture) throw new Error(`No texture for ${name}`);
  return texture;
};

function shape(name, p) {
  const boxes = (texture, ...all) => ({ boxes: all.map((box) => ({ box, texture })) });
  if (CUBES[name]) return { cube: CUBES[name], glow: name === "shroomlight" };
  if (name === "stripped_mangrove_log") return { cube: "stripped_mangrove_log", ends: ["stripped_mangrove_log_top", p.axis] };
  // The pack draws these two in autumn orange; on the server they are green.
  if (name === "acacia_leaves" || name === "birch_leaves") return { cube: "oak_leaves", clear: true, tint: LEAF };
  if (name.endsWith("_leaves")) return { cube: name, clear: true };
  if (name.endsWith("_stairs")) {
    const parts = [[0, 0, 0, 16, 8, 16], turn([0, 8, 0, 16, 16, 8], p.facing)];
    return boxes(madeOf(name, "_stairs"), ...(p.half === "top" ? parts.map(flip) : parts));
  }
  if (name.endsWith("_slab")) return boxes(madeOf(name, "_slab"), p.type === "top" ? [0, 8, 0, 16, 16, 16] : [0, 0, 0, 16, 8, 16]);
  if (name.endsWith("_trapdoor")) {
    const box = p.open === "true" ? turn([0, 0, 13, 16, 16, 16], p.facing) : p.half === "top" ? [0, 13, 0, 16, 16, 16] : [0, 0, 0, 16, 3, 16];
    return boxes(name, box);
  }
  if (name.endsWith("_door")) {
    const texture = `${name}_${p.half === "upper" ? "top" : "bottom"}`;
    return {
      ...boxes(texture, turn([0, 0, 13, 16, 16, 16], p.facing)),
      open: [{ box: turn(p.hinge === "right" ? [13, 0, 0, 16, 16, 16] : [0, 0, 0, 3, 16, 16], p.facing), texture }],
    };
  }
  if (name.endsWith("_fence_gate")) {
    const posts = [[0, 5, 7, 2, 16, 9], [14, 5, 7, 16, 16, 9]];
    const rails = p.open === "true"
      ? [[0, 6, 1, 2, 9, 7], [0, 12, 1, 2, 15, 7], [0, 6, 1, 2, 15, 3], [14, 6, 1, 16, 9, 7], [14, 12, 1, 16, 15, 7], [14, 6, 1, 16, 15, 3]]
      : [[2, 6, 7, 14, 9, 9], [2, 12, 7, 14, 15, 9], [6, 9, 7, 10, 12, 9]];
    return boxes(madeOf(name, "_fence_gate"), ...[...posts, ...rails].map((box) => turn(box, p.facing)));
  }
  const sides = Object.keys(TURNS).filter((side) => p[side] && !["false", "none"].includes(p[side]));
  if (name.endsWith("_fence")) {
    return boxes(madeOf(name, "_fence"), [6, 0, 6, 10, 16, 10], ...sides.flatMap((s) => [turn([7, 6, 0, 9, 9, 6], s), turn([7, 12, 0, 9, 15, 6], s)]));
  }
  if (name.endsWith("_wall")) {
    const arms = sides.map((s) => turn([5, 0, 0, 11, p[s] === "tall" ? 16 : 14, 8], s));
    return boxes(madeOf(name, "_wall"), ...(p.up === "true" ? [[4, 0, 4, 12, 16, 12]] : []), ...arms);
  }
  if (name.endsWith("_wall_sign")) return boxes(madeOf(name, "_wall_sign"), turn([0, 4.5, 14, 16, 12.5, 16], p.facing));
  if (name.endsWith("_button")) return boxes(madeOf(name, "_button"), turn([5, 6, 14, 11, 10, 16], p.facing));
  if (name === "lantern") {
    const lift = p.hanging === "true" ? 1 : 0;
    const side = [0, 2, 6, 9];
    return {
      glow: true,
      boxes: [
        { box: [5, lift, 5, 11, 7 + lift, 11], texture: "lantern", uv: { side, end: [0, 9, 6, 15] } },
        { box: [6, 7 + lift, 6, 10, 9 + lift, 10], texture: "lantern", uv: { side: [1, 0, 5, 2], end: [1, 10, 5, 14] } },
        ...(lift ? [{ box: [7, 10, 7, 9, 16, 9], texture: "lantern", uv: { side: [11, 1, 14, 5], end: [11, 1, 12, 2] } }] : []),
      ],
    };
  }
  if (name === "campfire") {
    const logs = [[1, 0, 0, 5, 4, 16], [11, 0, 0, 15, 4, 16], [0, 3, 1, 16, 7, 5], [0, 3, 11, 16, 7, 15]];
    const lit = p.lit === "true";
    return { ...boxes("oak_log", ...logs), glow: lit, smoke: lit, ...(lit ? { cross: "campfire_fire" } : {}) };
  }
  if (name === "lectern") {
    return {
      boxes: [
        { box: [0, 0, 0, 16, 2, 16], texture: "oak_planks" },
        { box: [4, 2, 4, 12, 13, 12], texture: "lectern_sides" },
        { box: [0, 13, 2, 16, 16, 15], texture: "lectern_top" },
      ],
    };
  }
  if (name in POTS) return { ...boxes("flower_pot", [5, 0, 5, 11, 6, 11]), ...(POTS[name] ? { cross: POTS[name], rise: 4, ...(name === "potted_fern" ? { tint: PLANT } : {}) } : {}) };
  if (name === "bamboo") return { ...boxes("bamboo_stalk", [7, 0, 7, 9, 16, 9]), ...(p.leaves === "large" ? { cross: "bamboo_large_leaves" } : {}) };
  if (name === "tall_grass" || name === "large_fern") return { cross: `${name}_${p.half === "upper" ? "top" : "bottom"}`, tint: PLANT };
  throw new Error(`No shape for ${name}`);
}

const palette = [];
const slot = new Map();
for (const [state, index] of Object.entries(blocks.Palette)) {
  const [, name, list] = /^minecraft:(\w+)(?:\[(.*)\])?$/.exec(state);
  if (name === "air") slot.set(index, -1);
  else {
    const props = Object.fromEntries((list ?? "").split(",").filter(Boolean).map((pair) => pair.split("=")));
    slot.set(index, palette.length);
    const label = name.replace(/^waxed_/, "").replace(/_/g, " ");
    palette.push({ name: label[0].toUpperCase() + label.slice(1), ...shape(name, props) });
  }
}

// Palette indexes are varints, x fastest, then z, then y.
const runs = [];
for (let i = 0; i < cells.length; ) {
  let value = 0;
  for (let shift = 0; ; shift += 7) {
    const byte = cells[i++];
    value |= (byte & 127) << shift;
    if (!(byte & 128)) break;
  }
  const id = slot.get(value);
  if (runs.length && runs[runs.length - 2] === id) runs[runs.length - 1]++;
  else runs.push(id, 1);
}
const total = runs.reduce((sum, n, i) => sum + (i % 2 ? n : 0), 0);
if (total !== root.Width * root.Height * root.Length) throw new Error(`Expected every cell, got ${total}`);

const out = new URL("../app/minecraft/world/spawn-base.json", import.meta.url);
writeFileSync(out, JSON.stringify({ size: [root.Width, root.Height, root.Length], palette, runs }) + "\n");
console.log(`${palette.length} block states, ${total} cells`);
