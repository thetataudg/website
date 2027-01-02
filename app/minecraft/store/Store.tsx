"use client";

// The market, over the whole window while the address ends in #store. Pay
// with gears earned in the game; the game hands the things over.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { tagProblem } from "@/lib/minecraft/nameTag";
import type { NameStyle, Shopper, StoreView, Tag } from "@/lib/minecraft/storeTypes";
import { useGame } from "../game";
import page from "../minecraft.module.css";
import { api, ApiError } from "../types";
import { texture, useReducedMotion } from "../ui";
import { signInTo } from "../useMembership";
import type { Market } from "../world/market";
import Nameplate, { NameTag } from "./Nameplate";
import {
  isBook, isName, isWorn, pictureUrl, SCENE_STALLS, sectionsOf, shelvesOf, shortName, STALLS, stallOf, written, type Product, type StallId,
} from "./shelves";
import TagEditor from "./TagEditor";
import styles from "./store.module.css";

const REFRESH_MS = 20_000;
/// While something is waiting to be handed over in the game.
const WAITING_MS = 6000;
/// How often to ask about an order the game has not answered.
const ASK_AGAIN_MS = 3000;
const ASK_TIMES = 5;

interface BuyResult {
  state: "sent" | "done" | "refused";
  note: string;
  store: StoreView;
}
type Message = { kind: "good" | "bad" | "wait"; text: string };

const BLANK_TAG: Tag = { text: "", color: "#ffd24a", board: "#14506b" };

const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
const send = <T,>(method: string, body: object) =>
  api<T>("/api/minecraft/store", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function soon(minutes: number) {
  if (minutes >= 2880) return `${Math.round(minutes / 1440)} days`;
  if (minutes >= 120) return `${Math.round(minutes / 60)} hours`;
  return `${Math.max(1, minutes)} ${minutes > 1 ? "minutes" : "minute"}`;
}

export function Gear({ size = 24 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={texture("gear")} alt="gears" width={size} height={size} className={page.pixel} />;
}

export default function Store({ onClose }: { onClose(): void }) {
  const { sfx } = useGame();
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const signs = useRef<HTMLElement>(null);
  const market = useRef<Market | null>(null);

  const [scene, setScene] = useState<"loading" | "ready" | "none">("loading");
  const [view, setView] = useState<StoreView | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [stall, setStall] = useState<StallId | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  /// Set at once, unlike state, so a double click is one purchase.
  const inFlight = useRef(false);
  const [message, setMessage] = useState<Message | null>(null);
  /// What they are writing on their own name tag.
  const [draft, setDraft] = useState<Tag | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);

  const you = view?.you ?? null;
  const shelves = useMemo(() => shelvesOf(view), [view]);
  const here = stall ? shelves.filter((product) => stallOf(product) === stall) : [];
  const product = here.find((p) => p.n === chosen) ?? null;
  const tag = draft ?? you?.tag ?? BLANK_TAG;
  /// What they have on, with their own words where those belong.
  const styleOf = (n: number) => {
    const style = shelves.find((p): p is NameStyle => p.n === n && isName(p)) ?? null;
    return style?.kind === "custom" ? you?.tag ? written(style, you.tag) : null : style;
  };

  // ---------------------------------------------------------------- data
  const load = useCallback(async () => {
    try {
      setView(await api<StoreView>("/api/minecraft/store"));
    } catch {
      /* the shelves can still be looked at */
    }
  }, []);
  useEffect(() => {
    void load();
    api("/api/minecraft").catch((err) => err instanceof ApiError && err.status === 401 && setSignedOut(true));
  }, [load]);
  const waiting = you?.waiting.length ?? 0;
  useEffect(() => {
    if (busy) return;
    const timer = setInterval(() => document.visibilityState === "visible" && void load(), waiting ? WAITING_MS : REFRESH_MS);
    return () => clearInterval(timer);
  }, [load, waiting, busy]);

  // ---------------------------------------------------------------- moving around
  const choose = useCallback((n: number | null) => {
    setChosen(n);
    setAsking(false);
    setMessage(null);
  }, []);
  const visit = useCallback(
    (next: StallId | null, n: number | null = null) => {
      setStall(next);
      choose(n);
    },
    [choose]
  );
  useEffect(() => market.current?.visit(stall), [stall, scene]);
  useEffect(() => market.current?.hold(chosen), [chosen, scene]);

  // The page below stays put, and the keyboard stays in here.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const { overflow } = document.documentElement.style;
    document.documentElement.style.overflow = "hidden";
    root.current?.focus();
    return () => {
      document.documentElement.style.overflow = overflow;
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        sfx("drawerClose");
        if (asking) setAsking(false);
        else if (stall) visit(null);
        else onClose();
      } else if (event.key === "Tab" && root.current) {
        const all = [...root.current.querySelectorAll<HTMLElement>("a[href], input, button:not(:disabled)")];
        const [first, last] = [all[0], all[all.length - 1]];
        const now = document.activeElement;
        if (event.shiftKey && (now === first || now === root.current)) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && now === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [asking, stall, visit, onClose, sfx]);

  // ---------------------------------------------------------------- the square
  const onPick = useCallback(
    (id: string, n: number | null) => {
      sfx(n === null ? "drawerOpen" : "select1");
      visit(id as StallId, n);
    },
    [visit, sfx]
  );
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let cancelled = false;
    const hour = new Date().getHours();
    void import("../world/market")
      .then(({ createMarket }) => {
        if (cancelled) return;
        market.current = createMarket(element, {
          still: reduced,
          evening: hour >= 19 || hour < 6,
          stalls: SCENE_STALLS,
          font: getComputedStyle(element).getPropertyValue("--font-pixel") || "monospace",
          picture: texture,
          onReady: () => setScene("ready"),
          onPick,
          onHover: setHovered,
        });
      })
      // No 3D: the signs and shelves work without it.
      .catch(() => !cancelled && setScene("none"));
    const onVisible = () => market.current?.setRunning(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      market.current?.dispose();
      market.current = null;
      setScene("loading");
    };
  }, [reduced, onPick]);

  // Keep the stall in the part of the window the panel leaves free.
  useEffect(() => {
    const element = panel.current;
    if (!stall || !element) {
      market.current?.setCover(0, 0, 0);
      return;
    }
    const measure = () => {
      const box = element.getBoundingClientRect();
      const below = box.width > window.innerWidth * 0.8;
      market.current?.setCover(below ? 0 : window.innerWidth - box.left, below ? window.innerHeight - box.top : 0, below ? 0 : signs.current?.getBoundingClientRect().bottom ?? 0);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [stall, scene]);

  // ---------------------------------------------------------------- buying
  async function buy(wanted: Product) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setAsking(false);
    setMessage({ kind: "wait", text: "Asking the shopkeeper..." });
    // One key for this purchase. Asking again with it never buys twice.
    const order = { key: newKey(), item: wanted.n, price: wanted.price };
    try {
      let result = await send<BuyResult>("POST", order);
      for (let i = 0; i < ASK_TIMES && result.state === "sent"; i++) {
        await pause(ASK_AGAIN_MS);
        result = await send<BuyResult>("POST", order);
      }
      if (result.store.items.length) setView(result.store);
      if (result.state === "done" && isName(wanted) && wanted.kind === "custom") {
        setView(await send<StoreView>("PUT", { tag }));
        setDraft(null);
      }
      if (result.state === "done") {
        market.current?.sell(wanted.n, wanted.price);
        sfx("challengeComplete");
        const later = result.store.you?.waiting.includes(wanted.n);
        setMessage({
          kind: "good",
          text: isName(wanted) ? "It's yours, and you're wearing it."
            : !later ? "It's in your inventory."
            : result.store.you?.playing ? "Make some room in your inventory and it's yours."
            : "It's waiting for you in the game.",
        });
      } else if (result.state === "refused") setMessage({ kind: "bad", text: result.note });
      else setMessage({ kind: "wait", text: "The server is slow to answer. Your order is in, no need to buy it again." });
    } catch (err: any) {
      setMessage({ kind: "bad", text: err.message });
      void load();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function change(work: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await work();
      sfx("select2");
    } catch (err: any) {
      setMessage({ kind: "bad", text: err.message });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  const wear = (style: NameStyle, on: boolean) => change(async () => {
    // Their own tag is a title and a plate at once.
    for (const kind of style.kind === "custom" ? (["title", "plate"] as const) : [style.kind]) {
      if (style.kind === "custom" && you?.[kind] !== style.n) continue;
      setView(await send<StoreView>("PUT", { kind, item: on ? style.n : 0 }));
    }
  });
  /// Puts on their own name tag, with what they have written by now.
  const writeTag = () => change(async () => {
    setView(await send<StoreView>("PUT", { tag }));
    setDraft(null);
  });

  const books = here.some(isBook);
  const trying = product && isName(product) ? (product.kind === "custom" ? written(product, { ...tag, text: tag.text || "Your words" }) : product) : null;
  const title = trying && trying.kind !== "plate" ? trying : you ? styleOf(you.title) : null;
  const plate = trying && trying.kind !== "title" ? trying : you ? styleOf(you.plate) : null;

  return (
    <div ref={root} role="dialog" aria-modal="true" aria-label="Store" tabIndex={-1} data-minecraft-ui className={styles.store} data-stall={stall ?? ""}>
      <canvas key={String(reduced)} ref={canvas} aria-hidden="true" className={styles.square} data-ready={scene === "ready"} />

      <header className={styles.top}>
        <button type="button" className={page.smallButton} data-ui-sound="drawerClose" onClick={() => (stall ? visit(null) : onClose())}>
          {stall ? "Back" : "Leave"}
        </button>
        <Purse you={you} signedOut={signedOut} loaded={!!view} shelves={shelves} onLeave={onClose} />
      </header>

      <nav ref={signs} aria-label="Stalls" className={styles.signs}>
        {STALLS.map((item, i) => (
          <button
            key={item.id}
            type="button"
            style={{ animationDelay: `${i * 70}ms` }}
            aria-pressed={item.id === stall}
            data-lit={item.id === hovered}
            data-ui-sound="drawerOpen"
            onClick={() => visit(item.id)}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={texture(item.icon)} alt="" className={page.pixel} />
            <span>{item.name}</span>
          </button>
        ))}
      </nav>

      {stall && (
        <section key={stall} ref={panel} data-writing={trying?.kind === "custom"} aria-label={STALLS.find((s) => s.id === stall)!.name} className={styles.panel}>
          {stall !== "names" && (
            <div className={styles.heading}>
              <h2>{STALLS.find((s) => s.id === stall)!.name}</h2>
              {books && (
                <button type="button" data-ui-sound="select1" onClick={() => document.getElementById("books")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" })}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={texture("item_enchanted_book")} alt="" width={26} height={26} className={page.pixel} />
                  Books
                </button>
              )}
            </div>
          )}
          {stall === "names" && <Nameplate username={you?.username ?? null} title={title} plate={plate} />}
          <div className={styles.shelves}>
            {sectionsOf(stall, here).map(({ heading, products }) => (
              <div key={heading ?? "all"} id={products.some(isBook) ? "books" : undefined}>
                {heading && <h3>{heading}</h3>}
                <ul className={styles.slots}>
                  {products.map((p) => (
                    <Slot key={p.n} product={p} you={you} chosen={p.n === chosen} onChoose={() => choose(p.n === chosen ? null : p.n)} />
                  ))}
                </ul>
                {trying?.kind === "custom" && products.some((p) => p.n === chosen) && (
                  <TagEditor
                    tag={tag}
                    onChange={(next) => {
                      setDraft(next);
                      setAsking(false);
                      setMessage(null);
                    }}
                  />
                )}
              </div>
            ))}
          </div>
          <div className={styles.counter} aria-live="polite">
            {product ? (
              <Counter
                product={product}
                view={view}
                signedOut={signedOut}
                asking={asking}
                busy={busy}
                message={message}
                onAsk={setAsking}
                onBuy={() => void buy(product)}
                tag={tag}
                onWrite={() => void writeTag()}
                onWear={(on) => isName(product) && void wear(product, on)}
                onLeave={onClose}
              />
            ) : (
              <p className={styles.hint}>Pick something.</p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

/// Who is shopping, and with how many gears.
function Purse({ you, signedOut, loaded, shelves, onLeave }: { you: Shopper | null; signedOut: boolean; loaded: boolean; shelves: Product[]; onLeave(): void }) {
  if (!you) {
    if (signedOut) {
      return (
        <a href={signInTo("store")} className={page.smallButton}>
          Sign in to shop
        </a>
      );
    }
    return loaded ? (
      <a href="#whitelist" onClick={onLeave} className={page.smallButton}>
        Whitelist yourself to shop
      </a>
    ) : null;
  }
  const waiting = you.waiting.flatMap((n) => shelves.find((p) => p.n === n && !isName(p)) ?? []);
  return (
    <div className={styles.purse}>
      <p>
        <Gear size={32} />
        <strong key={you.gears}>{you.gears}</strong>
        <span className={page.srOnly}>gears</span>
      </p>
      {waiting.length > 0 && (
        <div className={styles.waiting}>
          <span className={styles.waitingLabel}>Waiting in the game</span>
          <ul>
            {waiting.slice(0, 6).map(
              (item, i) =>
                !isName(item) && (
                  <li key={i}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={pictureUrl(item)} alt={item.name} title={item.name} className={page.pixel} />
                  </li>
                )
            )}
            {waiting.length > 6 && <li>+{waiting.length - 6}</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

function Slot({ product, you, chosen, onChoose }: { product: Product; you: Shopper | null; chosen: boolean; onChoose(): void }) {
  const owned = !!you?.owned.includes(product.n);
  const worn = isWorn(you, product);
  return (
    <li>
      <button type="button" className={styles.slot} aria-pressed={chosen} aria-label={`${product.name}, ${owned ? "yours" : `${product.price} gears`}`} data-owned={owned} data-book={isBook(product)} data-ui-sound="select1" onClick={onChoose}>
        {isName(product) && product.kind !== "custom" ? (
          <NameTag style={product} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={isName(product) ? texture("item_name_tag") : pictureUrl(product)} alt="" className={page.pixel} />
        )}
        {isBook(product) && <span className={styles.spell}>{shortName(product)}</span>}
        {!isName(product) && product.count > 1 && <span className={styles.count}>{product.count}</span>}
      </button>
      <span className={styles.price} data-poor={!owned && !!you && you.gears < product.price}>
        {owned ? (worn ? "Wearing" : "Yours") : (
          <>
            <Gear size={18} />
            {product.price}
          </>
        )}
      </span>
    </li>
  );
}

function Counter({
  product, view, signedOut, asking, busy, message, tag, onAsk, onBuy, onWear, onWrite, onLeave,
}: {
  product: Product;
  view: StoreView | null;
  signedOut: boolean;
  asking: boolean;
  busy: boolean;
  message: Message | null;
  tag: Tag;
  onAsk(asking: boolean): void;
  onBuy(): void;
  onWear(on: boolean): void;
  onWrite(): void;
  onLeave(): void;
}) {
  const you = view?.you ?? null;
  const owned = !!you?.owned.includes(product.n);
  const worn = isWorn(you, product);
  const custom = isName(product) && product.kind === "custom";
  const problem = custom ? tagProblem(tag.text) : null;
  const same = !!you?.tag && you.tag.text === tag.text && you.tag.color === tag.color && you.tag.board === tag.board;
  const coming = !!you && !isName(product) && !!product.trail && you.waiting.includes(product.n);
  const weekly = !isName(product) && !!product.weekly;
  const info = isName(product)
    ? custom ? "Change it whenever you like."
      : product.kind === "title" ? "In front of your name in chat" : "Above your head, with your title"
    : product.info;
  const short = you ? product.price - you.gears : 0;
  const blocked =
    !view || !you ? null
    : !view.open ? "The store is closed right now."
    : coming ? "This one is waiting for you in the game."
    : weekly && you.special > 0 ? `One special item a week. Your next one is in ${soon(you.special)}.`
    : short > 0 ? `You need ${short} more. Quests and bounties pay gears.`
    : problem ? (tag.text ? problem : "Write something first.")
    : null;

  return (
    <>
      <div className={styles.about}>
        <h3>{product.name}</h3>
        <p>{info}</p>
      </div>
      {message && (
        <p className={styles.message} data-kind={message.kind}>
          {message.text}
        </p>
      )}
      {owned ? (
        custom && !(same && worn) ? (
          <button type="button" className={page.smallButton} disabled={busy || !!problem} onClick={onWrite}>
            {same ? "Wear" : "Save"}
          </button>
        ) : isName(product) ? (
          <button type="button" className={page.smallButton} disabled={busy} onClick={() => onWear(!worn)}>
            {worn ? "Take off" : "Wear"}
          </button>
        ) : (
          !message && <p className={styles.message}>This one is yours. Wear it from /menu in the game.</p>
        )
      ) : !you ? (
        !view?.open && view ? (
          <p className={styles.message}>The store is closed right now.</p>
        ) : signedOut ? (
          <a href={signInTo("store")} className={page.smallButton}>
            Sign in to buy
          </a>
        ) : (
          view && (
            <a href="#whitelist" onClick={onLeave} className={page.smallButton}>
              Whitelist yourself to buy
            </a>
          )
        )
      ) : blocked ? (
        !message && <p className={styles.message}>{blocked}</p>
      ) : asking ? (
        <div className={styles.confirm}>
          <button type="button" className={page.primaryButton} disabled={busy} onClick={onBuy}>
            Pay {product.price} <Gear size={28} />
          </button>
          <button type="button" className={page.button} data-ui-sound="release" onClick={() => onAsk(false)}>
            Not now
          </button>
        </div>
      ) : (
        <button type="button" className={page.primaryButton} disabled={busy} onClick={() => onAsk(true)}>
          Buy for {product.price} <Gear size={28} />
        </button>
      )}
    </>
  );
}
