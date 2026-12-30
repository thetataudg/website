"use client";

// A player drawn from their skin, seen from the front. A dark outline if
// there is none to draw.
import { useEffect, useRef, useState } from "react";
import Chunks from "./Chunks";
import styles from "./minecraft.module.css";
import { hasHat } from "./skin";

/// From the skin image to a 16 by 32 front view: source, then destination.
type Part = [sx: number, sy: number, w: number, h: number, dx: number, dy: number];
const BASE: Part[] = [
  [8, 8, 8, 8, 4, 0],
  [20, 20, 8, 12, 4, 8],
  [44, 20, 4, 12, 0, 8],
  [4, 20, 4, 12, 4, 20],
];
const MODERN: Part[] = [
  [36, 52, 4, 12, 12, 8],
  [20, 52, 4, 12, 8, 20],
  [20, 36, 8, 12, 4, 8],
  [44, 36, 4, 12, 0, 8],
  [52, 52, 4, 12, 12, 8],
  [4, 36, 4, 12, 4, 20],
  [4, 52, 4, 12, 8, 20],
];
// Skins from before 2014 have one arm and one leg, used for both sides.
const CLASSIC: Part[] = [
  [44, 20, 4, 12, 12, 8],
  [4, 20, 4, 12, 8, 20],
];
const HAT: Part = [40, 8, 8, 8, 4, 0];

export default function PlayerFigure({ username, src }: { username: string | null; src: string | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"loading" | "drawn" | "none">(src ? "loading" : "none");

  useEffect(() => {
    setState(src ? "loading" : "none");
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, 16, 32);
    if (!src) return;
    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      if (cancelled) return;
      const parts = [...BASE, ...(image.height >= 64 ? MODERN : CLASSIC), ...(hasHat(image) ? [HAT] : [])];
      for (const [sx, sy, w, h, dx, dy] of parts) context.drawImage(image, sx, sy, w, h, dx, dy, w, h);
      setState("drawn");
    };
    image.onerror = () => !cancelled && setState("none");
    image.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);

  return (
    <div className={styles.figure}>
      <canvas
        ref={canvas}
        width={16}
        height={32}
        role="img"
        aria-label={username ? `${username}'s Minecraft character` : "No player yet"}
        className={styles.pixel}
        hidden={state !== "drawn"}
      />
      {state === "loading" && <Chunks tall />}
      {state === "none" && (
        <svg viewBox="0 0 16 32" shapeRendering="crispEdges" aria-hidden="true">
          <path d="M4 0h8v8h4v12h-4v12H4V20H0V8h4z" fill="#1b1b1b" />
          <text x="8" y="6.6" textAnchor="middle" fontSize="6.5" fill="#8b8b8b">
            ?
          </text>
        </svg>
      )}
    </div>
  );
}
