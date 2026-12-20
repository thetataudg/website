"use client";

// The live map of the world. Shown once MINECRAFT_MAP_URL points at one, and
// loaded on request because it is heavy.
import { useState } from "react";

import styles from "./minecraft.module.css";

export default function WorldMap({ url }: { url: string }) {
  const [open, setOpen] = useState(false);
  return (
    <section id="map" className={`${styles.layer} ${styles.stone}`}>
      <div className={styles.inner}>
        <h2 className={styles.heading}>World map</h2>
        <div className={styles.map}>
          {open ? (
            <iframe title="Live map of the Minecraft world" src={url} allow="fullscreen" />
          ) : (
            <button type="button" className={styles.primaryButton} onClick={() => setOpen(true)}>
              View map
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
