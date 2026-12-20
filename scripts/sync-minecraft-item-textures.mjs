import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "public/minecraft/textures");

const sources = {
  "item_clock_00.png": "File:Clock JE2 BE2.png",
  "item_coal.png": "File:Coal JE4 BE3.png",
  "item_compass_00.png": "File:Compass JE2 BE2.png",
  "item_diamond.png": "File:Diamond JE3 BE3.png",
  "item_diamond_pickaxe.png": "File:Diamond Pickaxe JE3 BE3.png",
  "item_emerald.png": "File:Emerald JE3 BE3.png",
  "item_ender_pearl.png": "File:Ender Pearl JE3 BE2.png",
  "item_filled_map.png": "File:ItemSprite map.png",
  "item_gold_ingot.png": "File:Gold Ingot JE4 BE2.png",
  "item_golden_apple.png": "File:Golden Apple JE2 BE2.png",
  "item_iron_ingot.png": "File:Iron Ingot JE3 BE2.png",
  "item_iron_pickaxe.png": "File:Iron Pickaxe JE3 BE2.png",
  "item_lapis_lazuli.png": "File:Lapis Lazuli JE2 BE2.png",
  "item_name_tag.png": "File:Name Tag JE2 BE2.png",
  "item_redstone.png": "File:Redstone Dust JE2 BE2.png",
};

for (const [filename, title] of Object.entries(sources)) {
  const wikiFilename = title.replace(/^File:/, "");
  const url = `https://minecraft.wiki/w/Special:Redirect/file/${encodeURIComponent(wikiFilename)}`;
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) throw new Error(`${title}: ${response.status} ${response.statusText}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  await sharp(buffer)
    .resize(16, 16, { kernel: "nearest", fit: "fill" })
    .png({ palette: true })
    .toFile(path.join(output, filename));
  console.log(`${filename} <- ${title}`);
}
