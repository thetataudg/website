"use client";

// Writing your own name tag: the words, their color and the board.
import { useEffect, useRef } from "react";

import { TAG_BOARDS, TAG_COLORS, TAG_MAX, tagProblem } from "@/lib/minecraft/nameTag";
import type { Tag } from "@/lib/minecraft/storeTypes";
import styles from "./store.module.css";

export default function TagEditor({ tag, onChange }: { tag: Tag; onChange(tag: Tag): void }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.scrollIntoView({ block: "nearest" });
  }, []);
  const problem = tag.text ? tagProblem(tag.text) : null;
  return (
    <div ref={root} className={styles.editor}>
      <input
        type="text"
        value={tag.text}
        maxLength={TAG_MAX}
        placeholder="Your words"
        aria-label="Words on your name tag"
        aria-invalid={!!problem}
        aria-describedby="tag-problem"
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onChange({ ...tag, text: event.target.value })}
      />
      <p id="tag-problem" aria-live="polite" hidden={!problem}>
        {problem}
      </p>
      <Swatches label="Letters" colors={TAG_COLORS} value={tag.color} onPick={(color) => onChange({ ...tag, color })} />
      <Swatches label="Board" colors={TAG_BOARDS} value={tag.board} onPick={(board) => onChange({ ...tag, board })} />
    </div>
  );
}

function Swatches({ label, colors, value, onPick }: { label: string; colors: Record<string, string>; value: string; onPick(color: string): void }) {
  return (
    <div role="group" aria-label={label} className={styles.swatches}>
      <span>{label}</span>
      <div>
        {Object.entries(colors).map(([color, name]) => (
          <button key={color} type="button" aria-label={name} title={name} aria-pressed={color === value} data-ui-sound="select1" style={{ background: color }} onClick={() => onPick(color)} />
        ))}
      </div>
    </div>
  );
}
