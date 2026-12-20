"use client";

// The game's own soundtrack, streamed from the composer's SoundCloud in their
// smallest player, which drops the title once a song starts, so it is written
// beside it. The music isn't ours to host.
import { useEffect, useRef, useState } from "react";

import { useGame } from "./game";
import styles from "./minecraft.module.css";

const TRACKS = [
  { id: 2302599230, name: "Sweden" },
  { id: 2302600298, name: "Subwoofer Lullaby" },
  { id: 2302601423, name: "Minecraft" },
  { id: 2302601234, name: "Wet Hands" },
  { id: 2302600823, name: "Mice on Venus" },
  { id: 2302601597, name: "Living Mice" },
];
const trackUrl = (index: number) => `https://api.soundcloud.com/tracks/${TRACKS[index].id}`;
const OPTIONS = { auto_play: true, show_artwork: false, visual: false, color: "ffe45c" };
const VOLUME = 45;

const LAST_KEY = "minecraft-last-track";

function lastPlayed() {
  try {
    return Number(localStorage.getItem(LAST_KEY));
  } catch {
    return 0;
  }
}

function remember(index: number) {
  try {
    localStorage.setItem(LAST_KEY, String(TRACKS[index].id));
  } catch {
    /* private browsing: the order is still random */
  }
}

/// Every track once, in random order, never opening with the one just heard.
function shuffled() {
  const order = TRACKS.map((_, index) => index);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (TRACKS[order[0]].id === lastPlayed()) order.push(order.shift()!);
  return order;
}

/// The part of SoundCloud's widget API used here.
interface Widget {
  bind(event: string, listener: () => void): void;
  load(url: string, options: object): void;
  setVolume(volume: number): void;
}

let api: Promise<(frame: HTMLIFrameElement) => Widget> | null = null;
function loadApi() {
  api ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://w.soundcloud.com/player/api.js";
    script.onload = () => resolve((window as any).SC.Widget);
    script.onerror = () => {
      api = null;
      reject(new Error("SoundCloud didn't load"));
    };
    document.head.append(script);
  });
  return api;
}

export default function Jukebox() {
  const { award, player, hidePlayer } = useGame();
  const frame = useRef<HTMLIFrameElement>(null);
  const widget = useRef<Widget | null>(null);
  // Only ever mounted in the browser, so a random start can't upset hydration.
  const [first] = useState(shuffled);
  const queue = useRef(first.slice(1));
  const [name, setName] = useState(TRACKS[first[0]].name);

  function next() {
    if (!queue.current.length) queue.current = shuffled();
    const track = queue.current.shift()!;
    remember(track);
    setName(TRACKS[track].name);
    widget.current?.load(trackUrl(track), OPTIONS);
  }

  useEffect(() => {
    let gone = false;
    remember(first[0]);
    loadApi()
      .then((create) => {
        if (gone || !frame.current) return;
        const made = create(frame.current);
        widget.current = made;
        made.bind("play", () => made.setVolume(VOLUME));
        made.bind("finish", next);
      })
      .catch(() => {
        /* the player still works by itself, one song long */
      });
    return () => {
      gone = true;
    };
    // `next` only touches refs and a setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <aside aria-label="Music" className={styles.jukebox} data-hidden={!player} data-minecraft-ui>
      <p>
        {name} <span>C418</span>
      </p>
      <iframe
        ref={frame}
        title="Music by C418"
        src={`https://w.soundcloud.com/player/?url=${encodeURIComponent(trackUrl(first[0]))}&auto_play=true&show_artwork=false&visual=false&color=ffe45c`}
        allow="autoplay; encrypted-media"
        tabIndex={player ? undefined : -1}
      />
      <button
        type="button"
        data-ui-sound="release"
        onClick={() => {
          next();
          award("music");
        }}
      >
        Next
      </button>
      <button type="button" data-ui-sound="modalHide" onClick={hidePlayer}>
        Hide
      </button>
    </aside>
  );
}
