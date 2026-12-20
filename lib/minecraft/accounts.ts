// lib/minecraft/accounts.ts
// Linking and releasing a member's Minecraft account. These only change what
// the whitelist should say; callers follow up with `syncQuietly`.
import { HttpError, forbidden, notFound } from "@/lib/httpError";
import MinecraftAccount from "@/lib/models/MinecraftAccount";
import { isEligible } from "@/lib/minecraft/eligibility";
import type { MinecraftProfile } from "@/lib/minecraft/mojang";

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
      { $set: { memberId: member._id, username: profile.username, state: "adding" } },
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
