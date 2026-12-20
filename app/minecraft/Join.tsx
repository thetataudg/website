"use client";

// Getting on the whitelist, and the two steps after it.
import { FormEvent, useEffect, useState } from "react";

import Character from "./Character";
import CopyAddress from "./CopyAddress";
import { useGame } from "./game";
import styles from "./minecraft.module.css";
import Online from "./Online";
import { api, type AccountState, type MinecraftStatus, type ServerInfo } from "./types";
import { signInTo, type Membership } from "./useMembership";

/// How often to look again while the server has not confirmed an add.
const WAITING_POLL_MS = 15_000;

const STATES: Record<AccountState, string> = {
  active: "Whitelisted",
  adding: "Waiting for server",
  missing: "Removed on server",
};

export default function Join({
  server,
  address,
  membership,
}: {
  server: ServerInfo | null;
  address: string;
  membership: Membership;
}) {
  const { award } = useGame();
  const { status, signedOut, error: loadError, setStatus, load } = membership;
  const [error, setError] = useState("");
  const [username, setUsername] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);

  const account = status?.account ?? null;
  useEffect(() => {
    // Not during a change, or an old answer could land on top of the new one.
    if (account?.state !== "adding" || busy) return;
    const timer = setInterval(() => void load(), WAITING_POLL_MS);
    return () => clearInterval(timer);
  }, [account?.state, busy, load]);

  useEffect(() => {
    if (account?.state === "active") award("whitelist");
  }, [account?.state, award]);

  async function change(kind: "save" | "remove", init: RequestInit) {
    if (busy) return;
    setBusy(kind);
    setError("");
    try {
      setStatus(await api<MinecraftStatus>("/api/minecraft", init));
      setEditing(false);
      setUsername("");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  }

  const save = (name: string) =>
    change("save", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: name }),
    });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (username.trim()) void save(username.trim());
  }

  const showForm = !!status?.eligible && (!account || editing);

  return (
    <section id="whitelist" className={`${styles.layer} ${styles.deep}`}>
      <div className={styles.inner}>
        <h2 className={styles.heading}>Whitelist yourself</h2>
        <div className={styles.join}>
          <div className={`${styles.panel} ${styles.whitelist}`}>
            <Character username={account?.username ?? null} />
            <div className={styles.whitelistBody}>
              {!status && !signedOut && !loadError && <p>Loading...</p>}
              {signedOut && (
                <>
                  <p>Sign in with your chapter account to add your Minecraft username.</p>
                  <a href={signInTo("whitelist")} className={styles.primaryButton}>
                    Sign in
                  </a>
                </>
              )}
              {loadError && !status && !signedOut && (
                <>
                  <p role="alert">{loadError}</p>
                  <button type="button" className={styles.button} onClick={() => void load()}>
                    Try again
                  </button>
                </>
              )}
              {status && !status.eligible && (
                <p>Only active members and alumni can join the server.</p>
              )}

              {account && (
                <div>
                  <p className={styles.playerName}>{account.username}</p>
                  <p className={styles.state} data-state={account.state}>
                    {STATES[account.state]}
                  </p>
                  {account.state === "adding" && (
                    <p className={styles.note}>
                      The server hasn&apos;t confirmed this yet. It keeps trying on its own.
                    </p>
                  )}
                </div>
              )}

              {showForm && (
                <form onSubmit={submit} className={styles.form}>
                  <label htmlFor="minecraft-username">Java username</label>
                  <input
                    id="minecraft-username"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    maxLength={16}
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    disabled={!!busy}
                    aria-describedby={error ? "minecraft-error" : undefined}
                  />
                  <div className={styles.actions}>
                    <button
                      type="submit"
                      className={styles.primaryButton}
                      disabled={!!busy || !username.trim()}
                    >
                      {busy === "save" ? "Adding..." : account ? "Save" : "Whitelist me"}
                    </button>
                    {account && (
                      <button
                        type="button"
                        className={styles.button}
                        data-ui-sound="drawerClose"
                        disabled={!!busy}
                        onClick={() => {
                          setEditing(false);
                          setError("");
                        }}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
              )}

              {account && !editing && (
                <div className={styles.actions}>
                  {status?.eligible && account.state === "missing" && (
                    <button
                      type="button"
                      className={styles.primaryButton}
                      disabled={!!busy}
                      onClick={() => void save(account.username)}
                    >
                      {busy === "save" ? "Adding..." : "Add me again"}
                    </button>
                  )}
                  {status?.eligible && (
                    <button
                      type="button"
                      className={styles.button}
                      data-ui-sound="drawerOpen"
                      disabled={!!busy}
                      onClick={() => setEditing(true)}
                    >
                      Change username
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.button}
                    disabled={!!busy}
                    onClick={() => void change("remove", { method: "DELETE" })}
                  >
                    {busy === "remove" ? "Removing..." : "Remove"}
                  </button>
                </div>
              )}

              {error && (
                <p id="minecraft-error" role="alert" className={styles.error}>
                  {error}
                </p>
              )}
            </div>
          </div>

          <div className={styles.steps}>
            <h3>Then join the game</h3>
            <ol>
              <li>Open Minecraft: Java Edition, version {server?.version ?? "26.3"}.</li>
              <li>Go to Multiplayer, then Add Server.</li>
              <li>Paste in the server address.</li>
            </ol>
            <CopyAddress address={address} />
          </div>
        </div>

        <Online server={server} />
      </div>
    </section>
  );
}
