// The signed-in member's place on the Minecraft whitelist.
//
// GET says where they stand, PUT links or changes their account, DELETE takes
// them off. Each change is tried on the server straight away; if that fails
// the row waits and the scheduler retries (lib/minecraft/sync.ts).
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { getMemberByClerk } from "@/lib/checkinAuth";
import logger from "@/lib/logger";
import { limitChanges, linkAccount, statusFor, unlinkMember } from "@/lib/minecraft/accounts";
import { lookupProfile } from "@/lib/minecraft/mojang";
import { syncQuietly } from "@/lib/minecraft/sync";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const member = await getMemberByClerk(req);
    return NextResponse.json(await statusFor(member));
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
    return NextResponse.json(await statusFor(member));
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
    return NextResponse.json(await statusFor(member));
  } catch (err: any) {
    logger.error({ err }, "Failed to unlink Minecraft account");
    return apiErrorResponse(err);
  }
}
