"use client";

// The way into the store. It opens over the page at #store, so it can be
// linked to, and the back button leaves it.
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";

import styles from "./minecraft.module.css";
import { texture } from "./ui";

const Store = dynamic(() => import("./store/Store"), { ssr: false });
const HASH = "#store";

export default function StoreFront() {
  const [open, setOpen] = useState(false);
  /// Whether leaving is one step back in this tab's history.
  const pushed = useRef(false);

  useEffect(() => {
    const sync = () => {
      const now = window.location.hash === HASH;
      setOpen(now);
      if (!now) pushed.current = false;
    };
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    if (pushed.current) window.history.back();
    else window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    pushed.current = false;
  }, []);

  return (
    <section id="shop" className={`${styles.layer} ${styles.stone}`}>
      <div className={styles.inner}>
        <h2 className={styles.heading}>Store</h2>
        <div className={styles.storefront}>
          <div aria-hidden="true" className={styles.awning}>
            {Array.from({ length: 24 }, (_, i) => (
              <span key={i} style={{ animationDelay: `${i * -0.17}s` }} />
            ))}
          </div>
          <ul aria-hidden="true" className={styles.wares}>
            {["item_diamond_sword", "item_golden_apple", "gear", "item_theta_tau_chestplate", "item_name_tag"].map((name, i) => (
              <li key={name} style={{ animationDelay: `${i * -0.6}s` }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={texture(name)} alt="" className={styles.pixel} />
              </li>
            ))}
          </ul>
          <p>Spend the gears you earn in the game.</p>
          <button
            type="button"
            className={styles.primaryButton}
            data-ui-sound="drawerOpen"
            onClick={() => {
              pushed.current = true;
              window.location.hash = HASH;
            }}
          >
            Open store
          </button>
        </div>
      </div>
      {open && <Store onClose={close} />}
    </section>
  );
}
