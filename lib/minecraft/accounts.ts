// lib/minecraft/accounts.ts
// Linking and releasing a member's Minecraft account. These only change what
// the whitelist should say; callers follow up with `syncQuietly`.
import { isValidObjectId } from "mongoose";
import { HttpError, badRequest, forbidden, notFound } from "@/lib/httpError";
import logger from "@/lib/logger";
import MinecraftAccount from "@/lib/models/MinecraftAccount";
import { isEligible } from "@/lib/minecraft/eligibility";
import { MAX_GUESTS, MAX_GUEST_HOURS } from "@/lib/minecraft/guests";
import type { MinecraftProfile } from "@/lib/minecraft/mojang";
import { pelicanConfigured, readWhitelist } from "@/lib/minecraft/pelican";
import { rateLimit } from "@/lib/rateLimit";

/// The address players type in. `play.ttdg.org` unless the host moves.
export function serverAddress(): string {
  return process.env.MINECRAFT_ADDRESS?.trim() || "play.ttdg.org";
}

/// What to tell people to play on while the server can't be asked.
export function serverVersion(): string {
  return process.env.MINECRAFT_VERSION?.trim() || "26.3";
}

/// The live map (BlueMap), once there is one. It loads inside the page, so it
/// has to be https.
export function mapUrl(): string | null {
  const url = process.env.MINECRAFT_MAP_URL?.trim();
  return url?.startsWith("https://") ? url : null;
}

/// The unique indexes are what stop two members claiming one account at the
/// same moment, so they have to exist before the first write.
let indexes: Promise<unknown> | null = null;
function ensureIndexes() {
  indexes ??= MinecraftAccount.createIndexes().catch((err: unknown) => {
    indexes = null;
    throw err;
  });
  return indexes;
}

const taken = () =>
  new HttpError(
    409,
    "That Minecraft account is already linked to another member."
  );

/// Every change is a lookup with Mojang and commands on the game server.
export function limitChanges(member: any) {
  const limit = rateLimit(`minecraft:${member._id}`, 10, 10 * 60);
  if (!limit.ok) {
    throw new HttpError(429, "That's a lot of changes. Try again in a few minutes.");
  }
}

/// What the page shows a signed-in member.
export async function statusFor(member: any) {
  const [account, guests] = await Promise.all([accountFor(member._id), guestsOf(member._id)]);
  return {
    address: serverAddress(),
    eligible: isEligible(member),
    account: account ? { username: account.username, state: account.state } : null,
    guests: guests.map((row) => ({
      id: String(row._id),
      username: row.username,
      state: row.state,
      expiresAt: row.expiresAt,
    })),
  };
}

export async function accountFor(memberId: any) {
  return MinecraftAccount.findOne({ memberId }).lean<any>();
}

export async function linkAccount(
  member: { _id: any; status?: string | null },
  profile: MinecraftProfile
) {
  if (!isEligible(member)) throw forbidden("Only active members and alumni can join the server.");
  await ensureIndexes();

  const current = await accountFor(member._id);
  if (current?.uuid === profile.uuid) {
    await MinecraftAccount.updateOne(
      { _id: current._id },
      {
        $set: {
          username: profile.username,
          state: current.state === "active" ? "active" : "adding",
        },
      }
    );
    return;
  }

  const owner = await MinecraftAccount.findOne({ uuid: profile.uuid }).lean<any>();
  // Taken off the list on the server itself frees the name for its real owner.
  if (owner?.memberId && owner.state !== "missing") throw taken();
  if (owner?.memberId) await releaseAccount(owner);

  // The old account goes first: a member can only hold one at a time.
  if (current) await releaseAccount(current);
  try {
    await MinecraftAccount.updateOne(
      { uuid: profile.uuid, memberId: null },
      // A friend on a visitor pass who joins the chapter keeps their account.
      {
        $set: {
          memberId: member._id,
          username: profile.username,
          state: "adding",
          guestOf: null,
          expiresAt: null,
        },
      },
      { upsert: true }
    );
  } catch (err: any) {
    if (err?.code !== 11000) throw err;
    // Somebody else got there between the check and the write. Put the old
    // account back rather than leaving the member with neither.
    if (current) {
      await MinecraftAccount.updateOne(
        { uuid: current.uuid, memberId: null },
        { $set: { memberId: member._id, username: current.username, state: "adding" } },
        { upsert: true }
      );
    }
    throw taken();
  }
}

async function releaseAccount(row: { _id: any; memberId: any }) {
  await MinecraftAccount.updateOne(
    { _id: row._id, memberId: row.memberId },
    { $set: { memberId: null, state: "removing" } }
  );
}

export async function unlinkMember(memberId: any) {
  const current = await accountFor(memberId);
  if (!current) throw notFound("You don't have a Minecraft account linked.");
  await releaseAccount(current);
}

// Friends: people outside the chapter a member vouches for, for a few days.

export async function guestsOf(memberId: any): Promise<any[]> {
  return MinecraftAccount.find({ guestOf: memberId, expiresAt: { $gt: new Date() } })
    .sort({ guestSlot: 1 })
    .lean<any[]>();
}

const RELEASE_GUEST = { $set: { guestOf: null, expiresAt: null, state: "removing" } };

/// Friends whose time is up come off, which frees their host's place.
export async function expireGuests(): Promise<number> {
  const result = await MinecraftAccount.updateMany(
    { guestOf: { $ne: null }, expiresAt: { $lte: new Date() } },
    RELEASE_GUEST
  );
  return result.modifiedCount;
}

export async function addGuest(
  member: { _id: any; status?: string | null },
  profile: MinecraftProfile,
  hours: unknown
) {
  if (!isEligible(member)) throw forbidden("Only active members and alumni can whitelist friends.");
  if (!Number.isInteger(hours) || (hours as number) < 1 || (hours as number) > MAX_GUEST_HOURS) {
    throw badRequest("Pick between 1 hour and 7 days.");
  }
  await ensureIndexes();
  await expireGuests();

  const onList = () => new HttpError(409, `${profile.username} is already on the whitelist.`);
  const row = await MinecraftAccount.findOne({ uuid: profile.uuid }).lean<any>();
  if (row?.memberId || row?.guestOf) throw onList();
  // Somebody an operator added by hand must not start expiring.
  if (!row && (await onServer(profile.uuid))) throw onList();

  const expiresAt = new Date(Date.now() + (hours as number) * 60 * 60 * 1000);
  for (let guestSlot = 0; guestSlot < MAX_GUESTS; guestSlot++) {
    try {
      await MinecraftAccount.updateOne(
        { uuid: profile.uuid, memberId: null, guestOf: null },
        {
          $set: {
            guestOf: member._id,
            guestSlot,
            expiresAt,
            username: profile.username,
            state: "adding",
          },
        },
        { upsert: true }
      );
      return;
    } catch (err: any) {
      if (err?.code !== 11000) throw err;
      if (err.keyPattern?.uuid) throw onList();
    }
  }
  throw new HttpError(409, `You can have ${MAX_GUESTS} friends whitelisted at a time.`);
}

async function onServer(uuid: string): Promise<boolean> {
  if (!pelicanConfigured()) return false;
  try {
    return (await readWhitelist()).some((entry) => entry.uuid === uuid);
  } catch (err: any) {
    logger.warn({ err: err?.message }, "Could not check the whitelist before adding a friend");
    throw new HttpError(424, "Can't reach the server right now. Try again in a minute.");
  }
}

export async function removeGuest(memberId: any, id: string) {
  if (!isValidObjectId(id)) throw notFound("That friend isn't on your list.");
  const result = await MinecraftAccount.updateOne({ _id: id, guestOf: memberId }, RELEASE_GUEST);
  if (!result.matchedCount) throw notFound("That friend isn't on your list.");
}
