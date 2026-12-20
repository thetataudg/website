import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "public/minecraft/sounds/block");
const mirror = "https://raw.githubusercontent.com/misode/mcmeta/assets/assets/minecraft/sounds";

const files = [];
const variants = (folder, family, count) => {
  for (let take = 1; take <= count; take++) files.push(`${folder}/${family}${take}.ogg`);
};

for (const [family, count] of Object.entries({ stone: 4, wood: 4, grass: 4, gravel: 4, sand: 4, cloth: 4 })) {
  variants("dig", family, count);
}
for (const [family, count] of Object.entries({ stone: 6, wood: 6, grass: 6, gravel: 4, sand: 5, cloth: 4 })) {
  variants("step", family, count);
}
variants("random", "glass", 3);
variants("use", "explode", 4);

for (const file of files) {
  const source = file.startsWith("use/explode")
    ? `${mirror}/random/${path.basename(file)}`
    : `${mirror}/${file}`;
  const response = await fetch(source);
  if (!response.ok) throw new Error(`${source}: ${response.status}`);
  const target = path.join(output, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, Buffer.from(await response.arrayBuffer()));
  console.log(file);
}

const wiki = {
  "use/door-open.ogg": "Door open.ogg",
  "use/door-close.ogg": "Door close.ogg",
  "use/fuse.ogg": "Fuse.ogg",
};
for (const [file, title] of Object.entries(wiki)) {
  const source = `https://minecraft.wiki/w/Special:Redirect/file/${encodeURIComponent(title)}`;
  const response = await fetch(source, { redirect: "follow" });
  if (!response.ok) throw new Error(`${source}: ${response.status}`);
  const target = path.join(output, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, Buffer.from(await response.arrayBuffer()));
  console.log(file);
}
