// lib/minecraft/sync.ts
// Makes the server's whitelist match `MinecraftAccount`.
//
// Runs right after a member changes something and every few minutes from the
// in-process scheduler. A console command returns nothing, so success is read
// back from whitelist.json rather than assumed.
//
// Only accounts with a row here are ever touched. Anyone an operator
// whitelisted by hand stays.
import logger from "@/lib/logger";
import Member from "@/lib/models/Member";
import MinecraftAccount from "@/lib/models/MinecraftAccount";
import { expireGuests } from "@/lib/minecraft/accounts";
import { ELIGIBLE_STATUSES } from "@/lib/minecraft/eligibility";
import { settleOrders } from "@/lib/minecraft/store";
import {
  pelicanConfigured,
  readWhitelist,
  visitorAdd,
  visitorRemove,
  whitelistAdd,
  whitelistRemove,
} from "@/lib/minecraft/pelican";

/// How long to wait for the server to write the file, per look.
const CONFIRM_DELAYS_MS = [400, 800, 1500];

export interface SyncReport {
  added: number;
  removed: number;
  missing: number;
  waiting: number;
}

/// One at a time. Production is a single process, and two runs interleaving
/// an add and a remove of the same account could confirm the wrong one.
let queue: Promise<unknown> = Promise.resolve();

export function syncWhitelist(): Promise<SyncReport> {
  const run = queue.then(runSync, runSync);
  queue = run.catch(() => {});
  return run;
}

async function runSync(): Promise<SyncReport> {
  const report: SyncReport = { added: 0, removed: 0, missing: 0, waiting: 0 };
  await expireGuests();
  if (!pelicanConfigured()) return report;

  const rows = await MinecraftAccount.find({}).lean<any[]>();
  if (!rows.length) return report;

  let listed = new Map((await readWhitelist()).map((e) => [e.uuid, e.name]));
  const isDone = (row: any) =>
    row.state === "adding" ? listed.has(row.uuid) : !listed.has(row.uuid);

  // Taken off on the server itself. Left off, and the member is told.
  for (const row of rows) {
    if (row.state !== "active" || listed.has(row.uuid)) continue;
    const result = await MinecraftAccount.updateOne(
      { _id: row._id, state: "active" },
      { $set: { state: "missing", lastSyncedAt: new Date() } }
    );
    report.missing += result.modifiedCount;
  }

  // Before the whitelist, so a friend is already pink when they first join.
  for (const row of rows) {
    const isGuest = !!row.guestOf;
    if (isGuest === !!row.visitor) continue;
    if (isGuest) await visitorAdd(row.username);
    else await visitorRemove(row.username);
    await MinecraftAccount.updateOne(
      { _id: row._id, guestOf: row.guestOf ?? null },
      { $set: { visitor: isGuest } }
    );
  }

  let open = rows.filter((r) => r.state === "adding" || r.state === "removing");
  const toSend = open.filter((row) => !isDone(row));
  for (const row of toSend) {
    // The server matches a removal on the name it has, which is the old one
    // if the player has renamed since.
    if (row.state === "adding") await whitelistAdd(row.username);
    else await whitelistRemove(listed.get(row.uuid) || row.username);
  }

  for (let look = 0; open.length; look++) {
    if (look > 0 || toSend.length) {
      if (look >= CONFIRM_DELAYS_MS.length) break;
      await new Promise((resolve) => setTimeout(resolve, CONFIRM_DELAYS_MS[look]));
      listed = new Map((await readWhitelist()).map((e) => [e.uuid, e.name]));
    }
    for (const row of open.filter(isDone)) {
      // Matching on state: the member may have changed their mind meanwhile,
      // and the next run picks that up.
      if (row.state === "adding") {
        const result = await MinecraftAccount.updateOne(
          { _id: row._id, state: "adding" },
          { $set: { state: "active", lastSyncedAt: new Date() } }
        );
        report.added += result.modifiedCount;
      } else {
        const result = await MinecraftAccount.deleteOne({ _id: row._id, state: "removing" });
        report.removed += result.deletedCount;
      }
    }
    open = open.filter((row) => !isDone(row));
  }
  report.waiting = open.length;
  return report;
}

/// Releases accounts whose member was removed, or no longer exists, and the
/// friends they brought.
export async function revokeIneligible(): Promise<number> {
  const owned = await MinecraftAccount.find({
    $or: [{ memberId: { $ne: null } }, { guestOf: { $ne: null } }],
  })
    .select("memberId guestOf")
    .lean<any[]>();
  if (!owned.length) return 0;
  const eligible = await Member.find({
    _id: { $in: owned.map((row) => row.memberId ?? row.guestOf) },
    status: { $in: ELIGIBLE_STATUSES },
  })
    .select("_id")
    .lean<any[]>();
  const keep = new Set(eligible.map((m) => m._id.toString()));
  const drop = owned.filter((row) => !keep.has((row.memberId ?? row.guestOf).toString()));
  for (const row of drop) {
    await MinecraftAccount.updateOne(
      { _id: row._id, memberId: row.memberId ?? null, guestOf: row.guestOf ?? null },
      { $set: { memberId: null, guestOf: null, expiresAt: null, state: "removing" } }
    );
  }
  return drop.length;
}

/// The scheduler's job.
export async function runMinecraftJob() {
  const revoked = await revokeIneligible();
  const report = await syncWhitelist();
  const orders = await settleOrders().catch((err: any) => {
    logger.warn({ err: err?.message }, "Open store orders were not settled, will retry");
    return 0;
  });
  return { revoked, orders, ...report };
}

/// For the request path: the row is saved, so an unreachable server only
/// means the member waits. The scheduler tries again.
export async function syncQuietly(): Promise<void> {
  try {
    await syncWhitelist();
  } catch (err: any) {
    logger.warn({ err: err?.message }, "Minecraft whitelist sync failed, will retry");
  }
}
