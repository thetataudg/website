"use client";

// What the visitor has done so far: advancements, mined ore, and whether
// sound and music are on. Kept in this browser only.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { play, type Sound, type UiSound } from "./sound";
import { texture } from "./ui";
import styles from "./minecraft.module.css";

export const ADVANCEMENTS = [
  { id: "break", title: "First swing", how: "Break a block on the island", icon: "item_iron_pickaxe" },
  { id: "place", title: "Under construction", how: "Place a block on the island", icon: "bricks" },
  { id: "explode", title: "Stress test", how: "Set off TNT", icon: "tnt_side" },
  { id: "night", title: "Night shift", how: "Turn day into night", icon: "item_clock_00" },
  { id: "diamond", title: "Diamonds!", how: "Mine a diamond while scrolling down", icon: "item_diamond" },
  { id: "pouch", title: "Full set", how: "Mine every kind of ore", icon: "item_lapis_lazuli" },
  { id: "command", title: "Slash and go", how: "Copy a command", icon: "item_ender_pearl" },
  { id: "door", title: "Home sweet home", how: "Open the door of the spawn base", icon: "red_mushroom" },
  { id: "chat", title: "Hello, world", how: "Say something in the game's chat", icon: "item_name_tag" },
  { id: "music", title: "Now playing", how: "Skip to the next song", icon: "jukebox_side" },
  { id: "address", title: "Know the way", how: "Copy the server address", icon: "item_compass_00" },
  { id: "whitelist", title: "On the list", how: "Whitelist yourself", icon: "item_golden_apple" },
] as const;

export type AdvancementId = (typeof ADVANCEMENTS)[number]["id"];
export const LOOT = ["coal", "iron_ingot", "gold_ingot", "redstone", "lapis_lazuli", "emerald", "diamond"] as const;
export type Loot = (typeof LOOT)[number];

interface Saved {
  done: AdvancementId[];
  loot: Partial<Record<Loot, number>>;
  sound: boolean;
  music: boolean;
  /// The song strip. Hiding it leaves the music playing.
  player: boolean;
}
interface Game extends Saved {
  award(id: AdvancementId): void;
  collect(loot: Loot): void;
  toggleSound(): void;
  toggleMusic(): void;
  hidePlayer(): void;
  sfx(sound: Sound, block?: string): void;
}

const STORAGE_KEY = "ttdg-minecraft";
const TOAST_MS = 4200;
const GameContext = createContext<Game | null>(null);

export function useGame(): Game {
  const game = useContext(GameContext);
  if (!game) throw new Error("useGame needs GameProvider");
  return game;
}

function restore(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    const loot: Saved["loot"] = {};
    for (const item of LOOT) if (saved.loot?.[item] > 0) loot[item] = Number(saved.loot[item]);
    return {
      done: ADVANCEMENTS.map((a) => a.id).filter((id) => saved.done?.includes?.(id)),
      loot,
      sound: saved.muted !== true,
      music: saved.music !== false,
      // On a phone the strip would cover the hotbar.
      player: saved.player ?? !window.matchMedia("(max-width: 899px)").matches,
    };
  } catch {
    return { done: [], loot: {}, sound: true, music: true, player: false };
  }
}

export function GameProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<Saved>({ done: [], loot: {}, sound: true, music: true, player: false });
  const [toasts, setToasts] = useState<AdvancementId[]>([]);
  /// The latest state, for callbacks fired from the canvas.
  const latest = useRef(saved);

  const update = useCallback((next: Saved) => {
    latest.current = next;
    setSaved(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ done: next.done, loot: next.loot, muted: !next.sound, music: next.music, player: next.player }));
    } catch {
      /* private browsing: progress lasts for the visit */
    }
  }, []);

  useEffect(() => {
    latest.current = restore();
    setSaved(latest.current);
  }, []);

  const sfx = useCallback((sound: Sound, block?: string) => {
    if (latest.current.sound) play(sound, block);
  }, []);

  // One delegated listener gives every real control on this page a Minecraft
  // response, including links styled as buttons. Individual controls can pick
  // a more specific recording with data-ui-sound.
  useEffect(() => {
    const isUiSound = (value: string | undefined): value is UiSound =>
      !!value && [
        "challengeComplete", "click", "drawerClose", "drawerOpen", "hudBubble",
        "toastIn", "modalHide", "toastOut", "release", "select1", "select2",
        "select3", "select4", "select5", "snesPop", "toast",
      ].includes(value);
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const region = target?.closest("[data-minecraft-ui]");
      const control = target?.closest<HTMLElement>("button, a[href]");
      if (!region || !control || control.matches(":disabled, [aria-disabled='true']")) return;
      const requested = control.dataset.uiSound;
      sfx(isUiSound(requested) ? requested : "click");
    };
    const onChange = (event: Event) => {
      const target = event.target as HTMLInputElement | null;
      if (target?.type === "range" && target.closest("[data-minecraft-ui]")) sfx("release");
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("change", onChange, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("change", onChange, true);
    };
  }, [sfx]);

  const award = useCallback(
    (id: AdvancementId) => {
      const now = latest.current;
      if (now.done.includes(id)) return;
      update({ ...now, done: [...now.done, id] });
      setToasts((queue) => [...queue, id]);
      sfx("toastIn");
      if (now.done.length === ADVANCEMENTS.length - 1) sfx("challengeComplete");
    },
    [sfx, update]
  );

  const collect = useCallback(
    (item: Loot) => {
      const now = latest.current;
      update({ ...now, loot: { ...now.loot, [item]: (now.loot[item] ?? 0) + 1 } });
      sfx("snesPop");
      if (item === "diamond") award("diamond");
      if (LOOT.every((kind) => latest.current.loot[kind])) award("pouch");
    },
    [award, sfx, update]
  );

  const toggleSound = useCallback(() => {
    const sound = !latest.current.sound;
    update({ ...latest.current, sound });
    // The delegated listener hears the click before sound is turned off. When
    // turning it back on, play after the state flips so that action is audible.
    if (sound) play("click");
  }, [update]);

  const toggleMusic = useCallback(() => {
    const music = !latest.current.music;
    update({ ...latest.current, music, player: music || latest.current.player });
  }, [update]);
  const hidePlayer = useCallback(() => update({ ...latest.current, player: false }), [update]);

  const current = toasts[0];
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => {
      sfx("toastOut");
      setToasts((queue) => queue.slice(1));
    }, TOAST_MS);
    return () => clearTimeout(timer);
  }, [current, sfx]);

  const value = useMemo(
    () => ({ ...saved, award, collect, toggleSound, toggleMusic, hidePlayer, sfx }),
    [saved, award, collect, toggleSound, toggleMusic, hidePlayer, sfx]
  );
  const toast = ADVANCEMENTS.find((a) => a.id === current);

  return (
    <GameContext.Provider value={value}>
      {children}
      <div role="status" className={styles.toastArea}>
        {toast && (
          <div key={toast.id} className={styles.toast}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={texture(toast.icon)} alt="" className={styles.pixel} width={28} height={28} />
            <div>
              <p className={styles.toastKicker}>Advancement made!</p>
              <p>{toast.title}</p>
            </div>
          </div>
        )}
      </div>
    </GameContext.Provider>
  );
}
