"use client";

// The member's own character in 3D, wearing their skin.
import { useEffect, useRef, useState } from "react";

import Chunks from "./Chunks";
import { useGame } from "./game";
import styles from "./minecraft.module.css";
import PlayerFigure from "./PlayerFigure";
import { useReducedMotion } from "./ui";
import type { Character as Model, Move } from "./world/character";

const MOVES: Move[] = ["wave", "jump", "dance"];

export default function Character({ username, plain = false }: { username: string | null; /** Somebody in plain clothes while there is no name. */ plain?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const model = useRef<Model | null>(null);
  const [state, setState] = useState<"none" | "ready" | "flat">("none");
  const { sfx } = useGame();
  const reduced = useReducedMotion();
  const src = username ? `/api/minecraft/skin?player=${encodeURIComponent(username)}` : null;

  useEffect(() => {
    setState("none");
    const element = canvas.current;
    if ((!src && !plain) || !element) return;
    let cancelled = false;
    let watcher: IntersectionObserver | null = null;
    const image = src ? new Image() : null;
    if (image && src) image.src = src;
    void Promise.all([import("./world/character"), // The plain clothes are there for a skin that can't be had, too.
      image?.decode().then(() => image, (err) => (plain ? null : Promise.reject(err)))])
      .then(([{ createCharacter }, skin]) => {
        if (cancelled) return;
        const made = createCharacter(element, skin ?? null, { still: reduced, onMove: () => sfx("hudBubble") });
        model.current = made;
        watcher = new IntersectionObserver(([entry]) => made.setRunning(entry.isIntersecting));
        watcher.observe(element);
        setState("ready");
      })
      // No 3D, or no skin: the flat drawing has its own placeholder.
      .catch(() => !cancelled && setState("flat"));
    return () => {
      cancelled = true;
      watcher?.disconnect();
      model.current?.dispose();
      model.current = null;
    };
  }, [src, plain, reduced, sfx]);

  return (
    <div className={styles.character}>
      <div className={styles.stand}>
        {/* A disposed WebGL canvas can't be used again, so each skin gets its own. */}
        <canvas
          key={`${src}${reduced}`}
          ref={canvas}
          role="img"
          aria-label={username ? `${username}'s Minecraft character. Drag to turn, click an arm to raise it.` : undefined}
          data-ready={state === "ready"}
        />
        {state === "none" ? plain ? null : (
          <div className={styles.figure}>
            <Chunks tall />
          </div>
        ) : (
          state !== "ready" && <PlayerFigure username={username} src={src} />
        )}
      </div>
      {state === "ready" && (
        <div className={styles.moves}>
          {MOVES.map((move) => (
            <button key={move} type="button" data-ui-sound="hudBubble" onClick={() => model.current?.play(move)}>
              {move[0].toUpperCase() + move.slice(1)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
