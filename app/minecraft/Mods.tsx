"use client";

// The recommended client mods, as one modpack file for the Modrinth App and a
// list of what's inside. The pack only lists the mods; launchers download each
// one from Modrinth.
import styles from "./minecraft.module.css";

const PAGE = "https://modrinth.com/modpack/ttdg-mods";
const PACK = "/minecraft/ttdg-mods.mrpack";

interface Mod {
  slug: string;
  name: string;
  what: string;
  icon: string;
}

const GROUPS: { title: string; mods: Mod[] }[] = [
  {
    title: "Runs faster",
    mods: [
      { slug: "sodium", name: "Sodium", what: "Far more frames per second", icon: "https://cdn.modrinth.com/data/AANobbMI/295862f4724dc3f78df3447ad6072b2dcd3ef0c9_96.webp" },
      { slug: "iris", name: "Iris", what: "Shader packs", icon: "https://cdn.modrinth.com/data/YL57xq9U/18d0e7f076d3d6ed5bedd472b853909aac5da202_96.webp" },
      { slug: "ferrite-core", name: "FerriteCore", what: "Uses less memory", icon: "https://cdn.modrinth.com/data/uXXizFIs/222a126f26f8f9ae1eb339f3b767677f18bff31f_96.webp" },
    ],
  },
  {
    title: "See farther",
    mods: [
      { slug: "distanthorizons", name: "Distant Horizons", what: "Terrain far past your view distance", icon: "https://cdn.modrinth.com/data/uCdwusMi/e716cda9bb568b5373ff76e363fb4c6d7278fba6_96.webp" },
    ],
  },
  {
    title: "Find your way",
    mods: [
      { slug: "xaeros-minimap", name: "Xaero's Minimap", what: "A map in the corner", icon: "https://cdn.modrinth.com/data/1bokaNcj/354080f65407e49f486fcf9c4580e82c45ae63b8_96.webp" },
      { slug: "xaeros-world-map", name: "Xaero's World Map", what: "Full map of where you've been", icon: "https://cdn.modrinth.com/data/NcUtCpym/354080f65407e49f486fcf9c4580e82c45ae63b8_96.webp" },
    ],
  },
  {
    title: "Inventory and info",
    mods: [
      { slug: "jei", name: "JEI", what: "Look up any recipe", icon: "https://cdn.modrinth.com/data/u6dRKJwZ/4a3f18ac0d096c9f8e9176984c44be4e58f94c89_96.webp" },
      { slug: "jade", name: "Jade", what: "Shows what you're looking at", icon: "https://cdn.modrinth.com/data/nvQzSEkH/b04217bc2b7dc524c4d12f81ff42cc1cefb9b0fc_96.webp" },
      { slug: "appleskin", name: "AppleSkin", what: "Hunger and saturation at a glance", icon: "https://cdn.modrinth.com/data/EsAfCjCV/icon.png" },
      { slug: "shulkerboxtooltip", name: "Shulker Box Tooltip", what: "See inside shulker boxes", icon: "https://cdn.modrinth.com/data/2M01OLQq/bb490716cf2590cf84100a495931c3d4743bce43_96.webp" },
      { slug: "mouse-tweaks", name: "Mouse Tweaks", what: "Faster inventory sorting", icon: "https://cdn.modrinth.com/data/aC3cM3Vq/6c0eaa4e60a9c87f4766f222ff63286f09da32c0_96.webp" },
      { slug: "veinminer", name: "VeinMiner", what: "Mine a whole ore vein at once", icon: "https://cdn.modrinth.com/data/OhduvhIc/5ea1f538e66ee4d4e5e571ad952cba0e06e0bd5c.png" },
    ],
  },
  {
    title: "Looks better",
    mods: [
      { slug: "3dskinlayers", name: "3D Skin Layers", what: "Skins with depth", icon: "https://cdn.modrinth.com/data/zV5r3pPn/ff7010d4ec0275609866c8b0f603b25e25949c08_96.webp" },
      { slug: "wavey-capes", name: "Wavey Capes", what: "Capes that move in the wind", icon: "https://cdn.modrinth.com/data/kYuIpRLv/a51c297bdaf9685a23cc9994372fa8d45852b98b_96.webp" },
      { slug: "lambdynamiclights", name: "LambDynamicLights", what: "A torch in hand lights the way", icon: "https://cdn.modrinth.com/data/yBW8D80W/d4f5c3ff8df7caf024178b04eca6d69f95979cfe_96.webp" },
      { slug: "visuality", name: "Visuality", what: "Extra particles", icon: "https://cdn.modrinth.com/data/rI0hvYcd/5c866549318e907bbfe0d525afe43cb17a36a481.png" },
      { slug: "continuity", name: "Continuity", what: "Seamless glass and bookshelves", icon: "https://cdn.modrinth.com/data/1IjD5062/icon.png" },
      { slug: "chat-heads", name: "Chat Heads", what: "Faces next to chat names", icon: "https://cdn.modrinth.com/data/Wb5oqrBJ/icon.png" },
    ],
  },
  {
    title: "Sounds better",
    mods: [
      { slug: "sound-physics-remastered", name: "Sound Physics Remastered", what: "Echoes in caves", icon: "https://cdn.modrinth.com/data/qyVF9oeo/798fbfae58ec95ad51f3e1d522b43227306c326c.png" },
      { slug: "ambientsounds", name: "AmbientSounds", what: "Wind, birds and water", icon: "https://cdn.modrinth.com/data/fM515JnW/9a8eca9c055ec1dd753a7209210fcb22a2d40ff7_96.webp" },
      { slug: "presence-footsteps", name: "Presence Footsteps", what: "Real footsteps", icon: "https://cdn.modrinth.com/data/rcTfTZr3/c08dc581f0bf3b729f86e962fa800463af86e9a2_96.webp" },
    ],
  },
  {
    title: "Handy extras",
    mods: [
      { slug: "zoomify", name: "Zoomify", what: "Zoom in like a spyglass", icon: "https://cdn.modrinth.com/data/w7ThoJFB/e2de67a0bfb9e8aa2347982ab3ec5463f26cca31_96.webp" },
      { slug: "freecam", name: "Freecam", what: "Fly the camera around your build", icon: "https://cdn.modrinth.com/data/XeEZ3fK2/9529a900a2aa6ed56c1b3167f165bac91b3acd6e_96.webp" },
      { slug: "essential", name: "Essential", what: "Screenshots, emotes and friends", icon: "https://cdn.modrinth.com/data/k2ZPuTBm/7f7ac7cf2a46d5f02e9644372c44b3095ad61ffb_96.webp" },
      { slug: "modmenu", name: "Mod Menu", what: "Settings for every mod", icon: "https://cdn.modrinth.com/data/mOgUt4GM/5a20ed1450a0e1e79a1fe04e61bb4e5878bf1d20.png" },
      { slug: "fancymenu", name: "FancyMenu", what: "Custom title screens", icon: "https://cdn.modrinth.com/data/Wq5SjeWM/e4e82d028244a1326e6d346bf5b5336140576bb9_96.webp" },
    ],
  },
];

const LIBRARIES = [
  ["fabric-api", "Fabric API"],
  ["cloth-config", "Cloth Config"],
  ["creativecore", "CreativeCore"],
  ["fabric-language-kotlin", "Fabric Language Kotlin"],
  ["yacl", "YACL"],
  ["placeholder-api", "Placeholder API"],
  ["mezzconfig", "MezzConfig"],
  ["konkrete", "Konkrete"],
  ["melody", "Melody"],
] as const;

const COUNT = GROUPS.reduce((sum, group) => sum + group.mods.length, 0) + LIBRARIES.length;

export default function Mods() {
  return (
    <section id="mods" className={`${styles.layer} ${styles.deep}`}>
      <div className={styles.inner}>
        <h2 className={styles.heading}>Mods</h2>
        <div className={styles.mods}>
          <div className={`${styles.panel} ${styles.modpack}`}>
            <h3>Theta Tau modpack</h3>
            <p className={styles.modpackMeta}>
              {COUNT} mods · Minecraft 26.3 · Fabric
            </p>
            <ol>
              <li>
                <span>
                  Get the <a href="https://modrinth.com/app">Modrinth App</a>.
                </span>
              </li>
              <li>Open the modpack and click Install.</li>
              <li>Hit Play and join play.ttdg.org.</li>
            </ol>
            <div className={styles.actions}>
              <a href={PAGE} target="_blank" rel="noreferrer" className={styles.primaryButton} data-ui-sound="toast">
                Get the modpack
              </a>
              <a href={PACK} download="Theta Tau Delta Gamma Mods.mrpack" className={styles.button}>
                Download file
              </a>
            </div>
            <p className={styles.note}>Every mod is optional. The file also imports into Prism Launcher.</p>
          </div>

          <div className={styles.modGroups}>
            {GROUPS.map((group) => (
              <div key={group.title}>
                <h3>{group.title}</h3>
                <ul className={styles.modList}>
                  {group.mods.map((mod) => (
                    <li key={mod.slug}>
                      <a href={`https://modrinth.com/mod/${mod.slug}`} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={mod.icon} alt="" width={40} height={40} loading="lazy" />
                        <span>
                          <strong>{mod.name}</strong>
                          <span>{mod.what}</span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <p className={styles.libraries}>
              Also included, so the rest work:{" "}
              {LIBRARIES.map(([slug, name], index) => (
                <span key={slug}>
                  {index > 0 && ", "}
                  <a href={`https://modrinth.com/mod/${slug}`} target="_blank" rel="noreferrer">
                    {name}
                  </a>
                </span>
              ))}
              .
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
