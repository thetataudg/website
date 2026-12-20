// Every block the island can hold, and which texture each face uses.
// Textures live in public/minecraft/textures (see LICENSE.txt there).

import { FOREST_BIOME } from "./biome";

export interface BoxPart {
  /// Two corners, in sixteenths of a block.
  box: number[];
  texture: string;
  /// Pixel rectangles for textures that are sheets, like the lantern.
  uv?: { side: number[]; end: number[] };
}

export interface BlockDef {
  label: string;
  top: string;
  side: string;
  bottom: string;
  /// Lets light and neighbouring faces through.
  clear?: boolean;
  /// Flat crossed planes rather than a cube: flowers, torches.
  plant?: boolean;
  glow?: boolean;
  liquid?: boolean;
  tint?: [number, number, number];
  /// Tint only the top face; side tint can be supplied as a separate overlay.
  tintTop?: boolean;
  /// Transparent grayscale layer drawn over side faces with the block tint.
  sideOverlay?: string;
  /// Shapes smaller than a whole block: stairs, fences, lanterns.
  boxes?: BoxPart[];
  /// Crossed planes standing in the block, lifted by `rise` sixteenths.
  cross?: string;
  rise?: number;
  /// A log on its side: the cut-end texture and which way it lies.
  ends?: [string, string];
}

const { grass: GRASS, foliage: LEAF, water: WATER } = FOREST_BIOME;

const cube = (label: string, texture: string, extra: Partial<BlockDef> = {}): BlockDef => ({
  label,
  top: texture,
  side: texture,
  bottom: texture,
  ...extra,
});

export const BLOCKS = {
  grass: cube("Grass", "grass_block_side_forest", {
    top: "grass_block_top",
    bottom: "dirt",
    tint: GRASS,
    tintTop: true,
  }),
  dirt: cube("Dirt", "dirt"),
  stone: cube("Stone", "stone"),
  cobblestone: cube("Cobblestone", "cobblestone"),
  coal_ore: cube("Coal ore", "coal_ore"),
  iron_ore: cube("Iron ore", "iron_ore"),
  gold_ore: cube("Gold ore", "gold_ore"),
  diamond_ore: cube("Diamond ore", "diamond_ore"),
  redstone_ore: cube("Redstone ore", "redstone_ore"),
  emerald_ore: cube("Emerald ore", "emerald_ore"),
  lapis_ore: cube("Lapis ore", "lapis_ore"),
  oak_log: cube("Oak log", "oak_log", { top: "oak_log_top", bottom: "oak_log_top" }),
  oak_planks: cube("Oak planks", "oak_planks"),
  oak_leaves: cube("Oak leaves", "oak_leaves", { clear: true, tint: LEAF }),
  glass: cube("Glass", "glass", { clear: true }),
  bricks: cube("Bricks", "bricks"),
  stone_bricks: cube("Stone bricks", "stone_bricks"),
  glowstone: cube("Glowstone", "glowstone", { glow: true }),
  red_wool: cube("Red wool", "red_wool"),
  bookshelf: cube("Bookshelf", "bookshelf", { top: "oak_planks", bottom: "oak_planks" }),
  crafting_table: cube("Crafting table", "crafting_table_front", {
    top: "crafting_table_top",
    bottom: "oak_planks",
  }),
  tnt: cube("TNT", "tnt_side", { top: "tnt_top", bottom: "tnt_bottom" }),
  water: cube("Water", "water_still", { clear: true, liquid: true, tint: WATER }),
  torch: cube("Torch", "torch", { clear: true, plant: true, glow: true }),
  poppy: cube("Poppy", "poppy", { clear: true, plant: true }),
  dandelion: cube("Dandelion", "dandelion", { clear: true, plant: true }),
  tall_grass: cube("Grass", "grass", { clear: true, plant: true, tint: GRASS }),
} satisfies Record<string, BlockDef>;

export type BlockId = keyof typeof BLOCKS;
export type Tool = "pickaxe" | BlockId;

export const block = (id: BlockId): BlockDef => BLOCKS[id];
const MINECRAFT_TEXTURE_VERSION = "vanilla-20261220-5";
export const texturePath = (name: string) =>
  `/minecraft/textures/${name}.png?v=${MINECRAFT_TEXTURE_VERSION}`;

/// What the player can hold, in slot order.
export const HOTBAR: Tool[] = [
  "pickaxe",
  "oak_planks",
  "cobblestone",
  "bricks",
  "glass",
  "red_wool",
  "glowstone",
  "bookshelf",
  "tnt",
];
