"use client";

import { useEffect, useState } from "react";

import { useGame } from "./game";
import styles from "./minecraft.module.css";

export default function CopyAddress({
  address,
  className = "",
}: {
  address: string;
  className?: string;
}) {
  const { award, sfx } = useGame();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2200);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      sfx("toast");
      award("address");
    } catch {
      /* the address is on screen and selectable */
    }
  }

  return (
    <button type="button" onClick={copy} className={`${styles.address} ${className}`}>
      <span className={styles.addressText}>{address}</span>
      <span className={styles.addressAction} data-copied={copied}>
        <span aria-hidden={copied}>Copy</span>
        <span aria-hidden={!copied}>Copied!</span>
      </span>
    </button>
  );
}
