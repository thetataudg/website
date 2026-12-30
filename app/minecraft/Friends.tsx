"use client";

// Whitelisting friends from outside the chapter for a few days.
import { FormEvent, useEffect, useRef, useState } from "react";

import { MAX_GUEST_DAYS, MAX_GUESTS } from "@/lib/minecraft/guests";
import Chunks from "./Chunks";
import Duration, { type Unit } from "./Duration";
import styles from "./minecraft.module.css";
import { hasHat } from "./skin";
import { api, type AccountState, type Friend, type MinecraftStatus } from "./types";
import type { Membership } from "./useMembership";

export const STATES: Record<AccountState, string> = {
  active: "Whitelisted",
  adding: "Waiting for server",
  missing: "Removed on server",
};

const WAITING_POLL_MS = 15_000;

const until = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });

export default function Friends({ friends, membership }: { friends: Friend[]; membership: Membership }) {
  const { setStatus, load } = membership;
  const [username, setUsername] = useState("");
  const [amount, setAmount] = useState(String(MAX_GUEST_DAYS));
  const [unit, setUnit] = useState<Unit>("days");
  const [error, setError] = useState("");
  /// "add", or the id of the friend being removed.
  const [busy, setBusy] = useState<string | null>(null);

  const waiting = friends.some((friend) => friend.state === "adding");
  useEffect(() => {
    if (!waiting || busy) return;
    const timer = setInterval(() => void load(), WAITING_POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, busy, load]);

  async function change(kind: string, path: string, init: RequestInit) {
    if (busy) return;
    setBusy(kind);
    setError("");
    try {
      setStatus(await api<MinecraftStatus>(path, init));
      if (kind === "add") setUsername("");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!username.trim()) return;
    void change("add", "/api/minecraft/friends", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: username.trim(),
        hours: Number(amount) * (unit === "days" ? 24 : 1),
      }),
    });
  }

  return (
    <div id="friends" className={`${styles.panel} ${styles.friends}`}>
      <div>
        <h3>Whitelist a friend</h3>
        <p>
          {MAX_GUESTS} friends max, up to {MAX_GUEST_DAYS} days.
        </p>
      </div>

      {friends.length > 0 && (
        <ul className={styles.friendList}>
          {friends.map((friend) => (
            <li key={friend.id}>
              <Face src={`/api/minecraft/friends/${friend.id}/skin`} />
              <div className={styles.friendInfo}>
                <p className={styles.playerName}>{friend.username}</p>
                <p className={styles.state} data-state={friend.state}>
                  {STATES[friend.state]}
                </p>
                <p className={styles.note}>Until {until(friend.expiresAt)}</p>
              </div>
              <button
                type="button"
                className={styles.button}
                aria-label={`Remove ${friend.username}`}
                disabled={!!busy}
                onClick={() =>
                  void change(friend.id, `/api/minecraft/friends?id=${friend.id}`, { method: "DELETE" })
                }
              >
                {busy === friend.id ? "Removing..." : "Remove"}
              </button>
            </li>
          ))}
        </ul>
      )}

      {friends.length < MAX_GUESTS && (
        <form onSubmit={submit} className={`${styles.form} ${styles.friendForm}`}>
          <div>
            <label htmlFor="friend-username">Java username</label>
            <input
              id="friend-username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              maxLength={16}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={!!busy}
              aria-describedby={error ? "friend-error" : undefined}
            />
          </div>
          <div>
            <label htmlFor="friend-amount">How long</label>
            <Duration
              id="friend-amount"
              amount={amount}
              unit={unit}
              disabled={!!busy}
              onChange={(nextAmount, nextUnit) => {
                setAmount(nextAmount);
                setUnit(nextUnit);
              }}
            />
          </div>
          <button type="submit" className={styles.primaryButton} disabled={!!busy || !username.trim()}>
            {busy === "add" ? "Adding..." : "Whitelist"}
          </button>
        </form>
      )}

      {error && (
        <p id="friend-error" role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}

/// The front of the head from a skin image. The question mark is only for
/// when there is no skin to load.
function Face({ src }: { src: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"loading" | "drawn" | "failed">("loading");

  useEffect(() => {
    setState("loading");
    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      const context = canvas.current?.getContext("2d");
      if (cancelled || !context) return;
      context.clearRect(0, 0, 8, 8);
      context.drawImage(image, 8, 8, 8, 8, 0, 0, 8, 8);
      if (hasHat(image)) context.drawImage(image, 40, 8, 8, 8, 0, 0, 8, 8);
      setState("drawn");
    };
    image.onerror = () => !cancelled && setState("failed");
    image.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);

  return (
    <span aria-hidden="true" className={styles.face}>
      <canvas ref={canvas} width={8} height={8} className={styles.pixel} hidden={state !== "drawn"} />
      {state === "loading" && <Chunks />}
      {state === "failed" && "?"}
    </span>
  );
}
