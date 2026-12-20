"use client";

// Small pieces shared across the page.
import { useEffect, useState } from "react";
import styles from "./minecraft.module.css";
import { BLOCKS, type BlockId } from "./world/blocks";

// Bump this whenever the frozen Minecraft texture set changes. Keeping the
// version in the URL prevents long-lived browser caches from showing an older
// resource pack after the files in public/ are replaced.
export const MINECRAFT_TEXTURE_VERSION = "vanilla-20261220-5";
export const texture = (name: string) =>
  `/minecraft/textures/${name}.png?v=${MINECRAFT_TEXTURE_VERSION}`;

/// A little isometric cube, the way blocks look in an inventory.
export function BlockIcon({ id }: { id: BlockId }) {
  const def = BLOCKS[id];
  const face = (name: string) => ({ backgroundImage: `url(${texture(name)})` });
  return (
    <span aria-hidden="true" className={styles.cube}>
      <span className={styles.cubeTop} style={face(def.top)} />
      <span className={styles.cubeLeft} style={face(def.side)} />
      <span className={styles.cubeRight} style={face(def.side)} />
    </span>
  );
}

export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}
