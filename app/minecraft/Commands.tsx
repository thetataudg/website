"use client";

// The teleport commands, and a line into the game's own chat.
import { FormEvent, useEffect, useRef, useState } from "react";

import { useGame } from "./game";
import styles from "./minecraft.module.css";
import { api, type ServerInfo } from "./types";
import { signInTo, type Membership } from "./useMembership";

interface Line {
  id: number;
  text: string;
  kind: "said" | "note" | "error";
}

// From the Teleport Commands mod, which the server runs.
const COMMANDS = [
  { run: "/warp spawn", does: "Takes you to the starting base" },
  { run: "/sethome dorm", does: "Saves where you're standing" },
  { run: "/home dorm", does: "Takes you back there" },
  { run: "/homes", does: "Lists the homes you've saved" },
  { run: "/tpa Steve", does: "Asks to teleport to a player" },
  { run: "/back", does: "Returns you to where you died" },
];
const MAX_MESSAGE = 200;

export default function Commands({ membership, server }: { membership: Membership; server: ServerInfo | null }) {
  const { award, sfx } = useGame();
  const [copied, setCopied] = useState("");

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(""), 2200);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy(command: string) {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(command);
      sfx("toast");
      award("command");
    } catch {
      /* it's on screen to type */
    }
  }

  return (
    <section className={`${styles.layer} ${styles.stone}`}>
      <div className={`${styles.inner} ${styles.commands}`}>
        <div>
          <h2 className={styles.heading}>Get around fast</h2>
          <ul className={styles.commandList}>
            {COMMANDS.map(({ run, does }) => (
              <li key={run}>
                <button type="button" onClick={() => void copy(run)} className={styles.command}>
                  <span className={styles.commandName}>{run}</span>
                  <span aria-live="polite">{copied === run ? "Copied! Paste it in game" : does}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div id="chat" className={styles.chatColumn}>
          <h2 className={styles.heading}>Say hi in game</h2>
          <Chat membership={membership} server={server} />
        </div>
      </div>
    </section>
  );
}

function reach(players: number | null) {
  if (players === null) return "Sent to the server";
  if (players === 0) return "Sent, but nobody's on to see it";
  return `Sent to ${players} ${players === 1 ? "player" : "players"}`;
}

function Chat({ membership, server }: { membership: Membership; server: ServerInfo | null }) {
  const { award, sfx } = useGame();
  const { status, signedOut } = membership;
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const nextId = useRef(0);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [lines]);

  const add = (text: string, kind: Line["kind"]) =>
    setLines((current) => [...current, { id: nextId.current++, text, kind }].slice(-40));

  async function send(event: FormEvent) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || busy) return;
    setBusy(true);
    try {
      const sent = await api<{ name: string; message: string; players: number | null }>("/api/minecraft/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      add(`[Website] <${sent.name}> ${sent.message}`, "said");
      add(reach(sent.players), "note");
      setDraft("");
      sfx("toast");
      award("chat");
    } catch (err: any) {
      add(err.message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.chat}>
      <div ref={log} role="log" aria-label="Chat" className={styles.chatLog}>
        <p data-kind="note">
          {server?.online === false
            ? "The server is offline right now."
            : "What you type here shows up in the game's chat."}
        </p>
        {lines.map((line) => (
          <p key={line.id} data-kind={line.kind}>
            {line.text}
          </p>
        ))}
      </div>
      {signedOut ? (
        <div className={styles.chatForm}>
          <a href={signInTo("chat")} className={styles.primaryButton}>
            Sign in to chat
          </a>
        </div>
      ) : status && !status.eligible ? (
        <p className={styles.chatForm}>Only active members and alumni can chat.</p>
      ) : (
        <form onSubmit={send} className={styles.chatForm}>
          <input
            aria-label="Message"
            placeholder="Say something"
            value={draft}
            maxLength={MAX_MESSAGE}
            autoComplete="off"
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className={styles.smallButton} disabled={busy || !status || !draft.trim()}>
            {busy ? "Sending" : "Send"}
          </button>
        </form>
      )}
    </div>
  );
}
