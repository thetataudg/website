"use client";

// Who is playing right now, standing on the grass in 3D.
import { useEffect, useRef, useState } from "react";

import { useGame } from "./game";
import styles from "./minecraft.module.css";
import PlayerFigure from "./PlayerFigure";
import type { ServerInfo } from "./types";
import { useReducedMotion } from "./ui";

type Who = ServerInfo["who"];
const skinOf = (uuid: string) => `/api/minecraft/skin/${uuid}`;

export default function Online({ server }: { server: ServerInfo | null }) {
  if (!server) return null;
  const unnamed = server.players - server.who.length;
  return (
    <div className={styles.online}>
      <h3>
        <span aria-hidden="true" className={server.online ? styles.lampOn : styles.lampOff} />
        {server.online ? `Online now (${server.players} of ${server.max})` : "Server is offline"}
      </h3>
      <div className={styles.lineup}>
        {server.online && server.players > 0 ? (
          <>
            {/* Built again only when somebody joins or leaves. */}
            {server.who.length > 0 && <Crowd key={server.who.map((p) => p.uuid).join()} who={server.who} />}
            {unnamed > 0 && (
              <p className={styles.unnamed}>{server.who.length ? `and ${unnamed} more` : `${unnamed} playing`}</p>
            )}
          </>
        ) : (
          <p className={styles.empty}>{server.online ? "Nobody's on. Be the first!" : "Players show up here when it's back."}</p>
        )}
      </div>
    </div>
  );
}

function Crowd({ who }: { who: Who }) {
  const { sfx } = useGame();
  const reduced = useReducedMotion();
  const canvas = useRef<HTMLCanvasElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "flat">("loading");
  // The key on this component changes with the players, so the first is the one.
  const [players] = useState(who);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let cancelled = false;
    let stop = () => {};
    const skins = players.map(async ({ uuid }) => {
      const image = new Image();
      image.src = skinOf(uuid);
      return image.decode().then(
        () => image,
        () => null
      );
    });
    void Promise.all([import("./world/character"), ...skins])
      .then(([{ createLineup }, ...images]) => {
        if (cancelled) return;
        const crowd = createLineup(element, images, {
          still: reduced,
          onMove: () => sfx("hit"),
          centers: () =>
            Array.from(list.current?.children ?? [], (item) => (item as HTMLElement).offsetLeft + (item as HTMLElement).offsetWidth / 2),
        });
        const watcher = new IntersectionObserver(([entry]) => crowd.setRunning(entry.isIntersecting));
        watcher.observe(element);
        stop = () => {
          watcher.disconnect();
          crowd.dispose();
        };
        setState("ready");
      })
      .catch(() => !cancelled && setState("flat"));
    return () => {
      cancelled = true;
      stop();
    };
  }, [players, reduced, sfx]);

  return (
    <div className={styles.crowd}>
      <ul ref={list}>
        {players.map((player) => (
          <li key={player.uuid}>
            <p>{player.name}</p>
            {state === "flat" && <PlayerFigure username={player.name} src={skinOf(player.uuid)} />}
          </li>
        ))}
      </ul>
      {state !== "flat" && <canvas key={String(reduced)} ref={canvas} aria-hidden="true" data-ready={state === "ready"} />}
    </div>
  );
}
