// lib/minecraft/store.ts
// The Minecraft store. People pay with the gears they earned in the game.
//
// The game server keeps the gears, the prices and who owns what, and it alone
// decides. This side checks who is asking, writes down the order, sends one
// console command, and reads the answer from a file the game writes
// (ttdg-store/state.json, from the menu mod). Nothing a browser sends reaches
// the command except a whole number for the item and one for the price, and
// the words of a name tag as hex.
import { HttpError, badRequest, forbidden } from "@/lib/httpError";
import logger from "@/lib/logger";
import { accountFor } from "@/lib/minecraft/accounts";
import { isEligible } from "@/lib/minecraft/eligibility";
import { isTag, tagProblem } from "@/lib/minecraft/nameTag";
import { PelicanError, pelicanConfigured, readStoreFile, storeBuy, storeTag, storeWear } from "@/lib/minecraft/pelican";
import type { Kind, NameStyle, ShopItem, StoreView, Tag } from "@/lib/minecraft/storeTypes";
import MinecraftOrder from "@/lib/models/MinecraftOrder";
import { rateLimit } from "@/lib/rateLimit";

interface Player {
  name: string;
  gears: number;
  online: boolean;
  /// Minutes until the next special item.
  special: number;
  trails: number[];
  owned: number[];
  title: number;
  plate: number;
  tag?: Tag;
  waiting: number[];
  orders: Record<string, { ok: boolean; note: string }>;
}
interface State {
  open: boolean;
  players: Record<string, Player>;
  /// By name, for people who have gears but have not been in the store yet.
  scores: Record<string, number>;
  items: ShopItem[];
  names: NameStyle[];
}

const CACHE_MS = 3000;
/// How long to wait for the game's answer, per look.
const ANSWER_DELAYS_MS = [150, 350, 700, 1200, 2000];
/// Until then the request that placed the order is still on it.
const SETTLE_AFTER_MS = 15_000;

const unreachable = () => new HttpError(424, "Can't reach the server right now. Nothing was charged.");

let cached: { at: number; state: Promise<State | null> } | null = null;

/// Null while the game server has no store, or can't be reached.
function readState(fresh = false): Promise<State | null> {
  if (fresh || !cached || Date.now() - cached.at > CACHE_MS) {
    cached = {
      at: Date.now(),
      state: readStoreFile().catch((err) => {
        logger.warn({ err: err?.message }, "Could not read the Minecraft store");
        return null;
      }) as Promise<State | null>,
    };
  }
  return cached.state;
}

function viewOf(state: State | null, account: { uuid: string; username: string } | null): StoreView {
  if (!state) return { open: false, items: [], names: [], you: null };
  const view = { open: state.open, items: state.items, names: state.names };
  if (!account) return { ...view, you: null };
  const player = state.players[account.uuid];
  const trails = new Set(player?.trails);
  return {
    ...view,
    you: {
      username: account.username,
      gears: player?.gears ?? state.scores[account.username] ?? 0,
      playing: player?.online ?? false,
      special: player?.special ?? 0,
      owned: [
        ...(player?.owned ?? []),
        ...state.items.filter((item) => item.trail && trails.has(item.trail)).map((item) => item.n),
      ],
      title: player?.title ?? 0,
      plate: player?.plate ?? 0,
      tag: player?.tag ?? null,
      waiting: player?.waiting ?? [],
    },
  };
}

/// Only an account that is on the whitelist, so a name nobody has confirmed
/// can't be used to look at somebody's gears.
async function shopperFor(member: any) {
  if (!isEligible(member)) return null;
  const account = await accountFor(member._id);
  return account?.state === "active" ? { uuid: account.uuid, username: account.username } : null;
}

export async function storeFor(member: any | null): Promise<StoreView> {
  const [state, account] = await Promise.all([readState(), member ? shopperFor(member) : null]);
  return viewOf(state, account);
}

async function requireShopper(member: any) {
  if (!isEligible(member)) throw forbidden("Only active members and alumni can shop here.");
  if (!rateLimit(`minecraft-store:${member._id}`, 20, 60).ok) {
    throw new HttpError(429, "Slow down a little. Try again in a minute.");
  }
  const account = await shopperFor(member);
  if (!account) throw forbidden("Whitelist your Minecraft account first.");
  if (!pelicanConfigured()) throw unreachable();
  return account;
}

const wholeNumber = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) > 0 && (value as number) < 1_000_000;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let indexes: Promise<unknown> | null = null;
function ensureIndexes() {
  indexes ??= MinecraftOrder.createIndexes().catch((err: unknown) => {
    indexes = null;
    throw err;
  });
  return indexes;
}

export interface BuyResult {
  state: "sent" | "done" | "refused";
  note: string;
  store: StoreView;
}

export async function buy(member: any, input: { key?: unknown; item?: unknown; price?: unknown }): Promise<BuyResult> {
  const account = await requireShopper(member);
  const { key, item, price } = input;
  if (typeof key !== "string" || !/^[0-9a-f]{32}$/.test(key)) throw badRequest("Reload the page and try again.");
  if (!wholeNumber(item) || !wholeNumber(price)) throw badRequest("Pick something to buy.");
  await ensureIndexes();

  // Before anything else: was this very click already handled?
  const seen = await MinecraftOrder.findOne({ memberId: member._id, key }).lean<any>();
  if (seen) return answerFor(seen, account);

  const state = await readState(true);
  if (!state) throw unreachable();
  if (!state.open) throw new HttpError(409, "The store is closed right now.");
  const wanted = [...state.items, ...state.names].find((entry) => entry.n === item);
  if (!wanted) throw new HttpError(409, "That is not for sale anymore.");
  if (wanted.price !== price) throw new HttpError(409, "The price changed. Nothing was charged.");

  let order: any;
  try {
    order = (await MinecraftOrder.create({ memberId: member._id, key, ...account, item, price })).toObject();
  } catch (err: any) {
    if (err?.code !== 11000) throw err;
    // The same request twice at the same moment. The other one sends it.
    order = await MinecraftOrder.findOne({ memberId: member._id, key }).lean<any>();
    return answerFor(order, account);
  }

  try {
    await send(order);
  } catch (err: any) {
    logger.warn({ err: err?.message, order: String(order._id) }, "A store order did not reach the game server");
    // The panel said no, so the game never saw it. Without any answer it may
    // have: the order stays open and settleOrders asks again with the same id.
    if (err instanceof PelicanError) {
      await finish(order, { ok: false, note: "Can't reach the server right now. Nothing was charged." });
      throw unreachable();
    }
  }
  return answerFor(order, account);
}

async function send(order: any) {
  await storeBuy({
    order: String(order._id),
    uuid: order.uuid,
    username: order.username,
    item: order.item,
    price: order.price,
    at: Math.floor(new Date(order.createdAt).getTime() / 1000),
  });
}

async function finish(order: any, answer: { ok: boolean; note: string }) {
  const changes = { state: answer.ok ? "done" : "refused", note: answer.note };
  await MinecraftOrder.updateOne({ _id: order._id, state: "sent" }, { $set: changes });
  Object.assign(order, changes);
}

/// Waits a few seconds for the game to say how it went.
async function answerFor(order: any, account: { uuid: string; username: string }): Promise<BuyResult> {
  let state = await readState(order.state === "sent");
  for (let look = 0; order.state === "sent"; look++) {
    const answer = state?.players[order.uuid]?.orders[String(order._id)];
    if (answer) await finish(order, answer);
    else if (look >= ANSWER_DELAYS_MS.length) break;
    else {
      await pause(ANSWER_DELAYS_MS[look]);
      state = await readState(true);
    }
  }
  return { state: order.state, note: order.note, store: viewOf(state, account) };
}

/// For orders whose answer never came back. Asking again is safe: the game
/// knows the id if it already sold it, and turns down one that is too old.
export async function settleOrders(): Promise<number> {
  if (!pelicanConfigured()) return 0;
  const open = await MinecraftOrder.find({
    state: "sent",
    createdAt: { $lt: new Date(Date.now() - SETTLE_AFTER_MS) },
  })
    .limit(50)
    .lean<any[]>();
  let settled = 0;
  for (const order of open) {
    const known = (await readState(true))?.players[order.uuid]?.orders[String(order._id)];
    if (known) await finish(order, known);
    else {
      await send(order);
      await answerFor(order, order);
    }
    if (order.state !== "sent") settled++;
  }
  return settled;
}

/// Putting on, or taking off with 0, a title or plate that is already owned.
export async function wear(member: any, kind: unknown, item: unknown): Promise<StoreView> {
  const account = await requireShopper(member);
  if (kind !== "title" && kind !== "plate") throw badRequest("Pick a title or a name plate.");
  if (item !== 0 && !wholeNumber(item)) throw badRequest("Pick a title or a name plate.");
  const before = await readState(true);
  if (!before) throw unreachable();
  const player = before.players[account.uuid];
  if (item !== 0) {
    const style = before.names.find((entry) => entry.n === item && (entry.kind === kind || entry.kind === "custom"));
    if (!style || !player?.owned.includes(item)) throw forbidden("You don't have that one yet.");
  }
  if ((player?.[kind as Kind] ?? 0) === item) return viewOf(before, account);

  await storeWear({ uuid: account.uuid, kind, item }).catch((err) => {
    logger.warn({ err: err?.message }, "Could not change a name style in the game");
    throw new HttpError(424, "Can't reach the server right now. Try again in a minute.");
  });
  for (const delay of ANSWER_DELAYS_MS) {
    await pause(delay);
    const state = await readState(true);
    if (state && (state.players[account.uuid]?.[kind as Kind] ?? 0) === item) return viewOf(state, account);
  }
  throw new HttpError(424, "The server didn't answer. Try again in a minute.");
}

/// What a player's own name tag says, and its colors. Free once it is bought.
export async function writeTag(member: any, tag: any): Promise<StoreView> {
  const account = await requireShopper(member);
  const problem = tagProblem(tag?.text);
  if (problem) throw badRequest(problem);
  if (!isTag(tag)) throw badRequest("Pick a color from the list.");
  const wanted = { text: tag.text, color: tag.color, board: tag.board };
  const before = await readState(true);
  if (!before) throw unreachable();
  const custom = before.names.find((entry) => entry.kind === "custom");
  if (!custom || !before.players[account.uuid]?.owned.includes(custom.n)) throw forbidden("You don't have that one yet.");

  logger.info({ memberId: String(member._id), text: wanted.text }, "Minecraft name tag");
  await storeTag({ uuid: account.uuid, ...wanted }).catch((err) => {
    logger.warn({ err: err?.message }, "Could not change a name tag in the game");
    throw new HttpError(424, "Can't reach the server right now. Try again in a minute.");
  });
  for (const delay of ANSWER_DELAYS_MS) {
    await pause(delay);
    const state = await readState(true);
    const player = state?.players[account.uuid];
    const now = player?.tag;
    if (player?.title === custom.n && player.plate === custom.n && now?.text === wanted.text && now.color === wanted.color && now.board === wanted.board) {
      return viewOf(state, account);
    }
  }
  throw new HttpError(424, "The server didn't answer. Try again in a minute.");
}
