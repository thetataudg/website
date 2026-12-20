// The signed-in member's place on the Minecraft whitelist.
//
// GET says where they stand, PUT links or changes their account, DELETE takes
// them off. Each change is tried on the server straight away; if that fails
// the row waits and the scheduler retries (lib/minecraft/sync.ts).
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { getMemberByClerk } from "@/lib/checkinAuth";
import { HttpError } from "@/lib/httpError";
import logger from "@/lib/logger";
import { accountFor, linkAccount, serverAddress, unlinkMember } from "@/lib/minecraft/accounts";
import { isEligible } from "@/lib/minecraft/eligibility";
import { lookupProfile } from "@/lib/minecraft/mojang";
import { syncQuietly } from "@/lib/minecraft/sync";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

async function payloadFor(member: any) {
  const account = await accountFor(member._id);
  return {
    address: serverAddress(),
    eligible: isEligible(member),
    account: account ? { username: account.username, state: account.state } : null,
  };
}

/// Every change is a lookup with Mojang and commands on the game server.
function limitChanges(member: any) {
  const limit = rateLimit(`minecraft:${member._id}`, 10, 10 * 60);
  if (!limit.ok) {
    throw new HttpError(429, "That's a lot of changes. Try again in a few minutes.");
  }
}

export async function GET(req: Request) {
  try {
    const member = await getMemberByClerk(req);
    return NextResponse.json(await payloadFor(member));
  } catch (err: any) {
    logger.error({ err }, "Failed to load Minecraft account");
    return apiErrorResponse(err);
  }
}

export async function PUT(req: Request) {
  try {
    const member = await getMemberByClerk(req);
    limitChanges(member);
    const body = await req.json().catch(() => ({}));
    const profile = await lookupProfile(body?.username);
    await linkAccount(member, profile);
    await syncQuietly();
    return NextResponse.json(await payloadFor(member));
  } catch (err: any) {
    logger.error({ err }, "Failed to link Minecraft account");
    return apiErrorResponse(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const member = await getMemberByClerk(req);
    limitChanges(member);
    await unlinkMember(member._id);
    await syncQuietly();
    return NextResponse.json(await payloadFor(member));
  } catch (err: any) {
    logger.error({ err }, "Failed to unlink Minecraft account");
    return apiErrorResponse(err);
  }
}
