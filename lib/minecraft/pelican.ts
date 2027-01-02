// lib/minecraft/pelican.ts
// The chapter's Minecraft server, through the Pelican panel's client API.
//
// Needs three variables. Without them the page still works and requests wait
// as "adding" until they are set:
//   PELICAN_URL        https://pelican.roen.us
//   PELICAN_SERVER_ID  the short id in the panel's address, e.g. fcf602d7
//   PELICAN_API_KEY    a client API key from a panel account that can send
//                      console commands and read files on that server
import { isUsername, normalizeUuid } from "@/lib/minecraft/username";

const TIMEOUT_MS = 6000;

export interface WhitelistEntry {
  uuid: string;
  name: string;
}

/// The panel answered, and the answer was no. Anything else that goes wrong
/// (a timeout, say) leaves open whether a command got through.
export class PelicanError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function config() {
  const url = process.env.PELICAN_URL?.trim().replace(/\/+$/, "");
  const key = process.env.PELICAN_API_KEY?.trim();
  const server = process.env.PELICAN_SERVER_ID?.trim();
  return url && key && server ? { url, key, server } : null;
}

export function pelicanConfigured(): boolean {
  return config() !== null;
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const c = config();
  if (!c) throw new Error("Pelican is not configured");
  const res = await fetch(
    `${c.url}/api/client/servers/${encodeURIComponent(c.server)}${path}`,
    {
      ...init,
      cache: "no-store",
      // The key must never follow a redirect to some other host.
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${c.key}`,
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
    }
  );
  // 502 here is Pelican's way of saying the server is switched off.
  if (!res.ok) throw new PelicanError(`Pelican answered ${res.status} to ${path.split("?")[0]}`, res.status);
  return res;
}

async function command(text: string): Promise<void> {
  await call("/command", { method: "POST", body: JSON.stringify({ command: text }) });
}

function safeName(name: string): string {
  if (!isUsername(name)) throw new Error("Refusing to send an invalid username");
  return name;
}

export async function whitelistAdd(name: string): Promise<void> {
  await command(`whitelist add ${safeName(name)}`);
}

/// Also ends a session in progress: coming off the list does not do that on
/// its own unless the server has enforce-whitelist on.
export async function whitelistRemove(name: string): Promise<void> {
  await command(`whitelist remove ${safeName(name)}`);
  await command(`kick ${safeName(name)}`);
}

/// Makes a friend a Visitor, which turns their name pink. The team and the
/// rank score come from the server's `ttdg_ranks` data pack. It reads the score
/// to restore the color after something else, like going AFK, takes the team.
export async function visitorAdd(name: string): Promise<void> {
  const player = safeName(name);
  await command(`scoreboard players set ${player} ttdg_rank 1`);
  await command(`team join visitor ${player}`);
}

/// The data pack puts anyone without a rank or a team on the member team.
export async function visitorRemove(name: string): Promise<void> {
  const player = safeName(name);
  await command(`scoreboard players reset ${player} ttdg_rank`);
  await command(`team leave ${player}`);
}

/// A line in everybody's chat, marked as coming from the website. The text is
/// a quoted string inside the command, so nothing in it can run.
export async function sayInGame(name: string, message: string): Promise<void> {
  const line = [
    "",
    { text: "[Website] ", color: "gold" },
    { text: `<${name}> `, color: "white" },
    { text: message, color: "white" },
  ];
  await command(`tellraw @a ${JSON.stringify(line)}`);
}

export async function readWhitelist(): Promise<WhitelistEntry[]> {
  const res = await call("/files/contents?file=whitelist.json");
  const entries = JSON.parse(await res.text());
  if (!Array.isArray(entries)) throw new Error("whitelist.json is not a list");
  return entries.map((entry) => ({
    uuid: normalizeUuid(entry?.uuid),
    name: String(entry?.name ?? ""),
  }));
}

// The store. These commands come from the menu mod and only work from the
// console. Names, ids and numbers are checked here as well, so nothing else
// can end up in the line.

const safeId = (id: string, pattern: RegExp) => {
  if (!pattern.test(id)) throw new Error("Refusing to send an invalid id");
  return id;
};
const safeNumber = (value: number) => {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Refusing to send an invalid number");
  return value;
};

/// Asking twice with the same `order` sells once. `at`, in seconds, is when
/// it was placed: the game turns down one that is more than ten minutes old.
export async function storeBuy(o: {
  order: string;
  uuid: string;
  username: string;
  item: number;
  price: number;
  at: number;
}): Promise<void> {
  const order = safeId(o.order, /^[0-9a-f]{24}$/);
  const uuid = safeId(o.uuid, /^[0-9a-f]{32}$/);
  await command(
    `ttdgstore buy ${order} ${uuid} ${safeName(o.username)} ${safeNumber(o.item)} ${safeNumber(o.price)} ${safeNumber(o.at)}`
  );
}

export async function storeWear(o: { uuid: string; kind: "title" | "plate"; item: number }): Promise<void> {
  const uuid = safeId(o.uuid, /^[0-9a-f]{32}$/);
  await command(`ttdgstore wear ${uuid} ${o.kind === "title" ? "title" : "plate"} ${safeNumber(o.item)}`);
}

/// Somebody's own words on their name tag. They go as hex, so no letter of
/// them can mean anything to the console.
export async function storeTag(o: { uuid: string; text: string; color: string; board: string }): Promise<void> {
  const uuid = safeId(o.uuid, /^[0-9a-f]{32}$/);
  const text = safeId(Buffer.from(o.text, "latin1").toString("hex"), /^([0-9a-f]{2}){2,16}$/);
  const [color, board] = [o.color, o.board].map((value) => safeId(value, /^#[0-9a-f]{6}$/).slice(1));
  await command(`ttdgstore tag ${uuid} ${text} ${color} ${board}`);
}

/// What the game last wrote down about the store.
export async function readStoreFile(): Promise<unknown> {
  const res = await call("/files/contents?file=ttdg-store/state.json");
  return JSON.parse(await res.text());
}
