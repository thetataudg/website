"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import CopyAddress from "./CopyAddress";
import { ADVANCEMENTS, useGame } from "./game";
import styles from "./minecraft.module.css";
import type { ServerInfo } from "./types";
import { BlockIcon, texture } from "./ui";
import { BLOCKS, HOTBAR, type Tool } from "./world/blocks";
import type { World, WorldEvent } from "./world/engine";

const SPLASHES = [
  "Now with more gears!",
  "Also try calculus!",
  "Load-bearing dirt!",
  "Statics approved!",
  "Built by engineers!",
  "Hammer and tongs!",
  "Don't dig straight down!",
];

const SPLASH_MS = 6000;

const toolLabel = (tool: Tool) => (tool === "pickaxe" ? "Pickaxe" : BLOCKS[tool].label);
const hint = (tool: Tool) => {
  if (tool === "pickaxe") return "Click to mine, drag to look around";
  return `Click to place ${tool === "tnt" ? "TNT" : toolLabel(tool).toLowerCase()}`;
};

export default function Hero({ server, address }: { server: ServerInfo | null; address: string }) {
  const { done, sound, toggleSound, award, sfx, music, toggleMusic } = useGame();
  const stage = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const world = useRef<World | null>(null);
  const [ready, setReady] = useState(false);
  const [tool, setTool] = useState<Tool>("pickaxe");
  const [night, setNight] = useState(false);
  /// Picked in the browser, so every visit starts on a random one.
  const [splash, setSplash] = useState<number | null>(null);
  const nextSplash = () => setSplash((current) => ((current ?? 0) + 1) % SPLASHES.length);
  useEffect(() => {
    if (splash === null) return setSplash(Math.floor(Math.random() * SPLASHES.length));
    const timer = setTimeout(nextSplash, SPLASH_MS);
    return () => clearTimeout(timer);
  }, [splash]);

  const onEvent = useCallback(
    (event: WorldEvent) => {
      award(event.type);
      if (event.type === "explode") return sfx("explode");
      sfx(event.type === "place" && event.block === "tnt" ? "fuse" : event.type, event.block);
    },
    [award, sfx]
  );

  useEffect(() => {
    let cancelled = false;
    let watcher: IntersectionObserver | null = null;
    const element = canvas.current;
    if (!element) return;
    void import("./world/engine")
      .then(({ createWorld }) => {
        if (cancelled) return;
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        world.current = createWorld(element, { still, onEvent, onReady: () => setReady(true) });
        // No point drawing it while somebody is reading further down.
        watcher = new IntersectionObserver(([entry]) =>
          world.current?.setRunning(entry.isIntersecting)
        );
        watcher.observe(element);
      })
      .catch(() => {
        /* no WebGL: the sky and the title stand on their own */
      });
    return () => {
      cancelled = true;
      watcher?.disconnect();
      world.current?.dispose();
      world.current = null;
    };
  }, [onEvent]);

  useEffect(() => world.current?.setTool(tool), [tool, ready]);
  useEffect(() => world.current?.setNight(night), [night, ready]);

  // 1 to 9 pick a slot, as they do in the game.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if ((event.target as HTMLElement)?.closest?.("input, textarea, dialog")) return;
      const next = HOTBAR[Number(event.key) - 1];
      const box = stage.current?.getBoundingClientRect();
      if (next && box && box.bottom > window.innerHeight * 0.4) {
        setTool(next);
        sfx(`select${((Number(event.key) - 1) % 5) + 1}` as "select1" | "select2" | "select3" | "select4" | "select5");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sfx]);

  return (
    <section ref={stage} className={`${styles.hero} ${night ? styles.night : ""}`}>
      <div aria-hidden="true" className={styles.sun} />
      <div aria-hidden="true" className={styles.moon} />
      <canvas
        ref={canvas}
        aria-label="A floating block island with the letters Theta Tau. Click to mine or build, drag to look around."
        role="img"
        className={`${styles.world} ${ready ? styles.worldReady : ""}`}
      />

      <header className={styles.bar}>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className={styles.barLink}>
          ttdg.org
        </a>
        <div className={styles.barTools}>
          <button
            type="button"
            className={styles.iconButton}
            aria-pressed={night}
            aria-label={night ? "Make it day" : "Make it night"}
            title={night ? "Make it day" : "Make it night"}
            onClick={() => {
              setNight(!night);
              award("night");
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={texture("item_clock_00")} alt="" className={styles.pixel} width={28} height={28} />
          </button>
          <button type="button" className={styles.smallButton} aria-pressed={music} onClick={toggleMusic}>
            Music: {music ? "on" : "off"}
          </button>
          <button type="button" className={styles.smallButton} aria-pressed={sound} onClick={toggleSound}>
            Sound: {sound ? "on" : "off"}
          </button>
        </div>
      </header>

      <div className={styles.intro}>
        <h1 className={styles.logo}>
          Theta Tau
          <span className={styles.logoSub}>Minecraft</span>
        </h1>
        <button
          type="button"
          className={styles.splash}
          aria-label={`${splash === null ? "" : SPLASHES[splash]} Show another`}
          onClick={nextSplash}
        >
          <span key={splash}>{splash === null ? "\u00a0" : SPLASHES[splash]}</span>
        </button>
        <div className={styles.menu}>
          <a href="#whitelist" className={styles.primaryButton}>
            Whitelist yourself
          </a>
          <CopyAddress address={address} />
        </div>
        <p className={styles.status} aria-live="polite">
          {server && (
            <>
              <span aria-hidden="true" className={server.online ? styles.lampOn : styles.lampOff} />
              {server.online ? `${server.players} of ${server.max} playing now` : "Server is offline"}
            </>
          )}
        </p>
      </div>

      <div className={styles.hud}>
        <p className={styles.held} key={tool}>
          {hint(tool)}
        </p>
        <div className={styles.hudRow}>
          <a
            href="#advancements"
            className={styles.xp}
            aria-label={`${done.length} of ${ADVANCEMENTS.length} advancements`}
          >
            <span className={styles.xpLevel}>{done.length}</span>
            <span className={styles.xpTrack}>
              <span style={{ transform: `scaleX(${done.length / ADVANCEMENTS.length})` }} />
            </span>
          </a>
          <div role="radiogroup" aria-label="Hotbar" className={styles.hotbar}>
            {HOTBAR.map((slot, index) => (
              <button
                key={slot}
                type="button"
                role="radio"
                aria-checked={slot === tool}
                aria-label={toolLabel(slot)}
                title={`${toolLabel(slot)} (${index + 1})`}
                className={styles.slot}
                data-ui-sound={`select${(index % 5) + 1}`}
                onClick={() => setTool(slot)}
              >
                {slot === "pickaxe" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={texture("item_diamond_pickaxe")} alt="" className={styles.pixel} />
                ) : (
                  <BlockIcon id={slot} />
                )}
              </button>
            ))}
          </div>
          <button type="button" className={styles.smallButton} onClick={() => world.current?.reset()}>
            Reset
          </button>
        </div>
      </div>
    </section>
  );
}
