"use client";

// What's on the server, shown in the place everybody starts: the real spawn
// base, the land around it, and how far you can see.
import { useCallback, useEffect, useRef, useState } from "react";

import { useGame } from "./game";
import styles from "./minecraft.module.css";
import { texture, useReducedMotion } from "./ui";
import type { Place } from "./world/horizon";
import type { Found, SpawnScene, View } from "./world/spawn";

const VIEWS: { id: View; icon: string; name: string; text: string }[] = [
  {
    id: "base",
    icon: "red_mushroom",
    name: "Your starting base",
    text: "Everyone spawns inside, with supplies by the door. After that, it's survival.",
  },
  {
    id: "world",
    icon: "item_filled_map",
    name: "A bigger world",
    text: "Custom terrain with almost 100 extra biomes to find.",
  },
  {
    id: "miles",
    icon: "item_compass_00",
    name: "See for miles",
    text: "Mountains stay in view long past the normal limit.",
  },
  {
    id: "travel",
    icon: "item_ender_pearl",
    name: "Skip the walk",
    text: "Save homes, jump to a friend, or warp back to spawn.",
  },
];
const STOPS: { place: Place; run: string }[] = [
  { place: "home", run: "/warp spawn" },
  { place: "peaks", run: "/home peaks" },
  { place: "canyon", run: "/home canyon" },
];
const TOP_LAYER = 17;
const CHUNKS = { min: 8, max: 60 };

export default function Spawn() {
  const { award, sfx } = useGame();
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<SpawnScene | null>(null);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<View>("base");
  const [place, setPlace] = useState<Place>("home");
  const [door, setDoor] = useState(false);
  const [night, setNight] = useState(false);
  const [layers, setLayers] = useState(TOP_LAYER);
  const [chunks, setChunks] = useState(CHUNKS.max);
  const [label, setLabel] = useState("");
  const [jump, setJump] = useState(0);
  const reduced = useReducedMotion();

  const onFound = useCallback(
    (found: Found) => {
      setLabel(found.name);
      if (found.type === "door") setDoor((open) => !open);
      else if (found.type === "lamp") setNight((on) => !on);
      else sfx("hit", found.name);
    },
    [sfx]
  );

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let cancelled = false;
    let running: IntersectionObserver | null = null;
    // Built as it comes near, not while the page is opening.
    const near = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        near.disconnect();
        void import("./world/spawn")
          .then(({ createSpawn }) => {
            if (cancelled) return;
            const made = createSpawn(element, { still: reduced, onFound, onReady: () => setReady(true) });
            scene.current = made;
            running = new IntersectionObserver(([seen]) => made.setRunning(seen.isIntersecting));
            running.observe(element);
          })
          .catch(() => {
            /* no WebGL: the list beside it still says what's there */
          });
      },
      { rootMargin: "600px" }
    );
    near.observe(element);
    return () => {
      cancelled = true;
      near.disconnect();
      running?.disconnect();
      scene.current?.dispose();
      scene.current = null;
      setReady(false);
    };
  }, [onFound, reduced]);

  const opened = useRef(false);
  useEffect(() => {
    scene.current?.setDoor(door);
    if (door !== opened.current) sfx(door ? "doorOpen" : "doorClose");
    opened.current = door;
    if (door) award("door");
  }, [door, ready, sfx, award]);
  useEffect(() => scene.current?.setNight(night), [night, ready]);
  useEffect(() => scene.current?.setLayers(view === "base" ? layers : TOP_LAYER), [layers, view, ready]);
  useEffect(() => scene.current?.setReach(view === "miles" ? chunks : CHUNKS.max), [chunks, view, ready]);
  useEffect(() => scene.current?.show(view, place), [view, place, ready]);

  function pickView(next: View) {
    setView(next);
    setPlace("home");
    setLabel("");
  }

  return (
    <section id="server" className={`${styles.layer} ${styles.dirt}`}>
      <div className={`${styles.inner} ${styles.wide}`}>
        <h2 className={styles.heading}>What&apos;s on the server</h2>
        <div className={styles.spawn}>
          <div className={styles.window} data-night={night}>
            <canvas
              key={String(reduced)}
              ref={canvas}
              role="img"
              aria-label="The mushroom house everybody spawns in. Drag to look around, click the door to open it."
              data-ready={ready}
            />
            {jump > 0 && <span key={jump} aria-hidden="true" className={styles.portal} />}
            {label && (
              <p key={label} className={styles.found}>
                {label}
              </p>
            )}
          </div>
          <ul className={styles.views}>
            {VIEWS.map((item) => (
              <li key={item.id} className={styles.panel} data-open={item.id === view}>
                <button
                  type="button"
                  aria-expanded={item.id === view}
                  data-ui-sound={item.id === view ? "click" : "drawerOpen"}
                  onClick={() => pickView(item.id)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={texture(item.icon)} alt="" className={styles.pixel} />
                  {item.name}
                </button>
                {item.id === view && (
                  <div className={styles.viewBody}>
                    <p>{item.text}</p>
                    {view === "base" && (
                      <>
                        <label>
                          Look inside
                          <input
                            type="range"
                            data-ui-sound="release"
                            min={0}
                            max={TOP_LAYER - 2}
                            value={TOP_LAYER - layers}
                            onChange={(event) => setLayers(TOP_LAYER - Number(event.target.value))}
                          />
                        </label>
                        <div className={styles.actions}>
                          <button type="button" className={styles.smallButton} aria-pressed={door} onClick={() => setDoor(!door)}>
                            {door ? "Close door" : "Open door"}
                          </button>
                          <button type="button" className={styles.smallButton} aria-pressed={night} onClick={() => setNight(!night)}>
                            {night ? "Make it day" : "Make it night"}
                          </button>
                        </div>
                      </>
                    )}
                    {view === "miles" && (
                      <>
                        <label>
                          {chunks} chunks
                          <input
                            type="range"
                            data-ui-sound="release"
                            min={CHUNKS.min}
                            max={CHUNKS.max}
                            step={2}
                            value={chunks}
                            onChange={(event) => setChunks(Number(event.target.value))}
                          />
                        </label>
                        <p>
                          Add{" "}
                          <a href="https://modrinth.com/mod/distanthorizons" target="_blank" rel="noreferrer">
                            Distant Horizons
                          </a>{" "}
                          to your own game to see it.
                        </p>
                      </>
                    )}
                    {view === "travel" && (
                      <div className={styles.actions}>
                        {STOPS.map((stop) => (
                          <button
                            key={stop.place}
                            type="button"
                            className={styles.smallButton}
                            data-ui-sound="hudBubble"
                            aria-pressed={stop.place === place}
                            onClick={() => {
                              setPlace(stop.place);
                              setJump((n) => n + 1);
                            }}
                          >
                            {stop.run}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
