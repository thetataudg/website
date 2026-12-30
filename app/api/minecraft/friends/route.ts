// Friends a member has whitelisted for a few days. POST adds one, DELETE takes
// one off early. Both answer with the same status as /api/minecraft.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { getMemberByClerk } from "@/lib/checkinAuth";
import logger from "@/lib/logger";
import { addGuest, limitChanges, removeGuest, statusFor } from "@/lib/minecraft/accounts";
import { lookupProfile } from "@/lib/minecraft/mojang";
import { syncQuietly } from "@/lib/minecraft/sync";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const member = await getMemberByClerk(req);
    limitChanges(member);
    const body = await req.json().catch(() => ({}));
    const profile = await lookupProfile(body?.username);
    await addGuest(member, profile, body?.hours);
    logger.info(
      { memberId: String(member._id), username: profile.username, hours: body.hours },
      "Member whitelisted a friend"
    );
    await syncQuietly();
    return NextResponse.json(await statusFor(member));
  } catch (err: any) {
    logger.error({ err }, "Failed to whitelist a friend");
    return apiErrorResponse(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const member = await getMemberByClerk(req);
    limitChanges(member);
    await removeGuest(member._id, new URL(req.url).searchParams.get("id") ?? "");
    await syncQuietly();
    return NextResponse.json(await statusFor(member));
  } catch (err: any) {
    logger.error({ err }, "Failed to remove a friend");
    return apiErrorResponse(err);
  }
}
