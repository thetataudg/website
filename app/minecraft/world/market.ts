// The store's market square: five stalls under striped awnings, gabled houses
// around them, and everything that moves in between.
import * as THREE from "three";
import { block, type BlockDef, type BoxPart } from "./blocks";
import { skinBox } from "./character";
import { loadMaterials } from "./materials";
import { meshGrid } from "./mesher";
import { hash, key } from "./terrain";

/// Something lying on a counter: a picture, or a board with writing on it.
export type Ware = { n: number; image: string } | { n: number; text: string; color: string; board: string };
export interface Stall {
  id: string;
  name: string;
  wares: Ware[];
}
export interface Market {
  /// Walk up to a stall, or back to the middle of the square.
  visit(stall: string | null): void;
  /// Lift one thing off the counter.
  hold(n: number | null): void;
  /// Gears over the counter, and the thing comes back.
  sell(n: number, price: number): void;
  /// How much of the canvas is covered, in pixels, so the stall stays in view.
  setCover(right: number, bottom: number, top: number): void;
  setRunning(running: boolean): void;
  dispose(): void;
}

type Vec = [number, number, number];

// ---------------------------------------------------------------- boxes
const SIDES: { dir: Vec; shade: number; corners: Vec[]; u: 0 | 2; v: 1 | 2 }[] = [
  { dir: [1, 0, 0], shade: 0.72, corners: [[1, 0, 1], [1, 0, 0], [1, 1, 1], [1, 1, 0]], u: 2, v: 1 },
  { dir: [-1, 0, 0], shade: 0.72, corners: [[0, 0, 0], [0, 0, 1], [0, 1, 0], [0, 1, 1]], u: 2, v: 1 },
  { dir: [0, 1, 0], shade: 1, corners: [[0, 1, 1], [1, 1, 1], [0, 1, 0], [1, 1, 0]], u: 0, v: 2 },
  { dir: [0, -1, 0], shade: 0.55, corners: [[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1]], u: 0, v: 2 },
  { dir: [0, 0, 1], shade: 0.9, corners: [[0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], u: 0, v: 1 },
  { dir: [0, 0, -1], shade: 0.9, corners: [[1, 0, 0], [0, 0, 0], [1, 1, 0], [0, 1, 0]], u: 0, v: 1 },
];

/// Boxes of any size, one mesh per texture. Textures repeat every block.
class Kit {
  private parts = new Map<string, { position: number[]; uv: number[]; tint: number[]; light: number[]; index: number[] }>();

  box(texture: string, center: Vec, size: Vec, sky = 1) {
    let part = this.parts.get(texture);
    if (!part) this.parts.set(texture, (part = { position: [], uv: [], tint: [], light: [], index: [] }));
    for (const side of SIDES) {
      const start = part.position.length / 3;
      for (const corner of side.corners) {
        const at = corner.map((c, i) => center[i] + (c - 0.5) * size[i]);
        part.position.push(...at);
        part.uv.push((corner[side.u] - 0.5) * size[side.u] + 0.5, (corner[side.v] - 0.5) * size[side.v] + 0.5);
        part.tint.push(1, 1, 1);
        part.light.push(side.shade, sky, 0);
      }
      part.index.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
    }
    return this;
  }

  addTo(group: THREE.Object3D, materials: Map<string, THREE.Material>) {
    for (const [texture, part] of this.parts) {
      const geometry = new THREE.BufferGeometry();
      for (const name of ["position", "tint", "light"] as const) {
        geometry.setAttribute(name, new THREE.Float32BufferAttribute(part[name], 3));
      }
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(part.uv, 2));
      geometry.setIndex(part.index);
      group.add(new THREE.Mesh(geometry, materials.get(texture)));
    }
  }
}

// ---------------------------------------------------------------- the square
const cube = (texture: string, extra: Partial<BlockDef> = {}): BlockDef => ({
  label: texture, top: texture, side: texture, bottom: texture, ...extra,
});
const LANTERN: BoxPart[] = [
  { box: [5, 1, 5, 11, 8, 11], texture: "lantern", uv: { side: [0, 2, 6, 9], end: [0, 9, 6, 15] } },
  { box: [6, 8, 6, 10, 10, 10], texture: "lantern", uv: { side: [1, 0, 5, 2], end: [1, 10, 5, 14] } },
];
const DEFS: Record<string, BlockDef> = {
  lantern: cube("lantern", { clear: true, glow: true, boxes: LANTERN }),
  window: cube("glass", { clear: true }),
  lamp: cube("shroomlight", { glow: true }),
  water: { ...block("water") },
  barrel: cube("barrel_side", { top: "barrel_top" }),
  hay: cube("hay_block_side", { top: "hay_block_top", bottom: "hay_block_top" }),
  pumpkin: cube("pumpkin_side", { top: "pumpkin_top", bottom: "pumpkin_top" }),
  melon: cube("melon_side", { top: "melon_top", bottom: "melon_top" }),
  cherry_leaves: cube("cherry_leaves", { clear: true }),
  log: cube("stripped_dark_oak_log"),
};
type Facing = "south" | "east" | "west";
/// A box drawn for a wall that faces south, turned to face another way.
const turned = ([x0, y0, z0, x1, y1, z1]: number[], facing: Facing) =>
  facing === "south" ? [x0, y0, z0, x1, y1, z1]
  : facing === "east" ? [z0, y0, 16 - x1, z1, y1, 16 - x0]
  : [16 - z1, y0, x0, 16 - z0, y1, x1];
for (const facing of ["south", "east", "west"] as const) {
  const part = (box: number[], texture: string): BoxPart => ({ box: turned(box, facing), texture });
  for (const wood of ["spruce", "jungle", "mangrove"]) {
    DEFS[`shutters-${wood}-${facing}`] = cube("spruce_trapdoor", {
      clear: true,
      boxes: [part([-7, 0, 0, 0, 16, 2], `${wood}_trapdoor`), part([16, 0, 0, 23, 16, 2], `${wood}_trapdoor`)],
    });
  }
  for (const flower of ["poppy", "dandelion", "lily_of_the_valley"]) {
    DEFS[`box-${flower}-${facing}`] = cube("dark_oak_planks", {
      clear: true, cross: flower, rise: -3, boxes: [part([0, -8, 0, 16, -2, 7], "dark_oak_planks")],
    });
  }
  DEFS[`door-${facing}-0`] = cube("jungle_door_bottom", { clear: true, boxes: [part([0, 0, 0, 16, 16, 3], "jungle_door_bottom")] });
  DEFS[`door-${facing}-1`] = cube("jungle_door_top", { clear: true, boxes: [part([0, 0, 0, 16, 16, 3], "jungle_door_top")] });
}
const lookup = (id: string): BlockDef => (DEFS[id] ??= cube(id));

type Grid = Map<string, string>;
const CHIMNEYS: Vec[] = [];

/// A narrow town house with a stepped gable. `at` is its front left corner.
function house(grid: Grid, at: [number, number], facing: Facing, width: number, height: number, wall: string, trim: string, seed: number, lit: boolean) {
  const depth = 5;
  const spot = (along: number, y: number, back: number) => {
    const [x, z] =
      facing === "south" ? [at[0] + along, at[1] - back]
      : facing === "east" ? [at[0] - back, at[1] - along]
      : [at[0] + back, at[1] + along];
    return key(x, y, z);
  };
  const set = (along: number, y: number, back: number, id: string) => grid.set(spot(along, y, back), id);
  const middle = (width - 1) / 2;
  const wood = ["spruce", "jungle", "mangrove"][seed % 3];
  const flower = ["poppy", "dandelion", "lily_of_the_valley"][(seed + 1) % 3];

  for (let y = 0; y < height; y++)
    for (let a = 0; a < width; a++)
      for (let b = 0; b < depth; b++) {
        if (a && a < width - 1 && b && b < depth - 1 && y < height - 1) continue;
        set(a, y, b, y === 0 ? "stone_bricks" : b === 0 && y % 4 === 0 ? trim : wall);
      }
  for (let step = 0; step <= Math.floor(middle) + 1; step++) {
    for (let a = step; a < width - step; a++) for (let b = 1; b < depth; b++) set(a, height + step, b, "deepslate_tiles");
    for (let a = Math.max(0, step - 1); a < width - Math.max(0, step - 1); a++) {
      const edge = a === Math.max(0, step - 1) || a === width - 1 - Math.max(0, step - 1);
      set(a, height + step, 0, edge ? trim : wall);
    }
  }
  const window = (a: number, y: number, extras: boolean) => {
    set(a, y, 0, "window");
    set(a, y, 1, lit && hash(seed * 31 + a, y) > 0.4 ? "lamp" : "blackstone");
    if (!extras) return;
    set(a, y, -1, `shutters-${wood}-${facing}`);
    set(a, y - 1, -1, `box-${flower}-${facing}`);
  };
  for (let y = 2; y < height; y += 4) {
    for (let a = 1; a < width - 1; a += 3) {
      if (y === 2 && a === 1) continue;
      window(a, y, y > 2);
      if (y > 2) set(a, y + 1, 0, "window");
      if (y > 2) set(a, y + 1, 1, "blackstone");
    }
  }
  window(Math.round(middle), height + 1, false);
  for (const y of [1, 2]) {
    set(1, y, 0, "blackstone");
    set(1, y, -1, `door-${facing}-${y - 1}`);
  }
  for (const y of [height + 1, height + 2, height + 3]) set(width - 2, y, 3, "bricks");
  const [x, y, z] = spot(width - 2, height + 4, 3).split(",").map(Number);
  CHIMNEYS.push([x + 0.5, y, z + 0.5]);
}

const FOUNTAIN: Vec = [0, 0, 5];
const TOWER: [number, number] = [-9, -23];
const BELFRY = 19;

function buildSquare(evening: boolean): Grid {
  const grid: Grid = new Map();
  CHIMNEYS.length = 0;
  for (let x = -62; x <= 62; x++)
    for (let z = -30; z <= 38; z++) {
      const far = Math.hypot(x - FOUNTAIN[0], z - FOUNTAIN[2]);
      const ring = Math.round(far) % 5 === 0;
      const pick = hash(x * 7 + 3, z * 5 + 1);
      grid.set(key(x, -1, z), ring ? "stone_bricks" : pick > 0.9 ? "mossy_cobblestone" : pick > 0.72 ? "stone" : "cobblestone");
    }

  // The row behind the stalls, and the two sides of the square.
  let x = -58;
  const row: [number, number, string, string][] = [
    [7, 10, "orange_terracotta", "calcite"], [6, 8, "white_terracotta", "stripped_dark_oak_log"], [7, 12, "light_blue_terracotta", "calcite"],
    [6, 9, "red_terracotta", "calcite"], [7, 11, "white_terracotta", "dark_oak_planks"],
    [7, 9, "yellow_terracotta", "calcite"], [6, 11, "bricks", "calcite"], [7, 8, "white_terracotta", "dark_oak_planks"],
    [7, 11, "red_terracotta", "calcite"], [6, 9, "light_blue_terracotta", "calcite"], [7, 12, "orange_terracotta", "calcite"],
    [7, 9, "white_terracotta", "stripped_dark_oak_log"],
    [6, 11, "bricks", "calcite"], [7, 8, "light_blue_terracotta", "calcite"], [7, 10, "yellow_terracotta", "calcite"],
    [6, 12, "red_terracotta", "calcite"], [7, 9, "white_terracotta", "dark_oak_planks"], [5, 11, "orange_terracotta", "calcite"],
  ];
  row.forEach(([width, height, wall, trim], i) => {
    house(grid, [x, -13], "south", width, height, wall, trim, i, evening);
    x += width;
  });
  house(grid, [-22, 6], "east", 7, 10, "light_blue_terracotta", "calcite", 11, evening);
  house(grid, [-22, -1], "east", 7, 8, "red_terracotta", "calcite", 12, evening);
  house(grid, [-22, 13], "east", 7, 9, "white_terracotta", "dark_oak_planks", 13, evening);
  // The side streets go on past both corners
  house(grid, [-22, -8], "east", 5, 11, "yellow_terracotta", "calcite", 17, evening);
  house(grid, [22, -12], "west", 5, 10, "white_terracotta", "stripped_dark_oak_log", 18, evening);
  for (const [i, z] of [20, 27, 34].entries()) {
    house(grid, [-22, z], "east", 7, [11, 8, 10][i], ["bricks", "orange_terracotta", "yellow_terracotta"][i], "calcite", 19 + i, evening);
    house(grid, [22, z - 6], "west", 7, [10, 12, 9][i], ["light_blue_terracotta", "red_terracotta", "bricks"][i], "calcite", 22 + i, evening);
  }
  house(grid, [22, 0], "west", 7, 9, "bricks", "calcite", 14, evening);
  house(grid, [22, -7], "west", 7, 11, "yellow_terracotta", "calcite", 15, evening);
  house(grid, [22, 7], "west", 7, 8, "orange_terracotta", "calcite", 16, evening);

  // The bell tower behind them
  const [tx, tz] = TOWER;
  for (let y = 0; y < 27; y++)
    for (let a = 0; a < 7; a++)
      for (let b = 0; b < 7; b++) {
        const wall = a === 0 || a === 6 || b === 0 || b === 6;
        const corner = (a === 0 || a === 6) && (b === 0 || b === 6);
        const open = y >= BELFRY && y < BELFRY + 4;
        if (open ? corner : wall) grid.set(key(tx + a, y, tz + b), corner ? "stone_bricks" : y % 6 === 5 ? "calcite" : "bricks");
        else if (y === BELFRY - 1) grid.set(key(tx + a, y, tz + b), "stone_bricks");
        if (y >= 23 && a >= y - 24 && a <= 30 - y && b >= y - 24 && b <= 30 - y) grid.set(key(tx + a, y, tz + b), "exposed_cut_copper");
      }
  for (let y = 27; y < 32; y++) for (let a = y - 24; a <= 30 - y; a++) for (let b = y - 24; b <= 30 - y; b++) grid.set(key(tx + a, y, tz + b), "exposed_cut_copper");

  // The fountain
  for (let a = -4; a <= 4; a++)
    for (let b = -4; b <= 4; b++) {
      const far = Math.hypot(a, b);
      const at = key(FOUNTAIN[0] + a, 0, FOUNTAIN[2] + b);
      if (far < 3.9 && far >= 2.8) grid.set(at, "stone_bricks");
      else if (far < 2.8) grid.set(at, a || b ? "water" : "calcite");
    }
  for (const y of [1]) grid.set(key(FOUNTAIN[0], y, FOUNTAIN[2]), "calcite");

  // Cherry trees in the near corners, in planters
  for (const [cx, cz] of [[-19, 12], [19, 12]]) {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) grid.set(key(cx + a, 0, cz + b), a || b ? "stone_bricks" : "cherry_log");
    for (let y = 1; y < 6; y++) grid.set(key(cx, y, cz), "cherry_log");
    for (let a = -4; a <= 4; a++)
      for (let b = -4; b <= 4; b++)
        for (let y = 5; y < 9; y++) {
          const far = Math.hypot(a, b, (y - 6) * 1.5);
          if (far < 3.6 + hash(a * 3 + cx, b * 7 + y) && !grid.has(key(cx + a, y, cz + b))) grid.set(key(cx + a, y, cz + b), "cherry_leaves");
        }
  }
  // Street lamps
  for (const [lx, lz] of [[-13, 15], [13, 15], [-17, -9], [17, -9]]) {
    for (let y = 0; y < 4; y++) grid.set(key(lx, y, lz), "log");
    grid.set(key(lx, 4, lz), "lantern");
  }
  return grid;
}

// ---------------------------------------------------------------- villagers
const KEEPERS = ["toolsmith", "armorer", "cartographer", "cleric", "librarian"];
const SHOPPERS = ["farmer", "shepherd", "butcher", "fletcher", "fisherman", "farmer", "librarian"];

function createVillager(material: THREE.Material) {
  const group = new THREE.Group();
  const model = new THREE.Group();
  model.scale.setScalar(0.94 / 16);
  group.add(model);
  const part = (size: Vec, uv: [number, number], at: Vec, grow = 0, mirror = false) => {
    const geometry = skinBox(size, uv[0], uv[1], 64, grow, mirror);
    const light: number[] = [];
    for (const shade of [0.75, 0.75, 1, 0.55, 0.92, 0.92]) for (let i = 0; i < 4; i++) light.push(shade, 1, 0);
    geometry.setAttribute("light", new THREE.Float32BufferAttribute(light, 3));
    geometry.setAttribute("tint", new THREE.Float32BufferAttribute(new Array(72).fill(1), 3));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...at);
    return mesh;
  };
  const joint = (at: Vec, ...meshes: THREE.Object3D[]) => {
    const limb = new THREE.Group();
    limb.position.set(...at);
    limb.add(...meshes);
    model.add(limb);
    return limb;
  };
  const brim = part([16, 16, 1], [30, 47], [0, 5.5, 0]);
  brim.rotation.x = -Math.PI / 2;
  const head = joint([0, 24, 0], part([8, 10, 8], [0, 0], [0, 5, 0]), part([8, 10, 8], [32, 0], [0, 5, 0], 1), part([2, 4, 2], [24, 0], [0, 1, 5]), brim);
  joint([0, 0, 0], part([8, 12, 6], [16, 20], [0, 18, 0]), part([8, 20, 6], [0, 38], [0, 14, 0], 1));
  const arms = joint([0, 21, 1], part([4, 8, 4], [44, 22], [-6, -2, 0]), part([4, 8, 4], [44, 22], [6, -2, 0], 0, true), part([8, 4, 4], [40, 38], [0, -4, 0]));
  arms.rotation.x = -0.75;
  const legs = [-2, 2].map((x) => joint([x, 12, 0], part([4, 12, 4], [0, 22], [0, -6, 0], 0, x > 0)));
  return {
    group,
    head,
    pose(stride: number, nod: number, hop: number) {
      legs[0].rotation.x = Math.sin(stride) * 0.6;
      legs[1].rotation.x = -Math.sin(stride) * 0.6;
      head.rotation.x = nod;
      arms.rotation.x = -0.75 - hop * 0.9;
      model.position.y = Math.abs(Math.sin(stride)) * 0.05 + hop * 0.5;
    },
  };
}

// ---------------------------------------------------------------- pictures
/// A flat picture with the thickness of a pixel, the way dropped items look.
async function extrude(url: string): Promise<THREE.BufferGeometry> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const size = image.width;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, size, size);
  const filled = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && data[(y * size + x) * 4 + 3] > 127;
  const position: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const color = new THREE.Color();
  const t = 0.032;
  const quad = (corners: Vec[], x: number, y: number, shade: number) => {
    const start = position.length / 3;
    const at = (y * size + x) * 4;
    color.setRGB(data[at] / 255, data[at + 1] / 255, data[at + 2] / 255, THREE.SRGBColorSpace).multiplyScalar(shade);
    for (const corner of corners) {
      position.push(...corner);
      colors.push(color.r, color.g, color.b);
    }
    index.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
  };
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (!filled(x, y)) continue;
      const [l, r, b, u] = [x / size - 0.5, (x + 1) / size - 0.5, 0.5 - (y + 1) / size, 0.5 - y / size];
      quad([[l, b, t], [r, b, t], [l, u, t], [r, u, t]], x, y, 1);
      quad([[r, b, -t], [l, b, -t], [r, u, -t], [l, u, -t]], x, y, 0.9);
      if (!filled(x - 1, y)) quad([[l, b, -t], [l, b, t], [l, u, -t], [l, u, t]], x, y, 0.65);
      if (!filled(x + 1, y)) quad([[r, b, t], [r, b, -t], [r, u, t], [r, u, -t]], x, y, 0.65);
      if (!filled(x, y - 1)) quad([[l, u, t], [r, u, t], [l, u, -t], [r, u, -t]], x, y, 0.8);
      if (!filled(x, y + 1)) quad([[l, b, -t], [r, b, -t], [l, b, t], [r, b, t]], x, y, 0.5);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  return geometry;
}

/// Writing on a painted board.
function signTexture(text: string, font: string, ink: string, board: string) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  context.font = `64px ${font}`;
  canvas.width = Math.ceil(context.measureText(text).width) + 48;
  canvas.height = 88;
  context.fillStyle = board;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "rgb(255 255 255 / 0.22)";
  context.fillRect(0, 0, canvas.width, 6);
  context.fillStyle = "rgb(0 0 0 / 0.35)";
  context.fillRect(0, canvas.height - 8, canvas.width, 8);
  context.font = `64px ${font}`;
  context.textBaseline = "middle";
  context.fillStyle = ink;
  context.fillText(text, 24, canvas.height / 2 + 1);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, ratio: canvas.width / canvas.height };
}

// ---------------------------------------------------------------- the market
const AWNINGS: [string, string][] = [
  ["green_wool", "white_wool"], ["blue_wool", "white_wool"], ["red_wool", "yellow_wool"],
  ["orange_wool", "white_wool"], ["purple_wool", "white_wool"],
];
/// Where the stalls stand: an arc around the fountain.
const ANGLES = [-66, -33, 0, 33, 66].map((degrees) => (degrees * Math.PI) / 180);
const ARC = { x: 14.5, z: 11.5 };

const DAY = new THREE.Color(1, 0.98, 0.94);
const DUSK = new THREE.Color(0.34, 0.33, 0.55);
const DAY_SKY = new THREE.Color(0x8ec5f5);
const DUSK_SKY = new THREE.Color(0x2b2c5a);
const FLAGS = ["#a3262a", "#f4bf2a", "#e9ecec", "#35399d", "#546d1b"];
const COUNTS = { clouds: 26, puffs: 40, petals: 90, drops: 60, coins: 14 };
const CLICK_SLOP = 8;
const SALE = 1.5;

interface Pose { x: number; y: number; z: number; tx: number; ty: number; tz: number }

export function createMarket(
  canvas: HTMLCanvasElement,
  options: {
    still: boolean;
    evening: boolean;
    stalls: Stall[];
    font: string;
    picture(name: string): string;
    onReady(): void;
    onPick(stall: string, n: number | null): void;
    onHover(stall: string | null): void;
  }
): Market {
  const { still } = options;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.3, 420);
  const sky = { value: (options.evening ? DUSK : DAY).clone() };
  const air = (options.evening ? DUSK_SKY : DAY_SKY).clone();
  scene.background = air;

  const grid = buildSquare(options.evening);
  const textures = new Set<string>([
    "oak_planks", "spruce_planks", "dark_oak_planks", "stripped_dark_oak_log", "gold_block", "iron_chain", "white_wool", "red_wool", "yellow_wool",
    ...AWNINGS.flat(), ...KEEPERS.map((job) => `villager_${job}`), ...SHOPPERS.map((job) => `villager_${job}`),
  ]);
  for (const id of [...grid.values(), "hay", "pumpkin", "melon", "barrel", "lantern"]) {
    const def = lookup(id);
    for (const part of def.boxes ?? []) textures.add(part.texture);
    if (def.cross) textures.add(def.cross);
    if (!def.boxes) [def.top, def.side, def.bottom].forEach((name) => textures.add(name));
  }
  const { materials, loaded, dispose: disposeMaterials } = loadMaterials(textures, { sky, haze: { value: air }, reach: { value: 230 } });

  // Everything made here, for letting go of at the end
  const owned: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(thing: T) => (owned.push(thing), thing);
  const itemMaterial = keep(new THREE.MeshBasicMaterial({ vertexColors: true, color: options.evening ? 0xb9b4d6 : 0xffffff }));
  const unitBox = keep(new THREE.BoxGeometry(1, 1, 1));
  const swarm = (count: number, material: THREE.Material, geometry: THREE.BufferGeometry = unitBox) => {
    const mesh = new THREE.InstancedMesh(geometry, keep(material), count);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };
  const clouds = swarm(COUNTS.clouds, new THREE.MeshBasicMaterial({ color: options.evening ? 0x55538a : 0xffffff, transparent: true, opacity: 0.85 }));
  const smoke = swarm(COUNTS.puffs, new THREE.MeshBasicMaterial({ color: options.evening ? 0x6d6b8c : 0xd9d9d9, transparent: true, opacity: 0.7 }));
  const petals = swarm(COUNTS.petals, new THREE.MeshBasicMaterial({ color: options.evening ? 0xb07fa8 : 0xf6b6d2 }));
  const drops = swarm(COUNTS.drops, new THREE.MeshBasicMaterial({ color: options.evening ? 0x6f8fd0 : 0xbfe3ff }));

  // Bunting between the houses
  const flagShape = keep(new THREE.BufferGeometry());
  flagShape.setAttribute("position", new THREE.Float32BufferAttribute([-0.34, 0, 0, 0.34, 0, 0, 0, -0.8, 0], 3));
  const strings: { from: THREE.Vector3; to: THREE.Vector3; count: number; first: number }[] = [];
  let flagCount = 0;
  for (const [from, to] of [
    [[-21, 9.5, -5], [0, 8.6, -12]], [[0, 8.6, -12], [21, 9.5, -5]],
    [[-21, 8.5, 5], [-3, 9.4, -12]], [[21, 8.5, 5], [3, 9.4, -12]],
  ] as [Vec, Vec][]) {
    const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
    const count = Math.floor(a.distanceTo(b) / 1.1);
    strings.push({ from: a, to: b, count, first: flagCount });
    flagCount += count;
  }
  const flags = swarm(flagCount, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, color: options.evening ? 0x9a97c4 : 0xffffff }), flagShape);
  const along = (string: (typeof strings)[number], t: number, out: THREE.Vector3) => {
    out.lerpVectors(string.from, string.to, t);
    out.y -= Math.sin(t * Math.PI) * 1.7;
    return out;
  };
  const spot = new THREE.Vector3();
  for (const string of strings) {
    for (let i = 0; i < string.count; i++) flags.setColorAt(string.first + i, new THREE.Color(FLAGS[i % FLAGS.length]));
    const points = Array.from({ length: 25 }, (_, i) => along(string, i / 24, new THREE.Vector3()));
    scene.add(new THREE.Line(keep(new THREE.BufferGeometry().setFromPoints(points)), keep(new THREE.LineBasicMaterial({ color: 0x2b2117 }))));
  }

  interface Shown { n: number; stall: number; object: THREE.Object3D; base: THREE.Vector3; flat: boolean; lift: number; phase: number }
  const shown: Shown[] = [];
  const spots: { group: THREE.Group; keeper: ReturnType<typeof createVillager>; flaps: THREE.Object3D[]; sways: THREE.Object3D[]; zone: THREE.Mesh }[] = [];
  const shoppers: { villager: ReturnType<typeof createVillager>; angle: number; goal: number; far: number; speed: number; wait: number; stride: number }[] = [];
  const birds: { group: THREE.Group; wings: THREE.Object3D[] }[] = [];
  const bell = new THREE.Group();
  const balloon = new THREE.Group();
  let bigGear: THREE.Mesh | null = null;
  let coins: THREE.InstancedMesh | null = null;
  const hidden = keep(new THREE.MeshBasicMaterial({ visible: false }));

  const small = (id: string, group: THREE.Object3D, at: Vec, scale = 1) => {
    const holder = new THREE.Group();
    for (const [texture, geometry] of meshGrid(new Map([["0,0,0", id]]), lookup)) {
      const mesh = new THREE.Mesh(geometry, materials.get(texture));
      mesh.position.set(-0.5, 0, -0.5);
      holder.add(mesh);
    }
    holder.position.set(...at);
    holder.scale.setScalar(scale);
    group.add(holder);
    return holder;
  };

  function board(text: string, ink: string, paint: string, height: number, most: number) {
    const { texture, ratio } = signTexture(text, options.font, ink, paint);
    const group = new THREE.Group();
    const width = Math.min(most, height * ratio);
    const tall = width / ratio;
    const material = keep(new THREE.MeshBasicMaterial({ map: keep(texture), color: options.evening ? 0xcfcae6 : 0xffffff }));
    const face = new THREE.Mesh(keep(new THREE.PlaneGeometry(width, tall)), material);
    face.position.z = 0.061;
    const back = face.clone();
    back.rotation.y = Math.PI;
    back.position.z = -0.061;
    group.add(face, back);
    new Kit().box("dark_oak_planks", [0, 0, 0], [width + 0.12, tall + 0.12, 0.12]).addTo(group, materials);
    return { group, width, tall };
  }

  function buildStall(stall: Stall, i: number, pictures: Map<string, THREE.BufferGeometry>) {
    const group = new THREE.Group();
    group.position.set(Math.sin(ANGLES[i]) * ARC.x, 0, FOUNTAIN[2] - Math.cos(ANGLES[i]) * ARC.z);
    group.rotation.y = -ANGLES[i] * 0.85;
    scene.add(group);
    const [stripe, other] = AWNINGS[i];
    const still = new Kit();
    for (const x of [-3, 3]) {
      still.box("stripped_dark_oak_log", [x, 1.75, 1.9], [0.24, 3.5, 0.24]);
      still.box("stripped_dark_oak_log", [x, 2.3, -1.6], [0.24, 4.6, 0.24]);
      still.box("spruce_planks", [x, 0.55, 0.4], [0.12, 1.1, 2.6], 0.85);
    }
    still.box("spruce_planks", [0, 1.02, 1.2], [6.3, 0.14, 1.5]);
    still.box("spruce_planks", [0, 1.42, 0.35], [5.8, 0.12, 0.7], 0.9);
    still.box("dark_oak_planks", [0, 1.2, 0.35], [5.6, 0.36, 0.5], 0.8);
    still.box("dark_oak_planks", [0, 0.5, 1.5], [5.8, 0.95, 0.5], 0.9);
    still.box("dark_oak_planks", [0, 2.2, -1.7], [5.9, 4.2, 0.1], 0.62);
    // Cloth over the front of the counter
    for (let c = 0; c < 12; c++) still.box(c % 2 ? other : stripe, [-2.86 + c * 0.52, 0.74, 1.97], [0.52, c % 2 ? 0.5 : 0.62, 0.05]);
    still.addTo(group, materials);

    // The awning: sloping stripes, and a fringe that moves in the wind
    const awning = new THREE.Group();
    awning.position.set(0, 4.75, -1.9);
    awning.rotation.x = 0.27;
    const cloth = new Kit();
    const flaps: THREE.Object3D[] = [];
    const length = 4.75;
    for (let c = 0; c < 14; c++) {
      const x = -3.38 + c * 0.52;
      const texture = c % 2 ? other : stripe;
      cloth.box(texture, [x, 0, length / 2], [0.52, 0.07, length]);
      const flap = new THREE.Group();
      flap.position.set(x, 0, length);
      new Kit().box(texture, [0, -0.24, 0], [0.52, 0.48, 0.05]).box(texture, [0, -0.53, 0], [0.34, 0.1, 0.05]).addTo(flap, materials);
      awning.add(flap);
      flaps.push(flap);
    }
    cloth.addTo(awning, materials);
    group.add(awning);

    // The sign on top, and lanterns on chains
    const sways: THREE.Object3D[] = [];
    const sign = board(stall.name, "#fff3d6", "#6b1720", 1.15, 5);
    sign.group.position.set(0, 5.35, 0.1);
    group.add(sign.group);
    new Kit().box("stripped_dark_oak_log", [-sign.width * 0.35, 4.6, 0], [0.14, 1, 0.14]).box("stripped_dark_oak_log", [sign.width * 0.35, 4.6, 0], [0.14, 1, 0.14]).addTo(group, materials);
    for (const x of [-2.55, 2.55]) {
      const hook = new THREE.Group();
      hook.position.set(x, 3.55, 1.5);
      new Kit().box("stripped_dark_oak_log", [0, -0.15, 0], [0.05, 0.4, 0.05]).addTo(hook, materials);
      small("lantern", hook, [0, -0.92, 0], 1);
      group.add(hook);
      sways.push(hook);
    }

    // Crates and barrels next to it
    const goods = [["hay", "pumpkin"], ["barrel", "barrel"], ["barrel", "hay"], ["melon", "barrel"], ["pumpkin", "melon"]][i];
    small(goods[0], group, [-3.95, 0, 0.9], 0.95).rotation.y = 0.2;
    small(goods[1], group, [-3.9, 0, -0.4], 0.95).rotation.y = -0.15;
    if (i % 2) small(goods[0], group, [-3.92, 0.95, 0.2], 0.8).rotation.y = 0.5;

    const keeper = createVillager(materials.get(`villager_${KEEPERS[i]}`)!);
    keeper.group.position.set(0, 0.35, -0.75);
    group.add(keeper.group);

    // What's for sale: a front row on the counter, a second one on the step
    const front = Math.ceil(stall.wares.length / 2);
    stall.wares.forEach((ware, w) => {
      const near = w < front;
      const inRow = near ? front : stall.wares.length - front;
      const x = ((near ? w : w - front) - (inRow - 1) / 2) * Math.min(1.25, 5.2 / inRow);
      const holder = new THREE.Group();
      let flat = false;
      if ("image" in ware) {
        const mesh = new THREE.Mesh(pictures.get(ware.image), itemMaterial);
        mesh.scale.setScalar(near ? 0.78 : 0.72);
        holder.add(mesh);
      } else {
        flat = true;
        holder.add(board(ware.text, ware.color, ware.board, 0.44, inRow > 3 ? 1.2 : 1.6).group);
      }
      const base = new THREE.Vector3(x, near ? 1.62 : 2.08, near ? 1.35 : 0.35);
      if (flat && !near) base.y = 2.3;
      holder.position.copy(base);
      const zone = new THREE.Mesh(unitBox, hidden);
      zone.scale.set(0.95, 0.9, 0.6);
      zone.userData = { stall: i, n: ware.n };
      holder.add(zone);
      group.add(holder);
      shown.push({ n: ware.n, stall: i, object: holder, base, flat, lift: 0, phase: w * 0.9 + i });
    });

    const zone = new THREE.Mesh(unitBox, hidden);
    zone.scale.set(7.4, 6, 3.6);
    zone.position.set(0, 3, -0.1);
    zone.userData = { stall: i };
    group.add(zone);
    spots.push({ group, keeper, flaps, sways, zone });
  }

  function build(pictures: Map<string, THREE.BufferGeometry>) {
    for (const [texture, geometry] of meshGrid(grid, lookup)) scene.add(new THREE.Mesh(geometry, materials.get(texture)));
    options.stalls.forEach((stall, i) => buildStall(stall, i, pictures));

    bigGear = new THREE.Mesh(pictures.get("gear"), itemMaterial);
    bigGear.scale.set(2.5, 2.5, 6);
    bigGear.position.set(0.5, 3.35, FOUNTAIN[2] + 0.5);
    scene.add(bigGear);
    coins = new THREE.InstancedMesh(pictures.get("gear")!, itemMaterial, COUNTS.coins);
    coins.frustumCulled = false;
    coins.visible = false;
    scene.add(coins);

    SHOPPERS.forEach((job, i) => {
      const villager = createVillager(materials.get(`villager_${job}`)!);
      scene.add(villager.group);
      const angle = (i / SHOPPERS.length) * Math.PI * 2;
      shoppers.push({ villager, angle, goal: angle + (i % 2 ? 1 : -1), far: 5.6 + (i % 3) * 1.05, speed: 0.15 + hash(i, 9) * 0.08, wait: hash(i, 4) * 3, stride: 0 });
    });

    // The bell
    bell.position.set(TOWER[0] + 3.5, BELFRY + 3.6, TOWER[1] + 3.5);
    new Kit().box("gold_block", [0, -1.5, 0], [1.7, 1.5, 1.7]).box("gold_block", [0, -2.4, 0], [2.3, 0.4, 2.3]).box("stripped_dark_oak_log", [0, -0.4, 0], [0.3, 0.8, 0.3]).addTo(bell, materials);
    scene.add(bell);
    for (const side of [0, 1]) {
      const clock = new THREE.Mesh(pictures.get("item_clock_00"), itemMaterial);
      clock.scale.set(4.6, 4.6, 4);
      clock.position.set(TOWER[0] + (side ? 7.1 : 3.5), 15.5, TOWER[1] + (side ? 3.5 : 7.1));
      clock.rotation.y = side ? Math.PI / 2 : 0;
      scene.add(clock);
    }

    // A balloon over the roofs
    const shell: Grid = new Map();
    for (let x = -5; x <= 5; x++)
      for (let y = -5; y <= 6; y++)
        for (let z = -5; z <= 5; z++) {
          const narrow = y < 0 ? 1 + -y * 0.13 : 1;
          const far = Math.hypot(x * narrow, y * 0.92, z * narrow);
          if (far < 5.3 && far > 4) shell.set(key(x, y, z), Math.round((Math.atan2(z, x) / Math.PI) * 6 + 12) % 2 ? "red_wool" : "yellow_wool");
        }
    for (const [texture, geometry] of meshGrid(shell, lookup)) balloon.add(new THREE.Mesh(geometry, materials.get(texture)));
    const basket = new Kit().box("barrel_side", [0.5, -9, 0.5], [2.2, 1.6, 2.2]);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) basket.box("stripped_dark_oak_log", [0.5 + x, -6.9, 0.5 + z], [0.1, 3.2, 0.1]);
    basket.addTo(balloon, materials);
    scene.add(balloon);

    for (let i = 0; i < 9; i++) {
      const group = new THREE.Group();
      new Kit().box("white_wool", [0, 0, 0], [0.22, 0.2, 0.6]).box("yellow_wool", [0, 0.02, 0.36], [0.08, 0.08, 0.14]).addTo(group, materials);
      const wings = [-1, 1].map((side) => {
        const wing = new THREE.Group();
        new Kit().box("white_wool", [side * 0.34, 0, 0], [0.6, 0.05, 0.34]).addTo(wing, materials);
        group.add(wing);
        return wing;
      });
      scene.add(group);
      birds.push({ group, wings });
    }
  }

  // ---------------------------------------------------------------- camera
  let at = -1;
  let held: number | null = null;
  const cover = { right: 0, bottom: 0, top: 0, goalRight: 0, goalBottom: 0, goalTop: 0 };
  function poseFor(stall: number): Pose {
    const narrow = camera.aspect < 0.9;
    // Wide enough for all five, on any shape of window.
    const far = THREE.MathUtils.clamp(43 / camera.aspect, 21, 37);
    if (stall < 0) return { x: 0, y: narrow ? 13 : 7 + far * 0.12, z: far, tx: 0, ty: narrow ? 3 : 4.4, tz: -6 };
    const angle = -ANGLES[stall] * 0.85;
    const [x, z] = [Math.sin(ANGLES[stall]) * ARC.x, FOUNTAIN[2] - Math.cos(ANGLES[stall]) * ARC.z];
    // Far enough back for the whole stall to fit what's left of the screen.
    const seen = Math.max(0.45, (canvas.clientWidth - cover.goalRight) / Math.max(1, canvas.clientHeight - cover.goalBottom - cover.goalTop));
    const back = THREE.MathUtils.clamp(10.6 / Math.min(1.1, seen), 9.6, 16) * (canvas.clientHeight / Math.max(1, canvas.clientHeight - cover.goalBottom - cover.goalTop)) ** 0.7;
    return {
      x: x + Math.sin(angle) * back, y: 3.5 + back * 0.05, z: z + Math.cos(angle) * back,
      tx: x, ty: 2.75, tz: z,
    };
  }
  let pose = poseFor(-1);
  if (!still) pose = { ...pose, y: 17, z: 40, ty: 9 };
  let goal = poseFor(-1);
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = camera.aspect < 0.9 ? 52 : 42;
    goal = poseFor(at);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  // ---------------------------------------------------------------- pointer
  const raycaster = new THREE.Raycaster();
  function pick(event: PointerEvent): { stall: number; n: number | null } | null {
    const box = canvas.getBoundingClientRect();
    raycaster.setFromCamera(
      new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2), camera);
    if (at >= 0) {
      const ware = raycaster.intersectObjects(shown.filter((s) => s.stall === at).map((s) => s.object.children[1]), false)[0];
      if (ware) return { stall: at, n: ware.object.userData.n };
    }
    const hit = raycaster.intersectObjects(spots.map((s) => s.zone), false)[0];
    return hit ? { stall: hit.object.userData.stall, n: null } : null;
  }
  let press: { x: number; y: number } | null = null;
  let hovered = -1;
  const setHover = (stall: number) => {
    if (stall === hovered) return;
    hovered = stall;
    options.onHover(stall < 0 ? null : options.stalls[stall].id);
  };
  const move = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    const box = canvas.getBoundingClientRect();
    mouse.x = ((event.clientX - box.left) / box.width) * 2 - 1;
    mouse.y = ((event.clientY - box.top) / box.height) * 2 - 1;
    const hit = pick(event);
    setHover(hit ? hit.stall : -1);
    canvas.style.cursor = hit && (hit.n !== null || hit.stall !== at) ? "pointer" : "default";
  };
  const down = (event: PointerEvent) => {
    press = { x: event.clientX, y: event.clientY };
  };
  const up = (event: PointerEvent) => {
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) < CLICK_SLOP) {
      const hit = pick(event);
      if (hit && (hit.n !== null || hit.stall !== at)) options.onPick(options.stalls[hit.stall].id, hit.n);
    }
    press = null;
  };
  const leave = () => {
    press = null;
    mouse.x = mouse.y = 0;
    setHover(-1);
  };
  const listeners = { pointermove: move, pointerdown: down, pointerup: up, pointercancel: leave, pointerleave: leave };
  for (const [name, listener] of Object.entries(listeners)) canvas.addEventListener(name, listener as EventListener);

  // ---------------------------------------------------------------- motion
  const scratch = new THREE.Object3D();
  const write = (mesh: THREE.InstancedMesh, i: number) => {
    scratch.updateMatrix();
    mesh.setMatrixAt(i, scratch.matrix);
  };
  const look = new THREE.Vector3();
  const hand = new THREE.Vector3();
  let sale: { ware: Shown; coins: number; from: number } | null = null;
  let clock = 0;

  function weather(t: number) {
    for (let i = 0; i < COUNTS.clouds; i++) {
      scratch.position.set(((hash(i, 51) * 360 + t * 1.6) % 360) - 180, 52 + Math.floor(hash(i, 52) * 4) * 5, -40 - hash(i, 53) * 130);
      scratch.rotation.set(0, 0, 0);
      scratch.scale.set(14 + Math.floor(hash(i, 54) * 6) * 5, 3, 10 + Math.floor(hash(i, 55) * 4) * 5);
      write(clouds, i);
    }
    for (let i = 0; i < COUNTS.puffs; i++) {
      const [x, y, z] = CHIMNEYS[5 + (i % 4) * 2];
      const age = (t * 0.13 + i / COUNTS.puffs) % 1;
      scratch.position.set(x + Math.sin(i * 2.4 + age * 5) * 0.3 + age * 2.4, y + age * 7, z + Math.cos(i * 1.7) * 0.3);
      scratch.scale.setScalar((0.3 + hash(i, 56) * 0.4) * Math.min(1, age * 6) * (1 - age * 0.8));
      write(smoke, i);
    }
    for (let i = 0; i < COUNTS.petals; i++) {
      const fall = (t * (0.07 + hash(i, 61) * 0.05) + hash(i, 62)) % 1;
      const side = i % 2 ? 1 : -1;
      scratch.position.set(side * 19 + (hash(i, 63) - 0.5) * 9 - side * fall * 9 * hash(i, 64) + Math.sin(t + i) * 0.5, 7.5 * (1 - fall), 12 + (hash(i, 65) - 0.5) * 9);
      scratch.rotation.set(t * 1.3 + i, t + i * 2, 0);
      scratch.scale.set(0.14, 0.03, 0.14);
      write(petals, i);
    }
    scratch.rotation.set(0, 0, 0);
    for (let i = 0; i < COUNTS.drops; i++) {
      const age = (t * 0.75 + hash(i, 71)) % 1;
      const turn = (Math.floor(i % 8) / 8) * Math.PI * 2 + 0.2;
      scratch.position.set(0.5 + Math.cos(turn) * age * 2.3, 2 + age * 2.1 - age * age * 3.3, FOUNTAIN[2] + 0.5 + Math.sin(turn) * age * 2.3);
      scratch.scale.setScalar(0.12);
      write(drops, i);
    }
    for (const string of strings)
      for (let i = 0; i < string.count; i++) {
        along(string, (i + 0.5) / string.count, spot);
        scratch.position.copy(spot);
        scratch.rotation.set(Math.sin(t * 2.1 + i * 0.7) * 0.35, Math.atan2(string.from.z - string.to.z, string.to.x - string.from.x), 0, "YXZ");
        scratch.scale.setScalar(1);
        write(flags, string.first + i);
      }
    scratch.rotation.set(0, 0, 0, "XYZ");
    for (const mesh of [clouds, smoke, petals, drops, flags]) mesh.instanceMatrix.needsUpdate = true;
    const water = materials.get("water_still")?.uniforms.frame.value as THREE.Vector2 | undefined;
    if (water) water.x = Math.floor(t * 8) % 32;
  }

  function people(t: number, dt: number) {
    for (const [i, { villager, ...who }] of shoppers.entries()) {
      const state = shoppers[i];
      let gait = 0;
      if (!still) {
        if (state.wait > 0) {
          state.wait -= dt;
          if (state.wait <= 0) state.goal = state.angle + (hash(i, Math.floor(t)) - 0.5) * 3.4;
        } else {
          const left = state.goal - state.angle;
          const step = Math.sign(left) * Math.min(Math.abs(left), who.speed * dt);
          state.angle += step;
          gait = Math.sign(left);
          if (Math.abs(left) < 0.01) state.wait = 2 + hash(i, Math.floor(t) + 7) * 5;
        }
      }
      state.stride = gait ? state.stride + dt * 7 : 0;
      const [x, z] = [Math.sin(state.angle) * who.far * 1.25, FOUNTAIN[2] - Math.cos(state.angle) * who.far];
      villager.group.position.set(x + 0.5, 0, z + 0.5);
      // Nobody blocks the view of the counter.
      const size = at >= 0 && villager.group.position.distanceTo(camera.position) < 11 ? 0 : 1;
      villager.group.scale.setScalar(Math.max(0.001, villager.group.scale.x + (size - villager.group.scale.x) * (still ? 1 : 1 - Math.exp(-dt * 8))));
      // Walking they look where they go; standing, at the stalls.
      const facing = gait ? Math.PI / 2 - state.angle + (gait < 0 ? Math.PI : 0) : Math.PI - state.angle;
      const turn = Math.atan2(Math.sin(facing - villager.group.rotation.y), Math.cos(facing - villager.group.rotation.y));
      villager.group.rotation.y += turn * (still ? 1 : 1 - Math.exp(-dt * 6));
      villager.head.rotation.y = gait ? 0 : Math.sin(t * 0.8 + i) * 0.5;
      villager.pose(state.stride, gait ? 0 : Math.sin(t * 1.1 + i * 2) * 0.08, 0);
    }
    const sold = sale ? clock - sale.from : 0;
    for (const [i, { group, keeper, flaps, sways }] of spots.entries()) {
      // Shopkeepers watch whoever is at the counter.
      look.copy(camera.position);
      group.worldToLocal(look);
      const busy = sale?.ware.stall === i ? Math.max(0, Math.sin((sold / SALE) * Math.PI * 4)) * Math.max(0, 1 - sold / SALE) : 0;
      const near = at === i;
      const yaw = near ? THREE.MathUtils.clamp(Math.atan2(look.x, look.z) + mouse.sx * 0.5, -0.9, 0.9) : Math.sin(t * 0.5 + i * 1.9) * 0.6;
      keeper.head.rotation.y += (yaw - keeper.head.rotation.y) * (still ? 1 : 1 - Math.exp(-dt * 5));
      keeper.pose(0, near ? mouse.sy * 0.25 : Math.sin(t * 1.3 + i) * 0.05, busy);
      flaps.forEach((flap, f) => (flap.rotation.x = -0.27 + Math.sin(t * 2.3 + f * 0.55 + i) * 0.16 + Math.sin(t * 5.1 + f) * 0.04));
      sways.forEach((lantern, l) => lantern.rotation.set(Math.sin(t * 1.4 + l + i) * 0.07, 0, Math.sin(t * 1.1 + l * 2 + i) * 0.09));
    }
  }

  function goods(t: number, dt: number) {
    for (const ware of shown) {
      const up = ware.n === held && ware.stall === at ? 1 : 0;
      ware.lift += (up - ware.lift) * (still ? 1 : 1 - Math.exp(-dt * 9));
      ware.object.position.set(ware.base.x, ware.base.y + Math.sin(t * 1.8 + ware.phase) * 0.045 + ware.lift * 0.32, ware.base.z + ware.lift * 0.4);
      ware.object.scale.setScalar(1 + ware.lift * 0.45);
      ware.object.rotation.y = ware.flat ? Math.sin(t * 1.2 + ware.phase) * 0.16 * (1 - ware.lift) : Math.sin(t * 0.9 + ware.phase) * 0.85;
    }
    if (!coins) return;
    coins.visible = !!sale;
    if (!sale) return;
    const age = (clock - sale.from) / SALE;
    if (age >= 1) {
      sale = null;
      coins.visible = false;
      return;
    }
    const { group } = spots[sale.ware.stall];
    for (let i = 0; i < COUNTS.coins; i++) {
      const mine = THREE.MathUtils.clamp((age * SALE - i * 0.045) / 0.75, 0, 1);
      // From the customer's hand to the keeper's
      hand.set((hash(i, 81) - 0.5) * 1.6, 1.6, 6.5);
      look.set((hash(i, 82) - 0.5) * 0.5, 2, 0);
      hand.lerp(look, mine);
      hand.y += Math.sin(mine * Math.PI) * (1.3 + hash(i, 83));
      group.localToWorld(hand);
      scratch.position.copy(hand);
      scratch.rotation.set(0, clock * 9 + i, 0);
      scratch.scale.setScalar(i < sale.coins && mine > 0 && mine < 1 ? 0.42 : 0.0001);
      write(coins, i);
    }
    scratch.rotation.set(0, 0, 0);
    coins.instanceMatrix.needsUpdate = true;
    // And then the thing itself comes across the counter.
    const across = THREE.MathUtils.smoothstep(age, 0.45, 0.95);
    sale.ware.object.position.z += across * 5;
    sale.ware.object.position.y += Math.sin(across * Math.PI) * 0.8;
    sale.ware.object.scale.multiplyScalar(1 - THREE.MathUtils.smoothstep(age, 0.85, 0.98));
  }

  function above(t: number) {
    if (bigGear) {
      bigGear.rotation.y = t * 0.7;
      // Out of the way of somebody standing at the middle stall
      bigGear.visible = drops.visible = at !== 2 && camera.position.distanceTo(bigGear.position) > 7;
    }
    bell.rotation.z = Math.sin(t * 1.7) * 0.28 * Math.max(0, Math.sin(t * 0.21));
    balloon.position.set(16 + Math.sin(t * 0.045) * 20, 30 + Math.sin(t * 0.4) * 1.1, -44 + Math.cos(t * 0.045) * 7);
    balloon.rotation.y = t * 0.06;
    birds.forEach(({ group, wings }, i) => {
      const turn = -t * 0.32 - i * 0.19 - (i % 3) * 0.06;
      const far = 15 + (i % 3) * 1.6;
      group.position.set(Math.cos(turn) * far, 15.5 + (i % 4) * 0.9 + Math.sin(t + i) * 0.5, -3 + Math.sin(turn) * far * 0.7);
      group.rotation.y = -turn + Math.PI;
      const flap = Math.sin(t * 9 + i * 1.3) * 0.75 * (0.35 + 0.65 * Math.max(0, Math.sin(t * 0.9 + i)));
      wings[0].rotation.z = -flap;
      wings[1].rotation.z = flap;
    });
  }

  function aim(t: number, dt: number) {
    const ease = still ? 1 : 1 - Math.exp(-dt * 2.9);
    for (const part of ["x", "y", "z", "tx", "ty", "tz"] as const) pose[part] += (goal[part] - pose[part]) * ease;
    mouse.sx += (mouse.x - mouse.sx) * ease;
    mouse.sy += (mouse.y - mouse.sy) * ease;
    cover.right += (cover.goalRight - cover.right) * ease;
    cover.bottom += (cover.goalBottom - cover.bottom) * ease;
    cover.top += (cover.goalTop - cover.top) * ease;
    const sway = still ? 0 : at < 0 ? 1 : 0.28;
    camera.position.set(pose.x + (mouse.sx * 2.2 + Math.sin(t * 0.22) * 1.1) * sway, pose.y - mouse.sy * 0.9 * sway + Math.sin(t * 0.31) * 0.25 * sway, pose.z);
    camera.lookAt(pose.tx, pose.ty, pose.tz);
    const { clientWidth: width, clientHeight: height } = canvas;
    if (width && height) camera.setViewOffset(width, height, cover.right / 2, (cover.bottom - cover.top) / 2, width, height);
  }

  // ---------------------------------------------------------------- loop
  let frame = 0;
  let last = 0;
  let running = true;
  let ready = false;
  let disposed = false;
  function draw(dt: number) {
    clock += dt;
    // Standing still, except for what the visitor does.
    const t = still ? 4 : clock;
    weather(t);
    aim(t, dt);
    people(t, dt);
    goods(t, dt);
    above(t);
    renderer.render(scene, camera);
  }
  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    draw(dt);
  }
  function setRunning(next: boolean) {
    running = next;
    cancelAnimationFrame(frame);
    if (!running || !ready || disposed) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  const names = new Set(["gear", "item_clock_00", ...options.stalls.flatMap((s) => s.wares.flatMap((w) => ("image" in w ? [w.image] : [])))]);
  const pictures = new Map<string, THREE.BufferGeometry>();
  void Promise.all([
    loaded,
    document.fonts.load(`64px ${options.font}`, "Market").catch(() => []),
    ...[...names].map(async (name) => pictures.set(name, keep(await extrude(options.picture(name))))),
  ])
    .then(() => {
      if (disposed) return;
      for (const material of materials.values()) {
        const map = material.uniforms.map.value as THREE.Texture;
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        material.side = THREE.DoubleSide;
      }
      build(pictures);
      resize();
      ready = true;
      options.onReady();
      setRunning(running);
    })
    .catch(() => {
      /* without pictures there is no market, but the panels still sell */
    });

  return {
    visit(stall) {
      at = stall === null ? -1 : options.stalls.findIndex((s) => s.id === stall);
      goal = poseFor(at);
    },
    hold(n) {
      held = n;
    },
    sell(n, price) {
      const ware = shown.find((s) => s.n === n);
      if (ware && !still) sale = { ware, coins: Math.min(COUNTS.coins, price), from: clock };
    },
    setCover(right, bottom, top) {
      cover.goalRight = right;
      cover.goalBottom = bottom;
      cover.goalTop = top;
      goal = poseFor(at);
    },
    setRunning,
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      for (const [name, listener] of Object.entries(listeners)) canvas.removeEventListener(name, listener as EventListener);
      scene.traverse((object) => object instanceof THREE.Mesh && object.geometry.dispose());
      for (const thing of owned) thing.dispose();
      for (const mesh of [clouds, smoke, petals, drops, flags]) mesh.dispose();
      disposeMaterials();
      renderer.dispose();
    },
  };
}
