"use client";

// How a title and a name plate look on you: above your head, and in chat.
import type React from "react";

import type { NameStyle } from "@/lib/minecraft/storeTypes";
import Character from "../Character";
import styles from "./store.module.css";

/// One color, or two that it fades between.
const paint = (style: NameStyle) =>
  ({ color: style.color, background: style.board, "--board": style.board, "--board2": style.board2 }) as React.CSSProperties;

/// A title or plate in its slot.
export function NameTag({ style }: { style: NameStyle }) {
  return style.kind === "title" ? (
    <span className={styles.tag} style={{ color: style.color }}>
      {style.text}
    </span>
  ) : (
    <span className={styles.tag} data-plate data-fades={!!style.board2} style={paint(style)}>
      ΘΤ
    </span>
  );
}

export default function Nameplate({ username, title, plate }: { username: string | null; title: NameStyle | null; plate: NameStyle | null }) {
  const name = username ?? "You";
  return (
    <div className={styles.fitting}>
      <div className={styles.model}>
        <div className={styles.above}>
          {plate && (
            <span key={plate.n} className={styles.plate} data-fades={!!plate.board2} style={paint(plate)}>
              {title?.text ?? "ΘΤ"}
            </span>
          )}
          <span className={styles.name}>{name}</span>
        </div>
        <Character username={username} plain />
      </div>
      <p className={styles.chat}>
        {title && <span style={{ color: title.color }}>[{title.text}] </span>}
        <span className={styles.rank}>{name}</span>: hello
      </p>
    </div>
  );
}
